# MorphUI · 瞬构 (v3.0)

**基于 A2UI + AG-UI + W3C WebMCP 协议栈的可塑生成式微应用引擎（Malleable Generative UI Workbench）**

> 输入一句自然语言意图，或直接拖入 / 粘贴原始数据（CSV / 分号 CSV / TSV / JSON / Markdown 表格），秒级生成可交互、可自然语言与可视化双向原位重塑、全图表点击联动交叉筛选、可导出离线 HTML/Markdown/URL 分享、并原生向浏览器智能体暴露 11 个带 Schema 校验工具的瞬态微应用。

## 核心前沿技术栈

1. **A2UI 1.0 声明式 UI 协议与安全公式引擎** (`shared/a2ui.ts`, `shared/formula.ts`, `shared/runtime.ts`, `src/components/A2UiSurface.tsx`, `src/components/VisualBuilders.tsx`)
   - **12 类受控声明式组件目录**：`kpi-row`、`controls`、`progress-list`、`decision-matrix`（支持“越高越优”与“越低越优”反向指标）、`pivot-summary`（分组透视汇总，支持点击行联动筛选）、`timeline`（甘特时间轴，支持日期/数值双模式、今日线与状态一键流转）、`data-table`（分页、汇总行、原位编辑、行复制、`+ 列` 可视化公式列构造器、CSV 导出）、`kanban`（HTML5 拖拽跨列流转 + WIP 上限预警）、`card-grid`、`chart`（柱状 / 堆叠柱状 / 横向 / 折线 / 渐变面积 / 环形 / 二维散点象限图，全图表点击联动全局交叉筛选）、`quick-add`、`callout`。
   - **零 `eval()` 递归下降安全公式引擎**：内置 30+ 函数，全面支持 `SUM / AVG / MIN / MAX / MEDIAN / STDEV / PERCENTILE / SUMPRODUCT / COUNT / COUNT_WHERE / SUM_WHERE / AVG_WHERE / COUNT_IF / SUM_IF / AVG_IF / IF / ROUND / FLOOR / CEIL / SQRT / LOG / EXP / ABS / POW / CLAMP / MIN_VAL / MAX_VAL / COALESCE / CONCAT / LOWER / UPPER / LEN / CONTAINS / DAYS_BETWEEN / TODAY / PMT`，多遍依赖计算列，且与全局视图筛选实时同步重算。
   - **双向可塑操纵**：
     - 底部自然语言原位重塑（支持多指令组合、分组透视、甘特时间轴、散点象限图、面积图、全局筛选、新增公式计算列、批量更新记录、主题配色与排序切换）；
     - 画布可视化操纵：顶部 `+ 添加区块` 构造器、表格 `+ 列` 实时公式编辑器（含语法校验与首行试算预览）、6 色主题强调色一键切换、区块上移/下移/移除、视图即时互转、图表类型/堆叠模式切换与 A2UI 实时 JSON 编辑器。
2. **AG-UI 流式交互协议与结构化 Diff** (`shared/agui.ts`, `server/index.ts`, `src/services/aguiClient.ts`)
   - 标准 SSE 事件流（`RUN_STARTED`、`STEP_STARTED`、`TEXT_MESSAGE_DELTA`、`UI_SURFACE_PATCH`、`STATE_SNAPSHOT`、`TOOL_CONTRACT_READY`、`RUN_FINISHED`），内置真实结构增量 Diff 计算、客户端断连保护、安全响应头、`/api/ag-ui/validate` 规格校验接口与 `/api/export/html` 单文件离线报告导出接口。
3. **W3C WebMCP 浏览器原生 11 工具接口** (`src/webmcp/modelContext.ts`, `src/components/ProtocolInspector.tsx`)
   - 自动检测浏览器原生 `document.modelContext ?? navigator.modelContext`（无原生支持时自动挂载符合规范的 Polyfill），内置 **JSON Schema 运行时参数校验**（`required` / `type` / `enum`），为每个生成的微应用动态注册 11 个实时工具：
     - `morphui_get_app_state` / `morphui_set_variable` / `morphui_add_record` / `morphui_update_record` / `morphui_delete_record` / `morphui_filter_app` / `morphui_evaluate_formula` / `morphui_undo_redo` / `morphui_bulk_mutate` / `morphui_add_block` / `morphui_morph_app`
   - 协议检查器内置 **JSON Schema 查看器**、**一键 4 步 WebMCP 智能体诊断闭环演练**（状态审计 → P75 统计 → 条件检索 → 响应式调参，展示 `<1ms` 端到端报告）与 **A2UI 实时 JSON 编辑器**。
4. **便携协作与双引擎驱动** (`shared/shareCodec.ts`, `shared/compiler.ts`, `shared/llmAdapter.ts`)
   - **全栈便携导出**：一键生成 `#morph=...` URL 压缩分享链接；支持导出 **离线单文件 HTML 报告 (`.html`，支持打印为 PDF & XSS 防护)**、**Markdown 分析报告 (`.md`)**、`.morph.json` 规格文件与 CSV 数据；支持全窗口拖拽导入文件与本地微应用搜索/复制。
   - **内置零配置本地语义引擎（8 大精选场景）**：Offer 决策矩阵、复利与通胀推演、14 天冲刺看板、SaaS 报价 CSV 即时成表、季度 OKR 进度追踪、项目活动预算台账、**产品发布路线图与甘特排期**、**AI 模型性价比二维象限评测**。
   - **BYOK / 本地 Ollama 实时模型接入**：右上角设置一键连接 DeepSeek、OpenAI、Gemini OpenAI 兼容接口或本地 Ollama (`http://127.0.0.1:11434/v1`)，自动校验 HTTP/HTTPS 协议安全性。

## 快捷操作

- `Ctrl / Cmd + K`：打开全局命令面板（一键搜索并执行添加区块、新增公式列、切换主题、导出报告、直达 8 大精选场景与本地历史应用）
- `Ctrl / Cmd + Z` / `Ctrl / Cmd + Shift + Z`：不可变时光机快照撤销与重做（完整保留滑块与编辑状态）
- **图表 / 透视行点击交叉筛选**：点击柱状图、环形图、散点气泡或透视汇总行即刻联动全局筛选与 KPI 重算，再次点击取消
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
