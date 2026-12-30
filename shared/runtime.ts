/**
 * Reactive runtime evaluator for A2UI MorphAppSpec.
 *
 * Resolves dynamic collections (such as compound growth projections driven by
 * sliders), evaluates computed fields, applies global filters & highlight rules,
 * and computes decision-matrix scores + chart series.
 */

import {
  ChartNode,
  CollectionDef,
  ComparisonOperator,
  CompoundGeneratorConfig,
  CompoundProjectionDef,
  DecisionMatrixNode,
  HighlightRule,
  MorphAppSpec,
  PivotSummaryNode,
  ProgressListNode,
  TimelineNode,
  Tone,
  ViewFilterDef,
  isNumericFieldType,
} from './a2ui';
import {
  CollectionLike,
  FormulaEnv,
  evaluateFormula,
  formatCellValue,
  formatValue,
  toNumber,
  toNumberOrNull,
} from './formula';

export function buildVarsMap(spec: MorphAppSpec): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  for (const v of spec.variables) {
    out[v.id] = v.value;
  }
  return out;
}

export interface CompoundRow {
  [key: string]: unknown;
  id: string;
  year: number;
  label: string;
  principal: number;
  balance: number;
  gain: number;
  realBalance: number;
  annualGain: number;
}

export function computeCompoundSeries(
  cfg: Pick<CompoundGeneratorConfig, 'initialVar' | 'monthlyVar' | 'rateVar' | 'yearsVar' | 'inflationVar'>,
  vars: Record<string, unknown>,
): CompoundRow[] {
  const initial = Math.max(0, toNumber(vars[cfg.initialVar]));
  const monthly = Math.max(0, toNumber(vars[cfg.monthlyVar]));
  const annualRate = toNumber(vars[cfg.rateVar]) / 100;
  const years = Math.max(1, Math.min(60, Math.round(toNumber(vars[cfg.yearsVar]) || 10)));
  const inflation = cfg.inflationVar ? toNumber(vars[cfg.inflationVar]) / 100 : 0;

  const monthlyRate = annualRate / 12;
  const rows: CompoundRow[] = [];
  let balance = initial;
  let principal = initial;
  let prevBalance = initial;

  for (let year = 1; year <= years; year++) {
    for (let m = 0; m < 12; m++) {
      balance = balance * (1 + monthlyRate) + monthly;
      principal += monthly;
    }
    const gain = balance - principal;
    const realBalance = inflation > -0.99 ? balance / Math.pow(1 + inflation, year) : balance;
    const annualGain = balance - prevBalance - monthly * 12;
    prevBalance = balance;
    rows.push({
      id: `yr_${year}`,
      year,
      label: `第 ${year} 年`,
      principal: Math.round(principal),
      balance: Math.round(balance),
      gain: Math.round(gain),
      realBalance: Math.round(realBalance),
      annualGain: Math.round(annualGain),
    });
  }
  return rows;
}

export function resolveCollectionRecords(
  spec: MorphAppSpec,
  collection: CollectionDef,
  vars?: Record<string, unknown>,
): Array<Record<string, any>> {
  const vMap = vars ?? buildVarsMap(spec);
  const baseRecords: Array<Record<string, any>> = collection.dynamic?.kind === 'compound'
    ? computeCompoundSeries(collection.dynamic, vMap)
    : collection.records;

  const computedFields = collection.fields.filter((f) => Boolean(f.computedFormula));
  if (!computedFields.length) return baseRecords;

  // Build collections map for cross-collection references (shallow, using base records to avoid infinite loops)
  const collectionsMap: Record<string, CollectionLike> = {};
  for (const c of spec.collections) {
    collectionsMap[c.id] = {
      id: c.id,
      fields: c.fields,
      records: c.id === collection.id ? baseRecords : c.dynamic?.kind === 'compound'
        ? computeCompoundSeries(c.dynamic, vMap)
        : c.records,
    };
  }

  return baseRecords.map((row) => {
    const next: Record<string, any> = { ...row };
    // Multi-pass evaluation (up to 3 passes) so computed fields can reference other computed fields regardless of declaration order.
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (const f of computedFields) {
        if (!f.computedFormula) continue;
        const val = evaluateFormula(f.computedFormula, {
          vars: vMap,
          row: next,
          collections: collectionsMap,
        });
        if (next[f.id] !== val) {
          next[f.id] = val;
          changed = true;
        }
      }
      if (!changed) break;
    }
    return next;
  });
}

export function buildFormulaEnv(spec: MorphAppSpec, options?: { applyFilter?: boolean }): FormulaEnv {
  const applyFilter = options?.applyFilter !== false;
  const vars = buildVarsMap(spec);
  const collections: Record<string, CollectionLike> = {};
  for (const c of spec.collections) {
    const resolved = resolveCollectionRecords(spec, c, vars);
    const records = applyFilter && spec.filter
      ? resolved.filter((r) => matchesViewFilter(r, spec.filter, c.id))
      : resolved;
    collections[c.id] = {
      id: c.id,
      fields: c.fields,
      records,
    };
  }
  return { vars, collections };
}

