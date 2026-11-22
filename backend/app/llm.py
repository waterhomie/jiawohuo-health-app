"""OpenAI 兼容的模型调用。没有配置 Key 时返回 None，由调用方降级为示例。"""

import os
from pathlib import Path

import httpx

ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


def _load_env() -> dict[str, str]:
    values: dict[str, str] = {}
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, val = line.partition("=")
            values[key.strip()] = val.strip().strip('"')
    values.update({k: v for k, v in os.environ.items() if k.startswith("LLM_")})
    return values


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
        # Do not expose raw provider errors, URL, headers, request, or response.
        return "failed", "模型服务暂时无法连接；请检查本机配置。"


def chat(system: str, user: str, timeout: float = 40.0) -> str | None:
    """成功返回文本，未配置或失败返回 None（调用方负责降级）。"""
    env = _load_env()
    if not all(env.get(k) for k in ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL")):
        return None
    url = env["LLM_BASE_URL"].rstrip("/") + "/chat/completions"
    try:
        resp = httpx.post(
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
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"].strip()
    except Exception:
        return None
