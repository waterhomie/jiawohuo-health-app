"""OpenAI-compatible model calls with local, redacted configuration."""

import hmac
import json
import os
from pathlib import Path
from time import perf_counter

import httpx

try:
    import keyring
except ImportError:  # pragma: no cover - deployment dependency supplies the OS vault adapter
    keyring = None

ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
CREDENTIAL_SERVICE = "jiawohuo.local"
CREDENTIAL_NAME = "LLM_API_KEY"


def _read_file_env() -> tuple[dict[str, str], list[str]]:
    values: dict[str, str] = {}
    lines = ENV_PATH.read_text(encoding="utf-8").splitlines() if ENV_PATH.exists() else []
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, _, val = stripped.partition("=")
        values[key.strip()] = val.strip().strip('"')
    return values, lines


def _load_env() -> dict[str, str]:
    values, _ = _read_file_env()
    if keyring is not None:
        try:
            saved_key = keyring.get_password(CREDENTIAL_SERVICE, CREDENTIAL_NAME)
            if saved_key:
                values["LLM_API_KEY"] = saved_key
        except Exception:
            pass
    values.update({key: value for key, value in os.environ.items() if key.startswith("LLM_")})
    return values


_SERVICE_SALT = os.urandom(32)


def _service_id(env: dict[str, str]) -> str:
    config = [env.get(k, "") for k in ("LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY")]
    return hmac.digest(_SERVICE_SALT, json.dumps(config).encode(), "sha256").hex()


class ModelChanged(Exception):
    pass


def public_config() -> dict:
    env = _load_env()
    base_url = env.get("LLM_BASE_URL", "")
    # Never expose credentials embedded in legacy URLs.
    if "@" in base_url:
        base_url = "[已隐藏凭据的服务地址]"
    return {
        "base_url": base_url,
        "model": env.get("LLM_MODEL", ""),
        "service_id": _service_id(env),
        "api_key_set": bool(env.get("LLM_API_KEY")),
        "environment_overrides": [key for key in ("LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY") if key in os.environ],
    }


def save_config(base_url: str, model: str, api_key: str | None, clear_api_key: bool) -> dict:
    """Persist non-secret settings locally; store keys only in the operating-system credential vault."""
    if api_key and ("\n" in api_key or "\r" in api_key):
        raise ValueError("API 密钥不能包含换行符，请检查复制的内容。")
    if keyring is None and (api_key or clear_api_key):
        raise ValueError("当前环境没有可用的系统凭据保管库；请先安装后端依赖，或使用环境变量配置密钥。")

    _, lines = _read_file_env()
    key_changed = clear_api_key or bool(api_key and api_key.strip())
    try:
        if clear_api_key:
            try:
                keyring.delete_password(CREDENTIAL_SERVICE, CREDENTIAL_NAME)
            except Exception:
                pass
        elif api_key and api_key.strip():
            keyring.set_password(CREDENTIAL_SERVICE, CREDENTIAL_NAME, api_key.strip())
    except Exception as exc:
        raise ValueError("无法保存到系统凭据保管库；未更改模型密钥。") from exc

    managed = {"LLM_BASE_URL", "LLM_MODEL"}
    preserved = []
    for line in lines:
        stripped = line.strip()
        key = stripped.partition("=")[0].strip() if "=" in stripped else ""
        if key in managed or (key_changed and key == "LLM_API_KEY"):
            continue
        preserved.append(line)
    content = "\n".join([*preserved, f"LLM_BASE_URL={base_url.rstrip('/')}", f"LLM_MODEL={model}"]) + "\n"
    ENV_PATH.parent.mkdir(parents=True, exist_ok=True)
    temp_path = ENV_PATH.with_name(ENV_PATH.name + ".tmp")
    temp_path.write_text(content, encoding="utf-8")
    os.replace(temp_path, ENV_PATH)
    return public_config()


