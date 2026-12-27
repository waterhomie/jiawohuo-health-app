"""Bounded, read-only parser for Apple Health XML exports."""

from collections import Counter, defaultdict
from datetime import datetime
from io import BytesIO
import re
import zipfile

from app.schemas import validate_amount

UPLOAD_LIMIT = 50 * 1024 * 1024
XML_LIMIT = 200 * 1024 * 1024
MAX_ZIP_MEMBERS = 256
MAX_RECORDS = 1_000_000
DOCTYPE_START = re.compile(br"<!\s*DOCTYPE\b", re.IGNORECASE)
ENTITY_DECL = re.compile(br"<!\s*ENTITY\b", re.IGNORECASE)
EXTERNAL_ID = re.compile(br"\b(?:SYSTEM|PUBLIC)\b", re.IGNORECASE)
DTD_DECLARATION = re.compile(br"<!\s*(ELEMENT|ATTLIST)\b[^>]*>", re.IGNORECASE | re.DOTALL)
MAX_APPLE_DOCTYPE = 64 * 1024
SLEEP_ASLEEP = {
    "HKCategoryValueSleepAnalysisAsleep",
    "HKCategoryValueSleepAnalysisAsleepCore",
    "HKCategoryValueSleepAnalysisAsleepDeep",
    "HKCategoryValueSleepAnalysisAsleepREM",
    "HKCategoryValueSleepAnalysisAsleepUnspecified",
}


class AppleHealthError(ValueError):
    pass


def _xml_from_upload(data: bytes, filename: str) -> bytes:
    if len(data) > UPLOAD_LIMIT:
        raise AppleHealthError("文件超过 50 MB 上传上限")
    if filename.lower().endswith(".xml"):
        xml = data
    elif filename.lower().endswith(".zip"):
        try:
            with zipfile.ZipFile(BytesIO(data)) as archive:
                infos = archive.infolist()
                if len(infos) > MAX_ZIP_MEMBERS:
                    raise AppleHealthError("ZIP 文件成员过多")
                expected = {"apple_health_export/export.xml", "export.xml"}
                matches = [info for info in infos if info.filename in expected]
                if len(matches) != 1:
                    raise AppleHealthError("ZIP 中必须且只能包含预期位置的 export.xml")
                info = matches[0]
                if info.flag_bits & 0x1:
                    raise AppleHealthError("不支持加密 ZIP 文件")
                if info.file_size > XML_LIMIT:
                    raise AppleHealthError("export.xml 解压后超过 200 MB 上限")
                if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                    raise AppleHealthError("ZIP 使用了不支持的压缩方式")
                with archive.open(info) as stream:
                    xml = stream.read(XML_LIMIT + 1)
                if len(xml) > XML_LIMIT:
                    raise AppleHealthError("export.xml 解压后超过 200 MB 上限")
        except AppleHealthError:
            raise
        except (zipfile.BadZipFile, OSError, RuntimeError, ValueError) as exc:
            raise AppleHealthError("ZIP 文件损坏或格式无效") from exc
    else:
        raise AppleHealthError("请选择 .xml 或 .zip 文件")
    if len(xml) > XML_LIMIT:
        raise AppleHealthError("XML 文件超过 200 MB 处理上限")
    return _strip_apple_doctype(xml)


