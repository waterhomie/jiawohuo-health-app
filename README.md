# 交我活（Jiawohuo）

一个面向课程演示的本地健康记录 Web App，支持饮食、运动、睡眠和体重记录。后端使用 SQLite 本地保存；模型建议在未配置服务时使用示例逻辑。

> **隐私提醒：** 不要把个人健康记录、Apple Health 导出文件、数据库、真实 `.env` 或模型密钥提交到 GitHub。仓库只放应用代码和合成测试数据。

## 技术栈

- 前端：React、TypeScript、Vite、Tailwind CSS
- 后端：FastAPI、Pydantic、SQLite
- 测试：Python `unittest`；前端 TypeScript/Vite build 与 Oxlint

## 本地运行

需要 Python 3.14、Node.js 24 和 npm。

1. 安装后端依赖：

   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt
   ```

2. 在终端 A 启动 API（工作目录为 `backend`）：

   ```powershell
   python -m uvicorn app.main:app --host 127.0.0.1 --port 8303
   ```

3. 在终端 B 启动前端：

   ```powershell
   cd frontend
   npm ci
   npm run dev
   ```

4. 打开 Vite 输出的本地网址。开发服务器会把 `/api` 请求代理到 `127.0.0.1:8303`。

后端健康检查：`http://127.0.0.1:8303/api/health`。

## 可选模型配置

复制 `backend/.env.example` 为 `backend/.env`，在本机填写 OpenAI 兼容服务配置。不要提交 `.env`，不要把密钥粘贴到 Issue、PR、日志或聊天里。未配置时建议功能会退回示例逻辑；模型连通检查由用户主动触发，可能产生少量服务费用。

## 验证

在 `backend` 目录运行：

```powershell
python -m unittest discover -s tests -v
```

在 `frontend` 目录运行：

```powershell
npm run lint
npm run build
```

测试使用临时数据库和合成数据，不应连接或清理个人数据库，也不应调用真实模型服务。

## 协作

- 从 `main` 创建短期分支，提交 PR，不直接推送功能改动到 `main`。
- 合并策略为 Squash merge，合并后删除分支。
- PR 必须通过 CI；邀请到团队 reviewer 后启用至少一人审批。
- 详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 后续计划：原生健康数据试用（暂缓）

当前课程演示继续使用 Web App 与 Apple Health XML/ZIP 导入；暂不启动原生应用开发。未来若进入设备试用阶段，优先评估用 Capacitor 包装现有 React/Vite 前端，并通过原生桥接分别接入 iOS HealthKit 与 Android Health Connect。只申请用户明确选择的数据类型权限，并在设备本地验证读取、授权撤回和无数据情形；仅用于本地试用，不上架 App Store 或 Google Play。

目前只有 iPhone 与 Windows 电脑：iPhone 上的 HealthKit 原生构建和调试需要可用的 macOS/Xcode 环境及 Apple HealthKit 开发者能力；Windows 可用于后续 Android 开发调试，但还需要 Android 设备。满足设备与开发环境条件后再评估具体插件和权限范围。