export function compareOperator(left: unknown, op: ComparisonOperator, right: unknown): boolean {
  const nl = toNumberOrNull(left);
  const nr = toNumberOrNull(right);
  if (nl !== null && nr !== null) {
    switch (op) {
      case '>': return nl > nr;
      case '<': return nl < nr;
      case '>=': return nl >= nr;
      case '<=': return nl <= nr;
      case '==': return nl === nr;
      case '!=': return nl !== nr;
    }
  }
  const sl = String(left ?? '').trim().toLowerCase();
  const sr = String(right ?? '').trim().toLowerCase();
  switch (op) {
    case '>': return sl > sr;
    case '<': return sl < sr;
    case '>=': return sl >= sr;
    case '<=': return sl <= sr;
    case '==': return sl === sr;
    case '!=': return sl !== sr;
  }
}

export function matchesViewFilter(record: Record<string, any>, filter: ViewFilterDef | undefined, collectionId: string): boolean {
  if (!filter || filter.collectionId !== collectionId) return true;
  const val = record[filter.field];
  if (filter.operator === 'contains') {
    return String(val ?? '').toLowerCase().includes(String(filter.value ?? '').toLowerCase());
  }
  return compareOperator(val, filter.operator, filter.value);
}

export function matchCellHighlight(
  spec: MorphAppSpec,
  collectionId: string,
  fieldId: string,
  cellValue: unknown,
  vars?: Record<string, unknown>,
): HighlightRule | null {
  const vMap = vars ?? buildVarsMap(spec);
  for (const rule of spec.highlights) {
    if (rule.collectionId !== collectionId || rule.field !== fieldId) continue;
    const target = rule.varRef ? vMap[rule.varRef] : rule.value;
    if (target === undefined) continue;
    if (compareOperator(cellValue, rule.operator, target)) return rule;
  }
  return null;
}

export interface RankedMatrixRow {
  record: Record<string, any>;
  label: string;
  weightedScore: number;
  rank: number;
  breakdown: Array<{
    field: string;
    label: string;
    rawValue: number;
    normalizedWeight: number;
    contribution: number;
    direction: 'higher' | 'lower';
  }>;
}

export function evaluateDecisionMatrix(
  spec: MorphAppSpec,
  node: DecisionMatrixNode,
): RankedMatrixRow[] {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  if (!coll) return [];
  const vars = buildVarsMap(spec);
  const records = resolveCollectionRecords(spec, coll, vars).filter((r) =>
    matchesViewFilter(r, spec.filter, coll.id),
  );

  const weights = node.criteria.map((c) => Math.max(0, toNumber(vars[c.weightVarId])));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  // Determine per-criterion bounds for normalization (higher-is-better and lower-is-better)
  const boundsByField = new Map<string, { min: number; max: number; scale: number }>();
  for (const c of node.criteria) {
    const vals = records.map((r) => toNumber(r[c.field]));
    const minVal = vals.length ? Math.min(...vals) : 0;
    const maxVal = vals.length ? Math.max(...vals) : 10;
    const scale = maxVal > 100 ? maxVal : maxVal <= 10 ? 10 : 100;
    boundsByField.set(c.field, { min: minVal, max: maxVal, scale });
  }

  const scored: RankedMatrixRow[] = records.map((record) => {
    let total = 0;
    const breakdown = node.criteria.map((c, idx) => {
      const rawValue = toNumber(record[c.field]);
      const direction: 'higher' | 'lower' = c.direction === 'lower' ? 'lower' : 'higher';
      const bounds = boundsByField.get(c.field) ?? { min: 0, max: 100, scale: 100 };
      let pctScore: number;
      if (direction === 'lower') {
        const span = bounds.max - bounds.min;
        pctScore = span <= 0 ? 100 : Math.max(0, Math.min(100, ((bounds.max - rawValue) / span) * 100));
      } else {
        pctScore = Math.max(0, Math.min(100, (rawValue / bounds.scale) * 100));
      }
      const normalizedWeight = weights[idx] / totalWeight;
      const contribution = pctScore * normalizedWeight;
      total += contribution;
      return {
        field: c.field,
        label: c.label ?? c.field,
        rawValue,
        normalizedWeight,
        contribution: Math.round(contribution * 10) / 10,
        direction,
      };
    });
    return {
      record,
      label: String(record[node.labelField] ?? record.id),
      weightedScore: Math.round(total * 10) / 10,
      rank: 1,
      breakdown,
    };
  });

  scored.sort((a, b) => b.weightedScore - a.weightedScore);
  scored.forEach((row, idx) => {
    row.rank = idx + 1;
  });
  return scored;
}

export interface EvaluatedProgressItem {
  id: string;
  label: string;
  current: number;
  target: number;
  percent: number;
  unit?: string;
  subtitle?: string;
  tone: Tone;
}

