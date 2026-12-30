import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarRange,
  CheckCircle2,
  Columns3,
  Info,
  Kanban,
  LayoutGrid,
  ListChecks,
  Plus,
  Sigma,
  Sparkles,
  Table2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ChartType,
  FieldDef,
  FieldType,
  MorphAppSpec,
  SurfaceNode,
} from '@shared/a2ui';
import { asIdentifier, isNumericFieldType, newSpecId } from '@shared/a2ui';
import {
  FORMULA_FUNCTION_DOCS,
  formatCellValue,
  tryEvaluateFormula,
  validateFormulaSyntax,
} from '@shared/formula';
import { buildFormulaEnv, resolveCollectionRecords } from '@shared/runtime';

/* ================================================================== */
/* 1. Visual Block Builder Modal (+ 添加区块)                           */
/* ================================================================== */

interface BlockBuilderModalProps {
  open: boolean;
  spec: MorphAppSpec | null;
  onClose: () => void;
  onAddBlock: (block: SurfaceNode, position: 'top' | 'bottom') => void;
}

type BuilderBlockKind =
  | 'chart'
  | 'pivot-summary'
  | 'timeline'
  | 'progress-list'
  | 'kanban'
  | 'card-grid'
  | 'data-table'
  | 'quick-add'
  | 'callout';

const BLOCK_CATALOG: Array<{
  kind: BuilderBlockKind;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  { kind: 'chart', label: '可视化图表', desc: '柱状/横向/折线/面积/环形/二维象限图', icon: <BarChart3 className="h-4 w-4" /> },
  { kind: 'pivot-summary', label: '分组透视汇总', desc: '按分类字段分组统计 COUNT/SUM/AVG 与占比', icon: <Sigma className="h-4 w-4" /> },
  { kind: 'timeline', label: '甘特时间轴', desc: '日期或周期排期条、今日参考线与进度填充', icon: <CalendarRange className="h-4 w-4" /> },
  { kind: 'progress-list', label: '目标进度列表', desc: '每条记录或公式目标的直观达成进度条', icon: <ListChecks className="h-4 w-4" /> },
  { kind: 'kanban', label: '拖拽看板', desc: '按状态列分组，支持拖拽流转与 WIP 提示', icon: <Kanban className="h-4 w-4" /> },
  { kind: 'card-grid', label: '卡片网格', desc: '适合方案对比与产品清单的响应式卡片视图', icon: <LayoutGrid className="h-4 w-4" /> },
  { kind: 'data-table', label: '明细数据表', desc: '可排序、可搜索、原位编辑、分页与导出 CSV', icon: <Table2 className="h-4 w-4" /> },
  { kind: 'quick-add', label: '快速新增表单', desc: '随手录入新记录，实时触发公式与图表重算', icon: <Plus className="h-4 w-4" /> },
  { kind: 'callout', label: '动态公式提示卡', desc: '支持 {{SUM(...)}} 模板插值的实时摘要提示', icon: <Info className="h-4 w-4" /> },
];

