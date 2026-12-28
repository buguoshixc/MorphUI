# MorphUI · 瞬构 (v2.0)

**基于 A2UI + AG-UI + W3C WebMCP 协议栈的可塑生成式微应用引擎（Malleable Generative UI Workbench）**

> 输入一句自然语言意图，或直接拖入 / 粘贴原始数据（CSV / 分号 CSV / TSV / JSON / Markdown 表格），秒级生成可交互、可自然语言与可视化双向原位重塑、可 URL 一键分享、并原生向浏览器智能体暴露 9 个结构化工具的瞬态微应用。

## 核心前沿技术栈

1. **A2UI 1.0 声明式 UI 协议与安全公式引擎** (`shared/a2ui.ts`, `shared/formula.ts`, `shared/runtime.ts`, `src/components/A2UiSurface.tsx`)
   - 10 类受控声明式组件目录：`kpi-row`、`controls`、`progress-list`、`decision-matrix`（支持“越高越优”与“越低越优”反向指标）、`data-table`（分页、汇总行、原位编辑、CSV 导出）、`kanban`（HTML5 拖拽跨列流转 + WIP 上限预警）、`card-grid`、`chart`（负值零基线轴、堆叠柱图、交互准星、柱/横/折/环一键切换）、`quick-add`、`callout`。
   - 绝不注入不安全的原始 HTML 或 `eval()`；纯手写递归下降安全公式求值器，支持 `SUM / AVG / MIN / MAX / MEDIAN / COUNT / COUNT_WHERE / SUM_WHERE / AVG_WHERE / IF / ROUND / FLOOR / CEIL / SQRT / ABS / POW / CLAMP / MIN_VAL / MAX_VAL / COALESCE / CONCAT / PMT` 及多遍依赖计算列。
   - **双向可塑操纵**：既支持底部重塑栏自然语言改造（含复合多指令组合、全局筛选、新增公式计算列、增删列/区块、主题配色与排序切换），也支持画布区块一键上移/下移/移除、表格/看板/卡片即时切换、图表类型切换与 A2UI 实时 JSON 校验编辑。
2. **AG-UI 流式交互协议与结构化 Diff** (`shared/agui.ts`, `server/index.ts`, `src/services/aguiClient.ts`)
   - 标准 SSE 事件流（`RUN_STARTED`、`STEP_STARTED`、`TEXT_MESSAGE_DELTA`、`UI_SURFACE_PATCH`、`STATE_SNAPSHOT`、`TOOL_CONTRACT_READY`、`RUN_FINISHED`），内置真实结构增量 Diff 计算、客户端断连保护与 `/api/ag-ui/validate` 规格校验接口。
3. **W3C WebMCP 浏览器原生 9 工具接口** (`src/webmcp/modelContext.ts`, `src/components/ProtocolInspector.tsx`)
   - 自动检测浏览器原生 `document.modelContext ?? navigator.modelContext`（无原生支持时自动挂载符合规范的 Polyfill），为每个生成的微应用动态注册 9 个带严格参数校验与 JSON Schema 的实时工具：
     - `morphui_get_app_state` / `morphui_set_variable` / `morphui_add_record` / `morphui_update_record` / `morphui_delete_record` / `morphui_filter_app` / `morphui_evaluate_formula` / `morphui_undo_redo` / `morphui_morph_app`
   - 协议检查器内置 **Schema 查看器**、**一键多步 WebMCP 智能体演练**（展示 `<1ms` 端到端实时调用）与 **A2UI 实时 JSON 编辑器**。
4. **便携协作与双引擎驱动** (`shared/shareCodec.ts`, `shared/compiler.ts`, `shared/llmAdapter.ts`)
   - **URL 压缩分享链接**：一键生成 `#morph=...` 压缩链接，打开即还原完整微应用；支持导出 `.morph.json` 规格文件、CSV 数据与 **Markdown 分析报告 (`.md`)**，以及全窗口拖拽导入文件。
   - **内置零配置本地语义引擎（6 大精选场景）**：Offer 决策矩阵、复利与通胀推演、14 天冲刺看板、SaaS 报价 CSV 即时成表、季度 OKR 进度追踪、项目活动预算台账。
   - **BYOK / 本地 Ollama 实时模型接入**：右上角设置一键连接 DeepSeek、OpenAI、Gemini OpenAI 兼容接口或本地 Ollama (`http://127.0.0.1:11434/v1`)，自动校验 HTTP/HTTPS 协议安全性。

## 快捷操作

- `Ctrl / Cmd + K`：快速聚焦意图输入框或底部原位重塑栏
- `Ctrl / Cmd + Z` / `Ctrl / Cmd + Shift + Z`：不可变时光机快照撤销与重做
- **拖拽文件到任意窗口区域**：`.morph.json` 直接导入恢复，`.csv / .tsv / .json / .md` 即刻瞬构为微应用

## 快速启动

```bash
npm install

# 方式一：单端口生产模式（自动构建并启动在 http://localhost:3141）
npm start

# 方式二：开发模式（热重载前端 http://localhost:5173 + AG-UI 服务端 http://localhost:3141）
npm run dev

# 运行全套自动化测试
npm test
```