export function evaluateProgressList(spec: MorphAppSpec, node: ProgressListNode): EvaluatedProgressItem[] {
  const env = buildFormulaEnv(spec);
  if (node.items?.length) {
    return node.items.map((item, idx) => {
      const current = toNumber(evaluateFormula(item.currentFormula, env));
      const target = Math.max(0.0001, toNumber(evaluateFormula(item.targetFormula, env)));
      const percent = Math.max(0, Math.min(100, Math.round((current / target) * 1000) / 10));
      const tone: Tone = item.tone ?? (percent >= 100 ? 'success' : percent >= 60 ? 'accent' : percent >= 30 ? 'warning' : 'danger');
      return {
        id: item.id ?? `prog_${idx + 1}`,
        label: item.label,
        current,
        target,
        percent,
        unit: item.unit,
        subtitle: item.subtitle,
        tone,
      };
    });
  }

  if (!node.collectionId || !node.labelField || !node.valueField) return [];
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  if (!coll) return [];
  const vars = buildVarsMap(spec);
  const records = resolveCollectionRecords(spec, coll, vars).filter((r) =>
    matchesViewFilter(r, spec.filter, coll.id),
  );
  const fallbackTarget = node.targetVarId
    ? toNumber(vars[node.targetVarId])
    : node.targetValue ?? Math.max(...records.map((r) => toNumber(r[node.valueField!])), 100);

  return records.map((r, idx) => {
    const current = toNumber(r[node.valueField!]);
    const targetRaw = node.targetField ? toNumber(r[node.targetField]) : fallbackTarget;
    const target = Math.max(0.0001, targetRaw > 0 ? targetRaw : 100);
    const percent = Math.max(0, Math.min(100, Math.round((current / target) * 1000) / 10));
    const tone: Tone = percent >= 100 ? 'success' : percent >= 60 ? 'accent' : percent >= 30 ? 'warning' : 'danger';
    return {
      id: String(r.id ?? `prog_${idx + 1}`),
      label: String(r[node.labelField!] ?? r.id ?? `项目 ${idx + 1}`),
      current,
      target,
      percent,
      unit: node.unit,
      tone,
    };
  });
}

export interface EvaluatedPivotRow {
  group: string;
  count: number;
  countShare: number;
  sum: number;
  avg: number;
  min: number;
  max: number;
  metricValue: number;
  metricShare: number;
}

export interface EvaluatedPivotSummary {
  groupField: string;
  groupLabel: string;
  valueField?: string;
  valueLabel?: string;
  valueType: string;
  aggregate: 'sum' | 'avg' | 'min' | 'max';
  totalCount: number;
  totalValue: number;
  rows: EvaluatedPivotRow[];
}

export function evaluatePivotSummary(spec: MorphAppSpec, node: PivotSummaryNode): EvaluatedPivotSummary {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  const groupDef = coll?.fields.find((f) => f.id === node.groupField);
  const valueDef = node.valueField ? coll?.fields.find((f) => f.id === node.valueField) : undefined;
  const agg = node.aggregate ?? 'sum';

  if (!coll || !groupDef) {
    return {
      groupField: node.groupField,
      groupLabel: node.groupField,
      valueType: 'number',
      aggregate: agg,
      totalCount: 0,
      totalValue: 0,
      rows: [],
    };
  }

  const vars = buildVarsMap(spec);
  const records = resolveCollectionRecords(spec, coll, vars).filter((r) =>
    matchesViewFilter(r, spec.filter, coll.id),
  );

  const buckets = new Map<string, Array<Record<string, any>>>();
  for (const r of records) {
    const key = String(r[node.groupField] ?? '未分类').trim() || '未分类';
    const list = buckets.get(key);
    if (list) list.push(r);
    else buckets.set(key, [r]);
  }

  const totalCount = records.length;
  const prelim = Array.from(buckets.entries()).map(([group, list]) => {
    const nums = valueDef
      ? list.map((r) => toNumberOrNull(r[valueDef.id])).filter((n): n is number => n !== null)
      : [];
    const sum = nums.reduce((a, b) => a + b, 0);
    const avg = nums.length ? sum / nums.length : 0;
    const min = nums.length ? Math.min(...nums) : 0;
    const max = nums.length ? Math.max(...nums) : 0;
    const metricValue = valueDef
      ? agg === 'sum'
        ? sum
        : agg === 'avg'
          ? avg
          : agg === 'min'
            ? min
            : max
      : list.length;
    return {
      group,
      count: list.length,
      countShare: totalCount > 0 ? Math.round((list.length / totalCount) * 1000) / 10 : 0,
      sum: Math.round(sum * 100) / 100,
      avg: Math.round(avg * 100) / 100,
      min: Math.round(min * 100) / 100,
      max: Math.round(max * 100) / 100,
      metricValue: Math.round(metricValue * 100) / 100,
      metricShare: 0,
    };
  });

  const totalMetricAbs = prelim.reduce((acc, r) => acc + Math.max(0, r.metricValue), 0);
  const maxMetricAbs = Math.max(...prelim.map((r) => Math.abs(r.metricValue)), 1);
  for (const row of prelim) {
    row.metricShare =
      agg === 'sum' && totalMetricAbs > 0
        ? Math.round((Math.max(0, row.metricValue) / totalMetricAbs) * 1000) / 10
        : Math.round((Math.abs(row.metricValue) / maxMetricAbs) * 1000) / 10;
  }

  prelim.sort((a, b) => b.metricValue - a.metricValue || b.count - a.count);

  const totalValue = valueDef
    ? Math.round(prelim.reduce((acc, r) => acc + r.sum, 0) * 100) / 100
    : totalCount;

  return {
    groupField: groupDef.id,
    groupLabel: groupDef.label,
    valueField: valueDef?.id,
    valueLabel: valueDef?.label,
    valueType: valueDef?.type ?? 'number',
    aggregate: agg,
    totalCount,
    totalValue,
    rows: prelim,
  };
}