export const BlockBuilderModal: React.FC<BlockBuilderModalProps> = ({
  open,
  spec,
  onClose,
  onAddBlock,
}) => {
  const [kind, setKind] = useState<BuilderBlockKind>('pivot-summary');
  const [title, setTitle] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [groupField, setGroupField] = useState('');
  const [valueField, setValueField] = useState('');
  const [xField, setXField] = useState('');
  const [yField, setYField] = useState('');
  const [startField, setStartField] = useState('');
  const [endField, setEndField] = useState('');
  const [aggregate, setAggregate] = useState<'sum' | 'avg' | 'min' | 'max'>('sum');
  const [calloutBody, setCalloutBody] = useState('');
  const [position, setPosition] = useState<'top' | 'bottom'>('bottom');

  const collections = spec?.collections ?? [];
  const activeColl = collections.find((c) => c.id === collectionId) ?? collections[0];
  const numericFields = useMemo(
    () => (activeColl ? activeColl.fields.filter((f) => isNumericFieldType(f.type)) : []),
    [activeColl],
  );
  const categoricalFields = useMemo(
    () => (activeColl ? activeColl.fields.filter((f) => f.type === 'status' || f.type === 'tag' || f.type === 'text') : []),
    [activeColl],
  );
  const dateOrNumFields = useMemo(
    () => (activeColl ? activeColl.fields.filter((f) => f.type === 'date' || isNumericFieldType(f.type)) : []),
    [activeColl],
  );

  useEffect(() => {
    if (!open || !spec) return;
    setCollectionId(spec.collections[0]?.id ?? '');
    setTitle('');
    setPosition('bottom');
  }, [open, spec?.id]);

  useEffect(() => {
    if (!open || !activeColl) return;
    const cat = activeColl.fields.find((f) => f.type === 'status' || f.type === 'tag') ?? activeColl.fields[0];
    const nums = activeColl.fields.filter((f) => isNumericFieldType(f.type));
    const dates = activeColl.fields.filter((f) => f.type === 'date');
    setGroupField(cat?.id ?? '');
    setValueField(nums[0]?.id ?? '');
    setXField(nums[0]?.id ?? '');
    setYField(nums[1]?.id ?? nums[0]?.id ?? '');
    setStartField(dates[0]?.id ?? nums[0]?.id ?? '');
    setEndField(dates[1]?.id ?? '');
    setCalloutBody(
      nums[0]
        ? `当前共 {{COUNT(${activeColl.id})}} 条记录，${nums[0].label}合计 {{SUM(${activeColl.id}, ${nums[0].id})}}，均值 {{ROUND(AVG(${activeColl.id}, ${nums[0].id}), 1)}}。`
        : `当前共 {{COUNT(${activeColl.id})}} 条记录。`,
    );
  }, [open, activeColl?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !spec) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const coll = activeColl;
    if (kind !== 'callout' && !coll) return;

    let node: SurfaceNode | null = null;
    if (kind === 'callout') {
      node = {
        id: newSpecId('callout'),
        type: 'callout',
        title: title.trim() || '实时动态摘要',
        body: calloutBody.trim() || '暂无说明内容',
        tone: 'info',
      };
    } else if (kind === 'pivot-summary' && coll) {
      const gField = groupField || categoricalFields[0]?.id || coll.fields[0].id;
      const gLabel = coll.fields.find((f) => f.id === gField)?.label ?? gField;
      node = {
        id: newSpecId('pivot'),
        type: 'pivot-summary',
        title: title.trim() || `按「${gLabel}」分组透视汇总`,
        collectionId: coll.id,
        groupField: gField,
        aggregate,
        showPercent: true,
        ...(valueField ? { valueField } : {}),
      };
    } else if (kind === 'timeline' && coll) {
      const labelField = coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0].id;
      const resolvedStart = startField || dateOrNumFields[0]?.id;
      if (!resolvedStart) return;
      const resolvedEnd = endField && endField !== resolvedStart ? endField : undefined;
      const statusField = coll.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id;
      node = {
        id: newSpecId('timeline'),
        type: 'timeline',
        title: title.trim() || `${coll.name} · 甘特时间轴`,
        collectionId: coll.id,
        labelField,
        startField: resolvedStart,
        ...(resolvedEnd ? { endField: resolvedEnd } : {}),
        ...(statusField ? { statusField } : {}),
      };
    } else if (kind === 'chart' && coll) {
      const catField = groupField || coll.fields.find((f) => f.type === 'text')?.id || coll.fields[0].id;
      if (chartType === 'scatter' && numericFields.length >= 2) {
        const xf = xField || numericFields[0].id;
        const yf = yField || numericFields[1].id;
        const xLbl = coll.fields.find((f) => f.id === xf)?.label ?? xf;
        const yLbl = coll.fields.find((f) => f.id === yf)?.label ?? yf;
        node = {
          id: newSpecId('scatter'),
          type: 'chart',
          title: title.trim() || `${xLbl} vs ${yLbl} · 二维象限图`,
          chartType: 'scatter',
          collectionId: coll.id,
          categoryField: coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0].id,
          xField: xf,
          yField: yf,
          xLabel: xLbl,
          yLabel: yLbl,
          showQuadrants: true,
          series: [{ id: newSpecId('s'), label: yLbl, source: 'field', field: yf, aggregate: 'sum' }],
          height: 300,
        };
      } else {
        const vf = valueField || numericFields[0]?.id;
        const vLabel = vf ? coll.fields.find((f) => f.id === vf)?.label ?? vf : '记录数';
        node = {
          id: newSpecId('chart'),
          type: 'chart',
          title: title.trim() || `${vLabel} · 可视化分析`,
          chartType: chartType === 'scatter' ? 'bar' : chartType,
          collectionId: coll.id,
          categoryField: catField,
          series: [
            {
              id: newSpecId('s'),
              label: vLabel,
              source: 'field',
              ...(vf ? { field: vf, aggregate } : { aggregate: 'count' }),
              color: chartType === 'area' || chartType === 'line' ? '#2563eb' : '#059669',
            },
          ],
          height: 260,
        };
      }
    } else if (kind === 'progress-list' && coll) {
      const vf = valueField || numericFields[0]?.id;
      if (!vf) return;
      const labelField = coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0].id;
      node = {
        id: newSpecId('progress'),
        type: 'progress-list',
        title: title.trim() || `${coll.name} · 达成进度`,
        collectionId: coll.id,
        labelField,
        valueField: vf,
      };
    } else if (kind === 'kanban' && coll) {
      const stField =
        coll.fields.find((f) => f.id === groupField) ??
        coll.fields.find((f) => f.type === 'status' || f.type === 'tag') ??
        coll.fields[0];
      const opts = stField.options?.length ? stField.options : ['待处理', '进行中', '已完成'];
      node = {
        id: newSpecId('kanban'),
        type: 'kanban',
        title: title.trim() || `${coll.name} · 看板视图`,
        collectionId: coll.id,
        groupField: stField.id,
        columns: opts.map((k, i) => ({
          key: k,
          label: k,
          tone: (['neutral', 'info', 'success', 'warning'] as const)[i % 4],
        })),
        titleField: coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0].id,
        editable: !coll.dynamic,
      };
    } else if (kind === 'card-grid' && coll) {
      const titleField = coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0].id;
      const badgeField = coll.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id;
      node = {
        id: newSpecId('cards'),
        type: 'card-grid',
        title: title.trim() || `${coll.name} · 卡片视图`,
        collectionId: coll.id,
        titleField,
        ...(badgeField ? { badgeField, actionField: badgeField } : {}),
        ...(valueField ? { metricField: valueField } : {}),
      };
    } else if (kind === 'data-table' && coll) {
      node = {
        id: newSpecId('table'),
        type: 'data-table',
        title: title.trim() || `${coll.name} · 明细数据表`,
        collectionId: coll.id,
        sortable: true,
        filterable: true,
        editable: !coll.dynamic,
        exportable: true,
      };
    } else if (kind === 'quick-add' && coll && !coll.dynamic) {
      node = {
        id: newSpecId('quick_add'),
        type: 'quick-add',
        title: title.trim() || `快速新增 · ${coll.name}`,
        collectionId: coll.id,
        submitLabel: '添加记录',
      };
    }

    if (node) {
      onAddBlock(node, position);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-line bg-panel p-6 shadow-pop">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <Plus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink">可视化添加 A2UI 区块</h2>
              <p className="text-xs text-muted">直接向画布装配受控声明式组件，自动校验并生成时光机版本快照</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-panel-2 hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Block Kind Grid */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {BLOCK_CATALOG.map((item) => (
              <button
                key={item.kind}
                type="button"
                onClick={() => setKind(item.kind)}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                  kind === item.kind
                    ? 'border-accent bg-accent/10 text-accent shadow-sm'
                    : 'border-line bg-panel-2/40 text-ink hover:border-accent/50'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  {item.icon}
                  <span>{item.label}</span>
                </div>
                <p className="mt-1 text-[10.5px] leading-snug text-muted">{item.desc}</p>
              </button>
            ))}
          </div>

          {/* Config Fields */}
          <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-line bg-panel-2/30 p-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-ink">区块标题（留空将自动生成）</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：按状态分组汇总 / 成本与质量象限图"
                className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>

            {kind !== 'callout' && collections.length > 1 && (
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">目标数据集合</label>
                <select
                  value={activeColl?.id ?? ''}
                  onChange={(e) => setCollectionId(e.target.value)}
                  className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                >
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {kind === 'chart' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">图表类型</label>
                <select
                  value={chartType}
                  onChange={(e) => setChartType(e.target.value as ChartType)}
                  className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                >
                  <option value="bar">柱状对比图 (Bar)</option>
                  <option value="horizontal-bar">横向条形图 (Horizontal Bar)</option>
                  <option value="line">趋势折线图 (Line)</option>
                  <option value="area">渐变面积图 (Area)</option>
                  <option value="donut">占比环形图 (Donut)</option>
                  {numericFields.length >= 2 && <option value="scatter">二维散点象限图 (Scatter Quadrant)</option>}
                </select>
              </div>
            )}

            {kind === 'chart' && chartType === 'scatter' && numericFields.length >= 2 ? (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">X 轴数值字段</label>
                  <select
                    value={xField}
                    onChange={(e) => setXField(e.target.value)}
                    className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink"
                  >
                    {numericFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Y 轴数值字段</label>
                  <select
                    value={yField}
                    onChange={(e) => setYField(e.target.value)}
                    className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink"
                  >
                    {numericFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            ) : (
              <>
                {(kind === 'pivot-summary' || kind === 'chart' || kind === 'kanban') && activeColl && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink">
                      {kind === 'chart' ? '分类 / X 轴字段' : '分组字段'}
                    </label>
                    <select
                      value={groupField}
                      onChange={(e) => setGroupField(e.target.value)}
                      className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink"
                    >
                      {activeColl.fields.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label} ({f.type})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {(kind === 'pivot-summary' || kind === 'chart' || kind === 'progress-list' || kind === 'card-grid') &&
                  numericFields.length > 0 && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink">统计数值字段</label>
                      <select
                        value={valueField}
                        onChange={(e) => setValueField(e.target.value)}
                        className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink"
                      >
                        {numericFields.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label} ({f.type})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                {(kind === 'pivot-summary' || kind === 'chart') && numericFields.length > 0 && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink">聚合方式</label>
                    <select
                      value={aggregate}
                      onChange={(e) => setAggregate(e.target.value as 'sum' | 'avg' | 'min' | 'max')}
                      className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink"
                    >
                      <option value="sum">求和 (SUM)</option>
                      <option value="avg">均值 (AVG)</option>
                      <option value="max">最大值 (MAX)</option>
                      <option value="min">最小值 (MIN)</option>
                    </select>
                  </div>
                )}
              </>
            )}

            {kind === 'timeline' && dateOrNumFields.length > 0 && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">开始日期 / 起点字段</label>
                  <select
                    value={startField}
                    onChange={(e) => setStartField(e.target.value)}
                    className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink"
                  >
                    {dateOrNumFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label} ({f.type})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">结束日期 / 终点字段（可选）</label>
                  <select
                    value={endField}
                    onChange={(e) => setEndField(e.target.value)}
                    className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-ink"
                  >
                    <option value="">自动按默认工期估算</option>
                    {dateOrNumFields
                      .filter((f) => f.id !== startField)
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label} ({f.type})
                        </option>
                      ))}
                  </select>
                </div>
              </>
            )}

            {kind === 'callout' && (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-ink">
                  正文内容（支持 {'{{公式}}'} 实时动态插值）
                </label>
                <textarea
                  rows={3}
                  value={calloutBody}
                  onChange={(e) => setCalloutBody(e.target.value)}
                  className="w-full rounded-lg border border-line bg-panel p-2.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-ink">插入位置</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPosition('top')}
                  className={`flex-1 rounded-lg border py-1.5 text-xs font-medium ${
                    position === 'top' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-panel text-muted'
                  }`}
                >
                  画布顶部
                </button>
                <button
                  type="button"
                  onClick={() => setPosition('bottom')}
                  className={`flex-1 rounded-lg border py-1.5 text-xs font-medium ${
                    position === 'bottom' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-panel text-muted'
                  }`}
                >
                  画布底部
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line px-4 py-2 text-xs font-medium text-muted hover:text-ink"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={
                (kind === 'quick-add' && Boolean(activeColl?.dynamic)) ||
                (kind === 'progress-list' && numericFields.length === 0) ||
                (kind === 'timeline' && dateOrNumFields.length === 0)
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-5 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" /> 添加到画布
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ================================================================== */
/* 2. Visual Column & Computed Formula Builder Modal (+ 列)             */
/* ================================================================== */

interface ColumnBuilderModalProps {
  open: boolean;
  spec: MorphAppSpec | null;
  collectionId: string | null;
  onClose: () => void;
  onAddColumn: (collectionId: string, field: FieldDef) => void;
}

export const ColumnBuilderModal: React.FC<ColumnBuilderModalProps> = ({
  open,
  spec,
  collectionId,
  onClose,
  onAddColumn,
}) => {
  const [mode, setMode] = useState<'regular' | 'computed'>('computed');
  const [label, setLabel] = useState('');
  const [fieldType, setFieldType] = useState<FieldType>('number');
  const [optionsText, setOptionsText] = useState('待处理, 进行中, 已完成');
  const [formula, setFormula] = useState('');

  const coll = spec?.collections.find((c) => c.id === collectionId) ?? spec?.collections[0];

  useEffect(() => {
    if (!open || !coll) return;
    setLabel('');
    const firstNum = coll.fields.find((f) => isNumericFieldType(f.type));
    setFormula(firstNum ? `ROUND(row.${firstNum.id} * 12, 0)` : '100');
    setFieldType(firstNum?.type === 'currency' ? 'currency' : 'number');
  }, [open, coll?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const formulaValidation = useMemo(() => {
    if (mode !== 'computed') return { ok: true as const };
    return validateFormulaSyntax(formula);
  }, [mode, formula]);

  const livePreview = useMemo(() => {
    if (!open || !spec || !coll || mode !== 'computed' || !formulaValidation.ok) return null;
    const env = buildFormulaEnv(spec);
    const resolved = resolveCollectionRecords(spec, coll);
    const sampleRow = resolved[0];
    if (!sampleRow) return null;
    const res = tryEvaluateFormula(formula, { ...env, row: sampleRow });
    return { sampleRow, res };
  }, [open, spec, coll, mode, formula, formulaValidation.ok]);

  if (!open || !spec || !coll) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    if (!cleanLabel) return;
    if (mode === 'computed' && !formulaValidation.ok) return;

    const baseId = asIdentifier(cleanLabel, `col_${coll.fields.length + 1}`, false);
    let finalId = baseId;
    let n = 2;
    while (coll.fields.some((f) => f.id === finalId)) {
      finalId = `${baseId}_${n++}`;
    }

    const field: FieldDef = {
      id: finalId,
      label: cleanLabel,
      type: fieldType,
      ...(mode === 'computed' ? { computedFormula: formula.trim() } : {}),
      ...(mode === 'regular' && (fieldType === 'status' || fieldType === 'tag')
        ? {
            options: optionsText
              .split(/[,，]/)
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {}),
    };

    onAddColumn(coll.id, field);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-line bg-panel p-6 shadow-pop">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <Columns3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink">新增数据列 / 安全公式列</h2>
              <p className="text-xs text-muted">为「{coll.name}」新增字段，支持多遍依赖公式与实时首行试算</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-panel-2 hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-panel-2/60 p-1">
            <button
              type="button"
              onClick={() => setMode('computed')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === 'computed' ? 'bg-panel text-accent shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" /> 公式计算列
            </button>
            <button
              type="button"
              onClick={() => setMode('regular')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === 'regular' ? 'bg-panel text-accent shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" /> 普通可编辑列
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">列名称</label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={mode === 'computed' ? '例如：年度费用 / 利润率' : '例如：负责人 / 备注'}
                className="w-full rounded-lg border border-line bg-panel-2/40 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">显示格式</label>
              <select
                value={fieldType}
                onChange={(e) => setFieldType(e.target.value as FieldType)}
                className="w-full rounded-lg border border-line bg-panel-2/40 px-2.5 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="number">数值 (number)</option>
                <option value="currency">货币 (currency)</option>
                <option value="percent">百分比 (percent)</option>
                <option value="text">文本 (text)</option>
                {mode === 'regular' && <option value="status">状态选项 (status)</option>}
                {mode === 'regular' && <option value="tag">标签选项 (tag)</option>}
                {mode === 'regular' && <option value="date">日期 (date)</option>}
                {mode === 'regular' && <option value="boolean">勾选布尔 (boolean)</option>}
              </select>
            </div>
          </div>

          {mode === 'regular' && (fieldType === 'status' || fieldType === 'tag') && (
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">可选值（逗号分隔）</label>
              <input
                type="text"
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                className="w-full rounded-lg border border-line bg-panel-2/40 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
          )}

          {mode === 'computed' && (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">安全公式表达式</label>
                <textarea
                  rows={3}
                  value={formula}
                  onChange={(e) => setFormula(e.target.value)}
                  spellCheck={false}
                  placeholder="例如：ROUND(row.cost * 12, 0) 或 IF(row.score >= 90, '优秀', '待提升')"
                  className="w-full rounded-lg border border-line bg-panel-2/40 p-2.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>

              {/* Clickable Field Tokens */}
              <div className="space-y-1">
                <div className="text-[11px] text-muted">点击插入当前集合字段：</div>
                <div className="flex flex-wrap gap-1.5">
                  {coll.fields.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFormula((prev) => `${prev}${prev && !prev.endsWith(' ') && !prev.endsWith('(') ? ' ' : ''}row.${f.id}`)}
                      className="rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[10.5px] text-ink hover:border-accent hover:text-accent"
                    >
                      row.{f.id} <span className="font-sans text-faint">({f.label})</span>
                    </button>
                  ))}
                  {spec.variables.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setFormula((prev) => `${prev}${prev && !prev.endsWith(' ') && !prev.endsWith('(') ? ' ' : ''}vars.${v.id}`)}
                      className="rounded-md border border-accent/30 bg-accent/5 px-2 py-0.5 font-mono text-[10.5px] text-accent hover:bg-accent/15"
                    >
                      vars.{v.id}
                    </button>
                  ))}
                </div>
              </div>

              {/* Function Hints */}
              <div className="space-y-1">
                <div className="text-[11px] text-muted">常用函数速查：</div>
                <div className="flex flex-wrap gap-1">
                  {FORMULA_FUNCTION_DOCS.filter((d) => ['ROUND', 'IF', 'CLAMP', 'MAX_VAL', 'MIN_VAL', 'COALESCE', 'CONCAT', 'DAYS_BETWEEN', 'CONTAINS'].includes(d.name)).map(
                    (fn) => (
                      <button
                        key={fn.name}
                        type="button"
                        title={`${fn.signature} — ${fn.description}`}
                        onClick={() => setFormula((prev) => `${prev}${fn.name}(`)}
                        className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-muted hover:text-accent"
                      >
                        {fn.name}()
                      </button>
                    ),
                  )}
                </div>
              </div>

              {/* Validation & Live Preview */}
              <div
                className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                  formulaValidation.ok && livePreview?.res.ok !== false
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                }`}
              >
                {formulaValidation.ok && livePreview?.res.ok !== false ? (
                  <>
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-semibold">语法校验通过</div>
                      {livePreview && livePreview.res.ok && (
                        <div className="mt-0.5 font-mono text-[11px]">
                          首行试算结果：{formatCellValue(livePreview.res.value, fieldType)}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      {!formulaValidation.ok
                        ? formulaValidation.error
                        : livePreview && !livePreview.res.ok
                          ? livePreview.res.error
                          : '公式无效'}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line px-4 py-2 text-xs font-medium text-muted hover:text-ink"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!label.trim() || (mode === 'computed' && !formulaValidation.ok)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-5 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" /> 确认添加列
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