def configured() -> bool:
    env = _load_env()
    return all(env.get(k) for k in ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL"))


class ModelServiceError(Exception):
    """Only fixed, user-safe diagnostics may cross the provider boundary."""


def _http_error(response: httpx.Response) -> str:
    status = response.status_code
    try:
        body = response.json()
    except ValueError:
        body = None
    error = body.get("error") if isinstance(body, dict) else None
    error = error if isinstance(error, dict) else {}
    code = str(error.get("code") or error.get("type")).lower()
    message = str(error.get("message", "")).lower()
    if status == 401:
        hint = "身份验证失败，请检查 API 密钥是否有效、是否属于当前服务商。"
    elif status == 402 or code in ("insufficient_quota", "insufficient_balance"):
        hint = "账户余额或可用额度不足，请检查服务商的用量和账单。"
    elif status == 403:
        hint = "服务拒绝访问，请检查账号和密钥的模型访问权限。"
    elif status in (400, 404, 422) and (
        code in ("model_not_found", "invalid_model", "model_not_exist") or error.get("param") == "model"
        or any(term in message for term in ("model not exist", "model not found", "invalid model", "模型不存在"))
    ):
        hint = "模型不可用，请填写服务商文档中的模型 ID，而不是版本展示名，并核对访问权限。"
    elif status in (404, 405):
        hint = "找不到接口或模型，请核对基础地址和模型 ID。地址无需填写 /chat/completions。"
    elif status in (400, 422):
        hint = "请求参数不被接受，请核对模型 ID 及服务是否兼容 Chat Completions。"
    elif status == 429:
        hint = "请求过于频繁，请稍后重试或检查服务商的限流设置。"
    elif status in (408, 504):
        hint = "服务响应超时，请稍后重试。"
    elif status >= 500:
        hint = "模型服务暂时异常，请稍后重试。"
    else:
        hint = "请求未成功，请检查服务基础地址和接口兼容性。"
    return f"HTTP {status}：{hint}"


def _completion(env: dict[str, str], payload: dict, timeout: float) -> tuple[dict, dict]:
    started = perf_counter()
    try:
        response = httpx.post(
            env["LLM_BASE_URL"].rstrip("/") + "/chat/completions",
            headers={"Authorization": f"Bearer {env['LLM_API_KEY']}"},
            json={"model": env["LLM_MODEL"], **payload},
            timeout=timeout,
        )
        response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        raise ModelServiceError(_http_error(exc.response)) from None
    except httpx.TimeoutException:
        raise ModelServiceError("模型服务连接超时，请检查网络或稍后重试。") from None
    except httpx.RequestError:
        raise ModelServiceError("无法连接模型服务，请检查基础地址、网络、代理和证书。") from None
    except Exception:
        raise ModelServiceError("请求失败，请检查服务地址和 API 密钥格式。") from None

    try:
        body = response.json()
        message = body["choices"][0]["message"]
    except (ValueError, KeyError, IndexError, TypeError):
        message = None
    if not isinstance(message, dict) or not any(k in message for k in ("content", "reasoning_content", "tool_calls")):
        raise ModelServiceError("服务响应格式无法识别，请确认接口兼容 Chat Completions。")
    if "tools" in payload and (body["choices"][0].get("finish_reason") in ("length", "content_filter") or message.get("refusal")):
        raise ModelServiceError("模型未完成回复，请缩短问题或更换模型。")
    usage = body.get("usage")
    tokens = usage.get("total_tokens") if isinstance(usage, dict) else None
    return message, {
        "model": env["LLM_MODEL"],
        "elapsed_ms": round((perf_counter() - started) * 1000),
        "total_tokens": tokens if type(tokens) is int and tokens >= 0 else None,
    }


def check_connection(timeout: float = 5.0) -> tuple[str, str]:
    env = _load_env()
    if not all(env.get(key) for key in ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL")):
        return "not_configured", "请先配置服务基础地址、模型 ID 和 API 密钥。未发送请求。"
    try:
        _completion(env, {
            "messages": [{"role": "user", "content": "Reply with OK."}],
            "max_tokens": 4,
            "temperature": 0,
        }, timeout)
    except ModelServiceError as exc:
        return "failed", str(exc)
    return "connected", "模型服务连接成功。"


def _request(system: str, user: str | list[dict], timeout: float, service_id: str | None,
             tools: list[dict] | None = None) -> tuple[dict, dict]:
    env = _load_env()
    if service_id is not None and service_id != _service_id(env):
        raise ModelChanged
    if not all(env.get(k) for k in ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL")):
        raise ModelServiceError("请先到概览的设置中配置模型服务。")
    payload = {
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "temperature": 0.3,
    }
    if tools:
        payload["tools"] = tools
    return _completion(env, payload, timeout)


def select_tool(system: str, user: str, tools: list[dict], *, service_id: str) -> tuple[str, dict, dict]:
    try:
        message, metadata = _request(system, user, 40.0, service_id, tools)
    except ModelServiceError as exc:
        if "请求参数不被接受" in str(exc):
            raise ModelServiceError("服务不接受工具请求，请确认模型支持 Chat Completions 工具调用。") from None
        raise
    calls = message.get("tool_calls")
    if calls is None and isinstance(message.get("content"), str) and message["content"].strip():
        return "reply", {"text": message["content"].strip()}, metadata
    if not isinstance(calls, list) or len(calls) != 1 or not isinstance(calls[0], dict):
        raise ModelServiceError("未收到单个工具调用。请明确日期和指标，或换用支持工具调用的模型。")
    call = calls[0]
    fn = call.get("function")
    if (call.get("type") != "function" or not isinstance(fn, dict)
            or fn.get("name") not in [tool["function"]["name"] for tool in tools]
            or not isinstance(fn.get("arguments"), str) or len(fn["arguments"]) > 2000):
        raise ModelServiceError("模型请求了不可用的工具或参数，未执行。")
    try:
        arguments = json.loads(fn["arguments"])
        if not isinstance(arguments, dict):
            raise ValueError
    except (ValueError, RecursionError):
        raise ModelServiceError("无法读取查询条件，未执行。") from None
    return fn["name"], arguments, metadata


def chat(system: str, user: str | list[dict], timeout: float = 40.0, *, service_id: str | None = None) -> tuple[str, dict]:
    message, metadata = _request(system, user, timeout, service_id)
    content = message.get("content")
    if not isinstance(content, str) or not content.strip():
        raise ModelServiceError("模型未返回解读正文，请稍后重试。")
    return content.strip(), metadata