export interface EvaluatedTimelineItem {
  id: string;
  label: string;
  startRaw: string;
  endRaw: string;
  startNum: number;
  endNum: number;
  leftPct: number;
  widthPct: number;
  durationDays: number;
  status?: string;
  owner?: string;
  progress?: number;
  tone: Tone;
}

export interface EvaluatedTimeline {
  mode: 'date' | 'numeric';
  minNum: number;
  maxNum: number;
  ticks: Array<{ pct: number; label: string }>;
  todayPct: number | null;
  items: EvaluatedTimelineItem[];
}

function inferStatusTone(status: string | undefined): Tone {
  if (!status) return 'accent';
  const s = status.toLowerCase();
  if (/完成|done|已发布|已上线|通过|正常|达标/.test(s)) return 'success';
  if (/阻塞|风险|延期|超支|高危|block|delay|risk/.test(s)) return 'danger';
  if (/评审|待确认|待对比|预警|review|pending|warning/.test(s)) return 'warning';
  if (/进行|开发|执行|doing|progress|active/.test(s)) return 'info';
  return 'neutral';
}

export function evaluateTimeline(spec: MorphAppSpec, node: TimelineNode): EvaluatedTimeline {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  if (!coll) return { mode: 'date', minNum: 0, maxNum: 1, ticks: [], todayPct: null, items: [] };

  const vars = buildVarsMap(spec);
  const records = resolveCollectionRecords(spec, coll, vars).filter((r) =>
    matchesViewFilter(r, spec.filter, coll.id),
  );
  if (!records.length) return { mode: 'date', minNum: 0, maxNum: 1, ticks: [], todayPct: null, items: [] };

  const startDef = coll.fields.find((f) => f.id === node.startField);
  const sampleStarts = records.map((r) => r[node.startField]);
  const isDateMode =
    startDef?.type === 'date' ||
    sampleStarts.some((v) => typeof v === 'string' && /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(v.trim()));

  const DAY_MS = 86_400_000;
  const parsedItems = records.map((r, idx) => {
    const label = String(r[node.labelField] ?? r.id ?? `里程碑 ${idx + 1}`);
    const status = node.statusField ? String(r[node.statusField] ?? '') : undefined;
    const owner = node.ownerField ? String(r[node.ownerField] ?? '') : undefined;
    const progress = node.progressField ? Math.max(0, Math.min(100, toNumber(r[node.progressField]))) : undefined;

    if (isDateMode) {
      const startStr = String(r[node.startField] ?? '').trim();
      const sMs = Date.parse(startStr);
      const startNum = Number.isNaN(sMs) ? Date.now() + idx * 2 * DAY_MS : sMs;
      let endNum = startNum + DAY_MS;
      if (node.endField && r[node.endField]) {
        const eMs = Date.parse(String(r[node.endField]).trim());
        if (!Number.isNaN(eMs)) endNum = Math.max(startNum + DAY_MS, eMs + DAY_MS);
      } else if (node.durationField) {
        const dur = Math.max(1, toNumber(r[node.durationField]) || 1);
        endNum = startNum + dur * DAY_MS;
      }
      const durationDays = Math.max(1, Math.round((endNum - startNum) / DAY_MS));
      const startRaw = new Date(startNum).toISOString().slice(0, 10);
      const endRaw = new Date(endNum - DAY_MS).toISOString().slice(0, 10);
      return {
        id: String(r.id ?? `tl_${idx + 1}`),
        label,
        startRaw,
        endRaw,
        startNum,
        endNum,
        durationDays,
        status,
        owner,
        progress,
        tone: inferStatusTone(status),
      };
    }

    const startNum = toNumber(r[node.startField]);
    let endNum = startNum + 1;
    if (node.endField && r[node.endField] !== undefined) {
      endNum = Math.max(startNum + 1, toNumber(r[node.endField]));
    } else if (node.durationField) {
      endNum = startNum + Math.max(1, toNumber(r[node.durationField]) || 1);
    }
    const durationDays = Math.max(1, Math.round(endNum - startNum));
    return {
      id: String(r.id ?? `tl_${idx + 1}`),
      label,
      startRaw: `D${startNum}`,
      endRaw: `D${endNum}`,
      startNum,
      endNum,
      durationDays,
      status,
      owner,
      progress,
      tone: inferStatusTone(status),
    };
  });

  parsedItems.sort((a, b) => a.startNum - b.startNum);
  const minNum = Math.min(...parsedItems.map((i) => i.startNum));
  const maxNum = Math.max(...parsedItems.map((i) => i.endNum), minNum + (isDateMode ? DAY_MS : 1));
  const span = Math.max(1, maxNum - minNum);

  const items: EvaluatedTimelineItem[] = parsedItems.map((item) => {
    const leftPct = Math.max(0, Math.min(96, ((item.startNum - minNum) / span) * 100));
    const widthPct = Math.max(4, Math.min(100 - leftPct, ((item.endNum - item.startNum) / span) * 100));
    return { ...item, leftPct, widthPct };
  });

  const tickCount = 4;
  const ticks: Array<{ pct: number; label: string }> = [];
  for (let i = 0; i <= tickCount; i++) {
    const pct = (i / tickCount) * 100;
    const val = minNum + (span * i) / tickCount;
    const label = isDateMode
      ? new Date(val).toISOString().slice(5, 10)
      : `D${Math.round(val)}`;
    ticks.push({ pct, label });
  }

  let todayPct: number | null = null;
  if (isDateMode) {
    const nowMs = Date.now();
    if (nowMs >= minNum && nowMs <= maxNum) {
      todayPct = ((nowMs - minNum) / span) * 100;
    }
  }

  return { mode: isDateMode ? 'date' : 'numeric', minNum, maxNum, ticks, todayPct, items };
}

