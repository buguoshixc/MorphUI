# MorphUI · 瞬构

**基于 A2UI + AG-UI + W3C WebMCP 协议栈的可塑生成式微应用引擎（Malleable Generative UI Workbench）**

> 输入一句自然语言意图或粘贴原始数据（CSV / TSV / JSON / Markdown 表格），秒级生成可交互、可自然语言原位重塑、并原生向浏览器智能体暴露结构化工具的瞬态微应用。

## 核心前沿技术栈

1. **A2UI 1.0 声明式 UI 协议** (`shared/a2ui.ts`, `shared/formula.ts`, `src/components/A2UiSurface.tsx`)
   - 所有界面由受控组件目录（`kpi-row`, `controls`, `decision-matrix`, `data-table`, `kanban`, `card-grid`, `chart`, `quick-add`, `callout`）声明式描述，绝不注入不安全的原始 HTML 或 `eval()`。
   - 内置纯手写递归下降安全公式求值器，支持 `SUM / AVG / MIN / MAX / COUNT / COUNT_WHERE / IF / ROUND / POW / PMT` 及 `vars.*` / `row.*` 响应式联动。
2. **AG-UI 流式交互协议** (`shared/agui.ts`, `server/index.ts`, `src/services/aguiClient.ts`)
   - 标准 SSE 事件流（`RUN_STARTED`、`STEP_STARTED`、`TEXT_MESSAGE_DELTA`、`UI_SURFACE_PATCH`、`STATE_SNAPSHOT`、`TOOL_CONTRACT_READY`、`RUN_FINISHED`）。
3. **W3C WebMCP 浏览器原生工具接口** (`src/webmcp/modelContext.ts`)
   - 自动检测浏览器原生 `document.modelContext ?? navigator.modelContext`（无原生支持时自动挂载符合规范的 Polyfill），为每个生成的微应用动态注册 6 个带 JSON Schema 的实时工具，支持亚毫秒级（<1ms）智能体直接操作。
4. **双引擎驱动（零配置开箱即用 + 任意外部/本地模型）**
   - **内置零配置本地语义与数据编译器**：无需任何 API Key，支持粘贴 CSV/JSON/Markdown 自动建表、Offer 加权决策矩阵、复利通胀推演模拟器、冲刺看板、实验指标追踪及自然语言原位重塑。
   - **BYOK / 本地 Ollama 实时模型接入**：右上角设置一键连接 DeepSeek、OpenAI、Gemini OpenAI 兼容接口或本地 Ollama (`http://127.0.0.1:11434/v1`)。

## 快速启动

```bash
cd morphui
npm install

# 方式一：单端口生产模式（自动构建并启动在 http://localhost:3141）
npm start

# 方式二：开发模式（热重载前端 http://localhost:5173 + AG-UI 服务端 http://localhost:3141）
npm run dev

# 运行全套自动化测试
npm test
```
