# Pulse IPTV Studio

一个以前端页面为主要交互入口的 IPTV 播放工具，默认接入 [iptv-org/iptv](https://github.com/iptv-org/iptv) 发布的公开 M3U 资源。

## 功能

- 更新并解析 iptv-org M3U 播放源，内置全量源、分类源、常用国家/地区源和常用语言源
- 一键从 iptv-org GitHub 项目的 `PLAYLISTS.md` 更新官方源目录
- 添加、删除和缓存自定义 M3U 源
- 搜索频道、按分组/清晰度筛选、收藏频道
- 原生 video 播放，HLS.js 可用时自动回退播放 `.m3u8`
- Node 后端代理播放列表、HLS 清单和媒体分片，减少第三方直播源 CORS 对播放的影响
- 展示后端代理实时下载速度和活跃视频流数量
- 展示基础编解码支持、播放事件和错误诊断
- 频道详情、流地址复制和新窗口打开

## Docker Compose 运行

首次启动需要构建镜像：

```bash
docker compose up -d --build
```

之后改代码只需重启容器即可生效（`src/` 已挂载进容器，无需重建镜像）：

```bash
docker compose restart
```

访问：

```text
http://localhost:4173
```

停止服务：

```bash
docker compose down
```

## 本地 Node 运行

```bash
node src/server.js
```

然后访问：

```text
http://localhost:4173
```

浏览器需要能访问 `https://iptv-org.github.io/iptv/` 和 `https://cdn.jsdelivr.net/npm/hls.js@1`。
