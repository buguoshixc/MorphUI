import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  AreaChart,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns3,
  Copy,
  Crosshair,
  Download,
  Filter,
  GripVertical,
  Info,
  Kanban,
  Layers,
  LayoutGrid,
  LineChart,
  PieChart,
  Plus,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type {
  CalloutNode,
  CardGridNode,
  ChartNode,
  ChartType,
  ControlsNode,
  DataTableNode,
  DecisionMatrixNode,
  FieldDef,
  KanbanNode,
  KpiRowNode,
  MorphAppSpec,
  PivotSummaryNode,
  ProgressListNode,
  QuickAddNode,
  SurfaceNode,
  TimelineNode,
  Tone,
  ViewFilterDef,
} from '@shared/a2ui';
import { defaultFieldValue, isNumericFieldType } from '@shared/a2ui';
import {
  evaluateFormula,
  evaluateTemplate,
  formatCellValue,
  formatValue,
  toNumber,
} from '@shared/formula';
import {
  buildFormulaEnv,
  buildVarsMap,
  compareOperator,
  evaluateChartData,
  evaluateDecisionMatrix,
  evaluatePivotSummary,
  evaluateProgressList,
  evaluateScatterData,
  evaluateTimeline,
  matchCellHighlight,
  matchesViewFilter,
  resolveCollectionRecords,
} from '@shared/runtime';
import { SvgChart } from './SvgChart';

export interface SurfaceActions {
  onUpdateVariable: (varId: string, value: number | boolean | string) => void;
  onAddRecord: (collectionId: string, record: Record<string, any>) => void;
  onUpdateRecord: (collectionId: string, recordId: string, patch: Record<string, any>) => void;
  onDeleteRecord: (collectionId: string, recordId: string) => void;
  onDuplicateRecord?: (collectionId: string, recordId: string) => void;
  onSetFilter?: (filter: ViewFilterDef) => void;
  onClearFilter?: () => void;
  onMoveNode?: (nodeId: string, direction: 'up' | 'down') => void;
  onRemoveNode?: (nodeId: string) => void;
  onChangeChartType?: (nodeId: string, chartType: ChartType) => void;
  onToggleChartStacked?: (nodeId: string) => void;
  onSwitchCollectionView?: (nodeId: string, targetType: 'data-table' | 'kanban' | 'card-grid') => void;
  onOpenColumnBuilder?: (collectionId: string) => void;
}

interface A2UiSurfaceProps {
  spec: MorphAppSpec;
  actions: SurfaceActions;
}

interface BlockControlsMeta {
  nodeId: string;
  index: number;
  total: number;
  actions: SurfaceActions;
}

const TONE_BADGE: Record<Tone, string> = {
  accent: 'bg-accent/10 text-accent border-accent/25',
  success: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  danger: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
  info: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25',
  neutral: 'bg-panel-2 text-muted border-line',
};

const TONE_BAR: Record<Tone, string> = {
  accent: 'bg-accent',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-rose-500',
  info: 'bg-blue-500',
  neutral: 'bg-slate-400',
};

const HIGHLIGHT_CELL: Record<'danger' | 'warning' | 'success' | 'info', string> = {
  danger: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 font-semibold ring-1 ring-inset ring-rose-500/30',
  warning: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 font-semibold ring-1 ring-inset ring-amber-500/30',
  success: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold ring-1 ring-inset ring-emerald-500/30',
  info: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 font-semibold ring-1 ring-inset ring-blue-500/30',
};

