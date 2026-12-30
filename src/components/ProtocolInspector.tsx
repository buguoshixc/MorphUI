import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  History,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import type { MorphAppSpec } from '@shared/a2ui';
import { validateAndNormalizeAppSpec } from '@shared/a2ui';
import type { AgUiEvent } from '@shared/agui';
import type { ModelContextTool, WebMcpInvocationRecord, WebMcpRegistry } from '@/webmcp/modelContext';

export interface HistorySnapshot {
  id: string;
  version: number;
  label: string;
  timestamp: string;
  spec: MorphAppSpec;
}

interface ProtocolInspectorProps {
  open: boolean;
  onClose: () => void;
  spec: MorphAppSpec | null;
  events: AgUiEvent[];
  registry: WebMcpRegistry;
  snapshots: HistorySnapshot[];
  currentSnapshotIndex: number;
  onRestoreSnapshot: (index: number) => void;
  onExportSpec: () => void;
  onApplySpec?: (nextSpec: MorphAppSpec, label: string) => void;
}

type TabKey = 'webmcp' | 'agui' | 'a2ui' | 'history';

const EVENT_COLORS: Record<string, string> = {
  RUN_STARTED: 'bg-blue-500/15 text-blue-600 dark:text-blue-300',
  STEP_STARTED: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  STEP_FINISHED: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  TEXT_MESSAGE_DELTA: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  STATE_SNAPSHOT: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  UI_SURFACE_PATCH: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  TOOL_CONTRACT_READY: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  RUN_FINISHED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  RUN_ERROR: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

function defaultArgsForTool(tool: ModelContextTool, spec: MorphAppSpec | null): string {
  if (tool.name === 'morphui_get_app_state') return '{}';
  if (tool.name === 'morphui_set_variable') {
    const v = spec?.variables[0];
    return JSON.stringify(
      {
        variableId: v?.id ?? 'var_1',
        value: typeof v?.value === 'number' ? Math.min(v.max ?? v.value + 10, v.value + (v.step ?? 5)) : v?.value ?? 50,
      },
      null,
      2,
    );
  }
  if (tool.name === 'morphui_add_record') {
    const coll = spec?.collections.find((c) => !c.dynamic);
    const firstText = coll?.fields.find((f) => f.type === 'text');
    return JSON.stringify(
      {
        collectionId: coll?.id ?? 'items',
        record: firstText ? { [firstText.id]: 'WebMCP 智能体自动插入条目' } : { name: '新条目' },
      },
      null,
      2,
    );
  }
  if (tool.name === 'morphui_filter_app') {
    const coll = spec?.collections[0];
    const statusField = coll?.fields.find((f) => f.type === 'status' || f.type === 'tag');
    return JSON.stringify(
      {
        action: 'query',
        collectionId: coll?.id ?? 'items',
        field: statusField?.id ?? coll?.fields[0]?.id ?? 'status',
        operator: '==',
        value: statusField?.options?.[0] ?? '已完成',
      },
      null,
      2,
    );
  }
  if (tool.name === 'morphui_evaluate_formula') {
    const coll = spec?.collections[0];
    const numField = coll?.fields.find((f) => f.type === 'number' || f.type === 'currency' || f.type === 'percent');
    const expr = coll && numField ? `ROUND(AVG(${coll.id}, ${numField.id}), 2)` : '1 + 1';
    return JSON.stringify({ formula: expr }, null, 2);
  }
  if (tool.name === 'morphui_undo_redo') {
    return JSON.stringify({ direction: 'undo' }, null, 2);
  }
  if (tool.name === 'morphui_morph_app') {
    return JSON.stringify({ instruction: '加一个柱状图' }, null, 2);
  }
  if (tool.name === 'morphui_update_record') {
    const coll = spec?.collections.find((c) => !c.dynamic);
    const firstRec = coll?.records[0];
    const firstText = coll?.fields.find((f) => f.type === 'text');
    return JSON.stringify(
      {
        collectionId: coll?.id ?? 'items',
        recordId: firstRec?.id ?? 'row_1',
        patch: firstText ? { [firstText.id]: `${firstRec?.[firstText.id] ?? '条目'} (Agent 已更新)` } : {},
      },
      null,
      2,
    );
  }
  if (tool.name === 'morphui_delete_record') {
    const coll = spec?.collections.find((c) => !c.dynamic);
    const lastRec = coll?.records[coll.records.length - 1];
    return JSON.stringify(
      {
        collectionId: coll?.id ?? 'items',
        recordId: lastRec?.id ?? 'row_1',
      },
      null,
      2,
    );
  }
  if (tool.name === 'morphui_bulk_mutate') {
    const coll = spec?.collections.find((c) => !c.dynamic);
    const firstText = coll?.fields.find((f) => f.type === 'text');
    return JSON.stringify(
      {
        collectionId: coll?.id ?? 'items',
        operations: [
          {
            op: 'add',
            record: firstText ? { [firstText.id]: 'WebMCP 批量写入示例 A' } : { name: '批量项 A' },
          },
          {
            op: 'add',
            record: firstText ? { [firstText.id]: 'WebMCP 批量写入示例 B' } : { name: '批量项 B' },
          },
        ],
      },
      null,
      2,
    );
  }
  if (tool.name === 'morphui_add_block') {
    const coll = spec?.collections[0];
    const catField = coll?.fields.find((f) => f.type === 'status' || f.type === 'tag') ?? coll?.fields[0];
    const numField = coll?.fields.find((f) => f.type === 'number' || f.type === 'currency' || f.type === 'percent');
    return JSON.stringify(
      {
        position: 'bottom',
        block: {
          type: 'pivot-summary',
          title: 'WebMCP 动态装配：分组透视汇总',
          collectionId: coll?.id ?? 'items',
          groupField: catField?.id ?? 'status',
          ...(numField ? { valueField: numField.id, aggregate: 'sum' } : {}),
        },
      },
      null,
      2,
    );
  }
  return '{}';
}

export const ProtocolInspector: React.FC<ProtocolInspectorProps> = ({
  open,
  onClose,
  spec,
  events,
  registry,
  snapshots,
  currentSnapshotIndex,
  onRestoreSnapshot,
  onExportSpec,
  onApplySpec,
}) => {
  const [tab, setTab] = useState<TabKey>('webmcp');
  const [tools, setTools] = useState<ModelContextTool[]>(() => registry.listTools());
  const [invocations, setInvocations] = useState<WebMcpInvocationRecord[]>(() => registry.getHistory());
  const [selectedToolName, setSelectedToolName] = useState<string>('');
  const [argsJson, setArgsJson] = useState<string>('{}');
  const [lastResult, setLastResult] = useState<WebMcpInvocationRecord | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [demoRunning, setDemoRunning] = useState(false);
  const [playbookSteps, setPlaybookSteps] = useState<
    Array<{ step: string; toolName: string; ok: boolean; durationMs: number; summary: string }>
  >([]);

  // Live A2UI JSON Editor state
  const [editingA2ui, setEditingA2ui] = useState(false);
  const [a2uiDraft, setA2uiDraft] = useState('');
  const [a2uiError, setA2uiError] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      const nextTools = registry.listTools();
      setTools(nextTools);
      setInvocations([...registry.getHistory()]);
      setSelectedToolName((prev) => {
        if (prev && nextTools.some((t) => t.name === prev)) return prev;
        return nextTools[0]?.name ?? '';
      });
    };
    sync();
    return registry.subscribe(sync);
  }, [registry]);

  const selectedTool = tools.find((t) => t.name === selectedToolName) ?? tools[0];

  useEffect(() => {
    if (selectedTool) {
      setArgsJson(defaultArgsForTool(selectedTool, spec));
      setParseError(null);
    }
  }, [selectedTool?.name, spec?.id]);

  useEffect(() => {
    if (!editingA2ui && spec) {
      setA2uiDraft(JSON.stringify(spec, null, 2));
      setA2uiError(null);
    }
  }, [spec, editingA2ui]);

  if (!open) return null;

  const handleRunTool = async () => {
    if (!selectedTool) return;
    setParseError(null);
    let parsed: Record<string, any> = {};
    try {
      parsed = argsJson.trim() ? JSON.parse(argsJson) : {};
    } catch {
      setParseError('参数必须是有效的 JSON 对象');
      return;
    }
    const rec = await registry.invokeTool(selectedTool.name, parsed);
    setLastResult(rec);
  };

  const handleRunAgentDemo = async () => {
    if (!spec || demoRunning) return;
    setDemoRunning(true);
    const trace: Array<{ step: string; toolName: string; ok: boolean; durationMs: number; summary: string }> = [];
    try {
      const r1 = await registry.invokeTool('morphui_get_app_state', {});
      setLastResult(r1);
      trace.push({
        step: '1. 状态审计',
        toolName: r1.toolName,
        ok: r1.ok,
        durationMs: r1.durationMs,
        summary: r1.ok ? `读取 ${(r1.result as any)?.collections?.length ?? 0} 个集合与 ${(r1.result as any)?.kpis?.length ?? 0} 项 KPI` : r1.error ?? '失败',
      });

      const coll = spec.collections[0];
      const numField = coll?.fields.find((f) => f.type === 'number' || f.type === 'currency' || f.type === 'percent');
      if (coll && numField) {
        const formula = `ROUND(PERCENTILE(${coll.id}, ${numField.id}, 75), 2)`;
        const r2 = await registry.invokeTool('morphui_evaluate_formula', { formula });
        setLastResult(r2);
        trace.push({
          step: '2. P75 统计分析',
          toolName: r2.toolName,
          ok: r2.ok,
          durationMs: r2.durationMs,
          summary: r2.ok ? `${numField.label} P75 = ${String((r2.result as any)?.value)}` : r2.error ?? '失败',
        });
      }

      const catField = coll?.fields.find((f) => f.type === 'status' || f.type === 'tag');
      if (coll && catField?.options?.[0]) {
        const r3 = await registry.invokeTool('morphui_filter_app', {
          action: 'query',
          collectionId: coll.id,
          field: catField.id,
          operator: '==',
          value: catField.options[0],
        });
        setLastResult(r3);
        trace.push({
          step: '3. 条件检索',
          toolName: r3.toolName,
          ok: r3.ok,
          durationMs: r3.durationMs,
          summary: r3.ok ? `命中 ${(r3.result as any)?.count ?? 0} 条「${catField.options[0]}」记录` : r3.error ?? '失败',
        });
      }

      const firstNumVar = spec.variables.find((v) => v.type === 'number');
      if (firstNumVar) {
        const curVal = Number(firstNumVar.value);
        const step = firstNumVar.step ?? 5;
        const max = firstNumVar.max ?? curVal + step * 2;
        const min = firstNumVar.min ?? 0;
        const nextVal = curVal + step <= max ? curVal + step : Math.max(min, curVal - step);
        const r4 = await registry.invokeTool('morphui_set_variable', {
          variableId: firstNumVar.id,
          value: nextVal,
        });
        setLastResult(r4);
        trace.push({
          step: '4. 响应式调参',
          toolName: r4.toolName,
          ok: r4.ok,
          durationMs: r4.durationMs,
          summary: r4.ok ? `${firstNumVar.label}: ${curVal} → ${nextVal}` : r4.error ?? '失败',
        });
      }
      setPlaybookSteps(trace);
    } finally {
      setDemoRunning(false);
    }
  };

  const handleCopySchema = async () => {
    if (!spec) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(spec, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleApplyA2uiDraft = () => {
    if (!onApplySpec || !spec) return;
    setA2uiError(null);
    try {
      const parsed = JSON.parse(a2uiDraft);
      const normalized = validateAndNormalizeAppSpec(parsed);
      normalized.id = spec.id;
      normalized.version = spec.version + 1;
      onApplySpec(normalized, '直接编辑 A2UI JSON 规格');
      setEditingA2ui(false);
    } catch (err) {
      setA2uiError(err instanceof Error ? err.message : 'JSON 解析失败');
    }
  };

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode; count?: number }> = [
    { key: 'webmcp', label: 'WebMCP', icon: <Wrench className="h-3.5 w-3.5 shrink-0" />, count: tools.length },
    { key: 'agui', label: 'AG-UI', icon: <Activity className="h-3.5 w-3.5 shrink-0" />, count: events.length },
    { key: 'a2ui', label: 'A2UI', icon: <Code2 className="h-3.5 w-3.5 shrink-0" /> },
    { key: 'history', label: '时光机', icon: <History className="h-3.5 w-3.5 shrink-0" />, count: snapshots.length },
  ];

  return (
    <aside className="flex h-full w-full flex-col border-l border-line bg-panel sm:w-[430px] shrink-0">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-accent" />
          <span className="text-xs font-bold tracking-wide text-ink">协议检查器</span>
          <span className="rounded bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent">
            A2UI · AG-UI · WebMCP
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-muted hover:bg-panel-2 hover:text-ink"
          aria-label="关闭协议检查器"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 border-b border-line bg-panel-2/40 px-2 pt-1.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`flex items-center justify-center gap-1 border-b-2 px-1 py-2 text-[11px] font-medium transition-colors ${
              tab === t.key
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {t.icon}
            <span className="truncate">{t.label}</span>
            {t.count !== undefined && (
              <span className="rounded-full bg-panel-2 px-1.5 font-mono text-[10px]">{t.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 text-xs">
        {tab === 'webmcp' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-line bg-panel-2/50 px-3 py-2">
              <div>
                <div className="font-mono text-[11px] font-semibold text-ink">document.modelContext</div>
                <div className="text-[11px] text-muted">W3C WebMCP 浏览器原生工具接口</div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  registry.mode === 'native'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                }`}
              >
                {registry.mode === 'native' ? 'Native API' : 'Spec Polyfill'}
              </span>
            </div>

            {!tools.length ? (
              <div className="rounded-lg border border-dashed border-line py-8 text-center text-muted">
                生成一个微应用后，此处将自动注册其 WebMCP 结构化工具
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={demoRunning}
                  onClick={handleRunAgentDemo}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-ink disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  一键运行 4 步 WebMCP 智能体诊断闭环（审计 → 统计 → 检索 → 调参）
                </button>

                {playbookSteps.length > 0 && (
                  <div className="space-y-1.5 rounded-xl border border-accent/30 bg-accent/5 p-3">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-accent">
                      <span>智能体多步执行报告</span>
                      <span className="font-mono">
                        共 {Math.round(playbookSteps.reduce((a, s) => a + s.durationMs, 0) * 100) / 100} ms
                      </span>
                    </div>
                    <div className="space-y-1">
                      {playbookSteps.map((s, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2 text-[10.5px]">
                          <div className="min-w-0 truncate text-ink">
                            <span className="font-semibold">{s.step}</span> · <span className="text-muted">{s.summary}</span>
                          </div>
                          <span className={`shrink-0 font-mono ${s.ok ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {s.durationMs}ms
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                    已挂载工具 ({tools.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {tools.map((tool) => (
                      <button
                        key={tool.name}
                        type="button"
                        onClick={() => setSelectedToolName(tool.name)}
                        className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                          selectedTool?.name === tool.name
                            ? 'border-accent bg-accent/10 font-semibold text-accent'
                            : 'border-line bg-panel-2/40 text-muted hover:text-ink'
                        }`}
                      >
                        {tool.name}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedTool && (
                  <div className="space-y-3 rounded-xl border border-line bg-panel-2/30 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-semibold text-ink">{selectedTool.name}</div>
                        <p className="mt-0.5 text-[11px] text-muted">{selectedTool.description}</p>
                      </div>
                      <span className="shrink-0 rounded bg-panel px-1.5 py-0.5 font-mono text-[10px] text-muted border border-line">
                        {selectedTool.annotations?.readOnlyHint ? 'readOnly' : 'mutating'}
                      </span>
                    </div>

                    <details className="rounded-lg border border-line bg-panel px-2.5 py-1.5">
                      <summary className="cursor-pointer text-[11px] font-medium text-muted hover:text-ink">
                        查看工具输入 JSON Schema
                      </summary>
                      <pre className="mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-muted">
                        {JSON.stringify(selectedTool.inputSchema, null, 2)}
                      </pre>
                    </details>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] text-muted">
                        <span>JSON 调用参数</span>
                        <button
                          type="button"
                          onClick={() => setArgsJson(defaultArgsForTool(selectedTool, spec))}
                          className="text-accent hover:underline"
                        >
                          填入示例参数
                        </button>
                      </div>
                      <textarea
                        rows={5}
                        value={argsJson}
                        onChange={(e) => setArgsJson(e.target.value)}
                        className="w-full rounded-lg border border-line bg-panel p-2 font-mono text-[11px] text-ink focus:border-accent focus:outline-none"
                      />
                      {parseError && <div className="mt-1 text-[11px] text-rose-600">{parseError}</div>}
                    </div>

                    <button
                      type="button"
                      onClick={handleRunTool}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-accent-ink hover:opacity-90"
                    >
                      <Play className="h-3.5 w-3.5" /> 立即通过 WebMCP 调用 (&lt;1ms)
                    </button>

                    {lastResult && (
                      <div className="space-y-1.5 rounded-lg border border-line bg-panel p-2.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className={lastResult.ok ? 'font-semibold text-emerald-600' : 'font-semibold text-rose-600'}>
                            {lastResult.ok ? '执行成功' : '执行失败'} · {lastResult.toolName}
                          </span>
                          <span className="font-mono text-muted">{lastResult.durationMs} ms</span>
                        </div>
                        <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-muted">
                          {JSON.stringify(lastResult.ok ? lastResult.result : { error: lastResult.error }, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {invocations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted">
                      <span>最近调用轨迹 ({invocations.length})</span>
                      <button
                        type="button"
                        onClick={() => {
                          registry.clearHistory();
                          setPlaybookSteps([]);
                        }}
                        className="text-[10px] font-medium normal-case text-faint hover:text-ink"
                      >
                        清空
                      </button>
                    </div>
                    <div className="space-y-1">
                      {invocations.slice(0, 8).map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between rounded-md border border-line/70 bg-panel-2/30 px-2.5 py-1.5 font-mono text-[10px]"
                        >
                          <span className="truncate text-ink">{inv.toolName}</span>
                          <span className={inv.ok ? 'text-emerald-600' : 'text-rose-600'}>{inv.durationMs} ms</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'agui' && (
          <div className="space-y-2.5">
            {!events.length ? (
              <div className="rounded-lg border border-dashed border-line py-8 text-center text-muted">
                尚未收到 AG-UI SSE 流式事件
              </div>
            ) : (
              events
                .slice()
                .reverse()
                .map((ev, idx) => (
                  <details
                    key={`${ev.runId}-${ev.type}-${idx}`}
                    open={idx < 3}
                    className="rounded-lg border border-line bg-panel-2/30 p-2.5"
                  >
                    <summary className="flex cursor-pointer items-center justify-between gap-2 list-none">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            EVENT_COLORS[ev.type] ?? 'bg-panel-2 text-muted'
                          }`}
                        >
                          {ev.type}
                        </span>
                        {ev.type === 'UI_SURFACE_PATCH' && (
                          <span className="truncate text-[10px] text-muted">{ev.patches.length} 项结构增量</span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-faint">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </summary>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-panel p-2 font-mono text-[10px] text-muted">
                      {JSON.stringify(
                        ev.type === 'STATE_SNAPSHOT'
                          ? { title: ev.spec.title, version: ev.spec.version, blocks: ev.spec.surface.length }
                          : ev,
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                ))
            )}
          </div>
        )}

        {tab === 'a2ui' && (
          <div className="space-y-3">
            {!spec ? (
              <div className="rounded-lg border border-dashed border-line py-8 text-center text-muted">
                当前无激活的 A2UI 文档
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-muted">
                    v{spec.version} · {spec.surface.length} 区块 · {spec.collections.length} 集合
                  </span>
                  <div className="flex items-center gap-1.5">
                    {onApplySpec && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingA2ui((e) => !e);
                          setA2uiDraft(JSON.stringify(spec, null, 2));
                          setA2uiError(null);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                          editingA2ui
                            ? 'border-accent bg-accent/10 text-accent'
                            : 'border-line bg-panel text-muted hover:text-ink'
                        }`}
                      >
                        <Pencil className="h-3 w-3" /> {editingA2ui ? '取消编辑' : '实时编辑'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopySchema}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-[11px] font-medium text-muted hover:text-ink"
                    >
                      {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      {copied ? '已复制' : '复制'}
                    </button>
                    <button
                      type="button"
                      onClick={onExportSpec}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-[11px] font-medium text-muted hover:text-ink"
                    >
                      <Download className="h-3 w-3" /> 导出
                    </button>
                  </div>
                </div>

                {editingA2ui ? (
                  <div className="space-y-2">
                    <textarea
                      rows={24}
                      value={a2uiDraft}
                      onChange={(e) => setA2uiDraft(e.target.value)}
                      spellCheck={false}
                      className="w-full rounded-lg border border-accent/50 bg-panel p-2.5 font-mono text-[10px] leading-relaxed text-ink focus:border-accent focus:outline-none"
                    />
                    {a2uiError && (
                      <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-600 dark:text-rose-300">
                        {a2uiError}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleApplyA2uiDraft}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-accent-ink hover:opacity-90"
                    >
                      校验并应用到画布（自动生成时光机快照）
                    </button>
                  </div>
                ) : (
                  <pre className="max-h-[70vh] overflow-auto rounded-lg border border-line bg-panel-2/40 p-3 font-mono text-[10px] leading-relaxed text-ink">
                    {JSON.stringify(spec, null, 2)}
                  </pre>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-2">
            {!snapshots.length ? (
              <div className="rounded-lg border border-dashed border-line py-8 text-center text-muted">
                每次合成与原位重塑都将记录不可变版本快照
              </div>
            ) : (
              snapshots
                .map((snap, idx) => ({ snap, idx }))
                .reverse()
                .map(({ snap, idx }) => {
                  const isActive = idx === currentSnapshotIndex;
                  return (
                    <div
                      key={snap.id}
                      className={`rounded-lg border p-3 transition-colors ${
                        isActive ? 'border-accent bg-accent/5' : 'border-line bg-panel-2/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-ink">v{snap.version}</span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-faint">
                          <Clock className="h-3 w-3" />
                          {new Date(snap.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-ink">{snap.label}</div>
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => onRestoreSnapshot(idx)}
                          className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" /> 回滚到此版本
                        </button>
                      )}
                    </div>
                  );
                })
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