def _strip_apple_doctype(xml: bytes) -> bytes:
    """Strip only a bounded, internal Apple HealthData DTD; never pass it to Expat."""
    starts = list(DOCTYPE_START.finditer(xml))
    if not starts:
        if ENTITY_DECL.search(xml):
            raise AppleHealthError("不接受包含实体声明的 XML")
        return xml
    if len(starts) != 1:
        raise AppleHealthError("XML 中的 DTD 声明无效")
    start = starts[0].start()
    quote = None
    subset_open = -1
    end = -1
    for index in range(start, min(len(xml), start + MAX_APPLE_DOCTYPE + 1)):
        byte = xml[index]
        if quote:
            if byte == quote:
                quote = None
            continue
        if byte in (ord('"'), ord("'")):
            quote = byte
        elif byte == ord("[") and subset_open < 0:
            subset_open = index
        elif byte == ord("]") and subset_open >= 0:
            # A close bracket is valid only when followed by the DOCTYPE terminator.
            close = index + 1
            while close < len(xml) and xml[close] in (32, 9, 13, 10):
                close += 1
            if close < len(xml) and xml[close] == ord(">"):
                end = close + 1
                break
        elif byte == ord(">") and subset_open < 0:
            end = index + 1
            break
    if end < 0 or end - start > MAX_APPLE_DOCTYPE or quote:
        raise AppleHealthError("Apple Health DTD 格式无效或超过 64 KB 上限")
    declaration = xml[start:end]
    header = declaration[:declaration.find(b"[") if b"[" in declaration else len(declaration)]
    if not re.fullmatch(br"<!\s*DOCTYPE\s+HealthData\s*", header, re.IGNORECASE):
        raise AppleHealthError("仅支持 Apple HealthData 内部 DTD")
    if b"[" not in declaration:
        raise AppleHealthError("不接受外部或无内部子集的 DTD")
    subset = declaration[declaration.find(b"[") + 1:declaration.rfind(b"]")]
    if ENTITY_DECL.search(subset) or EXTERNAL_ID.search(header) or EXTERNAL_ID.search(subset) or b"%" in subset:
        raise AppleHealthError("不接受实体声明或外部 DTD 引用")
    # Apple emits element and attribute-list declarations. Everything else is
    # rejected; declarations are discarded, not interpreted by an XML parser.
    remaining = DTD_DECLARATION.sub(b"", subset)
    remaining = re.sub(br"<!--[\s\S]*?-->", b"", remaining)
    if b"<!" in remaining or remaining.strip():
        raise AppleHealthError("Apple Health DTD 含有不支持的声明")
    return xml[:start] + xml[end:]


