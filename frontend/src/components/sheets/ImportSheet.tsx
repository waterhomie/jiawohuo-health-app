import { useRef, useState } from "react";
import { ErrorNotice } from "@/components/Feedback";
import { errorMessage } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { importCommit, importPreview, appleHealthCommit, appleHealthPreview, templateUrl, type ImportPreview, type ImportResult } from "../../api";

export function ImportSheet({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [isAppleHealth, setIsAppleHealth] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const fileRequest = useRef(0);

  function reset() {
    setError("");
    fileRequest.current += 1;
    setText("");
    setFile(null);
    setIsAppleHealth(false);
    setPreview(null);
    setResult(null);
    setReading(false);
  }

  function pickFile(file: File) {
    setError("");
    const request = ++fileRequest.current;
    const appleHealth = /\.(xml|zip)$/i.test(file.name);
    setText("");
    setFile(file);
    setIsAppleHealth(appleHealth);
    setPreview(null);
    setResult(null);
    setReading(true);
    if (appleHealth) {
      (async () => {
        try {
          const nextPreview = await appleHealthPreview(file);
          if (request === fileRequest.current) setPreview(nextPreview);
        } catch (err) {
          if (request === fileRequest.current) setError(`读取文件失败：${errorMessage(err)}`);
        } finally {
          if (request === fileRequest.current) setReading(false);
        }
      })();
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (request !== fileRequest.current) return;
      const content = String(reader.result ?? "");
      setText(content);
      try {
        const nextPreview = await importPreview(content);
        if (request === fileRequest.current) setPreview(nextPreview);
      } catch (err) {
        if (request === fileRequest.current) {
          setError(`读取文件失败：${errorMessage(err)}`);
        }
      } finally {
        if (request === fileRequest.current) setReading(false);
      }
    };
    reader.onerror = () => {
      if (request !== fileRequest.current) return;
      setReading(false);
      setError("读取文件失败，请重新选择文件。");
    };
    reader.readAsText(file, "UTF-8");
  }

  async function confirm() {
    setError("");
    setBusy(true);
    try {
      setResult(isAppleHealth && file ? await appleHealthCommit(file) : await importCommit(text));
      setPreview(null);
      setText("");
      setFile(null);
      onImported();
    } catch (err) {
      setError(`导入失败：${errorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <SheetContent side="bottom" className="journal-sheet">
        <SheetHeader>
          <SheetTitle>导入记录</SheetTitle>
          <p className="sheet-hint">先预览，确认后才写入。重复记录会自动跳过。</p>
        </SheetHeader>

        <div className="grid gap-4">
          <div className="journal-panel grid gap-3 py-4">
            <p><strong>CSV 表格</strong></p>
            <p className="sheet-hint">按模板填写日期时间、类别、数值、单位和说明。</p>
            <a href={templateUrl} download className="text-sm font-medium text-primary">下载 CSV 模板</a>
            <p className="border-t pt-3"><strong>Apple 健康 · XML / ZIP</strong></p>
            <p className="sheet-hint">选择从 Apple 健康导出的文件，可导入体重、步数、运动和睡眠时长。</p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="import-file">选择 CSV / XML / ZIP 文件</Label>
            <Input
              id="import-file"
              type="file"
              accept=".csv,text/csv,.xml,text/xml,.zip,application/zip"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) pickFile(file);
                e.currentTarget.value = "";
              }}
            />
          </div>

          <ErrorNotice message={error} />
          {reading && <p role="status" className="text-sm text-muted-foreground">正在预览文件…</p>}

          {preview && (
            <div className="rounded-lg border p-3 text-sm">
              <p>
                识别到 <span className="font-medium tabular-nums">{preview.total}</span> 条
                {preview.duplicates > 0 && (
                  <span className="text-muted-foreground">（其中 {preview.duplicates} 条已存在）</span>
                )}
              </p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {preview.sample.map((r, index) => (
                  <li className="[overflow-wrap:anywhere]" key={index}>
                    {r.occurred_at.slice(0, 16).replace("T", " ")} · {r.note || "（无说明）"} ·{" "}
                    {r.value ?? "-"} {r.unit}
                  </li>
                ))}
              </ul>
              {preview.errors.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs text-destructive">
                  <li>有 {preview.errors.length} 条未通过检查，仅导入有效记录。{preview.errors.length > 5 && "以下显示前 5 条。"}</li>
                  {preview.errors.slice(0, 5).map((e) => (
                    <li key={e.line}>
                      第 {e.line} {isAppleHealth ? "条记录" : "行"}：{e.reason}
                    </li>
                  ))}
                </ul>
              )}
              {Object.keys(preview.ignored).length > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  未导入的类型：{Object.entries(preview.ignored).map(([name, count]) => `${name} ${count} 条`).join("、")}
                </p>
              )}
              <Button
                className="mt-3 w-full"
                disabled={busy || preview.total - preview.duplicates <= 0}
                onClick={confirm}
              >
                {busy ? "导入中…" : `导入 ${Math.max(0, preview.total - preview.duplicates)} 条`}
              </Button>
            </div>
          )}

          {result && (
            <div className="rounded-lg bg-primary/10 p-3 text-sm">
              已导入 {result.inserted} 条，跳过 {result.skipped} 条重复记录
              {result.errors.length > 0 && `，${result.errors.length} 条有问题`}。
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
