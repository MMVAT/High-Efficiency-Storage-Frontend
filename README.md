# HistoCodec Studio 前端

在本机运行 React 和 Vite，模型推理、账户、任务和 WSI 文件保存在 GPU 服务器上。本机需要 Git 和 Node.js 22.12 或更高的 22.x 版本。

## 连接服务器

当前 V20 后端监听服务器的 8766 端口。如果用 VS Code Remote SSH 连接，在「端口」面板转发远程端口 8766，并记下分配的本地端口。也可以在本机终端执行以下命令，用平时连接 GPU 服务器的 SSH 别名替换 `gpu-server`。操作网页时保持此终端打开。

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:8766:127.0.0.1:8766 gpu-server
```

在本机浏览器打开 `http://127.0.0.1:8766/health`，应能看到 `"ok": true` 和 `"architecture_version": 20`。服务首次推理时加载权重，启动后 `model_loaded` 可以为 `false`。

## 启动本地前端

另开一个本机终端。已有仓库的用户可以在本机检出或更新 `main` 后从 `npm ci` 开始。

```sh
git clone --branch main https://github.com/MMVAT/High-Efficiency-Storage-Frontend.git
cd High-Efficiency-Storage-Frontend
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

打开 `http://127.0.0.1:5173`，用工作台账户登录。Vite 将同源的 `/api`、`/health` 和 `/result` 请求代理到转发端口，支持登录、文件上传、任务进度和结果下载。可用 `http://127.0.0.1:5173/health` 核对代理连接。

如果转发工具分配了其他本地端口，例如 18766，在前端仓库根目录创建 `.env.local`，保存后重启 Vite。

```dotenv
HES_BACKEND_URL=http://127.0.0.1:18766
```

## 运行推理和修改页面

- **Patch 实验**从本机选择一张 1024 × 1024 的 RGB PNG 或 JPEG，并点击提交。
- **WSI 任务**填写工作台账户有权访问的服务器 CSV 清单绝对路径。后端按清单读取服务器上的切片或图块。
- 在本机编辑 `src/` 后，Vite 会更新浏览器页面。运行 `npm run build` 可检查 TypeScript 并生成 `dist/`。
