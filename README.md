## 项目概览：SkyGuard AI · 低空经济智能调度与风险规划

**本项目由阿里云 ESA 提供加速、计算和保护。**

SkyGuard AI 是一个基于 **Vite + React + TypeScript** 的前端应用，用于「阿里云 ESA Pages 边缘开发大赛」的参赛作品。
项目聚焦「低空经济 + 无人机外卖」场景：通过多张无人机航拍图和结构化业务要素（无人机、商家、客户、订单、时窗与禁飞区约束），在 **ESA 边缘函数上调用 AI / 规划算法**，生成可视化的风险评估与调度方案。

---

## 核心能力

- **步骤 1 · 上传与建模（UploadPage）**

  - 支持上传 3–12 张无人机航拍图片，前端生成 `hash` 摘要与元信息（名称、大小、SHA-256）。
  - 配置「区域名称」「业务场景（外卖/巡检/应急）」等高层语义，写入 `localStorage`，供后续页面使用。
  - 正式部署到 ESA 后，可将原始图片存入边缘存储（KV / 对象存储 / 私有桶），使用 `hash` 作为缓存 key，避免重复 AI 调用。
- **步骤 2 · 调度规划（PlannerPage）**

  - 交互式建模无人机、商家、客户、订单：
    - 无人机：载重、速度、续航、可用时间窗、起降点位置；
    - 订单：商家 → 客户、重量、承诺送达时间；
    - 约束：最大同时起飞无人机数、禁飞/限飞/限高备注（自然语言输入）。
  - 点击「生成 AI 规划报告」：
    - 调用前端 `createPlan` → `/api/plan`，由 ESA 边缘函数或本地 demo 规划器生成 `PlanResponse`；
    - 结果写入 `localStorage.sg_lastPlan`，随后自动跳转到报告中心。
- **步骤 3 · 报告中心（ReportPage）**

  - 展示 `PlanReport`：
    - 总体摘要、前提假设；
    - 风险列表（标签、置信度、影响等级、缓解建议）；
    - 运力评估（建议机队规模、估算吞吐量、峰值瓶颈说明）；
    - 下一步行动建议。
  - 可视化无人机任务时间线：
    - 每架无人机的一组任务（起飞时间、送餐段、返航段），以文字时间线形式展示；
    - 为未来接入真实地图与 WebSocket 实时轨迹预留位置。
  - 显示 **缓存命中状态（HIT / MISS）与规划耗时**，体现 ESA 边缘缓存对 AI 规划的加速效果。

---

## 技术架构与 ESA 集成

- **前端技术栈**

  - 框架：React + TypeScript
  - 构建：Vite
  - 路由：React Router
    - `/`：上传与建模（UploadPage）
    - `/planner`：调度规划（PlannerPage）
    - `/report`：报告中心（ReportPage）
  - 数据持久化：浏览器 `localStorage`（区域配置、多图摘要、调度结果等）
- **边缘函数（参考 `edge/index.ts`）**

  - `POST /api/plan`
    - 接收 `PlanInput`，根据关键字段计算 `digest`，在内存 `CACHE` 中做缓存命中；
    - 命中时直接返回缓存结果并标记 `cache: "HIT"`；
    - 未命中时：
      - 可调用通义千问 / DashScope（兼容 OpenAI 接口）生成结构化 JSON 报告；
      - 或使用内置 `buildDemoReport` 生成启发式规划结果；
    - 结果写入 `CACHE` 和 `STORE`，部署到 ESA 后可替换为边缘 KV / 对象存储。
  - `GET /api/report/:id`
    - 根据 `reportId` 从 `STORE` 读取历史报告并返回。
  - DashScope 集成（可选）
    - 通过环境变量 `DASHSCOPE_API_KEY` 读取密钥；
    - 使用 `https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions` 进行 JSON 结构化生成。
- **本地开发 fallback（`src/lib/api.ts`）**

  - `createPlan` / `getReport` 默认调用同域 `/api/*`；
  - 在 `import.meta.env.DEV` 下，如果返回 `API 404`：
    - 自动切换到前端内置 demo 规划器（`buildDemoReport`），在浏览器本地生成 `PlanResponse`；
    - 将结果写入 `localStorage.sg_lastPlan`，保证本地也能完整跑通「上传 → 调度 → 报告」流程。

---

## 本地开发与运行

### 环境要求

- Node.js ≥ 18（推荐 LTS）
- npm / pnpm / yarn（示例使用 npm）

### 启动步骤

```bash
npm install
npm run dev
```

浏览器访问 `http://localhost:5173`（以实际 Vite 端口为准）：

1. 在「上传与建模」页面上传多张航拍图，点击「生成图片摘要（hash）」；
2. 点击「下一步：进入调度规划」，在调度页增删无人机 / 商家 / 客户 / 订单；
3. 点击「生成 AI 规划报告」，本地会自动使用 demo 规划器生成结果并跳转到报告中心；
4. 在「报告中心」查看 AI 规划报告与无人机任务时间线。

> 说明：本地环境下出现 `API 404` 属于预期情况（未启用真实 ESA 边缘函数），前端已自动降级处理。

---

## 部署到阿里云 ESA Pages（示意流程）

1. 将本项目推送到 **GitHub 公共仓库**。
2. 登录阿里云控制台 → **边缘安全加速 ESA** →「边缘计算 · 函数和 Pages」，选择 **Pages 模板创建**。
3. 绑定 GitHub 账号并选择本仓库，设置构建参数：
   - 构建命令：`npm install && npm run build`
   - 构建产物目录：`dist`
4. 在 ESA 中创建并绑定边缘函数：
   - 入口文件参考 `edge/index.ts`，导出 `default { fetch }`；
   - 配置 HTTP 触发路径 `/api/*`；
   - 在函数环境变量中设置 `DASHSCOPE_API_KEY`（如果需要调用通义千问）。
5. 在 ESA 控制台为 `/api/plan`、`/api/report/:id` 配置边缘缓存策略，并在需要时绑定自定义域名。
6. 部署完成后，记录 ESA Pages 公网访问 URL，并在大赛提交的 TXT 文件中填写：
   - 作品访问 URL；
   - GitHub 仓库地址；
   - 简要的作品说明（可引用本 README 的部分内容）。

---

## 评审维度对应说明

- **创意卓越**

  - 聚焦「无人机外卖 A 区」这一典型低空经济场景，结合多图航拍输入、动态订单与禁飞区约束，形成「三步式」可视化调度工作流。
- **应用价值**

  - 数据结构与前端交互均贴近真实业务：无人机参数、时窗、禁飞/限飞规则等，可直接扩展为真实商圈或园区的无人机调度规划工具。
- **技术探索**

  - 设计中系统性集成 **ESA Pages + 边缘函数 + 边缘存储 + 边缘缓存 + 通义千问 AI**；
  - 通过 digest 缓存、LLM 结构化调用、前后端协同 demo 规划器等方式，展示在边缘侧做智能调度的可行路径。

> 再次强调：**本项目由阿里云 ESA 提供加速、计算和保护**。当前仓库实现以 Demo 为主，实际生产环境可在此基础上扩展更精细的地图数据、禁飞多边形、实时遥测信号接入以及更复杂的调度算法。
