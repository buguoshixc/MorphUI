import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  Info,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import type {
  CalloutNode,
  CardGridNode,
  ChartNode,
  ControlsNode,
  DataTableNode,
  DecisionMatrixNode,
  FieldDef,
  KanbanNode,
  KpiRowNode,
  MorphAppSpec,
  QuickAddNode,
  SurfaceNode,
  Tone,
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
}

interface A2UiSurfaceProps {
  spec: MorphAppSpec;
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

const HIGHLIGHT_CELL: Record<'danger' | 'warning' | 'success' | 'info', string> = {
  danger: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 font-semibold ring-1 ring-inset ring-rose-500/30',
  warning: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 font-semibold ring-1 ring-inset ring-amber-500/30',
  success: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold ring-1 ring-inset ring-emerald-500/30',
  info: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 font-semibold ring-1 ring-inset ring-blue-500/30',
};

const CardShell: React.FC<{ title?: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode }> = ({
  title,
  subtitle,
  right,
  children,
}) => (
  <section className="animate-fade-up rounded-xl border border-line bg-panel p-5 shadow-card">
    {(title || right) && (
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          {title && <h3 className="text-sm font-semibold tracking-tight text-ink">{title}</h3>}
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        {right}
      </div>
    )}
    {children}
  </section>
);

/* ---- KPI Row ---- */
const KpiRowView: React.FC<{ spec: MorphAppSpec; node: KpiRowNode }> = ({ spec, node }) => {
  const env = useMemo(() => buildFormulaEnv(spec), [spec]);
  const vars = useMemo(() => buildVarsMap(spec), [spec]);

  return (
    <section className="animate-fade-up">
      {node.title && <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">{node.title}</h3>}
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
          const accentBar =
            tone === 'success'
              ? 'bg-emerald-500'
              : tone === 'danger'
                ? 'bg-rose-500'
                : tone === 'warning'
                  ? 'bg-amber-500'
                  : tone === 'info'
                    ? 'bg-blue-500'
                    : tone === 'accent'
                      ? 'bg-accent'
                      : 'bg-slate-400/60';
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
}> = ({ spec, node, onUpdateVariable }) => {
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
    <CardShell title={node.title ?? '动态交互参数'} subtitle={node.subtitle}>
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

/* ---- Decision Matrix ---- */
const DecisionMatrixView: React.FC<{ spec: MorphAppSpec; node: DecisionMatrixNode }> = ({ spec, node }) => {
  const ranked = useMemo(() => evaluateDecisionMatrix(spec, node), [spec, node]);
  if (!ranked.length) return null;

  return (
    <CardShell
      title={node.title ?? '加权决策排名矩阵'}
      subtitle={node.subtitle ?? '实时按权重归一化计算综合得分，拖动上方权重滑块即时重排'}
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
                    <span>{b.label}</span>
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
}> = ({ spec, node, actions }) => {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ field: string; dir: 'asc' | 'desc' } | null>(node.defaultSort ?? null);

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
      right={
        <div className="flex items-center gap-2">
          {node.filterable && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-faint" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选记录..."
                className="w-36 rounded-lg border border-line bg-panel-2/60 py-1 pl-8 pr-2.5 text-xs text-ink placeholder:text-faint focus:border-accent focus:outline-none sm:w-48"
              />
            </div>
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
                    {f.computedFormula && <Sparkles className="h-3 w-3 text-accent" />}
                    {sort?.field === f.id &&
                      (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </span>
                </th>
              ))}
              {canEdit && <th className="w-10 px-2 py-2.5 text-right">操作</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {displayedRows.map((row) => (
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
                        ) : (
                          <input
                            type={isNumericFieldType(f.type) ? 'number' : f.type === 'date' ? 'date' : 'text'}
                            value={val ?? ''}
                            onChange={(e) =>
                              actions.onUpdateRecord(coll.id, row.id, {
                                [f.id]: isNumericFieldType(f.type) ? Number(e.target.value) : e.target.value,
                              })
                            }
                            className={`w-full rounded bg-transparent px-1.5 py-0.5 text-xs text-ink hover:bg-panel-2 focus:bg-panel focus:outline-none focus:ring-1 focus:ring-accent ${
                              f.type === 'text' ? 'min-w-[160px]' : 'min-w-[76px]'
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
                  <td className="px-2 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => actions.onDeleteRecord(coll.id, row.id)}
                      title="删除记录"
                      className="rounded p-1 text-faint opacity-60 hover:bg-rose-500/10 hover:text-rose-600 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {!displayedRows.length && (
              <tr>
                <td colSpan={fields.length + (canEdit ? 1 : 0)} className="py-8 text-center text-muted">
                  暂无匹配记录
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </CardShell>
  );
};

/* ---- Kanban Board ---- */
const KanbanView: React.FC<{
  spec: MorphAppSpec;
  node: KanbanNode;
  actions: SurfaceActions;
}> = ({ spec, node, actions }) => {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const vars = useMemo(() => buildVarsMap(spec), [spec]);

  if (!coll) return null;
  let records = resolveCollectionRecords(spec, coll, vars).filter((r) => matchesViewFilter(r, spec.filter, coll.id));
  if (node.filterField && node.filterVarId) {
    const selected = String(vars[node.filterVarId] ?? '');
    if (selected && selected !== '全部' && selected.toLowerCase() !== 'all') {
      records = records.filter((r) => String(r[node.filterField!] ?? '') === selected);
    }
  }

  const colKeys = node.columns.map((c) => c.key);
  const moveCard = (recordId: string, currentKey: string, delta: number) => {
    const idx = colKeys.indexOf(currentKey);
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= colKeys.length) return;
    actions.onUpdateRecord(coll.id, recordId, { [node.groupField]: colKeys[targetIdx] });
  };

  return (
    <CardShell title={node.title ?? `${coll.name} 看板`} subtitle={node.subtitle}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {node.columns.map((col, colIdx) => {
          const cards = records.filter((r) => String(r[node.groupField] ?? '') === col.key);
          return (
            <div key={col.key} className="flex flex-col rounded-xl border border-line bg-panel-2/40 p-3">
              <div className="mb-3 flex items-center justify-between">
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_BADGE[col.tone ?? 'neutral']}`}>
                  {col.label}
                </span>
                <span className="font-mono text-xs text-muted">{cards.length}</span>
              </div>
              <div className="space-y-2.5">
                {cards.map((card) => (
                  <div key={card.id} className="rounded-lg border border-line bg-panel p-3 shadow-card">
                    <div className="text-xs font-semibold text-ink">
                      {String(card[node.titleField ?? coll.fields[0].id] ?? card.id)}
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
                        {node.pointsField && card[node.pointsField] !== undefined && (
                          <span className="rounded bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent">
                            {String(card[node.pointsField])}
                          </span>
                        )}
                        {node.dateField && card[node.dateField] && (
                          <span className="font-mono text-[10px] text-faint">{String(card[node.dateField])}</span>
                        )}
                      </div>
                      {node.editable !== false && !coll.dynamic && (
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
                    暂无卡片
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

/* ---- Card Grid ---- */
const CardGridView: React.FC<{
  spec: MorphAppSpec;
  node: CardGridNode;
  actions: SurfaceActions;
}> = ({ spec, node, actions }) => {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const vars = useMemo(() => buildVarsMap(spec), [spec]);
  if (!coll) return null;
  const records = resolveCollectionRecords(spec, coll, vars).filter((r) => matchesViewFilter(r, spec.filter, coll.id));

  return (
    <CardShell title={node.title ?? `${coll.name} 卡片视图`} subtitle={node.subtitle}>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {records.map((r) => (
          <div key={r.id} className="flex flex-col justify-between rounded-xl border border-line bg-panel-2/30 p-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-sm font-semibold text-ink">{String(r[node.titleField] ?? r.id)}</h4>
                {node.badgeField && r[node.badgeField] && (
                  <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-muted">
                    {String(r[node.badgeField])}
                  </span>
                )}
              </div>
              {node.descriptionField && r[node.descriptionField] && (
                <p className="mt-1.5 text-xs text-muted">{String(r[node.descriptionField])}</p>
              )}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-line/70 pt-3">
              {node.metricField ? (
                <div className="font-mono text-base font-bold text-accent">
                  {formatCellValue(r[node.metricField], coll.fields.find((f) => f.id === node.metricField)?.type ?? 'number')}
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
        ))}
      </div>
    </CardShell>
  );
};

/* ---- Chart ---- */
const ChartBlockView: React.FC<{ spec: MorphAppSpec; node: ChartNode }> = ({ spec, node }) => {
  const data = useMemo(() => evaluateChartData(spec, node), [spec, node]);
  return (
    <CardShell title={node.title ?? '数据可视化图表'} subtitle={node.subtitle}>
      <SvgChart chartType={node.chartType} data={data} height={node.height} />
    </CardShell>
  );
};

/* ---- Quick Add ---- */
const QuickAddView: React.FC<{
  spec: MorphAppSpec;
  node: QuickAddNode;
  onAddRecord: SurfaceActions['onAddRecord'];
}> = ({ spec, node, onAddRecord }) => {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const fields = useMemo(() => {
    if (!coll) return [];
    const targetIds = node.fields?.length ? node.fields : coll.fields.filter((f) => !f.computedFormula).map((f) => f.id);
    return targetIds
      .map((id) => coll.fields.find((f) => f.id === id))
      .filter((f): f is FieldDef => Boolean(f && !f.computedFormula));
  }, [coll, node.fields]);

  const initialDraft = () => Object.fromEntries(fields.map((f) => [f.id, defaultFieldValue(f)]));
  const [draft, setDraft] = useState<Record<string, any>>(initialDraft);

  if (!coll || coll.dynamic || !fields.length) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const firstText = fields.find((f) => f.type === 'text');
    if (firstText && !String(draft[firstText.id] ?? '').trim()) return;
    onAddRecord(coll.id, draft);
    setDraft(initialDraft());
  };

  return (
    <CardShell title={node.title ?? `快速新增 · ${coll.name}`} subtitle={node.subtitle}>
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
                    [f.id]: isNumericFieldType(f.type) ? (e.target.value === '' ? 0 : toNumber(e.target.value)) : e.target.value,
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
const CalloutView: React.FC<{ spec: MorphAppSpec; node: CalloutNode }> = ({ spec, node }) => {
  const env = useMemo(() => buildFormulaEnv(spec), [spec]);
  const text = evaluateTemplate(node.body, env);
  const tone = node.tone ?? 'info';
  return (
    <div className={`animate-fade-up flex items-start gap-3 rounded-xl border p-4 text-xs leading-relaxed ${TONE_BADGE[tone]}`}>
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        {node.title && <div className="mb-0.5 font-semibold">{node.title}</div>}
        <div>{text}</div>
      </div>
    </div>
  );
};

export const A2UiSurface: React.FC<A2UiSurfaceProps> = ({ spec, actions }) => {
  const renderNode = (node: SurfaceNode) => {
    switch (node.type) {
      case 'kpi-row':
        return <KpiRowView key={node.id} spec={spec} node={node} />;
      case 'controls':
        return <ControlsView key={node.id} spec={spec} node={node} onUpdateVariable={actions.onUpdateVariable} />;
      case 'decision-matrix':
        return <DecisionMatrixView key={node.id} spec={spec} node={node} />;
      case 'data-table':
        return <DataTableView key={node.id} spec={spec} node={node} actions={actions} />;
      case 'kanban':
        return <KanbanView key={node.id} spec={spec} node={node} actions={actions} />;
      case 'card-grid':
        return <CardGridView key={node.id} spec={spec} node={node} actions={actions} />;
      case 'chart':
        return <ChartBlockView key={node.id} spec={spec} node={node} />;
      case 'quick-add':
        return <QuickAddView key={node.id} spec={spec} node={node} onAddRecord={actions.onAddRecord} />;
      case 'callout':
        return <CalloutView key={node.id} spec={spec} node={node} />;
      default:
        return null;
    }
  };

  return <div className="space-y-5">{spec.surface.map(renderNode)}</div>;
};