export interface ScatterPoint {
  id: string;
  label: string;
  x: number;
  y: number;
  size: number;
  color: string;
  group?: string;
}

export interface EvaluatedScatterData {
  xLabel: string;
  yLabel: string;
  xMedian: number;
  yMedian: number;
  showQuadrants: boolean;
  points: ScatterPoint[];
}

export function evaluateScatterData(spec: MorphAppSpec, node: ChartNode): EvaluatedScatterData {
  const coll = spec.collections.find((c) => c.id === node.collectionId);
  if (!coll || !node.xField || !node.yField) {
    return {
      xLabel: node.xLabel ?? 'X',
      yLabel: node.yLabel ?? 'Y',
      xMedian: 0,
      yMedian: 0,
      showQuadrants: node.showQuadrants !== false,
      points: [],
    };
  }
  const vars = buildVarsMap(spec);
  const records = resolveCollectionRecords(spec, coll, vars).filter((r) =>
    matchesViewFilter(r, spec.filter, coll.id),
  );
  const labelField = node.categoryField ?? coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0].id;
  const groupField = coll.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id;
  const groupColorMap = new Map<string, string>();
  const getColor = (group: string | undefined, idx: number) => {
    if (!group) return DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
    const existing = groupColorMap.get(group);
    if (existing) return existing;
    const assigned = DEFAULT_PALETTE[groupColorMap.size % DEFAULT_PALETTE.length];
    groupColorMap.set(group, assigned);
    return assigned;
  };

  const points: ScatterPoint[] = records.map((r, idx) => {
    const group = groupField ? String(r[groupField] ?? '') : undefined;
    return {
      id: String(r.id ?? `pt_${idx + 1}`),
      label: String(r[labelField] ?? r.id ?? `#${idx + 1}`),
      x: toNumber(r[node.xField!]),
      y: toNumber(r[node.yField!]),
      size: node.sizeField ? Math.max(1, toNumber(r[node.sizeField])) : 1,
      color: getColor(group, idx),
      group,
    };
  });

  const medianOf = (arr: number[]) => {
    if (!arr.length) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };

  return {
    xLabel: node.xLabel ?? coll.fields.find((f) => f.id === node.xField)?.label ?? node.xField,
    yLabel: node.yLabel ?? coll.fields.find((f) => f.id === node.yField)?.label ?? node.yField,
    xMedian: Math.round(medianOf(points.map((p) => p.x)) * 100) / 100,
    yMedian: Math.round(medianOf(points.map((p) => p.y)) * 100) / 100,
    showQuadrants: node.showQuadrants !== false,
    points,
  };
}

export interface EvaluatedChartData {
  categories: string[];
  series: Array<{
    id: string;
    label: string;
    color: string;
    values: number[];
  }>;
}

const DEFAULT_PALETTE = ['#059669', '#2563eb', '#d97706', '#e11d48', '#7c3aed', '#0891b2'];

export function evaluateChartData(spec: MorphAppSpec, node: ChartNode): EvaluatedChartData {
  const vars = buildVarsMap(spec);

  // Projection-only chart
  const projectionSeries = node.series.filter((s) => s.source === 'projection' && s.projection);
  if (projectionSeries.length && !node.collectionId) {
    const firstProj = projectionSeries[0].projection as CompoundProjectionDef;
    const baseRows = computeCompoundSeries(firstProj, vars);
    const categories = baseRows.map((r) => r.label);
    return {
      categories,
      series: projectionSeries.map((s, idx) => {
        const proj = s.projection as CompoundProjectionDef;
        const rows = computeCompoundSeries(proj, vars);
        return {
          id: s.id,
          label: s.label,
          color: s.color ?? DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length],
          values: rows.map((r) => r[proj.metric]),
        };
      }),
    };
  }

  const coll = spec.collections.find((c) => c.id === node.collectionId);
  if (!coll || !node.categoryField) return { categories: [], series: [] };

  const records = resolveCollectionRecords(spec, coll, vars).filter((r) =>
    matchesViewFilter(r, spec.filter, coll.id),
  );

  // Group records by categoryField preserving insertion order
  const groups = new Map<string, Array<Record<string, any>>>();
  for (const r of records) {
    const key = String(r[node.categoryField] ?? '未分类');
    const bucket = groups.get(key);
    if (bucket) bucket.push(r);
    else groups.set(key, [r]);
  }
  const categories = Array.from(groups.keys());

  const series = node.series.map((s, idx) => {
    const agg = s.aggregate ?? 'sum';
    const values = categories.map((cat) => {
      const bucket = groups.get(cat) ?? [];
      if (agg === 'count') return bucket.length;
      const fieldId = s.field;
      if (!fieldId) return 0;
      const nums = bucket.map((r) => toNumberOrNull(r[fieldId])).filter((n): n is number => n !== null);
      if (!nums.length) return 0;
      if (agg === 'sum') return Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100;
      if (agg === 'avg') return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
      if (agg === 'min') return Math.min(...nums);
      return Math.max(...nums);
    });
    return {
      id: s.id,
      label: s.label,
      color: s.color ?? DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length],
      values,
    };
  });

  return { categories, series };
}

