/**
 * A2UI — MorphUI's declarative JSON UI specification, types and runtime validator.
 *
 * Everything the renderer consumes passes through `validateAndNormalizeAppSpec`
 * so arbitrary LLM JSON (or imported .morph.json files) can never crash the UI.
 */

import { toNumberOrNull } from './formula';

export type Domain = 'decision' | 'finance' | 'planning' | 'metrics' | 'data' | 'general';
export type ThemeAccent = 'emerald' | 'cobalt' | 'violet' | 'amber' | 'rose' | 'slate';
export type Tone = 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';
export type VariableType = 'number' | 'boolean' | 'select' | 'text';
export type FieldType = 'text' | 'number' | 'currency' | 'percent' | 'status' | 'tag' | 'date' | 'boolean';
export type ComparisonOperator = '>' | '<' | '>=' | '<=' | '==' | '!=';
export type FilterOperator = ComparisonOperator | 'contains';
export type ChartType = 'bar' | 'horizontal-bar' | 'line' | 'area' | 'donut' | 'scatter';
export type KpiFormat = 'number' | 'currency' | 'percent' | 'text';

export interface VariableDef {
  id: string;
  label: string;
  type: VariableType;
  value: number | boolean | string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
  description?: string;
}

export interface FieldDef {
  id: string;
  label: string;
  type: FieldType;
  options?: string[];
  computedFormula?: string;
  editable?: boolean;
  width?: number;
}

export interface CompoundGeneratorConfig {
  kind: 'compound';
  yearsVar: string;
  initialVar: string;
  monthlyVar: string;
  rateVar: string;
  inflationVar?: string;
}

export interface CollectionDef {
  id: string;
  name: string;
  description?: string;
  fields: FieldDef[];
  records: Array<Record<string, any>>;
  /** Dynamic collections are recomputed from variables on every render. */
  dynamic?: CompoundGeneratorConfig;
}

export interface HighlightRule {
  id: string;
  collectionId: string;
  field: string;
  operator: ComparisonOperator;
  value?: string | number | boolean;
  varRef?: string;
  tone: 'danger' | 'warning' | 'success' | 'info';
  label?: string;
}

export interface ViewFilterDef {
  collectionId: string;
  field: string;
  operator: FilterOperator;
  value: string | number | boolean;
  label?: string;
}

export interface ThresholdRule {
  operator: ComparisonOperator;
  value?: number;
  varRef?: string;
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}

export interface KpiItem {
  id?: string;
  label: string;
  formula: string;
  format: KpiFormat;
  unit?: string;
  subtitle?: string;
  tone?: Tone;
  thresholdRule?: ThresholdRule;
}

export interface MatrixCriterion {
  field: string;
  label?: string;
  weightVarId: string;
  direction?: 'higher' | 'lower';
}

export interface KpiRowNode {
  id: string;
  type: 'kpi-row';
  title?: string;
  subtitle?: string;
  items: KpiItem[];
}

export interface ControlsNode {
  id: string;
  type: 'controls';
  title?: string;
  subtitle?: string;
  variableIds: string[];
  columns?: number;
}

export interface DecisionMatrixNode {
  id: string;
  type: 'decision-matrix';
  title?: string;
  subtitle?: string;
  collectionId: string;
  labelField: string;
  criteria: MatrixCriterion[];
  scoreField?: string;
  rankField?: string;
}

export interface DataTableNode {
  id: string;
  type: 'data-table';
  title?: string;
  subtitle?: string;
  collectionId: string;
  visibleFields?: string[];
  sortable?: boolean;
  filterable?: boolean;
  editable?: boolean;
  exportable?: boolean;
  pageSize?: number;
  defaultSort?: { field: string; dir: 'asc' | 'desc' };
}

export interface KanbanColumn {
  key: string;
  label: string;
  tone?: Tone;
  wipLimit?: number;
}

export interface KanbanNode {
  id: string;
  type: 'kanban';
  title?: string;
  subtitle?: string;
  collectionId: string;
  groupField: string;
  columns: KanbanColumn[];
  titleField?: string;
  descriptionField?: string;
  priorityField?: string;
  ownerField?: string;
  dateField?: string;
  pointsField?: string;
  editable?: boolean;
  filterField?: string;
  filterVarId?: string;
}

export interface CardGridNode {
  id: string;
  type: 'card-grid';
  title?: string;
  subtitle?: string;
  collectionId: string;
  titleField: string;
  subtitleField?: string;
  badgeField?: string;
  descriptionField?: string;
  metricField?: string;
  metricLabel?: string;
  progressField?: string;
  actionField?: string;
  actionOptions?: string[];
  tagsField?: string;
}

export interface CompoundProjectionDef {
  kind: 'compound';
  initialVar: string;
  monthlyVar: string;
  rateVar: string;
  yearsVar: string;
  inflationVar?: string;
  metric: 'balance' | 'principal' | 'gain' | 'realBalance';
}

export type ChartSeriesAggregate = 'sum' | 'avg' | 'min' | 'max' | 'count';

export interface ChartSeriesDef {
  id: string;
  label: string;
  color?: string;
  source: 'field' | 'projection';
  field?: string;
  aggregate?: ChartSeriesAggregate;
  projection?: CompoundProjectionDef;
}

export interface ChartNode {
  id: string;
  type: 'chart';
  title?: string;
  subtitle?: string;
  chartType: ChartType;
  collectionId?: string;
  categoryField?: string;
  series: ChartSeriesDef[];
  height?: number;
  stacked?: boolean;
  /** Scatter / 2D quadrant plot fields (used when chartType === 'scatter'). */
  xField?: string;
  yField?: string;
  sizeField?: string;
  xLabel?: string;
  yLabel?: string;
  showQuadrants?: boolean;
}

export interface QuickAddNode {
  id: string;
  type: 'quick-add';
  title?: string;
  subtitle?: string;
  collectionId: string;
  fields?: string[];
  submitLabel?: string;
}

export interface CalloutNode {
  id: string;
  type: 'callout';
  title?: string;
  body: string;
  tone?: Tone;
}

export interface ProgressListItem {
  id?: string;
  label: string;
  currentFormula: string;
  targetFormula: string;
  unit?: string;
  subtitle?: string;
  tone?: Tone;
}

export interface ProgressListNode {
  id: string;
  type: 'progress-list';
  title?: string;
  subtitle?: string;
  collectionId?: string;
  labelField?: string;
  valueField?: string;
  targetField?: string;
  targetVarId?: string;
  targetValue?: number;
  unit?: string;
  items?: ProgressListItem[];
}

export interface PivotSummaryNode {
  id: string;
  type: 'pivot-summary';
  title?: string;
  subtitle?: string;
  collectionId: string;
  groupField: string;
  valueField?: string;
  aggregate?: 'sum' | 'avg' | 'min' | 'max';
  showPercent?: boolean;
}

