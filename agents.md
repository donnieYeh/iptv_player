# Agent 工作原则

## Docker / 容器

- **禁止 rebuild 镜像**(`docker compose build`、`docker compose up --build`、`docker build` 等一律不允许)。
- 4173 端口由 docker 容器转发。代码目录 `src/` 已挂载进容器(`/app/src`),改代码后用 `docker compose restart` 即可让改动生效,**不要去杀宿主机端口上的进程**。

## 目录结构

- 应用代码(`server.js`、`app.js`、`index.html`、`styles.css`)位于 `src/`。
- `server.js` 用 `PUBLIC_DIR = __dirname` 解析静态文件,因此 `src/` 即静态资源根,移动文件时保持它们在 `src/` 内即可。