export function summarizeAppStateForAgent(spec: MorphAppSpec): Record<string, any> {
  const env = buildFormulaEnv(spec);
  const kpis: Array<{ label: string; value: any; formula: string }> = [];
  const progressLists: Array<{ title: string; items: EvaluatedProgressItem[] }> = [];
  const pivotSummaries: Array<{ title: string; summary: EvaluatedPivotSummary }> = [];
  for (const node of spec.surface) {
    if (node.type === 'kpi-row') {
      for (const item of node.items) {
        kpis.push({
          label: item.label,
          formula: item.formula,
          value: evaluateFormula(item.formula, env),
        });
      }
    } else if (node.type === 'progress-list') {
      progressLists.push({
        title: node.title ?? node.id,
        items: evaluateProgressList(spec, node),
      });
    } else if (node.type === 'pivot-summary') {
      pivotSummaries.push({
        title: node.title ?? node.id,
        summary: evaluatePivotSummary(spec, node),
      });
    }
  }
  return {
    id: spec.id,
    version: spec.version,
    title: spec.title,
    domain: spec.domain,
    themeAccent: spec.themeAccent,
    variables: Object.fromEntries(spec.variables.map((v) => [v.id, { label: v.label, value: v.value, unit: v.unit }])),
    kpis,
    ...(progressLists.length ? { progressLists } : {}),
    ...(pivotSummaries.length ? { pivotSummaries } : {}),
    highlightCount: spec.highlights.length,
    highlights: spec.highlights,
    filter: spec.filter ?? null,
    collections: spec.collections.map((c) => {
      const records = resolveCollectionRecords(spec, c, env.vars as Record<string, unknown>);
      const filteredRecords = spec.filter
        ? records.filter((r) => matchesViewFilter(r, spec.filter, c.id))
        : records;
      return {
        id: c.id,
        name: c.name,
        recordCount: filteredRecords.length,
        totalRecordCount: records.length,
        fields: c.fields.map((f) => ({ id: f.id, label: f.label, type: f.type, computed: Boolean(f.computedFormula) })),
        records: filteredRecords.slice(0, 50),
      };
    }),
    surfaceBlocks: spec.surface.map((n) => ({ id: n.id, type: n.type, title: n.title })),
  };
}

export function generateMarkdownReport(spec: MorphAppSpec): string {
  const env = buildFormulaEnv(spec);
  const vars = buildVarsMap(spec);
  const lines: string[] = [];
  lines.push(`# ${spec.title}`);
  if (spec.subtitle) lines.push('', `> ${spec.subtitle}`);
  lines.push('', `- **版本**: A2UI v${spec.version} | **领域**: ${spec.domain} | **更新时间**: ${spec.updatedAt}`);
  if (spec.filter) {
    lines.push(`- **当前筛选**: ${spec.filter.label ?? `${spec.filter.field} ${spec.filter.operator} ${String(spec.filter.value)}`}`);
  }

  // KPIs
  const kpiNodes = spec.surface.filter((n) => n.type === 'kpi-row');
  if (kpiNodes.length) {
    lines.push('', '## 核心指标');
    for (const node of kpiNodes) {
      if (node.type !== 'kpi-row') continue;
      for (const item of node.items) {
        const val = evaluateFormula(item.formula, env);
        lines.push(`- **${item.label}**: ${formatValue(val, item.format, item.unit)}`);
      }
    }
  }

  // Variables
  if (spec.variables.length) {
    lines.push('', '## 交互参数');
    for (const v of spec.variables) {
      lines.push(`- **${v.label}** (\`${v.id}\`): ${String(v.value)}${v.unit ? ` ${v.unit}` : ''}`);
    }
  }

  // Decision matrices, progress lists, pivot summaries
  for (const node of spec.surface) {
    if (node.type === 'decision-matrix') {
      const ranked = evaluateDecisionMatrix(spec, node);
      lines.push('', `## ${node.title ?? '加权决策排名'}`);
      for (const row of ranked) {
        lines.push(`${row.rank}. **${row.label}** — ${row.weightedScore.toFixed(1)} / 100`);
      }
    } else if (node.type === 'progress-list') {
      const items = evaluateProgressList(spec, node);
      lines.push('', `## ${node.title ?? '进度追踪'}`);
      for (const item of items) {
        lines.push(`- **${item.label}**: ${item.current} / ${item.target}${item.unit ? ` ${item.unit}` : ''} (${item.percent}%)`);
      }
    } else if (node.type === 'pivot-summary') {
      const pivot = evaluatePivotSummary(spec, node);
      lines.push('', `## ${node.title ?? `${pivot.groupLabel} 分组汇总`}`);
      lines.push(`| ${pivot.groupLabel} | 记录数 | 占比 |${pivot.valueLabel ? ` ${pivot.valueLabel} (${pivot.aggregate.toUpperCase()}) |` : ''}`);
      lines.push(`| --- | --- | --- |${pivot.valueLabel ? ' --- |' : ''}`);
      for (const row of pivot.rows) {
        lines.push(
          `| ${row.group.replace(/\|/g, '\\|')} | ${row.count} | ${row.countShare}% |${
            pivot.valueLabel ? ` ${formatCellValue(row.metricValue, pivot.valueType)} |` : ''
          }`,
        );
      }
    }
  }

  // Collections as Markdown tables
  for (const coll of spec.collections) {
    const records = resolveCollectionRecords(spec, coll, vars).filter((r) => matchesViewFilter(r, spec.filter, coll.id));
    lines.push('', `## ${coll.name} (${records.length} 条)`);
    if (!records.length) {
      lines.push('_暂无记录_');
      continue;
    }
    const headers = coll.fields.map((f) => f.label.replace(/\|/g, '\\|'));
    lines.push(`| ${headers.join(' | ')} |`);
    lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
    for (const rec of records) {
      const cells = coll.fields.map((f) => formatCellValue(rec[f.id], f.type).replace(/\|/g, '\\|').replace(/\n/g, ' '));
      lines.push(`| ${cells.join(' | ')} |`);
    }
  }

  return lines.join('\n');
}