export interface TimelineNode {
  id: string;
  type: 'timeline';
  title?: string;
  subtitle?: string;
  collectionId: string;
  labelField: string;
  startField: string;
  endField?: string;
  durationField?: string;
  statusField?: string;
  ownerField?: string;
  progressField?: string;
}

export type SurfaceNode =
  | KpiRowNode
  | ControlsNode
  | DecisionMatrixNode
  | DataTableNode
  | KanbanNode
  | CardGridNode
  | ChartNode
  | QuickAddNode
  | CalloutNode
  | ProgressListNode
  | PivotSummaryNode
  | TimelineNode;

export type SurfaceNodeType = SurfaceNode['type'];

export const SURFACE_NODE_TYPES: SurfaceNodeType[] = [
  'kpi-row',
  'controls',
  'decision-matrix',
  'data-table',
  'kanban',
  'card-grid',
  'chart',
  'quick-add',
  'callout',
  'progress-list',
  'pivot-summary',
  'timeline',
];

export interface MorphAppSpec {
  id: string;
  version: number;
  title: string;
  subtitle: string;
  domain: Domain;
  themeAccent: ThemeAccent;
  createdAt: string;
  updatedAt: string;
  variables: VariableDef[];
  collections: CollectionDef[];
  highlights: HighlightRule[];
  surface: SurfaceNode[];
  suggestedMorphs: string[];
  /** Snapshot of generated records used by the "reset data" morph command. */
  seed?: Record<string, Array<Record<string, any>>>;
  /** Optional active natural-language filter applied across the whole app. */
  filter?: ViewFilterDef;
}

/* ------------------------------------------------------------------ */
/* Constants & small helpers                                           */
/* ------------------------------------------------------------------ */

export const DOMAINS: Domain[] = ['decision', 'finance', 'planning', 'metrics', 'data', 'general'];
export const THEME_ACCENTS: ThemeAccent[] = ['emerald', 'cobalt', 'violet', 'amber', 'rose', 'slate'];
export const TONES: Tone[] = ['accent', 'success', 'warning', 'danger', 'info', 'neutral'];
export const VARIABLE_TYPES: VariableType[] = ['number', 'boolean', 'select', 'text'];
export const FIELD_TYPES: FieldType[] = ['text', 'number', 'currency', 'percent', 'status', 'tag', 'date', 'boolean'];
export const COMPARISON_OPERATORS: ComparisonOperator[] = ['>', '<', '>=', '<=', '==', '!='];
export const FILTER_OPERATORS: FilterOperator[] = ['>', '<', '>=', '<=', '==', '!=', 'contains'];
export const HIGHLIGHT_TONES: Array<HighlightRule['tone']> = ['danger', 'warning', 'success', 'info'];
export const CHART_TYPES: ChartType[] = ['bar', 'horizontal-bar', 'line', 'area', 'donut', 'scatter'];
export const KPI_FORMATS: KpiFormat[] = ['number', 'currency', 'percent', 'text'];
export const NUMERIC_FIELD_TYPES: FieldType[] = ['number', 'currency', 'percent'];

export function isNumericFieldType(type: FieldType | string): boolean {
  return type === 'number' || type === 'currency' || type === 'percent';
}

