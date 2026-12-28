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
  ViewFilterDef,
  isNumericFieldType,
} from './a2ui';
import {
  CollectionLike,
  FormulaEnv,
  evaluateFormula,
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
    for (const f of computedFields) {
      if (!f.computedFormula) continue;
      next[f.id] = evaluateFormula(f.computedFormula, {
        vars: vMap,
        row: next,
        collections: collectionsMap,
      });
    }
    return next;
  });
}

export function buildFormulaEnv(spec: MorphAppSpec): FormulaEnv {
  const vars = buildVarsMap(spec);
  const collections: Record<string, CollectionLike> = {};
  for (const c of spec.collections) {
    const resolved = resolveCollectionRecords(spec, c, vars);
    collections[c.id] = {
      id: c.id,
      fields: c.fields,
      records: resolved,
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

  // Determine per-criterion max for gentle normalization if scores exceed 100
  const maxByField = new Map<string, number>();
  for (const c of node.criteria) {
    const vals = records.map((r) => toNumber(r[c.field]));
    const maxVal = Math.max(...vals, 10);
    maxByField.set(c.field, maxVal > 100 ? maxVal : maxVal <= 10 ? 10 : 100);
  }

  const scored: RankedMatrixRow[] = records.map((record) => {
    let total = 0;
    const breakdown = node.criteria.map((c, idx) => {
      const rawValue = toNumber(record[c.field]);
      const scale = maxByField.get(c.field) ?? 100;
      const pctScore = Math.max(0, Math.min(100, (rawValue / scale) * 100));
      const normalizedWeight = weights[idx] / totalWeight;
      const contribution = pctScore * normalizedWeight;
      total += contribution;
      return {
        field: c.field,
        label: c.label ?? c.field,
        rawValue,
        normalizedWeight,
        contribution: Math.round(contribution * 10) / 10,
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
  for (const node of spec.surface) {
    if (node.type === 'kpi-row') {
      for (const item of node.items) {
        kpis.push({
          label: item.label,
          formula: item.formula,
          value: evaluateFormula(item.formula, env),
        });
      }
    }
  }
  return {
    id: spec.id,
    version: spec.version,
    title: spec.title,
    domain: spec.domain,
    variables: Object.fromEntries(spec.variables.map((v) => [v.id, { label: v.label, value: v.value, unit: v.unit }])),
    kpis,
    highlights: spec.highlights,
    filter: spec.filter ?? null,
    collections: spec.collections.map((c) => {
      const records = resolveCollectionRecords(spec, c, env.vars as Record<string, unknown>);
      return {
        id: c.id,
        name: c.name,
        recordCount: records.length,
        fields: c.fields.map((f) => ({ id: f.id, label: f.label, type: f.type, computed: Boolean(f.computedFormula) })),
        records: records.slice(0, 50),
      };
    }),
    surfaceBlocks: spec.surface.map((n) => ({ id: n.id, type: n.type, title: n.title })),
  };
}

export function findPrimaryNumericField(coll: CollectionDef): string | undefined {
  return coll.fields.find((f) => isNumericFieldType(f.type) && !f.computedFormula)?.id
    ?? coll.fields.find((f) => isNumericFieldType(f.type))?.id;
}