export function findPrimaryNumericField(coll: CollectionDef): string | undefined {
  return coll.fields.find((f) => isNumericFieldType(f.type) && !f.computedFormula)?.id
    ?? coll.fields.find((f) => isNumericFieldType(f.type))?.id;
}

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ACCENT_HEX: Record<string, string> = {
  emerald: '#059669',
  cobalt: '#2563eb',
  violet: '#7c3aed',
  amber: '#d97706',
  rose: '#e11d48',
  slate: '#334155',
};

/**
 * Generates a print-ready, zero-dependency standalone HTML report snapshot of the active micro-app.
 * Strictly escapes every dynamic string to prevent HTML/XSS injection.
 */
export function generateStandaloneHtmlReport(spec: MorphAppSpec): string {
  const env = buildFormulaEnv(spec);
  const vars = buildVarsMap(spec);
  const accent = ACCENT_HEX[spec.themeAccent] ?? '#059669';
  const sections: string[] = [];

  for (const node of spec.surface) {
    if (node.type === 'kpi-row') {
      const cards = node.items
        .map((item) => {
          const val = formatValue(evaluateFormula(item.formula, env), item.format, item.unit);
          return `<div class="kpi"><div class="kpi-label">${escapeHtml(item.label)}</div><div class="kpi-val">${escapeHtml(val)}</div>${
            item.subtitle ? `<div class="kpi-sub">${escapeHtml(item.subtitle)}</div>` : ''
          }</div>`;
        })
        .join('');
      sections.push(`<section class="block">${node.title ? `<h2>${escapeHtml(node.title)}</h2>` : ''}<div class="kpi-grid">${cards}</div></section>`);
    } else if (node.type === 'decision-matrix') {
      const ranked = evaluateDecisionMatrix(spec, node);
      const rows = ranked
        .map(
          (r) =>
            `<div class="rank-row"><div class="rank-head"><strong>#${r.rank} ${escapeHtml(r.label)}</strong><span class="mono">${r.weightedScore.toFixed(1)} / 100</span></div><div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, Math.min(100, r.weightedScore))}%"></div></div></div>`,
        )
        .join('');
      sections.push(`<section class="block"><h2>${escapeHtml(node.title ?? '加权决策排名')}</h2>${rows}</section>`);
    } else if (node.type === 'progress-list') {
      const items = evaluateProgressList(spec, node);
      const rows = items
        .map(
          (it) =>
            `<div class="rank-row"><div class="rank-head"><strong>${escapeHtml(it.label)}</strong><span class="mono">${escapeHtml(formatValue(it.current, 'number'))} / ${escapeHtml(formatValue(it.target, 'number'))}${it.unit ? ` ${escapeHtml(it.unit)}` : ''} (${it.percent}%)</span></div><div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, Math.min(100, it.percent))}%"></div></div></div>`,
        )
        .join('');
      sections.push(`<section class="block"><h2>${escapeHtml(node.title ?? '目标与进度追踪')}</h2>${rows}</section>`);
    } else if (node.type === 'pivot-summary') {
      const pivot = evaluatePivotSummary(spec, node);
      const trs = pivot.rows
        .map(
          (r) =>
            `<tr><td><strong>${escapeHtml(r.group)}</strong></td><td class="mono">${r.count}</td><td class="mono">${r.countShare}%</td>${
              pivot.valueLabel ? `<td class="mono">${escapeHtml(formatCellValue(r.metricValue, pivot.valueType))}</td>` : ''
            }</tr>`,
        )
        .join('');
      sections.push(
        `<section class="block"><h2>${escapeHtml(node.title ?? `${pivot.groupLabel} 分组透视汇总`)}</h2><table><thead><tr><th>${escapeHtml(pivot.groupLabel)}</th><th>记录数</th><th>占比</th>${
          pivot.valueLabel ? `<th>${escapeHtml(pivot.valueLabel)} (${escapeHtml(pivot.aggregate.toUpperCase())})</th>` : ''
        }</tr></thead><tbody>${trs}</tbody></table></section>`,
      );
    } else if (node.type === 'timeline') {
      const tl = evaluateTimeline(spec, node);
      const trs = tl.items
        .map(
          (it) =>
            `<tr><td><strong>${escapeHtml(it.label)}</strong></td><td class="mono">${escapeHtml(it.startRaw)} → ${escapeHtml(it.endRaw)}</td><td class="mono">${it.durationDays}d</td><td>${escapeHtml(it.status ?? '—')}</td></tr>`,
        )
        .join('');
      sections.push(
        `<section class="block"><h2>${escapeHtml(node.title ?? '项目时间轴')}</h2><table><thead><tr><th>事项</th><th>周期</th><th>时长</th><th>状态</th></tr></thead><tbody>${trs}</tbody></table></section>`,
      );
    }
  }

  for (const coll of spec.collections) {
    const records = resolveCollectionRecords(spec, coll, vars).filter((r) => matchesViewFilter(r, spec.filter, coll.id));
    const ths = coll.fields.map((f) => `<th>${escapeHtml(f.label)}</th>`).join('');
    const trs = records
      .map(
        (rec) =>
          `<tr>${coll.fields
            .map((f) => `<td class="${isNumericFieldType(f.type) ? 'mono' : ''}">${escapeHtml(formatCellValue(rec[f.id], f.type))}</td>`)
            .join('')}</tr>`,
      )
      .join('');
    sections.push(
      `<section class="block"><h2>${escapeHtml(coll.name)} (${records.length} 条)</h2><table><thead><tr>${ths}</tr></thead><tbody>${
        trs || `<tr><td colspan="${coll.fields.length}" class="muted">暂无记录</td></tr>`
      }</tbody></table></section>`,
    );
  }

  const varHtml = spec.variables.length
    ? `<section class="block"><h2>交互参数快照</h2><div class="var-list">${spec.variables
        .map((v) => `<span class="chip">${escapeHtml(v.label)}: <strong class="mono">${escapeHtml(v.value)}${v.unit ? ` ${escapeHtml(v.unit)}` : ''}</strong></span>`)
        .join('')}</div></section>`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(spec.title)} — MorphUI 报告快照</title>
