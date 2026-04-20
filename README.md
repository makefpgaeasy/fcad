# FitTailor 本地可用版

这是一个可在本地直接运行的浏览器应用，包含：
- 照片上传与量体参数提取（本地服务）
- 流行款式浏览与定制
- 预期效果生成
- 图纸文件导出（本地生成）
- 真人案例页导出（前端HTML）

## 1. 运行要求
- Windows / macOS / Linux
- Node.js 18+

## 2. 启动步骤
在项目根目录执行：

```bash
npm install
npm start
```

启动后访问：
- http://localhost:5173

## 3. 目录说明
- `server.js`: 本地后端 API
- `data/db.json`: 本地数据持久化
- `uploads/`: 上传照片存储
- `exports/`: 导出的图纸文件
- `webapp/`: 前端页面与交互代码
- `docs/project_docs/`: 项目文档归档

## 4. 核心 API
- `GET /api/styles`
- `POST /api/measurements/extract`（multipart: front/side/back/height/weight）
- `POST /api/customizations`
- `POST /api/preview/:customizationId`
- `POST /api/export/patterns/:customizationId`

## 5. 说明
- 当前量体算法为本地可运行演示版（可替换为真实模型服务）。
- 图纸导出当前生成为演示内容文件，格式命名与流程已对齐生产链路。
