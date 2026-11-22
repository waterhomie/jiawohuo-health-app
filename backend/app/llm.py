"""OpenAI-compatible model calls with local, redacted configuration."""

import os
from pathlib import Path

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


def public_config() -> dict:
    env = _load_env()
    base_url = env.get("LLM_BASE_URL", "")
    # Never expose credentials embedded in legacy URLs.
    if "@" in base_url:
        base_url = "[已隐藏凭据的服务地址]"
    return {
        "base_url": base_url,
        "model": env.get("LLM_MODEL", ""),
        "api_key_set": bool(env.get("LLM_API_KEY")),
        "environment_overrides": [key for key in ("LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY") if key in os.environ],
    }


def save_config(base_url: str, model: str, api_key: str | None, clear_api_key: bool) -> dict:
    """Persist non-secret settings locally; store keys only in the operating-system credential vault."""
    if api_key and ("\n" in api_key or "\r" in api_key):
        raise ValueError("API key must not contain line breaks")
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


def check_connection(timeout: float = 5.0) -> tuple[str, str]:
    """Deliberate provider ping; never sends health data or returns provider details/secrets."""
    env = _load_env()
    required = ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL")
    if not all(env.get(key) for key in required):
        return "not_configured", "尚未配置模型服务；未发送请求。"
    url = env["LLM_BASE_URL"].rstrip("/") + "/chat/completions"
    try:
        response = httpx.post(
            url,
            headers={"Authorization": f"Bearer {env['LLM_API_KEY']}"},
            json={
                "model": env["LLM_MODEL"],
                "messages": [{"role": "user", "content": "Reply with OK."}],
                "max_tokens": 4,
                "temperature": 0,
            },
            timeout=timeout,
        )
        response.raise_for_status()
        body = response.json()
        if not isinstance(body, dict) or not body.get("choices"):
            return "failed", "服务响应格式无法识别。"
        return "connected", "模型服务连接成功。"
    except httpx.TimeoutException:
        return "failed", "模型服务连接超时。"
    except Exception:
        return "failed", "模型服务暂时无法连接；请检查本机配置。"


def chat(system: str, user: str, timeout: float = 40.0) -> str | None:
    """成功返回文本，未配置或失败返回 None（调用方负责降级）。"""
    env = _load_env()
    if not all(env.get(k) for k in ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL")):
        return None
    url = env["LLM_BASE_URL"].rstrip("/") + "/chat/completions"
    try:
        response = httpx.post(
            url,
            headers={"Authorization": f"Bearer {env['LLM_API_KEY']}"},
            json={
                "model": env["LLM_MODEL"],
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                "temperature": 0.3,
            },
            timeout=timeout,
        )
        response.raise_for_status()
        return response.json()["choices"][0]["message"]["content"].strip()
    except Exception:
        return None