export function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      /* fall through to JSON clone */
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function asString(value: unknown, fallback = '', max = 500): string {
  if (typeof value === 'string') {
    const t = value.trim();
    if (t) return t.slice(0, max);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

function asOptionalString(value: unknown, max = 500): string | undefined {
  const s = asString(value, '', max);
  return s ? s : undefined;
}

function asFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = toNumberOrNull(value);
    if (n !== null) return n;
  }
  return fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

export function asIdentifier(raw: unknown, prefix: string, allowHyphen = false): string {
  const source = typeof raw === 'string' ? raw.trim() : '';
  const pattern = allowHyphen ? /[^\p{L}\p{N}_-]/gu : /[^\p{L}\p{N}_]/gu;
  let cleaned = source.replace(pattern, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  if (!cleaned) cleaned = prefix;
  if (/^[\p{N}]/u.test(cleaned)) cleaned = `${prefix}_${cleaned}`;
  return cleaned.slice(0, 64);
}

function uniqueIdentifier(base: string, used: Set<string>): string {
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${counter}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

export function pickTone(value: unknown, fallback: Tone = 'neutral'): Tone {
  return TONES.includes(value as Tone) ? (value as Tone) : fallback;
}

function pickHighlightTone(value: unknown, fallback: HighlightRule['tone'] = 'warning'): HighlightRule['tone'] {
  return HIGHLIGHT_TONES.includes(value as HighlightRule['tone']) ? (value as HighlightRule['tone']) : fallback;
}

export function slugify(text: string): string {
  const ascii = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  if (ascii) return ascii;
  return `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function newSpecId(prefix = 'spec'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function isoNow(): string {
  return new Date().toISOString();
}

/* ------------------------------------------------------------------ */
/* Field / value coercion                                              */
/* ------------------------------------------------------------------ */

export function normalizeOptions(raw: unknown, max = 24): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (item === null || item === undefined) continue;
    const text = asString(item, '', 80);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

export function defaultFieldValue(field: FieldDef): any {
  switch (field.type) {
    case 'number':
    case 'currency':
    case 'percent':
      return 0;
    case 'boolean':
      return false;
    case 'status':
    case 'tag':
      return field.options?.[0] ?? '';
    case 'date':
    case 'text':
    default:
      return '';
  }
}

/** Coerce an arbitrary input value into the field's storage type. */
export function coerceFieldValue(field: FieldDef, raw: unknown): any {
  if (raw === null || raw === undefined) return defaultFieldValue(field);
  switch (field.type) {
    case 'number':
    case 'currency':
    case 'percent': {
      const n = toNumberOrNull(raw);
      return n === null ? 0 : n;
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return raw;
      if (typeof raw === 'number') return raw !== 0;
      const s = String(raw).trim().toLowerCase();
      if (['true', '1', 'yes', 'y', '是', 'on', 'done', '完成'].includes(s)) return true;
      if (['false', '0', 'no', 'n', '否', 'off', ''].includes(s)) return false;
      return Boolean(s);
    }
    case 'date': {
      if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw.toISOString().slice(0, 10);
      const s = String(raw).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
      return s.slice(0, 40);
    }
    case 'status':
    case 'tag': {
      const s = typeof raw === 'object' ? JSON.stringify(raw) : String(raw).trim();
      if (!s) return defaultFieldValue(field);
      const match = field.options?.find((opt) => opt.toLowerCase() === s.toLowerCase());
      return match ?? s;
    }
    case 'text':
    default: {
      if (typeof raw === 'string') return raw.trim().slice(0, 2000);
      if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
      return JSON.stringify(raw).slice(0, 2000);
    }
  }
}

/** Build a clean stored record for a collection, omitting computed fields. */
export function normalizeRecordForCollection(
  collection: Pick<CollectionDef, 'id' | 'fields'>,
  raw: unknown,
  fallbackId?: string,
): Record<string, any> {
  const input = isRecord(raw) ? raw : {};
  const record: Record<string, any> = {};
  record.id = asString(input.id, fallbackId ?? newSpecId('row'), 120);
  for (const field of collection.fields) {
    if (field.computedFormula) continue;
    record[field.id] = coerceFieldValue(field, input[field.id]);
  }
  return record;
}

/* ------------------------------------------------------------------ */
/* Validator / normalizer                                              */
/* ------------------------------------------------------------------ */

interface ValidationContext {
  variables: VariableDef[];
  variableMap: Map<string, VariableDef>;
  collections: CollectionDef[];
  collectionMap: Map<string, CollectionDef>;
  fieldMaps: Map<string, Map<string, FieldDef>>;
  usedNodeIds: Set<string>;
  now: string;
}

function ensureWeightVariable(ctx: ValidationContext, varId: string, label: string): VariableDef {
  const existing = ctx.variableMap.get(varId);
  if (existing) {
    if (existing.type !== 'number') {
      existing.type = 'number';
      existing.value = 20;
      existing.min = 0;
      existing.max = 100;
      existing.step = 5;
      existing.unit = '%';
      delete existing.options;
    }
    return existing;
  }
  const variable: VariableDef = {
    id: varId,
    label,
    type: 'number',
    value: 20,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
  };
  ctx.variables.push(variable);
  ctx.variableMap.set(varId, variable);
  return variable;
}

function normalizeVariable(raw: unknown, index: number, used: Set<string>): VariableDef | null {
  if (!isRecord(raw)) return null;
  const rawId = asIdentifier(raw.id, `var_${index + 1}`, false);
  const id = uniqueIdentifier(rawId, used);
  const type = VARIABLE_TYPES.includes(raw.type as VariableType) ? (raw.type as VariableType) : 'number';
  const label = asString(raw.label, id, 80);
  const variable: VariableDef = { id, label, type, value: 0 };
  const description = asOptionalString(raw.description, 240);
  if (description) variable.description = description;

  if (type === 'number') {
    let min = asFiniteNumber(raw.min, 0);
    let max = asFiniteNumber(raw.max, 100);
    if (max <= min) max = min + 100;
    let step = asFiniteNumber(raw.step, Math.max((max - min) / 100, 0.1));
    if (step <= 0) step = 1;
    let value = asFiniteNumber(raw.value, min + (max - min) / 2);
    value = Math.min(Math.max(value, min), max);
    variable.min = min;
    variable.max = max;
    variable.step = step;
    variable.value = value;
    const unit = asOptionalString(raw.unit, 16);
    if (unit) variable.unit = unit;
  } else if (type === 'boolean') {
    variable.value = asBoolean(raw.value, true);
  } else if (type === 'select') {
    let options = normalizeOptions(raw.options, 30);
    if (!options.length) {
      const initial = asString(raw.value, '', 80);
      options = initial ? [initial] : ['选项 A', '选项 B', '选项 C'];
    }
    variable.options = options;
    const initial = asString(raw.value, options[0], 80);
    variable.value = options.find((o) => o.toLowerCase() === initial.toLowerCase()) ?? options[0];
  } else {
    variable.value = asString(raw.value, '', 500);
  }
  return variable;
}

function normalizeField(raw: unknown, index: number, used: Set<string>, collId: string): FieldDef | null {
  if (!isRecord(raw)) return null;
  const baseId = asIdentifier(raw.id ?? raw.key ?? raw.name, `field_${index + 1}`, true);
  const id = uniqueIdentifier(baseId, used);
  let type: FieldType = FIELD_TYPES.includes(raw.type as FieldType) ? (raw.type as FieldType) : 'text';
  const label = asString(raw.label ?? raw.name ?? raw.title, id, 80);
  const field: FieldDef = { id, label, type };
  let options = normalizeOptions(raw.options ?? raw.choices, 24);
  if ((type === 'status' || type === 'tag') && !options.length) {
    // Inference for categorical fields happens after records are inspected.
    field.options = [];
  } else if (options.length) {
    field.options = options;
  }
  const formula = asOptionalString(raw.computedFormula ?? raw.formula, 800);
  if (formula) {
    field.computedFormula = formula;
    if (type === 'text' || type === 'status' || type === 'tag') {
      // keep declared type: computed formulas may legitimately return labels/status strings
    }
  }
  if (typeof raw.editable === 'boolean') {
    if (!field.computedFormula) field.editable = raw.editable;
  }
  const width = asFiniteNumber(raw.width, 0);
  if (width > 40 && width < 600) field.width = Math.round(width);
  // silently satisfy unused variable lint when collId is not needed
  void collId;
  return field;
}

function normalizeCollection(raw: unknown, index: number, usedCollIds: Set<string>): CollectionDef | null {
  if (!isRecord(raw)) return null;
  const id = uniqueIdentifier(asIdentifier(raw.id ?? raw.name, `collection_${index + 1}`, true), usedCollIds);
  const name = asString(raw.name ?? raw.title ?? raw.label, id, 80);

  const usedFieldIds = new Set<string>();
  const rawFields = Array.isArray(raw.fields) ? raw.fields : [];
  const fields: FieldDef[] = [];
  rawFields.forEach((f, idx) => {
    const field = normalizeField(f, idx, usedFieldIds, id);
    if (field) fields.push(field);
  });
  if (!fields.length) return null;

  const rawRecords = Array.isArray(raw.records) ? raw.records : [];
  const usedRecordIds = new Set<string>();
  const records: Array<Record<string, any>> = [];

  // First pass: store raw categorical values so options can be completed from real data.
  const categorical = new Map<string, Set<string>>();
  for (const field of fields) {
    if ((field.type === 'status' || field.type === 'tag') && field.options) {
      categorical.set(field.id, new Set(field.options));
    }
  }

  rawRecords.forEach((item, idx) => {
    const input = isRecord(item) ? item : { value: item };
    const record: Record<string, any> = {};
    let recordId = asString(input.id, `${id}_r${idx + 1}`, 120);
    recordId = uniqueIdentifier(recordId, usedRecordIds);
    record.id = recordId;
    for (const field of fields) {
      if (field.computedFormula) continue;
      let value = coerceFieldValue(field, input[field.id]);
      if (field.type === 'status' || field.type === 'tag') {
        const text = String(value ?? '').trim();
        if (!text) {
          value = field.options?.[0] ?? '';
        } else {
          value = text;
          const set = categorical.get(field.id);
          if (set && set.size < 24) set.add(text);
        }
      }
      record[field.id] = value;
    }
    records.push(record);
  });

  for (const field of fields) {
    if (field.type === 'status' || field.type === 'tag') {
      const set = categorical.get(field.id);
      if (set) field.options = Array.from(set);
      if (!field.options || !field.options.length) field.options = ['待处理', '进行中', '已完成'];
    }
  }

  const collection: CollectionDef = { id, name, fields, records };
  const description = asOptionalString(raw.description, 240);
  if (description) collection.description = description;

  if (isRecord(raw.dynamic) && raw.dynamic.kind === 'compound') {
    const dyn = raw.dynamic;
    const yearsVar = asString(dyn.yearsVar, '', 64);
    const initialVar = asString(dyn.initialVar, '', 64);
    const monthlyVar = asString(dyn.monthlyVar, '', 64);
    const rateVar = asString(dyn.rateVar, '', 64);
    if (yearsVar && initialVar && monthlyVar && rateVar) {
      collection.dynamic = {
        kind: 'compound',
        yearsVar,
        initialVar,
        monthlyVar,
        rateVar,
        inflationVar: asOptionalString(dyn.inflationVar, 64),
      };
      collection.records = [];
    }
  }
  return collection;
}

function validateHighlights(raw: unknown, ctx: ValidationContext): HighlightRule[] {
  if (!Array.isArray(raw)) return [];
  const used = new Set<string>();
  const out: HighlightRule[] = [];
  raw.forEach((item, idx) => {
    if (!isRecord(item)) return;
    const collectionId = asString(item.collectionId, '', 80);
    const fieldId = asString(item.field, '', 80);
    const fieldMap = ctx.fieldMaps.get(collectionId);
    if (!fieldMap || !fieldMap.has(fieldId)) return;
    const operator = COMPARISON_OPERATORS.includes(item.operator as ComparisonOperator)
      ? (item.operator as ComparisonOperator)
      : null;
    if (!operator) return;
    const id = uniqueIdentifier(asIdentifier(item.id, `hl_${idx + 1}`, false), used);
    const tone = pickHighlightTone(item.tone, 'warning');
    const rule: HighlightRule = { id, collectionId, field: fieldId, operator, tone };
    const varRef = asOptionalString(item.varRef, 64);
    if (varRef && ctx.variableMap.has(varRef)) {
      rule.varRef = varRef;
    } else if (item.value !== undefined && item.value !== null) {
      rule.value = typeof item.value === 'boolean' ? item.value : typeof item.value === 'number' ? (Number.isFinite(item.value) ? item.value : 0) : String(item.value);
    } else {
      return;
    }
    const label = asOptionalString(item.label, 80);
    if (label) rule.label = label;
    out.push(rule);
  });
  return out;
}

function nextNodeId(type: string, ctx: ValidationContext): string {
  return uniqueIdentifier(`${type}_${ctx.usedNodeIds.size + 1}`, ctx.usedNodeIds);
}

function normalizeNode(raw: unknown, ctx: ValidationContext): SurfaceNode | null {
  if (!isRecord(raw)) return null;
  const type = raw.type as SurfaceNodeType;
  if (!SURFACE_NODE_TYPES.includes(type)) return null;
  const baseId = asIdentifier(raw.id, type, false);
  const id = uniqueIdentifier(baseId, ctx.usedNodeIds);
  const title = asOptionalString(raw.title, 160);
  const subtitle = asOptionalString(raw.subtitle, 240);
  const common = { id, type, ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}) };

  switch (type) {
    case 'kpi-row': {
      const rawItems = Array.isArray(raw.items) ? raw.items : [];
      const items: KpiItem[] = [];
      const usedItemIds = new Set<string>();
      rawItems.slice(0, 8).forEach((item, idx) => {
        if (!isRecord(item)) return;
        const label = asString(item.label, `指标 ${idx + 1}`, 80);
        const formula = asString(item.formula, '0', 800);
        const format: KpiFormat = KPI_FORMATS.includes(item.format as KpiFormat) ? (item.format as KpiFormat) : 'number';
        const kpi: KpiItem = { label, formula, format };
        const itemId = asOptionalString(item.id, 64);
        if (itemId) kpi.id = uniqueIdentifier(asIdentifier(itemId, `kpi_${idx + 1}`, false), usedItemIds);
        const unit = asOptionalString(item.unit, 20);
        if (unit) kpi.unit = unit;
        const sub = asOptionalString(item.subtitle, 200);
        if (sub) kpi.subtitle = sub;
        if (TONES.includes(item.tone as Tone)) kpi.tone = item.tone as Tone;
        if (isRecord(item.thresholdRule)) {
          const tr = item.thresholdRule;
          const operator = COMPARISON_OPERATORS.includes(tr.operator as ComparisonOperator)
            ? (tr.operator as ComparisonOperator)
            : null;
          if (operator) {
            const rule: ThresholdRule = { operator };
            const varRef = asOptionalString(tr.varRef, 64);
            if (varRef && ctx.variableMap.has(varRef)) rule.varRef = varRef;
            else if (tr.value !== undefined) rule.value = asFiniteNumber(tr.value, 0);
            else if (varRef) {
              // Variable reference is unresolved — ignore the threshold rule.
            }
            if (rule.varRef !== undefined || rule.value !== undefined) {
              if (typeof tr.tone === 'string' && ['success', 'warning', 'danger', 'info', 'neutral'].includes(tr.tone)) {
                rule.tone = tr.tone as ThresholdRule['tone'];
              }
              kpi.thresholdRule = rule;
            }
          }
        }
        items.push(kpi);
      });
      if (!items.length) return null;
      return { ...common, type: 'kpi-row', items } as KpiRowNode;
    }
    case 'controls': {
      const rawIds = Array.isArray(raw.variableIds) ? raw.variableIds : [];
      const variableIds: string[] = [];
      for (const v of rawIds) {
        if (typeof v === 'string' && ctx.variableMap.has(v) && !variableIds.includes(v)) variableIds.push(v);
      }
      if (!variableIds.length) return null;
      const columns = Math.max(1, Math.min(4, Math.round(asFiniteNumber(raw.columns, 2)) || 2));
      return { ...common, type: 'controls', variableIds, columns } as ControlsNode;
    }
    case 'decision-matrix': {
      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);
      if (!coll || !fieldMap) return null;
      const rawCriteria = Array.isArray(raw.criteria) ? raw.criteria : [];
      const criteria: MatrixCriterion[] = [];
      const usedCriterionFields = new Set<string>();
      rawCriteria.slice(0, 12).forEach((c, idx) => {
        if (!isRecord(c)) return;
        const fieldId = asString(c.field, '', 80);
        const fieldDef = fieldMap.get(fieldId);
        if (!fieldDef || !isNumericFieldType(fieldDef.type) || usedCriterionFields.has(fieldId)) return;
        const rawWeightId = asString(c.weightVarId, '', 64) || `weight_${fieldId}`;
        const weightVarId = asIdentifier(rawWeightId, `weight_${idx + 1}`, false);
        ensureWeightVariable(ctx, weightVarId, asString(c.label, fieldDef.label, 80) + '权重');
        usedCriterionFields.add(fieldId);
        const label = asOptionalString(c.label, 80) ?? fieldDef.label;
        const direction = c.direction === 'lower' ? 'lower' : c.direction === 'higher' ? 'higher' : undefined;
        criteria.push({ field: fieldId, label, weightVarId, ...(direction ? { direction } : {}) });
      });
      if (!criteria.length) return null;
      let labelField = asString(raw.labelField, '', 80);
      if (!fieldMap.has(labelField)) {
        const firstText = coll.fields.find((f) => f.type === 'text' && !usedCriterionFields.has(f.id));
        labelField = firstText?.id ?? coll.fields.find((f) => !usedCriterionFields.has(f.id))?.id ?? coll.fields[0].id;
      }
      const scoreField = asOptionalString(raw.scoreField, 80);
      const rankField = asOptionalString(raw.rankField, 80);
      const node: DecisionMatrixNode = { ...common, type: 'decision-matrix', collectionId, labelField, criteria };
      if (scoreField && fieldMap.has(scoreField)) node.scoreField = scoreField;
      if (rankField && fieldMap.has(rankField)) node.rankField = rankField;
      return node as DecisionMatrixNode;
    }
    case 'data-table': {
      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);
      if (!coll || !fieldMap) return null;
      let visibleFields: string[] | undefined;
      if (Array.isArray(raw.visibleFields)) {
        const filtered: string[] = [];
        for (const f of raw.visibleFields) {
          if (typeof f === 'string' && fieldMap.has(f) && !filtered.includes(f)) filtered.push(f);
        }
        if (filtered.length) visibleFields = filtered;
      }
      if (!visibleFields) visibleFields = coll.fields.map((f) => f.id);
      const pageSize = Math.max(3, Math.min(100, Math.round(asFiniteNumber(raw.pageSize, 8)) || 8));
      const node: DataTableNode = {
        ...common,
        type: 'data-table',
        collectionId,
        visibleFields,
        sortable: asBoolean(raw.sortable, true),
        filterable: asBoolean(raw.filterable, true),
        editable: asBoolean(raw.editable, true),
        exportable: asBoolean(raw.exportable, true),
        pageSize,
      };
      if (isRecord(raw.defaultSort)) {
        const sortField = asString(raw.defaultSort.field, '', 80);
        if (fieldMap.has(sortField)) {
          node.defaultSort = { field: sortField, dir: raw.defaultSort.dir === 'asc' ? 'asc' : 'desc' };
        }
      }
      return node;
    }
    case 'kanban': {
      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);
      if (!coll || !fieldMap) return null;
      let groupField = asString(raw.groupField, '', 80);
      if (!fieldMap.has(groupField)) {
        const fallback = coll.fields.find((f) => f.type === 'status') ?? coll.fields.find((f) => f.options?.length);
        if (!fallback) return null;
        groupField = fallback.id;
      }
      const groupDef = fieldMap.get(groupField)!;
      let columns: KanbanColumn[] = [];
      if (Array.isArray(raw.columns)) {
        const usedKeys = new Set<string>();
        raw.columns.slice(0, 10).forEach((col) => {
          if (!isRecord(col)) return;
          const key = asString(col.key, '', 80);
          if (!key || usedKeys.has(key)) return;
          usedKeys.add(key);
          const column: KanbanColumn = { key, label: asString(col.label, key, 60) };
          if (TONES.includes(col.tone as Tone)) column.tone = col.tone as Tone;
          const wip = asFiniteNumber(col.wipLimit, 0);
          if (wip > 0) column.wipLimit = Math.round(wip);
          columns.push(column);
        });
      }
      if (!columns.length) {
        const keys = groupDef.options?.length
          ? groupDef.options
          : Array.from(new Set(coll.records.map((r) => String(r[groupField] ?? '')).filter(Boolean)));
        const finalKeys = keys.length ? keys : ['待办', '进行中', '已完成'];
        columns = finalKeys.map((key, idx) => ({
          key,
          label: key,
          tone: (['neutral', 'info', 'success', 'warning'] as Tone[])[Math.min(idx, 3)],
        }));
      }
      // Keep options and columns in sync so inline quick-add can offer every column.
      const existingOptions = groupDef.options ?? [];
      const merged = [...existingOptions];
      for (const col of columns) if (!merged.includes(col.key)) merged.push(col.key);
      groupDef.options = merged;

      const pickField = (value: unknown, types: FieldType[], fallback?: string): string | undefined => {
        const id = asString(value, '', 80);
        if (id && fieldMap.has(id)) return id;
        return fallback;
      };
      const firstText = coll.fields.find((f) => f.type === 'text')?.id;
      const titleField = pickField(raw.titleField, ['text'], firstText ?? coll.fields[0]?.id);
      const descriptionField = pickField(raw.descriptionField, ['text'], coll.fields.find((f) => f.type === 'text' && f.id !== titleField)?.id);
      const priorityField = pickField(raw.priorityField, ['tag', 'status'], coll.fields.find((f) => f.type === 'tag')?.id);
      const ownerField = pickField(raw.ownerField, ['text'], undefined);
      const dateField = pickField(raw.dateField, ['date'], coll.fields.find((f) => f.type === 'date')?.id);
      const pointsField = pickField(raw.pointsField, ['number', 'currency', 'percent'], coll.fields.find((f) => isNumericFieldType(f.type) && !f.computedFormula && f.id !== titleField)?.id);
      const node: KanbanNode = {
        ...common,
        type: 'kanban',
        collectionId,
        groupField,
        columns,
        editable: asBoolean(raw.editable, true),
      };
      if (titleField) node.titleField = titleField;
      if (descriptionField) node.descriptionField = descriptionField;
      if (priorityField) node.priorityField = priorityField;
      if (ownerField) node.ownerField = ownerField;
      if (dateField) node.dateField = dateField;
      if (pointsField) node.pointsField = pointsField;
      const filterField = asString(raw.filterField, '', 80);
      const filterVarId = asString(raw.filterVarId, '', 64);
      const filterVar = ctx.variableMap.get(filterVarId);
      if (filterField && fieldMap.has(filterField) && filterVar && filterVar.type === 'select') {
        node.filterField = filterField;
        node.filterVarId = filterVarId;
      }
      return node;
    }
    case 'card-grid': {
      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);
      if (!coll || !fieldMap) return null;
      const titleField =
        asString(raw.titleField, '', 80) && fieldMap.has(asString(raw.titleField, '', 80))
          ? asString(raw.titleField, '', 80)
          : coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0]?.id;
      if (!titleField) return null;
      const optionalField = (value: unknown): string | undefined => {
        const id = asString(value, '', 80);
        return id && fieldMap.has(id) ? id : undefined;
      };
      const node: CardGridNode = { ...common, type: 'card-grid', collectionId, titleField };
      const rawBadge = raw.badgeField ?? coll.fields.find((f) => f.type === 'status')?.id;
      const badgeField = optionalField(rawBadge);
      if (badgeField) node.badgeField = badgeField;
      const rawSubtitle = raw.subtitleField;
      const subtitleField = optionalField(rawSubtitle);
      if (subtitleField) node.subtitleField = subtitleField;
      const descriptionField = optionalField(raw.descriptionField);
      if (descriptionField) node.descriptionField = descriptionField;
      const metricField = optionalField(raw.metricField);
      if (metricField) node.metricField = metricField;
      const metricLabel = asOptionalString(raw.metricLabel, 60);
      if (metricLabel) node.metricLabel = metricLabel;
      const progressField = optionalField(raw.progressField);
      if (progressField) node.progressField = progressField;
      const actionField = optionalField(raw.actionField);
      if (actionField) {
        node.actionField = actionField;
        const fieldDef = fieldMap.get(actionField)!;
        const opts = normalizeOptions(raw.actionOptions, 12);
        const resolved = opts.length ? opts : fieldDef.options ?? [];
        if (resolved.length) node.actionOptions = resolved;
      }
      const tagsField = optionalField(raw.tagsField);
      if (tagsField) node.tagsField = tagsField;
      return node;
    }
    case 'chart': {
      const chartType: ChartType = CHART_TYPES.includes(raw.chartType as ChartType) ? (raw.chartType as ChartType) : 'bar';
      const rawSeries = Array.isArray(raw.series) ? raw.series : [];
      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);

      // Scatter / 2D quadrant chart normalization
      if (chartType === 'scatter') {
        if (!coll || !fieldMap) return null;
        const numericFields = coll.fields.filter((f) => isNumericFieldType(f.type));
        let xField = asString(raw.xField, '', 80);
        if (!xField || !fieldMap.has(xField) || !isNumericFieldType(fieldMap.get(xField)!.type)) {
          xField = numericFields[0]?.id ?? '';
        }
        let yField = asString(raw.yField, '', 80);
        if (!yField || !fieldMap.has(yField) || !isNumericFieldType(fieldMap.get(yField)!.type)) {
          yField = numericFields.find((f) => f.id !== xField)?.id ?? numericFields[0]?.id ?? '';
        }
        if (!xField || !yField) return null;
        const fallbackCategory =
          coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0]?.id ?? '';
        let categoryField = asString(raw.categoryField, '', 80);
        if (!fieldMap.has(categoryField)) categoryField = fallbackCategory;
        const sizeFieldRaw = asString(raw.sizeField, '', 80);
        const sizeField =
          sizeFieldRaw && fieldMap.has(sizeFieldRaw) && isNumericFieldType(fieldMap.get(sizeFieldRaw)!.type)
            ? sizeFieldRaw
            : undefined;
        const height = Math.round(asFiniteNumber(raw.height, 300));
        const node: ChartNode = {
          ...common,
          type: 'chart',
          chartType: 'scatter',
          collectionId,
          categoryField,
          series: [
            {
              id: 'scatter_y',
              label: fieldMap.get(yField)!.label,
              source: 'field',
              field: yField,
              aggregate: 'sum',
            },
          ],
          xField,
          yField,
          xLabel: asOptionalString(raw.xLabel, 60) ?? fieldMap.get(xField)!.label,
          yLabel: asOptionalString(raw.yLabel, 60) ?? fieldMap.get(yField)!.label,
          showQuadrants: raw.showQuadrants !== false,
          height: Math.max(220, Math.min(500, height)),
          ...(sizeField ? { sizeField } : {}),
        };
        return node;
      }

      const usedSeriesIds = new Set<string>();
      const projectionSeries: ChartSeriesDef[] = [];
      const fieldSeries: ChartSeriesDef[] = [];
      rawSeries.slice(0, 8).forEach((s, idx) => {
        if (!isRecord(s)) return;
        const seriesId = uniqueIdentifier(asIdentifier(s.id, `series_${idx + 1}`, false), usedSeriesIds);
        const label = asString(s.label, `系列 ${idx + 1}`, 80);
        const color = asOptionalString(s.color, 40);
        if (s.source === 'projection' || isRecord(s.projection)) {
          const p = s.projection;
          if (isRecord(p) && p.kind === 'compound') {
            const initialVar = asString(p.initialVar, '', 64);
            const monthlyVar = asString(p.monthlyVar, '', 64);
            const rateVar = asString(p.rateVar, '', 64);
            const yearsVar = asString(p.yearsVar, '', 64);
            const metrics = ['balance', 'principal', 'gain', 'realBalance'];
            if (
              initialVar && monthlyVar && rateVar && yearsVar &&
              ctx.variableMap.has(initialVar) && ctx.variableMap.has(monthlyVar) &&
              ctx.variableMap.has(rateVar) && ctx.variableMap.has(yearsVar)
            ) {
              const projection: CompoundProjectionDef = {
                kind: 'compound',
                initialVar,
                monthlyVar,
                rateVar,
                yearsVar,
                metric: metrics.includes(String(p.metric)) ? (p.metric as CompoundProjectionDef['metric']) : 'balance',
              };
              const inflationVar = asString(p.inflationVar, '', 64);
              if (inflationVar && ctx.variableMap.has(inflationVar)) projection.inflationVar = inflationVar;
              const series: ChartSeriesDef = { id: seriesId, label, source: 'projection', projection };
              if (color) series.color = color;
              projectionSeries.push(series);
            }
          }
          return;
        }
        if (!coll || !fieldMap) return;
        const aggregates: ChartSeriesAggregate[] = ['sum', 'avg', 'min', 'max', 'count'];
        const aggregate: ChartSeriesAggregate = aggregates.includes(s.aggregate as ChartSeriesAggregate)
          ? (s.aggregate as ChartSeriesAggregate)
          : 'sum';
        const fieldId = asString(s.field, '', 80);
        if (aggregate !== 'count') {
          const def = fieldMap.get(fieldId);
          if (!def) return;
          if (!isNumericFieldType(def.type)) return;
        } else if (fieldId && !fieldMap.has(fieldId)) {
          // count ignores unknown field
        }
        const series: ChartSeriesDef = { id: seriesId, label, source: 'field', aggregate, field: fieldId || undefined };
        if (color) series.color = color;
        fieldSeries.push(series);
      });

      let resolvedCollId: string | undefined;
      let categoryField: string | undefined;
      let series: ChartSeriesDef[];
      if (fieldSeries.length) {
        if (!coll || !fieldMap) return null;
        const fallbackCategory = coll.fields.find((f) => f.type === 'date')?.id ?? coll.fields.find((f) => ['status', 'tag', 'text'].includes(f.type))?.id ?? coll.fields[0]?.id;
        let resolvedCategory = asString(raw.categoryField, '', 80);
        if (!fieldMap.has(resolvedCategory)) resolvedCategory = fallbackCategory ?? '';
        if (!resolvedCategory) return null;
        resolvedCollId = collectionId;
        categoryField = resolvedCategory;
        series = fieldSeries;
      } else if (projectionSeries.length) {
        series = projectionSeries;
      } else {
        return null;
      }
      const node: ChartNode = { ...common, type: 'chart', chartType, series };
      if (resolvedCollId) node.collectionId = resolvedCollId;
      if (categoryField) node.categoryField = categoryField;
      const height = Math.round(asFiniteNumber(raw.height, 280));
      node.height = Math.max(200, Math.min(480, height));
      if (raw.stacked === true) node.stacked = true;
      return node;
    }
    case 'quick-add': {
      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);
      if (!coll || !fieldMap) return null;
      const editableFields = coll.fields.filter((f) => !f.computedFormula);
      if (!editableFields.length) return null;
      let fields: string[] | undefined;
      if (Array.isArray(raw.fields)) {
        const filtered: string[] = [];
        for (const f of raw.fields) {
          if (typeof f === 'string' && fieldMap.has(f) && !fieldMap.get(f)!.computedFormula && !filtered.includes(f)) filtered.push(f);
        }
        if (filtered.length) fields = filtered;
      }
      if (!fields) fields = editableFields.map((f) => f.id);
      const node: QuickAddNode = { ...common, type: 'quick-add', collectionId, fields };
      const submitLabel = asOptionalString(raw.submitLabel, 40);
      if (submitLabel) node.submitLabel = submitLabel;
      return node;
    }
    case 'callout': {
      const body = asString(raw.body ?? raw.content ?? raw.text, '', 1200);
      if (!body) return null;
      const tone = pickTone(raw.tone, 'info');
      return { ...common, type: 'callout', body, tone } as CalloutNode;
    }
    case 'progress-list': {
      const items: ProgressListItem[] = [];
      if (Array.isArray(raw.items)) {
        const usedItemIds = new Set<string>();
        raw.items.slice(0, 16).forEach((item, idx) => {
          if (!isRecord(item)) return;
          const label = asString(item.label, `目标 ${idx + 1}`, 100);
          const currentFormula = asString(item.currentFormula, '', 600);
          const targetFormula = asString(item.targetFormula, '100', 600);
          if (!currentFormula) return;
          const out: ProgressListItem = { label, currentFormula, targetFormula };
          const itemId = asOptionalString(item.id, 64);
          if (itemId) out.id = uniqueIdentifier(asIdentifier(itemId, `prog_${idx + 1}`, false), usedItemIds);
          const unit = asOptionalString(item.unit, 20);
          if (unit) out.unit = unit;
          const sub = asOptionalString(item.subtitle, 200);
          if (sub) out.subtitle = sub;
          if (TONES.includes(item.tone as Tone)) out.tone = item.tone as Tone;
          items.push(out);
        });
      }
      if (items.length) {
        return { ...common, type: 'progress-list', items } as ProgressListNode;
      }

      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);
      if (!coll || !fieldMap) return null;

      let labelField = asString(raw.labelField, '', 80);
      if (!fieldMap.has(labelField)) {
        labelField = coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0]?.id ?? '';
      }
      let valueField = asString(raw.valueField, '', 80);
      if (!fieldMap.has(valueField) || !isNumericFieldType(fieldMap.get(valueField)!.type)) {
        valueField = coll.fields.find((f) => isNumericFieldType(f.type))?.id ?? '';
      }
      if (!labelField || !valueField) return null;

      const node: ProgressListNode = { ...common, type: 'progress-list', collectionId, labelField, valueField };
      const targetField = asString(raw.targetField, '', 80);
      if (targetField && fieldMap.has(targetField) && isNumericFieldType(fieldMap.get(targetField)!.type)) {
        node.targetField = targetField;
      }
      const targetVarId = asString(raw.targetVarId, '', 64);
      if (targetVarId && ctx.variableMap.has(targetVarId)) {
        node.targetVarId = targetVarId;
      }
      const targetValue = asFiniteNumber(raw.targetValue, 0);
      if (targetValue > 0) node.targetValue = targetValue;
      const unit = asOptionalString(raw.unit, 20);
      if (unit) node.unit = unit;
      return node;
    }
    case 'pivot-summary': {
      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);
      if (!coll || !fieldMap) return null;
      let groupField = asString(raw.groupField, '', 80);
      if (!fieldMap.has(groupField)) {
        groupField =
          coll.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id ??
          coll.fields.find((f) => f.type === 'text')?.id ??
          coll.fields[0]?.id ??
          '';
      }
      if (!groupField) return null;
      const rawValueField = asString(raw.valueField, '', 80);
      const valueField =
        rawValueField && fieldMap.has(rawValueField) && isNumericFieldType(fieldMap.get(rawValueField)!.type)
          ? rawValueField
          : coll.fields.find((f) => isNumericFieldType(f.type))?.id;
      const aggs = ['sum', 'avg', 'min', 'max'] as const;
      const aggregate = aggs.includes(raw.aggregate as any) ? (raw.aggregate as 'sum' | 'avg' | 'min' | 'max') : 'sum';
      const node: PivotSummaryNode = {
        ...common,
        type: 'pivot-summary',
        collectionId,
        groupField,
        aggregate,
        showPercent: raw.showPercent !== false,
        ...(valueField ? { valueField } : {}),
      };
      return node;
    }
    case 'timeline': {
      const collectionId = asString(raw.collectionId, '', 80);
      const coll = ctx.collectionMap.get(collectionId);
      const fieldMap = ctx.fieldMaps.get(collectionId);
      if (!coll || !fieldMap) return null;
      let labelField = asString(raw.labelField, '', 80);
      if (!fieldMap.has(labelField)) {
        labelField = coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0]?.id ?? '';
      }
      let startField = asString(raw.startField, '', 80);
      if (!fieldMap.has(startField)) {
        startField =
          coll.fields.find((f) => f.type === 'date')?.id ??
          coll.fields.find((f) => isNumericFieldType(f.type))?.id ??
          '';
      }
      if (!labelField || !startField) return null;
      const endFieldRaw = asString(raw.endField, '', 80);
      const endField = endFieldRaw && fieldMap.has(endFieldRaw) ? endFieldRaw : undefined;
      const durationFieldRaw = asString(raw.durationField, '', 80);
      const durationField =
        durationFieldRaw && fieldMap.has(durationFieldRaw) && isNumericFieldType(fieldMap.get(durationFieldRaw)!.type)
          ? durationFieldRaw
          : undefined;
      const statusFieldRaw = asString(raw.statusField, '', 80);
      const statusField =
        statusFieldRaw && fieldMap.has(statusFieldRaw)
          ? statusFieldRaw
          : coll.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id;
      const ownerFieldRaw = asString(raw.ownerField, '', 80);
      const ownerField = ownerFieldRaw && fieldMap.has(ownerFieldRaw) ? ownerFieldRaw : undefined;
      const progressFieldRaw = asString(raw.progressField, '', 80);
      const progressField =
        progressFieldRaw && fieldMap.has(progressFieldRaw) && isNumericFieldType(fieldMap.get(progressFieldRaw)!.type)
          ? progressFieldRaw
          : undefined;
      const node: TimelineNode = {
        ...common,
        type: 'timeline',
        collectionId,
        labelField,
        startField,
        ...(endField ? { endField } : {}),
        ...(durationField ? { durationField } : {}),
        ...(statusField ? { statusField } : {}),
        ...(ownerField ? { ownerField } : {}),
        ...(progressField ? { progressField } : {}),
      };
      return node;
    }
    default:
      return null;
  }
}

function normalizeFilter(raw: unknown, ctx: ValidationContext): ViewFilterDef | undefined {
  if (!isRecord(raw)) return undefined;
  const collectionId = asString(raw.collectionId, '', 80);
  const fieldId = asString(raw.field, '', 80);
  const coll = ctx.collectionMap.get(collectionId);
  const fieldDef = ctx.fieldMaps.get(collectionId)?.get(fieldId);
  if (!coll || !fieldDef) return undefined;
  const operator = FILTER_OPERATORS.includes(raw.operator as FilterOperator) ? (raw.operator as FilterOperator) : null;
  if (!operator) return undefined;
  if (raw.value === undefined || raw.value === null) return undefined;
  const value = coerceFieldValue(fieldDef, raw.value);
  const label = asOptionalString(raw.label, 120) ?? `${fieldDef.label} ${operator} ${String(value)}`;
  return { collectionId, field: fieldId, operator, value, label };
}

function normalizeDate(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const t = Date.parse(value);
    if (!Number.isNaN(t)) return new Date(t).toISOString();
  }
  return fallback;
}

/**
 * Runtime schema validator & sanitizer for MorphAppSpec.
 * Never throws for arbitrary JSON input; always returns a usable spec (or throws
 * only when explicitly told to with `fallbackToEmpty = false`).
 */
export function validateAndNormalizeAppSpec(input: unknown): MorphAppSpec {
  const raw = isRecord(input) ? input : {};
  const now = isoNow();

  // Variables
  const usedVarIds = new Set<string>();
  const variables: VariableDef[] = [];
  if (Array.isArray(raw.variables)) {
    raw.variables.forEach((v, idx) => {
      const variable = normalizeVariable(v, idx, usedVarIds);
      if (variable) variables.push(variable);
    });
  }
  const variableMap = new Map(variables.map((v) => [v.id, v]));

  // Collections
  const usedCollIds = new Set<string>();
  const collections: CollectionDef[] = [];
  if (Array.isArray(raw.collections)) {
    raw.collections.forEach((c, idx) => {
      const collection = normalizeCollection(c, idx, usedCollIds);
      if (collection) collections.push(collection);
    });
  }
  const collectionMap = new Map(collections.map((c) => [c.id, c]));
  const fieldMaps = new Map<string, Map<string, FieldDef>>();
  for (const coll of collections) fieldMaps.set(coll.id, new Map(coll.fields.map((f) => [f.id, f])));

  const ctx: ValidationContext = {
    variables,
    variableMap,
    collections,
    collectionMap,
    fieldMaps,
    usedNodeIds: new Set<string>(),
    now,
  };

  const domain: Domain = DOMAINS.includes(raw.domain as Domain) ? (raw.domain as Domain) : 'general';
  const themeAccent: ThemeAccent = THEME_ACCENTS.includes(raw.themeAccent as ThemeAccent)
    ? (raw.themeAccent as ThemeAccent)
    : 'emerald';
  const version = Math.max(1, Math.round(asFiniteNumber(raw.version, 1)));
  const title = asString(raw.title, '未命名微应用', 120);
  const subtitle = asString(raw.subtitle, '', 320);
  const createdAt = normalizeDate(raw.createdAt, now);
  const updatedAt = normalizeDate(raw.updatedAt, createdAt);

  const highlights = validateHighlights(raw.highlights, ctx);

  const surface: SurfaceNode[] = [];
  if (Array.isArray(raw.surface)) {
    for (const nodeRaw of raw.surface.slice(0, 24)) {
      const node = normalizeNode(nodeRaw, ctx);
      if (node) surface.push(node);
    }
  }

  const filter = normalizeFilter(raw.filter, ctx);

  let suggestedMorphs: string[] = [];
  if (Array.isArray(raw.suggestedMorphs)) {
    const seen = new Set<string>();
    for (const item of raw.suggestedMorphs) {
      const text = asString(item, '', 120);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      suggestedMorphs.push(text);
      if (suggestedMorphs.length >= 8) break;
    }
  }
  if (!suggestedMorphs.length) {
    suggestedMorphs = [
      '切换成看板视图',
      '增加一列 备注',
      '加一个阈值滑块',
      '把标题改为 我的工作台',
    ];
  }

  const spec: MorphAppSpec = {
    id: asString(raw.id, newSpecId(domain), 120),
    version,
    title,
    subtitle,
    domain,
    themeAccent,
    createdAt,
    updatedAt,
    variables,
    collections,
    highlights,
    surface,
    suggestedMorphs,
  };
  if (filter) spec.filter = filter;

  // Seed records: preserved across morphs/edits; created from initial data otherwise.
  const rawSeed = isRecord(raw.seed) ? raw.seed : null;
  const seed: Record<string, Array<Record<string, any>>> = {};
  for (const coll of collections) {
    if (coll.dynamic) continue;
    const seedRecords = rawSeed && Array.isArray(rawSeed[coll.id]) ? rawSeed[coll.id] : coll.records;
    seed[coll.id] = seedRecords.map((record: any, idx: number) => {
      const normalized = normalizeRecordForCollection(coll, record, `${coll.id}_seed_${idx + 1}`);
      // keep deterministic seed ids
      return { ...normalized, id: asString(record?.id, `${coll.id}_seed_${idx + 1}`, 120) };
    });
  }
  spec.seed = seed;

  return spec;
}

/** Build a minimal valid spec when needed (e.g. tests, empty states). */
export function createEmptySpec(overrides: Partial<MorphAppSpec> = {}): MorphAppSpec {
  return validateAndNormalizeAppSpec({
    id: newSpecId('empty'),
    version: 1,
    title: '空白工作台',
    subtitle: '',
    domain: 'general',
    themeAccent: 'emerald',
    variables: [],
    collections: [],
    highlights: [],
    surface: [],
    suggestedMorphs: [],
    ...overrides,
  });
}

/** Check that a spec-like object can be imported (returns null when unusable). */
export function parseImportedSpec(text: string): { spec?: MorphAppSpec; error?: string } {
  if (!text || !text.trim()) return { error: '文件内容为空' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: 'JSON 格式无效，无法解析 .morph.json 文件' };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.surface) || !Array.isArray(parsed.collections)) {
    return { error: '不是有效的 MorphUI (A2UI) 规格文件：缺少 collections 或 surface' };
  }
  try {
    return { spec: validateAndNormalizeAppSpec(parsed) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : '规格校验失败' };
  }
}