const BlockToolbar: React.FC<{ meta?: BlockControlsMeta }> = ({ meta }) => {
  if (!meta) return null;
  const { nodeId, index, total, actions } = meta;
  if (!actions.onMoveNode && !actions.onRemoveNode) return null;
  return (
    <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/block:opacity-100 focus-within:opacity-100">
      {actions.onMoveNode && (
        <>
          <button
            type="button"
            disabled={index === 0}
            onClick={() => actions.onMoveNode!(nodeId, 'up')}
            title="上移区块"
            className="rounded p-1 text-faint hover:bg-panel-2 hover:text-ink disabled:opacity-25"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={index >= total - 1}
            onClick={() => actions.onMoveNode!(nodeId, 'down')}
            title="下移区块"
            className="rounded p-1 text-faint hover:bg-panel-2 hover:text-ink disabled:opacity-25"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </>
      )}
      {actions.onRemoveNode && total > 1 && (
        <button
          type="button"
          onClick={() => actions.onRemoveNode!(nodeId)}
          title="移除此区块（支持撤销）"
          className="rounded p-1 text-faint hover:bg-rose-500/10 hover:text-rose-600"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};

const ViewSwitcher: React.FC<{
  active: 'data-table' | 'kanban' | 'card-grid';
  nodeId: string;
  onSwitch?: SurfaceActions['onSwitchCollectionView'];
}> = ({ active, nodeId, onSwitch }) => {
  if (!onSwitch) return null;
  const items: Array<{ key: 'data-table' | 'kanban' | 'card-grid'; label: string; icon: React.ReactNode }> = [
    { key: 'data-table', label: '表格', icon: <Table2 className="h-3 w-3" /> },
    { key: 'kanban', label: '看板', icon: <Kanban className="h-3 w-3" /> },
    { key: 'card-grid', label: '卡片', icon: <LayoutGrid className="h-3 w-3" /> },
  ];
  return (
    <div className="inline-flex items-center rounded-lg border border-line bg-panel-2/60 p-0.5">
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          onClick={() => it.key !== active && onSwitch(nodeId, it.key)}
          title={`切换为${it.label}视图`}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
            active === it.key ? 'bg-panel text-accent shadow-sm' : 'text-muted hover:text-ink'
          }`}
        >
          {it.icon}
          <span className="hidden sm:inline">{it.label}</span>
        </button>
      ))}
    </div>
  );
};

const CardShell: React.FC<{
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  meta?: BlockControlsMeta;
  children: React.ReactNode;
}> = ({ title, subtitle, right, meta, children }) => (
  <section className="group/block animate-fade-up rounded-xl border border-line bg-panel p-5 shadow-card">
    {(title || right || meta) && (
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {title && <h3 className="text-sm font-semibold tracking-tight text-ink">{title}</h3>}
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {right}
          <BlockToolbar meta={meta} />
        </div>
      </div>
    )}
    {children}
  </section>
);

/* ---- Numeric Inline Cell Input (smooth typing without premature 0 coercion) ---- */
const NumericCellInput: React.FC<{
  value: unknown;
  onCommit: (num: number) => void;
}> = ({ value, onCommit }) => {
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(String(value ?? ''));

  useEffect(() => {
    if (!focused) {
      setText(value === null || value === undefined ? '' : String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (next.trim() !== '' && next !== '-' && next !== '.' && next !== '-.') {
          const parsed = Number(next);
          if (Number.isFinite(parsed)) onCommit(parsed);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(text);
        if (text.trim() === '' || !Number.isFinite(parsed)) {
          setText(String(value ?? 0));
        } else if (parsed !== value) {
          onCommit(parsed);
        }
      }}
      className="w-full min-w-[76px] rounded bg-transparent px-1.5 py-0.5 font-mono text-xs text-ink hover:bg-panel-2 focus:bg-panel focus:outline-none focus:ring-1 focus:ring-accent"
    />
  );
};

/* ---- KPI Row ---- */
const KpiRowView: React.FC<{ spec: MorphAppSpec; node: KpiRowNode; meta?: BlockControlsMeta }> = ({ spec, node, meta }) => {
  const env = useMemo(() => buildFormulaEnv(spec), [spec]);
  const vars = useMemo(() => buildVarsMap(spec), [spec]);

  return (
    <section className="group/block animate-fade-up">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        {node.title ? (
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{node.title}</h3>
        ) : (
          <span />
        )}
        <BlockToolbar meta={meta} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {node.items.map((item, idx) => {
          const val = evaluateFormula(item.formula, env);
          let tone: Tone = item.tone ?? 'neutral';
          if (item.thresholdRule) {
            const target = item.thresholdRule.varRef ? vars[item.thresholdRule.varRef] : item.thresholdRule.value;
            if (target !== undefined && compareOperator(val, item.thresholdRule.operator, target)) {
              tone = item.thresholdRule.tone ?? 'warning';
            }
          }
          const accentBar = TONE_BAR[tone] ?? 'bg-slate-400/60';
          return (
            <div
              key={item.id ?? idx}
              className="relative overflow-hidden rounded-xl border border-line bg-panel p-4 shadow-card"
            >
              <div className={`absolute inset-x-0 top-0 h-0.5 ${accentBar}`} />
              <div className="text-xs font-medium text-muted">{item.label}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-ink">
                {formatValue(val, item.format, item.unit)}
              </div>
              {item.subtitle && <div className="mt-1 text-[11px] text-faint">{item.subtitle}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
};

/* ---- Controls ---- */
const ControlsView: React.FC<{
  spec: MorphAppSpec;
  node: ControlsNode;
  onUpdateVariable: SurfaceActions['onUpdateVariable'];
  meta?: BlockControlsMeta;
}> = ({ spec, node, onUpdateVariable, meta }) => {
  const vars = node.variableIds
    .map((id) => spec.variables.find((v) => v.id === id))
    .filter((v): v is NonNullable<typeof v> => Boolean(v));

  if (!vars.length) return null;
  const colClass =
    node.columns === 1
      ? 'grid-cols-1'
      : node.columns === 3
        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
        : 'grid-cols-1 sm:grid-cols-2';

  return (
    <CardShell title={node.title ?? '动态交互参数'} subtitle={node.subtitle} meta={meta}>
      <div className={`grid gap-4 ${colClass}`}>
        {vars.map((v) => (
          <div key={v.id} className="rounded-lg border border-line/80 bg-panel-2/40 p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-ink">{v.label}</label>
              {v.type === 'number' && (
                <span className="rounded bg-panel px-2 py-0.5 font-mono text-xs font-semibold text-accent border border-line">
                  {v.value}
                  {v.unit ? ` ${v.unit}` : ''}
                </span>
              )}
            </div>
            {v.type === 'number' && (
              <div className="space-y-1">
                <input
                  type="range"
                  className="morph-slider w-full"
                  min={v.min ?? 0}
                  max={v.max ?? 100}
                  step={v.step ?? 1}
                  value={Number(v.value)}
                  onChange={(e) => onUpdateVariable(v.id, Number(e.target.value))}
                />
                <div className="flex justify-between font-mono text-[10px] text-faint">
                  <span>
                    {v.min ?? 0}
                    {v.unit ?? ''}
                  </span>
                  <span>
                    {v.max ?? 100}
                    {v.unit ?? ''}
                  </span>
                </div>
              </div>
            )}
            {v.type === 'boolean' && (
              <button
                type="button"
                onClick={() => onUpdateVariable(v.id, !v.value)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  v.value ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-panel text-muted'
                }`}
              >
                {v.value ? '已开启' : '已关闭'}
              </button>
            )}
            {v.type === 'select' && (
              <div className="flex flex-wrap gap-1.5">
                {(v.options ?? []).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onUpdateVariable(v.id, opt)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      v.value === opt
                        ? 'border-accent bg-accent text-accent-ink'
                        : 'border-line bg-panel text-muted hover:text-ink'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
            {v.type === 'text' && (
              <input
                type="text"
                value={String(v.value ?? '')}
                onChange={(e) => onUpdateVariable(v.id, e.target.value)}
                className="w-full rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
              />
            )}
          </div>
        ))}
      </div>
    </CardShell>
  );
};