def _time(value: str) -> datetime:
    # Preserve the timestamp's displayed local wall time; don't convert to server timezone.
    normalized = re.sub(r" ([+-]\d{2})(\d{2})$", r"\1:\2", value)
    try:
        parsed = datetime.fromisoformat(normalized.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("日期或时间无效。") from None
    return parsed.replace(tzinfo=None)


def _number(value: str) -> float:
    try:
        return float(value)
    except ValueError:
        raise ValueError("数值格式不正确。") from None


def parse(data: bytes, filename: str) -> dict:
    """Normalize supported Apple records to the application's import-row shape."""
    from xml.etree import ElementTree as ET

    xml = _xml_from_upload(data, filename)
    rows: list[dict] = []
    errors: list[dict] = []
    ignored: Counter[str] = Counter()
    sleep_intervals: dict[str, list[tuple[datetime, datetime]]] = defaultdict(list)
    sleep_lines: dict[str, int] = {}
    try:
        iterator = ET.iterparse(BytesIO(xml), events=("start", "end"))
        root_seen = False
        root = None
        record_count = 0
        depth = 0
        for event, element in iterator:
            if event == "start":
                depth += 1
                if depth > 64 or sum(len(key) + len(value) for key, value in element.attrib.items()) > 65536:
                    raise AppleHealthError("XML 结构或单条记录属性超过安全上限")
                if not root_seen:
                    root_seen = True
                    root = element
                    if element.tag != "HealthData":
                        raise AppleHealthError("XML 根节点不是 HealthData；文件不是 Apple Health 导出")
                continue
            depth -= 1
            if event != "end":
                continue
            if element.tag not in ("Record", "Workout"):
                if element is not root:
                    element.clear()
                continue
            record_count += 1
            if record_count > MAX_RECORDS:
                raise AppleHealthError("记录数超过 100 万条处理上限")
            try:
                if element.tag == "Record":
                    kind = element.attrib.get("type", "")
                    start_text = element.attrib.get("startDate", "")
                    end_text = element.attrib.get("endDate", "")
                    value_text = element.attrib.get("value", "")
                    unit = element.attrib.get("unit", "")
                    start_at = _time(start_text) if start_text else None
                    end_at = _time(end_text) if end_text else start_at
                    if kind in ("HKQuantityTypeIdentifierBodyMass", "HKQuantityTypeIdentifierStepCount") and end_at is None:
                        raise ValueError("缺少记录时间")
                    if kind == "HKQuantityTypeIdentifierBodyMass":
                        value = _number(value_text)
                        if unit.casefold() in ("lb", "lbs", "pound", "pounds"):
                            value *= 0.45359237
                        elif unit.casefold() != "kg":
                            raise ValueError("体重单位应为 kg 或 lb。")
                        validate_amount(value, "kg")
                        rows.append(_row("diet", end_at, value, "kg", "体重", "weight"))
                    elif kind == "HKQuantityTypeIdentifierStepCount":
                        if unit and unit.casefold() != "count":
                            raise ValueError("步数单位应为 count。")
                        value = _number(value_text)
                        validate_amount(value, "步")
                        rows.append(_row("exercise", end_at, value, "步", "Apple 健康步数", "steps"))
                    elif kind == "HKCategoryTypeIdentifierSleepAnalysis":
                        stage = element.attrib.get("value", "")
                        if stage in SLEEP_ASLEEP:
                            if not start_at or not end_at or end_at <= start_at:
                                raise ValueError("睡眠区间时间无效")
                            night = end_at.date().isoformat()
                            sleep_lines.setdefault(night, record_count)
                            sleep_intervals[night].append((start_at, end_at))
                        elif stage not in ("HKCategoryValueSleepAnalysisInBed", "HKCategoryValueSleepAnalysisAwake"):
                            ignored[kind or "未知记录类型"] += 1
                    else:
                        ignored[kind or "未知记录类型"] += 1
                else:
                    start_at = _time(element.attrib.get("startDate", ""))
                    end_at = _time(element.attrib.get("endDate", ""))
                    duration = _number(element.attrib.get("duration", ""))
                    duration_unit = element.attrib.get("durationUnit", "min").casefold()
                    if duration_unit in ("hr", "hour", "hours", "h"):
                        duration *= 60
                    elif duration_unit in ("s", "sec", "second", "seconds"):
                        duration /= 60
                    elif duration_unit not in ("min", "minute", "minutes"):
                        raise ValueError("Workout 时长单位不支持")
                    validate_amount(duration, "分钟")
                    if end_at <= start_at:
                        raise ValueError("运动结束时间必须晚于开始时间。")
                    rows.append(_row("exercise", end_at, duration, "分钟", "Apple 健康运动", "workout", start_at, end_at))
            except (ValueError, OverflowError) as exc:
                errors.append({"line": record_count, "reason": f"记录无法解析：{str(exc)[:120]}"})
            finally:
                element.clear()
                if root is not None and element is not root:
                    try:
                        root.remove(element)
                    except ValueError:
                        # Nested/non-direct elements aren't children of the HealthData root.
                        pass
        if not root_seen:
            raise AppleHealthError("XML 文件为空或结构无效")
    except AppleHealthError:
        raise
    except (ET.ParseError, OSError, ValueError) as exc:
        raise AppleHealthError("Apple Health XML 格式无效") from exc

    for night, intervals in sleep_intervals.items():
        intervals.sort()
        merged: list[list[datetime]] = []
        for start, end in intervals:
            if merged and start <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], end)
            else:
                merged.append([start, end])
        seconds = sum((end - start).total_seconds() for start, end in merged)
        total_hours = seconds / 3600
        if total_hours > 0:
            start = min(pair[0] for pair in merged)
            end = max(pair[1] for pair in merged)
            if (end - start).total_seconds() > 86400:
                errors.append({"line": sleep_lines[night], "reason": "同一醒来日的睡眠区间超过 24 小时，请核对日期。"})
                continue
            rows.append(_row("sleep", end, round(total_hours, 4), "小时", "Apple 健康睡眠", "sleep", start, end))

    return {"rows": rows, "errors": errors, "ignored": dict(ignored)}


def _row(category: str, when: datetime, value: float, unit: str, note: str, kind: str,
         start: datetime | None = None, end: datetime | None = None) -> dict:
    return {
        "category": category,
        "occurred_at": when.isoformat(timespec="seconds"),
        "value": value,
        "unit": unit,
        "source": "import",
        "estimated": False,
        "kind": kind,
        "start_at": start.isoformat(timespec="seconds") if start else None,
        "end_at": end.isoformat(timespec="seconds") if end else None,
        "note": note,
    }
