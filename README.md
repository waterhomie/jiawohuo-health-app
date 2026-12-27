# 交我活（Jiawohuo）

交我活是一款本地健康日记 Web 应用。把饮食、计时运动、步数、睡眠和体重放到同一条时间线上，按天记录、看趋势，也能导入 CSV 或 Apple 健康导出文件，把记录带走。不开通模型服务也可以查看基于自己记录的本机建议。

> **隐私提醒：** 数据保存在运行后端的电脑上，不是浏览器中。应用没有多用户隔离，请仅在可信本机使用。不要把个人记录、Apple 健康导出、数据库、`.env` 或密钥提交到 GitHub。

## 本地运行

前端使用 React、TypeScript、Vite 和 Tailwind CSS；后端使用 FastAPI、Pydantic 和 SQLite。建议使用与 CI 一致的 **Python 3.14、Node.js 24** 和 npm，这不是对其他版本的兼容性承诺。

以下为 Windows PowerShell 命令。打开两个终端，**各自从仓库根目录开始**。直接调用虚拟环境的 Python 和 `npm.cmd`，不需要更改 PowerShell 执行策略。

**终端 A · 启动后端**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8303
```

**终端 B · 启动前端**

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

打开 Vite 输出的 **Local** 地址。开发服务器把 `/api` 请求代理到 `127.0.0.1:8303`。后端 `http://127.0.0.1:8303/api/health` 返回 `{"status":"ok"}` 只说明 API 在运行，不能证明模型已连接。停止时在各自终端按 `Ctrl+C`。

首次使用可从「概览」直接记一餐，或下载 CSV 模板、按预览导入，再选择有记录的日期。日常启动不必重建环境；依赖变化时再安装。详见[演示步骤、数据口径与接口](docs/00_演示脚本与接口.md)。

## 可选：使用自己的模型服务

1. 从「概览 → 设置 → 模型服务」填写兼容 OpenAI Chat Completions 的服务基础地址、模型 ID 和 API 密钥。远程地址使用 HTTPS，基础地址不含 `/chat/completions`。模型 ID 用服务商文档中的 `model` 值。
2. 在本机保存。基础地址和模型 ID 写入 `backend/.env`，通过页面设置的密钥保存在系统凭据库，不会回显。已有 `.env` 配置仍可读取；系统凭据库中的密钥优先于文件。后端进程环境变量 `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY` 优先级最高。
3. 「检查模型连接」只发一条不含健康记录的测试消息。**保存配置、连通成功、某次解读实际采用模型回复是三件事**。连接检查和生成都可能收费。
4. 打开解读，先选范围、预览统计摘要；想使用外部模型时才点「发送摘要并生成解读」。不发送原始备注、逐日明细和体重，但统计摘要本身仍属于健康信息。选「只看本机建议，不发送」不会调用模型。

以结果卡的「AI 生成」或「本机建议 · 非 AI 生成」为准。缺少配置、请求失败或回复不合格时，可使用本机建议。所有建议仅供日常回顾，不用于诊断或治疗。

## 验证

在 `backend` 目录运行：

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

在 `frontend` 目录运行：

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
npm.cmd audit
npm.cmd audit --omit=dev
```

测试只使用临时数据库、合成记录和模拟模型响应。不要为复现问题清空现用数据库；CSV、JSON、Markdown 导出只有记录，不是含目标和模型配置的完整备份。

## 协作

- 从 `main` 创建短期分支，提交 PR，不直接推送功能改动到 `main`。
- 合并策略为 Squash merge，合并后删除分支。
- PR 必须通过 CI；邀请到团队 reviewer 后启用至少一人审批。
- 详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 后续计划：原生健康数据试用（暂缓）

当前课程演示继续使用 Web App 与 Apple Health XML/ZIP 导入；暂不启动原生应用开发。未来若进入设备试用阶段，优先评估用 Capacitor 包装现有 React/Vite 前端，并通过原生桥接分别接入 iOS HealthKit 与 Android Health Connect。只申请用户明确选择的数据类型权限，并在设备本地验证读取、授权撤回和无数据情形；仅用于本地试用，不上架 App Store 或 Google Play。

目前只有 iPhone 与 Windows 电脑：iPhone 上的 HealthKit 原生构建和调试需要可用的 macOS/Xcode 环境及 Apple HealthKit 开发者能力；Windows 可用于后续 Android 开发调试，但还需要 Android 设备。满足设备与开发环境条件后再评估具体插件和权限范围。