/* ---- Progress List ---- */
const ProgressListView: React.FC<{ spec: MorphAppSpec; node: ProgressListNode; meta?: BlockControlsMeta }> = ({
  spec,
  node,
  meta,
}) => {
  const items = useMemo(() => evaluateProgressList(spec, node), [spec, node]);
  if (!items.length) return null;

  return (
    <CardShell title={node.title ?? '目标与进度追踪'} subtitle={node.subtitle} meta={meta}>
      <div className="space-y-3.5">
        {items.map((item) => (
          <div key={item.id} className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-ink">{item.label}</span>
                {item.subtitle && <span className="ml-2 text-[11px] text-faint">{item.subtitle}</span>}
              </div>
              <div className="flex items-center gap-2 font-mono">
                <span className="text-muted">
                  {formatValue(item.current, 'number')} / {formatValue(item.target, 'number')}
                  {item.unit ? ` ${item.unit}` : ''}
                </span>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TONE_BADGE[item.tone]}`}>
                  {item.percent}%
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-panel-2">
              <div
                className={`h-full rounded-full transition-all duration-300 ${TONE_BAR[item.tone]}`}
                style={{ width: `${Math.max(2, Math.min(100, item.percent))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </CardShell>
  );
};

/* ---- Decision Matrix ---- */
const DecisionMatrixView: React.FC<{ spec: MorphAppSpec; node: DecisionMatrixNode; meta?: BlockControlsMeta }> = ({
  spec,
  node,
  meta,
}) => {
  const ranked = useMemo(() => evaluateDecisionMatrix(spec, node), [spec, node]);
  if (!ranked.length) return null;

  return (
    <CardShell
      title={node.title ?? '加权决策排名矩阵'}
      subtitle={node.subtitle ?? '实时按权重归一化计算综合得分，拖动上方权重滑块即时重排'}
      meta={meta}
    >
      <div className="space-y-3">
        {ranked.map((row) => {
          const isWinner = row.rank === 1;
          return (
            <div
              key={row.record.id}
              className={`rounded-xl border p-4 transition-all ${
                isWinner ? 'border-accent/50 bg-accent/5' : 'border-line bg-panel-2/30'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-bold ${
                      isWinner ? 'bg-accent text-accent-ink' : 'bg-panel-2 text-muted border border-line'
                    }`}
                  >
                    {row.rank}
                  </span>
                  <span className="text-sm font-semibold text-ink">{row.label}</span>
                  {isWinner && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                      <Trophy className="h-3 w-3" /> 当前最优推荐
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-1 font-mono">
                  <span className="text-xl font-bold text-ink">{row.weightedScore.toFixed(1)}</span>
                  <span className="text-xs text-muted">/ 100</span>
                </div>
              </div>
              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-panel-2">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, row.weightedScore))}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {row.breakdown.map((b) => (
                  <span
                    key={b.field}
                    className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] text-muted"
                  >
                    <span>
                      {b.label}
                      {b.direction === 'lower' && <span className="ml-0.5 text-[10px] text-accent" title="越低越优">↓</span>}
                    </span>
                    <span className="font-mono font-semibold text-ink">{b.rawValue}</span>
                    <span className="font-mono text-faint">({Math.round(b.normalizedWeight * 100)}%)</span>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </CardShell>
  );
};

/* ---- Data Table ---- */
const DataTableView: React.FC<{
  spec: MorphAppSpec;
  node: DataTableNode;
  actions: SurfaceActions;
  meta?: BlockControlsMeta;
}> = ({ spec, node, actions, meta }) => {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ field: string; dir: 'asc' | 'desc' } | null>(node.defaultSort ?? null);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setSort(node.defaultSort ?? null);
  }, [node.defaultSort?.field, node.defaultSort?.dir]);

  const vars = useMemo(() => buildVarsMap(spec), [spec]);
  const allRows = useMemo(
    () => (coll ? resolveCollectionRecords(spec, coll, vars).filter((r) => matchesViewFilter(r, spec.filter, coll.id)) : []),
    [spec, coll, vars],
  );

  const fields = useMemo(() => {
    if (!coll) return [];
    const vis = node.visibleFields?.length ? node.visibleFields : coll.fields.map((f) => f.id);
    return vis.map((id) => coll.fields.find((f) => f.id === id)).filter((f): f is FieldDef => Boolean(f));
  }, [coll, node.visibleFields]);

  const displayedRows = useMemo(() => {
    let rows = allRows;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((r) => fields.some((f) => String(r[f.id] ?? '').toLowerCase().includes(q)));
    }
    if (sort) {
      rows = [...rows].sort((a, b) => {
        const va = a[sort.field];
        const vb = b[sort.field];
        const cmp =
          typeof va === 'number' && typeof vb === 'number'
            ? va - vb
            : String(va ?? '').localeCompare(String(vb ?? ''), 'zh-CN');
        return sort.dir === 'asc' ? cmp : -cmp;
      });
    }
    return rows;
  }, [allRows, search, sort, fields]);

  const pageSize = Math.max(3, node.pageSize ?? 12);
  const totalPages = Math.max(1, Math.ceil(displayedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [search, spec.id, coll?.id, spec.filter?.field, spec.filter?.value]);

  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return displayedRows.slice(start, start + pageSize);
  }, [displayedRows, safePage, pageSize]);

  const summaryByField = useMemo(() => {
    const map = new Map<string, { label: string; formatted: string }>();
    if (displayedRows.length <= 1) return map;
    for (const f of fields) {
      if (!isNumericFieldType(f.type)) continue;
      const nums = displayedRows.map((r) => toNumber(r[f.id]));
      const sum = nums.reduce((a, b) => a + b, 0);
      if (f.type === 'percent') {
        map.set(f.id, { label: '均值', formatted: formatValue(sum / nums.length, 'percent') });
      } else {
        map.set(f.id, { label: '合计', formatted: formatValue(sum, f.type === 'currency' ? 'currency' : 'number') });
      }
    }
    return map;
  }, [displayedRows, fields]);

  if (!coll) return null;

  const toggleSort = (fieldId: string) => {
    if (!node.sortable) return;
    setSort((prev) =>
      prev && prev.field === fieldId
        ? prev.dir === 'asc'
          ? { field: fieldId, dir: 'desc' }
          : null
        : { field: fieldId, dir: 'desc' },
    );
  };

  const handleExportCsv = () => {
    const header = fields.map((f) => `"${f.label.replace(/"/g, '""')}"`).join(',');
    const body = displayedRows
      .map((r) => fields.map((f) => `"${String(r[f.id] ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${header}\n${body}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${spec.title || coll.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const canEdit = Boolean(node.editable && !coll.dynamic);

  return (
    <CardShell
      title={node.title ?? coll.name}
      subtitle={node.subtitle}
      meta={meta}
      right={
        <div className="flex flex-wrap items-center gap-2">
          {!coll.dynamic && (
            <ViewSwitcher active="data-table" nodeId={node.id} onSwitch={actions.onSwitchCollectionView} />
          )}
          {node.filterable && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-faint" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选记录..."
                className="w-36 rounded-lg border border-line bg-panel-2/60 py-1 pl-8 pr-2.5 text-xs text-ink placeholder:text-faint focus:border-accent focus:outline-none sm:w-44"
              />
            </div>
          )}
          {canEdit && actions.onOpenColumnBuilder && (
            <button
              type="button"
              onClick={() => actions.onOpenColumnBuilder!(coll.id)}
              title="新增普通列或实时公式计算列"
              className="inline-flex items-center gap-1 rounded-lg border border-accent/35 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent hover:text-accent-ink transition-colors"
            >
              <Columns3 className="h-3.5 w-3.5" /> + 列
            </button>
          )}
          {node.exportable && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-muted hover:text-ink"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
          )}
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wide text-muted">
              {fields.map((f) => (
                <th
                  key={f.id}
                  onClick={() => toggleSort(f.id)}
                  className={`whitespace-nowrap px-3 py-2.5 ${node.sortable ? 'cursor-pointer select-none hover:text-ink' : ''}`}
                >
                  <span className="inline-flex items-center gap-1">
                    {f.label}
                    {f.computedFormula && (
                      <span title={`公式：${f.computedFormula}`}>
                        <Sparkles className="h-3 w-3 text-accent" />
                      </span>
                    )}
                    {sort?.field === f.id &&
                      (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </span>
                </th>
              ))}
              {canEdit && <th className="w-10 px-2 py-2.5 text-right">操作</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {pageRows.map((row) => (
              <tr key={row.id} className="group hover:bg-panel-2/40">
                {fields.map((f) => {
                  const val = row[f.id];
                  const hl = matchCellHighlight(spec, coll.id, f.id, val, vars);
                  const editableCell = canEdit && !f.computedFormula && f.editable !== false;

                  return (
                    <td
                      key={f.id}
                      title={hl?.label}
                      className={`px-3 py-2 align-middle ${hl ? HIGHLIGHT_CELL[hl.tone] : ''} ${
                        isNumericFieldType(f.type) ? 'font-mono' : ''
                      }`}
                    >
                      {editableCell ? (
                        f.type === 'status' || f.type === 'tag' ? (
                          <select
                            value={String(val ?? '')}
                            onChange={(e) => actions.onUpdateRecord(coll.id, row.id, { [f.id]: e.target.value })}
                            className="min-w-[88px] whitespace-nowrap rounded-md border border-line bg-panel px-2 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                          >
                            {(f.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : f.type === 'boolean' ? (
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={(e) => actions.onUpdateRecord(coll.id, row.id, { [f.id]: e.target.checked })}
                            className="h-4 w-4 accent-emerald-600"
                          />
                        ) : isNumericFieldType(f.type) ? (
                          <NumericCellInput
                            value={val}
                            onCommit={(num) => actions.onUpdateRecord(coll.id, row.id, { [f.id]: num })}
                          />
                        ) : (
                          <input
                            type={f.type === 'date' ? 'date' : 'text'}
                            value={val ?? ''}
                            title={String(val ?? '')}
                            onChange={(e) => actions.onUpdateRecord(coll.id, row.id, { [f.id]: e.target.value })}
                            className={`w-full rounded bg-transparent px-1.5 py-0.5 text-xs text-ink hover:bg-panel-2 focus:bg-panel focus:outline-none focus:ring-1 focus:ring-accent ${
                              f.type === 'text' ? 'min-w-[210px]' : 'min-w-[104px]'
                            }`}
                          />
                        )
                      ) : (
                        <span className={f.computedFormula ? 'font-semibold text-accent' : ''}>
                          {formatCellValue(val, f.type)}
                        </span>
                      )}
                    </td>
                  );
                })}
                {canEdit && (
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-0.5">
                      {actions.onDuplicateRecord && (
                        <button
                          type="button"
                          onClick={() => actions.onDuplicateRecord!(coll.id, row.id)}
                          title="复制此记录"
                          className="rounded p-1 text-faint opacity-60 hover:bg-accent/10 hover:text-accent group-hover:opacity-100"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => actions.onDeleteRecord(coll.id, row.id)}
                        title="删除记录"
                        className="rounded p-1 text-faint opacity-60 hover:bg-rose-500/10 hover:text-rose-600 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {!pageRows.length && (
              <tr>
                <td colSpan={fields.length + (canEdit ? 1 : 0)} className="py-8 text-center text-muted">
                  暂无匹配记录
                </td>
              </tr>
            )}
          </tbody>
          {summaryByField.size > 0 && (
            <tfoot>
              <tr className="border-t-2 border-line bg-panel-2/40 text-[11px] font-semibold text-ink">
                {fields.map((f, idx) => {
                  const stat = summaryByField.get(f.id);
                  return (
                    <td key={f.id} className={`px-3 py-2 ${stat ? 'font-mono' : ''}`}>
                      {idx === 0 && !stat ? (
                        <span className="text-muted">汇总 ({displayedRows.length} 条)</span>
                      ) : stat ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="font-sans text-[10px] font-normal text-faint">{stat.label}</span>
                          <span>{stat.formatted}</span>
                        </span>
                      ) : null}
                    </td>
                  );
                })}
                {canEdit && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {totalPages > 1 && (
        <div className="mt-3 flex items-center justify-between border-t border-line/70 pt-3 text-xs text-muted">
          <span>
            第 <span className="font-mono font-semibold text-ink">{safePage}</span> / {totalPages} 页 · 共{' '}
            <span className="font-mono font-semibold text-ink">{displayedRows.length}</span> 条
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-[11px] hover:text-ink disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> 上一页
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-[11px] hover:text-ink disabled:opacity-35"
            >
              下一页 <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </CardShell>
  );
};

/* ---- Kanban Board (with HTML5 Drag-and-Drop + WIP Limit) ---- */
const KanbanView: React.FC<{
  spec: MorphAppSpec;
  node: KanbanNode;
  actions: SurfaceActions;
  meta?: BlockControlsMeta;
}> = ({ spec, node, actions, meta }) => {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const vars = useMemo(() => buildVarsMap(spec), [spec]);
  const [dragCardId, setDragCardId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  if (!coll) return null;
  let records = resolveCollectionRecords(spec, coll, vars).filter((r) => matchesViewFilter(r, spec.filter, coll.id));
  if (node.filterField && node.filterVarId) {
    const selected = String(vars[node.filterVarId] ?? '');
    if (selected && selected !== '全部' && selected.toLowerCase() !== 'all') {
      records = records.filter((r) => String(r[node.filterField!] ?? '') === selected);
    }
  }

  const colKeys = node.columns.map((c) => c.key);
  const canDrag = node.editable !== false && !coll.dynamic;
  const moveCard = (recordId: string, currentKey: string, delta: number) => {
    const idx = colKeys.indexOf(currentKey);
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= colKeys.length) return;
    actions.onUpdateRecord(coll.id, recordId, { [node.groupField]: colKeys[targetIdx] });
  };

  const gridColsClass =
    node.columns.length <= 2
      ? 'grid-cols-1 md:grid-cols-2'
      : node.columns.length === 3
        ? 'grid-cols-1 md:grid-cols-3'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4';

  return (
    <CardShell
      title={node.title ?? `${coll.name} 看板`}
      subtitle={node.subtitle ?? (canDrag ? '支持直接拖拽卡片跨列流转，或点击卡片下方箭头切换状态' : undefined)}
      meta={meta}
      right={<ViewSwitcher active="kanban" nodeId={node.id} onSwitch={actions.onSwitchCollectionView} />}
    >
      <div className={`grid gap-4 ${gridColsClass}`}>
        {node.columns.map((col, colIdx) => {
          const cards = records.filter((r) => String(r[node.groupField] ?? '') === col.key);
          const overWip = col.wipLimit !== undefined && cards.length > col.wipLimit;
          const isDropTarget = dragOverCol === col.key;

          return (
            <div
              key={col.key}
              onDragOver={(e) => {
                if (!canDrag) return;
                e.preventDefault();
                setDragOverCol(col.key);
              }}
              onDragLeave={() => setDragOverCol((prev) => (prev === col.key ? null : prev))}
              onDrop={(e) => {
                if (!canDrag) return;
                e.preventDefault();
                const droppedId = e.dataTransfer.getData('text/plain') || dragCardId;
                setDragOverCol(null);
                setDragCardId(null);
                if (droppedId) {
                  actions.onUpdateRecord(coll.id, droppedId, { [node.groupField]: col.key });
                }
              }}
              className={`flex flex-col rounded-xl border p-3 transition-colors ${
                isDropTarget
                  ? 'border-accent bg-accent/5 ring-2 ring-accent/30'
                  : overWip
                    ? 'border-rose-500/40 bg-rose-500/5'
                    : 'border-line bg-panel-2/40'
              }`}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_BADGE[col.tone ?? 'neutral']}`}>
                  {col.label}
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-mono text-xs ${
                    overWip ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-muted'
                  }`}
                  title={overWip ? `超出在制品上限 (${col.wipLimit})` : undefined}
                >
                  {overWip && <AlertTriangle className="h-3 w-3" />}
                  {cards.length}
                  {col.wipLimit !== undefined ? ` / ${col.wipLimit}` : ''}
                </span>
              </div>
              <div className="space-y-2.5">
                {cards.map((card) => (
                  <div
                    key={card.id}
                    draggable={canDrag}
                    onDragStart={(e) => {
                      if (!canDrag) return;
                      setDragCardId(card.id);
                      e.dataTransfer.setData('text/plain', card.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDragCardId(null);
                      setDragOverCol(null);
                    }}
                    className={`rounded-lg border border-line bg-panel p-3 shadow-card transition-all ${
                      canDrag ? 'cursor-grab active:cursor-grabbing hover:border-accent/50' : ''
                    } ${dragCardId === card.id ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-start gap-1.5">
                      {canDrag && <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-faint" />}
                      <div className="min-w-0 flex-1 text-xs font-semibold text-ink">
                        {String(card[node.titleField ?? coll.fields[0].id] ?? card.id)}
                      </div>
                    </div>
                    {node.descriptionField && card[node.descriptionField] && (
                      <p className="mt-1 text-[11px] text-muted">{String(card[node.descriptionField])}</p>
                    )}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {node.priorityField && card[node.priorityField] && (
                          <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium text-muted">
                            {String(card[node.priorityField])}
                          </span>
                        )}
                        {node.ownerField && card[node.ownerField] && (
                          <span className="rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] text-muted">
                            @{String(card[node.ownerField])}
                          </span>
                        )}
                        {node.pointsField && card[node.pointsField] !== undefined && (
                          <span className="rounded bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent">
                            {String(card[node.pointsField])}
                          </span>
                        )}
                        {node.dateField && card[node.dateField] && (
                          <span className="font-mono text-[10px] text-faint">{String(card[node.dateField])}</span>
                        )}
                      </div>
                      {canDrag && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={colIdx === 0}
                            onClick={() => moveCard(card.id, col.key, -1)}
                            title="移至上一列"
                            className="rounded border border-line p-1 text-muted hover:bg-panel-2 hover:text-ink disabled:opacity-30"
                          >
                            <ArrowLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={colIdx === colKeys.length - 1}
                            onClick={() => moveCard(card.id, col.key, 1)}
                            title="移至下一列"
                            className="rounded border border-line p-1 text-muted hover:bg-panel-2 hover:text-ink disabled:opacity-30"
                          >
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {!cards.length && (
                  <div className="rounded-lg border border-dashed border-line py-5 text-center text-[11px] text-faint">
                    {canDrag ? '拖拽卡片到此处' : '暂无卡片'}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </CardShell>
  );
};

/* ---- Card Grid (full schema support) ---- */
const CardGridView: React.FC<{
  spec: MorphAppSpec;
  node: CardGridNode;
  actions: SurfaceActions;
  meta?: BlockControlsMeta;
}> = ({ spec, node, actions, meta }) => {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const vars = useMemo(() => buildVarsMap(spec), [spec]);
  if (!coll) return null;
  const records = resolveCollectionRecords(spec, coll, vars).filter((r) => matchesViewFilter(r, spec.filter, coll.id));

  return (
    <CardShell
      title={node.title ?? `${coll.name} 卡片视图`}
      subtitle={node.subtitle}
      meta={meta}
      right={<ViewSwitcher active="card-grid" nodeId={node.id} onSwitch={actions.onSwitchCollectionView} />}
    >
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {records.map((r) => {
          const progressVal = node.progressField ? Math.max(0, Math.min(100, toNumber(r[node.progressField]))) : null;
          const rawTags = node.tagsField ? r[node.tagsField] : null;
          const tags = Array.isArray(rawTags)
            ? rawTags.map(String)
            : typeof rawTags === 'string' && rawTags.trim()
              ? rawTags.split(/[,，]/).map((t) => t.trim()).filter(Boolean)
              : [];

          return (
            <div key={r.id} className="flex flex-col justify-between rounded-xl border border-line bg-panel-2/30 p-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold text-ink">{String(r[node.titleField] ?? r.id)}</h4>
                    {node.subtitleField && r[node.subtitleField] && (
                      <div className="mt-0.5 text-[11px] text-faint">{String(r[node.subtitleField])}</div>
                    )}
                  </div>
                  {node.badgeField && r[node.badgeField] && (
                    <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-muted">
                      {String(r[node.badgeField])}
                    </span>
                  )}
                </div>
                {node.descriptionField && r[node.descriptionField] && (
                  <p className="mt-1.5 text-xs text-muted">{String(r[node.descriptionField])}</p>
                )}
                {progressVal !== null && (
                  <div className="mt-3 space-y-1">
                    <div className="flex justify-between text-[10px] font-mono text-muted">
                      <span>进度</span>
                      <span>{progressVal}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel-2">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${progressVal}%` }} />
                    </div>
                  </div>
                )}
                {tags.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {tags.map((tag, i) => (
                      <span key={`${tag}-${i}`} className="rounded bg-panel px-1.5 py-0.5 text-[10px] text-muted border border-line">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-line/70 pt-3">
                {node.metricField ? (
                  <div>
                    {node.metricLabel && <div className="text-[10px] text-faint">{node.metricLabel}</div>}
                    <div className="font-mono text-base font-bold text-accent">
                      {formatCellValue(r[node.metricField], coll.fields.find((f) => f.id === node.metricField)?.type ?? 'number')}
                    </div>
                  </div>
                ) : (
                  <span />
                )}
                {node.actionField && node.actionOptions?.length && !coll.dynamic && (
                  <select
                    value={String(r[node.actionField] ?? '')}
                    onChange={(e) => actions.onUpdateRecord(coll.id, r.id, { [node.actionField!]: e.target.value })}
                    className="rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-ink"
                  >
                    {node.actionOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </CardShell>
  );
};

/* ---- Chart (with inline 1-click chart type switcher + BI cross-filtering) ---- */
const CHART_SWITCH_OPTIONS: Array<{ type: ChartType; label: string; icon: React.ReactNode }> = [
  { type: 'bar', label: '柱状', icon: <BarChart3 className="h-3 w-3" /> },
  { type: 'horizontal-bar', label: '横向', icon: <BarChart3 className="h-3 w-3 rotate-90" /> },
  { type: 'line', label: '折线', icon: <LineChart className="h-3 w-3" /> },
  { type: 'area', label: '面积', icon: <AreaChart className="h-3 w-3" /> },
  { type: 'donut', label: '环形', icon: <PieChart className="h-3 w-3" /> },
  { type: 'scatter', label: '象限', icon: <Crosshair className="h-3 w-3" /> },
];

const ChartBlockView: React.FC<{
  spec: MorphAppSpec;
  node: ChartNode;
  actions: SurfaceActions;
  meta?: BlockControlsMeta;
}> = ({ spec, node, actions, meta }) => {
  const data = useMemo(() => evaluateChartData(spec, node), [spec, node]);
  const scatterData = useMemo(
    () => (node.chartType === 'scatter' ? evaluateScatterData(spec, node) : undefined),
    [spec, node],
  );
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const numFieldCount = coll ? coll.fields.filter((f) => isNumericFieldType(f.type)).length : 0;
  const isProjection = !node.collectionId && node.series.some((s) => s.source === 'projection');
  const options = isProjection
    ? CHART_SWITCH_OPTIONS.filter((o) => o.type === 'line' || o.type === 'area' || o.type === 'bar')
    : CHART_SWITCH_OPTIONS.filter((o) => o.type !== 'scatter' || numFieldCount >= 2);

  const canCrossFilter = Boolean(node.collectionId && node.categoryField && actions.onSetFilter && !isProjection);
  const activeCategory =
    canCrossFilter &&
    spec.filter &&
    spec.filter.collectionId === node.collectionId &&
    spec.filter.field === node.categoryField &&
    spec.filter.operator === '=='
      ? String(spec.filter.value)
      : null;

  const handleSelectCategory = canCrossFilter
    ? (category: string) => {
        if (activeCategory === category) {
          actions.onClearFilter?.();
          return;
        }
        const fieldLabel = coll?.fields.find((f) => f.id === node.categoryField)?.label ?? node.categoryField!;
        actions.onSetFilter!({
          collectionId: node.collectionId!,
          field: node.categoryField!,
          operator: '==',
          value: category,
          label: `${fieldLabel} = ${category}`,
        });
      }
    : undefined;

  return (
    <CardShell
      title={node.title ?? '数据可视化图表'}
      subtitle={node.subtitle ?? (canCrossFilter ? '点击柱条、扇区或气泡即可联动全局交叉筛选（再次点击取消）' : undefined)}
      meta={meta}
      right={
        <div className="flex flex-wrap items-center gap-1.5">
          {node.chartType === 'bar' && node.series.length > 1 && actions.onToggleChartStacked && (
            <button
              type="button"
              onClick={() => actions.onToggleChartStacked!(node.id)}
              title="切换分组 / 堆叠柱状图"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                node.stacked
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-line bg-panel text-muted hover:text-ink'
              }`}
            >
              <Layers className="h-3 w-3" /> 堆叠
            </button>
          )}
          {actions.onChangeChartType && (
            <div className="inline-flex items-center rounded-lg border border-line bg-panel-2/60 p-0.5">
              {options.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => opt.type !== node.chartType && actions.onChangeChartType!(node.id, opt.type)}
                  title={`切换为${opt.label}图`}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    node.chartType === opt.type ? 'bg-panel text-accent shadow-sm' : 'text-muted hover:text-ink'
                  }`}
                >
                  {opt.icon}
                  <span className="hidden sm:inline">{opt.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      }
    >
      <SvgChart
        chartType={node.chartType}
        data={data}
        scatterData={scatterData}
        height={node.height}
        stacked={node.stacked}
        activeCategory={activeCategory}
        onSelectCategory={handleSelectCategory}
      />
    </CardShell>
  );
};

/* ---- Pivot Summary (Group-By Aggregation Matrix with Click Cross-Filter) ---- */
const PivotSummaryView: React.FC<{
  spec: MorphAppSpec;
  node: PivotSummaryNode;
  actions: SurfaceActions;
  meta?: BlockControlsMeta;
}> = ({ spec, node, actions, meta }) => {
  const pivot = useMemo(() => evaluatePivotSummary(spec, node), [spec, node]);
  if (!pivot.rows.length) return null;

  const activeGroup =
    spec.filter &&
    spec.filter.collectionId === node.collectionId &&
    spec.filter.field === node.groupField &&
    spec.filter.operator === '=='
      ? String(spec.filter.value)
      : null;

  const toggleGroupFilter = (group: string) => {
    if (!actions.onSetFilter) return;
    if (activeGroup === group) {
      actions.onClearFilter?.();
      return;
    }
    actions.onSetFilter({
      collectionId: node.collectionId,
      field: node.groupField,
      operator: '==',
      value: group,
      label: `${pivot.groupLabel} = ${group}`,
    });
  };

  return (
    <CardShell
      title={node.title ?? `按「${pivot.groupLabel}」分组透视汇总`}
      subtitle={node.subtitle ?? '点击任意分组行即可联动全局筛选，再次点击恢复全部'}
      meta={meta}
      right={
        <span className="rounded-full border border-line bg-panel-2/60 px-2.5 py-0.5 font-mono text-[11px] text-muted">
          {pivot.rows.length} 分组 · {pivot.totalCount} 条
        </span>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wide text-muted">
              <th className="px-3 py-2">{pivot.groupLabel}</th>
              <th className="px-3 py-2 text-right">记录数</th>
              {node.showPercent !== false && <th className="px-3 py-2 text-right">数量占比</th>}
              {pivot.valueLabel && (
                <>
                  <th className="px-3 py-2 text-right">
                    {pivot.valueLabel} ({pivot.aggregate.toUpperCase()})
                  </th>
                  <th className="px-3 py-2 text-right hidden sm:table-cell">均值</th>
                </>
              )}
              <th className="w-36 px-3 py-2">分布</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {pivot.rows.map((row) => {
              const isActive = activeGroup === row.group;
              return (
                <tr
                  key={row.group}
                  onClick={() => toggleGroupFilter(row.group)}
                  className={`transition-colors ${
                    actions.onSetFilter ? 'cursor-pointer' : ''
                  } ${isActive ? 'bg-accent/10' : 'hover:bg-panel-2/50'}`}
                >
                  <td className="px-3 py-2.5 font-semibold text-ink">
                    <span className="inline-flex items-center gap-1.5">
                      {isActive && <span className="h-2 w-2 rounded-full bg-accent" />}
                      {row.group}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-ink">{row.count}</td>
                  {node.showPercent !== false && (
                    <td className="px-3 py-2.5 text-right font-mono text-muted">{row.countShare}%</td>
                  )}
                  {pivot.valueLabel && (
                    <>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-accent">
                        {formatCellValue(row.metricValue, pivot.valueType)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-muted hidden sm:table-cell">
                        {formatCellValue(row.avg, pivot.valueType)}
                      </td>
                    </>
                  )}
                  <td className="px-3 py-2.5">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-panel-2">
                      <div
                        className="h-full rounded-full bg-accent transition-all duration-300"
                        style={{ width: `${Math.max(4, Math.min(100, row.metricShare))}%` }}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </CardShell>
  );
};

/* ---- Timeline / Gantt View ---- */
const TimelineView: React.FC<{
  spec: MorphAppSpec;
  node: TimelineNode;
  actions: SurfaceActions;
  meta?: BlockControlsMeta;
}> = ({ spec, node, actions, meta }) => {
  const tl = useMemo(() => evaluateTimeline(spec, node), [spec, node]);
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const statusDef = node.statusField ? coll?.fields.find((f) => f.id === node.statusField) : undefined;
  const canCycleStatus = Boolean(coll && !coll.dynamic && statusDef?.options && statusDef.options.length > 1);

  if (!tl.items.length) return null;

  const cycleStatus = (itemId: string, currentStatus: string | undefined) => {
    if (!canCycleStatus || !coll || !statusDef?.options) return;
    const opts = statusDef.options;
    const idx = opts.indexOf(currentStatus ?? '');
    const nextStatus = opts[(idx + 1) % opts.length];
    actions.onUpdateRecord(coll.id, itemId, { [statusDef.id]: nextStatus });
  };

  return (
    <CardShell
      title={node.title ?? '项目甘特时间轴'}
      subtitle={node.subtitle ?? (canCycleStatus ? '点击右侧状态标签可一键流转里程碑状态' : undefined)}
      meta={meta}
      right={
        <span className="rounded-full border border-line bg-panel-2/60 px-2.5 py-0.5 font-mono text-[11px] text-muted">
          {tl.items.length} 项排期
        </span>
      }
    >
      <div className="space-y-3">
        {/* Time Axis Header */}
        <div className="grid grid-cols-12 items-center gap-3 text-[10px] font-mono text-faint">
          <div className="col-span-4 font-sans text-[11px] font-semibold text-muted">事项 / 负责人</div>
          <div className="relative col-span-6 h-4">
            {tl.ticks.map((t, idx) => (
              <span
                key={idx}
                className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
                style={{ left: `${t.pct}%` }}
              >
                {t.label}
              </span>
            ))}
          </div>
          <div className="col-span-2 text-right font-sans text-[11px] font-semibold text-muted">状态</div>
        </div>

        {/* Rows */}
        <div className="relative space-y-2.5">
          {tl.items.map((item) => (
            <div
              key={item.id}
              className="grid grid-cols-12 items-center gap-3 rounded-lg border border-line/70 bg-panel-2/30 px-2.5 py-2"
            >
              <div className="col-span-4 min-w-0">
                <div className="truncate text-xs font-semibold text-ink" title={item.label}>
                  {item.label}
                </div>
                <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-faint">
                  <span>
                    {item.startRaw} → {item.endRaw}
                  </span>
                  <span>({item.durationDays}d)</span>
                  {item.owner && <span className="font-sans text-muted">@{item.owner}</span>}
                </div>
              </div>

              <div className="relative col-span-6 h-6 rounded-md bg-panel-2/80">
                {tl.todayPct !== null && (
                  <div
                    className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-rose-500/75"
                    style={{ left: `${tl.todayPct}%` }}
                    title="今日参考线"
                  />
                )}
                <div
                  className={`absolute top-1 h-4 overflow-hidden rounded-md shadow-sm transition-all duration-300 ${TONE_BAR[item.tone]}`}
                  style={{ left: `${item.leftPct}%`, width: `${item.widthPct}%`, opacity: 0.9 }}
                  title={`${item.label}: ${item.startRaw} ~ ${item.endRaw} (${item.durationDays}d)`}
                >
                  {item.progress !== undefined && (
                    <div
                      className="h-full bg-white/30"
                      style={{ width: `${Math.max(0, Math.min(100, item.progress))}%` }}
                    />
                  )}
                </div>
              </div>

              <div className="col-span-2 flex justify-end">
                {item.status ? (
                  <button
                    type="button"
                    disabled={!canCycleStatus}
                    onClick={() => cycleStatus(item.id, item.status)}
                    title={canCycleStatus ? '点击切换下一状态' : undefined}
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-opacity ${
                      TONE_BADGE[item.tone]
                    } ${canCycleStatus ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                  >
                    {item.status}
                  </button>
                ) : (
                  <span className="font-mono text-[10px] text-faint">
                    {item.progress !== undefined ? `${item.progress}%` : `${item.durationDays}d`}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </CardShell>
  );
};

/* ---- Quick Add (synced with dynamic schema changes) ---- */
const QuickAddView: React.FC<{
  spec: MorphAppSpec;
  node: QuickAddNode;
  onAddRecord: SurfaceActions['onAddRecord'];
  meta?: BlockControlsMeta;
}> = ({ spec, node, onAddRecord, meta }) => {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const fields = useMemo(() => {
    if (!coll) return [];
    const targetIds = node.fields?.length ? node.fields : coll.fields.filter((f) => !f.computedFormula).map((f) => f.id);
    return targetIds
      .map((id) => coll.fields.find((f) => f.id === id))
      .filter((f): f is FieldDef => Boolean(f && !f.computedFormula));
  }, [coll, node.fields]);

  const fieldSignature = `${spec.id}:${coll?.id ?? ''}:${fields.map((f) => f.id).join(',')}`;
  const [draft, setDraft] = useState<Record<string, any>>(() =>
    Object.fromEntries(fields.map((f) => [f.id, defaultFieldValue(f)])),
  );

  useEffect(() => {
    setDraft((prev) => {
      const next: Record<string, any> = {};
      for (const f of fields) {
        next[f.id] = Object.prototype.hasOwnProperty.call(prev, f.id) ? prev[f.id] : defaultFieldValue(f);
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSignature]);

  if (!coll || coll.dynamic || !fields.length) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const firstText = fields.find((f) => f.type === 'text');
    if (firstText && !String(draft[firstText.id] ?? '').trim()) return;
    onAddRecord(coll.id, draft);
    setDraft(Object.fromEntries(fields.map((f) => [f.id, defaultFieldValue(f)])));
  };

  return (
    <CardShell title={node.title ?? `快速新增 · ${coll.name}`} subtitle={node.subtitle} meta={meta}>
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map((f) => (
          <div key={f.id} className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted">{f.label}</label>
            {f.type === 'status' || f.type === 'tag' ? (
              <select
                value={String(draft[f.id] ?? f.options?.[0] ?? '')}
                onChange={(e) => setDraft((prev) => ({ ...prev, [f.id]: e.target.value }))}
                className="rounded-lg border border-line bg-panel-2/50 px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
              >
                {(f.options ?? []).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : f.type === 'boolean' ? (
              <label className="inline-flex h-8 items-center gap-2 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={Boolean(draft[f.id])}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [f.id]: e.target.checked }))}
                  className="h-4 w-4 accent-emerald-600"
                />
                是
              </label>
            ) : (
              <input
                type={isNumericFieldType(f.type) ? 'number' : f.type === 'date' ? 'date' : 'text'}
                value={draft[f.id] ?? ''}
                placeholder={`输入${f.label}`}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [f.id]: isNumericFieldType(f.type) ? (e.target.value === '' ? '' : toNumber(e.target.value)) : e.target.value,
                  }))
                }
                className="rounded-lg border border-line bg-panel-2/50 px-2.5 py-1.5 text-xs text-ink placeholder:text-faint focus:border-accent focus:outline-none"
              />
            )}
          </div>
        ))}
        <div className="flex items-end">
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink shadow-sm transition-opacity hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" /> {node.submitLabel ?? '添加记录'}
          </button>
        </div>
      </form>
    </CardShell>
  );
};

/* ---- Callout ---- */
const CalloutView: React.FC<{ spec: MorphAppSpec; node: CalloutNode; meta?: BlockControlsMeta }> = ({ spec, node, meta }) => {
  const env = useMemo(() => buildFormulaEnv(spec), [spec]);
  const text = evaluateTemplate(node.body, env);
  const tone = node.tone ?? 'info';
  return (
    <div className={`group/block animate-fade-up flex items-start justify-between gap-3 rounded-xl border p-4 text-xs leading-relaxed ${TONE_BADGE[tone]}`}>
      <div className="flex items-start gap-3">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          {node.title && <div className="mb-0.5 font-semibold">{node.title}</div>}
          <div>{text}</div>
        </div>
      </div>
      <BlockToolbar meta={meta} />
    </div>
  );
};

export const A2UiSurface: React.FC<A2UiSurfaceProps> = ({ spec, actions }) => {
  const renderNode = (node: SurfaceNode, index: number) => {
    const meta: BlockControlsMeta = {
      nodeId: node.id,
      index,
      total: spec.surface.length,
      actions,
    };
    switch (node.type) {
      case 'kpi-row':
        return <KpiRowView key={node.id} spec={spec} node={node} meta={meta} />;
      case 'controls':
        return <ControlsView key={node.id} spec={spec} node={node} onUpdateVariable={actions.onUpdateVariable} meta={meta} />;
      case 'progress-list':
        return <ProgressListView key={node.id} spec={spec} node={node} meta={meta} />;
      case 'decision-matrix':
        return <DecisionMatrixView key={node.id} spec={spec} node={node} meta={meta} />;
      case 'data-table':
        return <DataTableView key={node.id} spec={spec} node={node} actions={actions} meta={meta} />;
      case 'kanban':
        return <KanbanView key={node.id} spec={spec} node={node} actions={actions} meta={meta} />;
      case 'card-grid':
        return <CardGridView key={node.id} spec={spec} node={node} actions={actions} meta={meta} />;
      case 'chart':
        return <ChartBlockView key={node.id} spec={spec} node={node} actions={actions} meta={meta} />;
      case 'pivot-summary':
        return <PivotSummaryView key={node.id} spec={spec} node={node} actions={actions} meta={meta} />;
      case 'timeline':
        return <TimelineView key={node.id} spec={spec} node={node} actions={actions} meta={meta} />;
      case 'quick-add':
        return <QuickAddView key={node.id} spec={spec} node={node} onAddRecord={actions.onAddRecord} meta={meta} />;
      case 'callout':
        return <CalloutView key={node.id} spec={spec} node={node} meta={meta} />;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-5">
      {spec.filter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-medium text-accent">
            <Filter className="h-3.5 w-3.5 shrink-0" />
            <span>
              当前全局筛选：
              <span className="font-mono font-semibold">
                {spec.filter.label ?? `${spec.filter.field} ${spec.filter.operator} ${String(spec.filter.value)}`}
              </span>
            </span>
          </div>
          {actions.onClearFilter && (
            <button
              type="button"
              onClick={actions.onClearFilter}
              className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-panel px-2.5 py-1 text-[11px] font-semibold text-accent hover:bg-accent hover:text-accent-ink transition-colors"
            >
              <X className="h-3 w-3" /> 清除筛选
            </button>
          )}
        </div>
      )}
      {spec.surface.map(renderNode)}
    </div>
  );
};