<style>
  :root { --accent: ${accent}; --bg: #f8fafc; --panel: #ffffff; --ink: #0f172a; --muted: #64748b; --line: #e2e8f0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px 20px; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif; line-height: 1.5; }
  .wrap { max-width: 960px; margin: 0 auto; }
  header { border-bottom: 2px solid var(--accent); padding-bottom: 16px; margin-bottom: 24px; }
  h1 { margin: 0; font-size: 24px; }
  .sub { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
  .meta { margin-top: 10px; font-size: 12px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .block { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; margin-bottom: 16px; }
  h2 { margin: 0 0 12px; font-size: 15px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
  .kpi { border: 1px solid var(--line); border-top: 3px solid var(--accent); border-radius: 10px; padding: 12px; }
  .kpi-label { font-size: 12px; color: var(--muted); }
  .kpi-val { font-size: 22px; font-weight: 700; font-family: ui-monospace, monospace; margin-top: 4px; }
  .kpi-sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .rank-row { margin-bottom: 10px; }
  .rank-head { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 4px; }
  .bar-track { height: 8px; border-radius: 99px; background: #e2e8f0; overflow: hidden; }
  .bar-fill { height: 100%; background: var(--accent); border-radius: 99px; }
  .var-list { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { font-size: 12px; border: 1px solid var(--line); border-radius: 99px; padding: 4px 10px; background: #f8fafc; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border-bottom: 1px solid var(--line); padding: 8px 10px; text-align: left; }
  th { font-size: 11px; color: var(--muted); text-transform: uppercase; background: #f8fafc; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .muted { color: var(--muted); text-align: center; }
  footer { text-align: center; font-size: 11px; color: var(--muted); margin-top: 24px; }
  @media print { body { background: #fff; padding: 0; } .block { break-inside: avoid; } }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${escapeHtml(spec.title)}</h1>
    ${spec.subtitle ? `<p class="sub">${escapeHtml(spec.subtitle)}</p>` : ''}
    <div class="meta">MorphUI A2UI v${spec.version} · Domain: ${escapeHtml(spec.domain)} · Exported: ${escapeHtml(spec.updatedAt)}${
      spec.filter ? ` · Filter: ${escapeHtml(spec.filter.label ?? `${spec.filter.field} ${spec.filter.operator} ${String(spec.filter.value)}`)}` : ''
    }</div>
  </header>
  ${sections.join('\n  ')}
  ${varHtml}
  <footer>Generated by MorphUI · A2UI 1.0 + AG-UI + W3C WebMCP Workbench</footer>
</div>
</body>
</html>`;
}
