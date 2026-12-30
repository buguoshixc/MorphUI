import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { validateAndNormalizeAppSpec } from '../shared/a2ui';
import { buildWebMcpContracts, computeSpecDiffPatches, parseSseBuffer } from '../shared/agui';
import { SAMPLE_SAAS_CSV, STARTER_SCENARIOS, morphAppLocally, parseStructuredData, synthesizeAppLocally } from '../shared/compiler';
import {
  FORMULA_FUNCTION_DOCS,
  evaluateFormula,
  evaluateTemplate,
  niceAxisRange,
  tryEvaluateFormula,
  validateFormulaSyntax,
} from '../shared/formula';
import { validateLlmBaseUrl } from '../shared/llmAdapter';
import {
  buildFormulaEnv,
  evaluateChartData,
  evaluateDecisionMatrix,
  evaluatePivotSummary,
  evaluateProgressList,
  evaluateScatterData,
  evaluateTimeline,
  generateMarkdownReport,
  generateStandaloneHtmlReport,
  resolveCollectionRecords,
  summarizeAppStateForAgent,
} from '../shared/runtime';
import {
  decodeSpecFromShareToken,
  decodeSpecFromTokenSync,
  encodeSpecToShareToken,
  encodeSpecToTokenSync,
} from '../shared/shareCodec';
import { createApp } from '../server/index';
import { WebMcpRegistry } from '../src/webmcp/modelContext';

describe('Safe Formula Engine (no eval)', () => {
  it('evaluates arithmetic, comparisons, conditionals, and aggregations accurately', () => {
    const env = {
      vars: { rate: 0.1, budget: 1000 },
      collections: {
        items: {
          records: [
            { id: '1', cost: 200, status: 'done' },
            { id: '2', cost: 350, status: 'done' },
            { id: '3', cost: 450, status: 'todo' },
          ],
        },
      },
    };
    expect(evaluateFormula('SUM(items, cost)', env)).toBe(1000);
    expect(evaluateFormula('AVG(items, cost)', env)).toBeCloseTo(333.333, 2);
    expect(evaluateFormula('MIN(items, cost)', env)).toBe(200);
    expect(evaluateFormula('MAX(items, cost)', env)).toBe(450);
    expect(evaluateFormula('MEDIAN(items, cost)', env)).toBe(350);
    expect(evaluateFormula('COUNT(items)', env)).toBe(3);
    expect(evaluateFormula('COUNT_WHERE(items, status, "done")', env)).toBe(2);
    expect(evaluateFormula('SUM_WHERE(items, cost, status, "done")', env)).toBe(550);
    expect(evaluateFormula('AVG_WHERE(items, cost, status, "done")', env)).toBe(275);
    expect(evaluateFormula('IF(SUM(items, cost) >= vars.budget, "达标", "不足")', env)).toBe('达标');
    expect(evaluateFormula('ROUND(POW(1 + vars.rate, 2) * 100, 1)', env)).toBe(121);
    expect(evaluateTemplate('共 {{COUNT(items)}} 项，合计 ${{SUM(items, cost)}}', env)).toBe('共 3 项，合计 $1,000');
  });

  it('evaluates extended math & utility functions (FLOOR, CEIL, SQRT, MIN_VAL, MAX_VAL, COALESCE, CONCAT)', () => {
    expect(evaluateFormula('FLOOR(3.9)', {})).toBe(3);
    expect(evaluateFormula('CEIL(3.1)', {})).toBe(4);
    expect(evaluateFormula('SQRT(81)', {})).toBe(9);
    expect(evaluateFormula('SQRT(-9)', {})).toBe(0);
    expect(evaluateFormula('MIN_VAL(12, 4, 28, -2)', {})).toBe(-2);
    expect(evaluateFormula('MAX_VAL(12, 4, 28, -2)', {})).toBe(28);
    expect(evaluateFormula('COALESCE("", null, "ok", "later")', {})).toBe('ok');
    expect(evaluateFormula('CONCAT("A2UI-", 2, ".0")', {})).toBe('A2UI-2.0');
  });

  it('evaluates v3.0 conditional stats, text, and date functions (COUNT_IF, SUM_IF, AVG_IF, STDEV, PERCENTILE, SUMPRODUCT, DAYS_BETWEEN, CONTAINS)', () => {
    const env = {
      collections: {
        items: {
          records: [
            { id: '1', name: 'Alpha AI', price: 100, qty: 2, score: 80 },
            { id: '2', name: 'Beta Tool', price: 200, qty: 3, score: 90 },
            { id: '3', name: 'Gamma AI', price: 400, qty: 1, score: 100 },
            { id: '4', name: 'Delta', price: 500, qty: 4, score: 70 },
          ],
        },
      },
    };
    expect(evaluateFormula('COUNT_IF(items, price, ">=", 200)', env)).toBe(3);
    expect(evaluateFormula('COUNT_IF(items, name, "contains", "ai")', env)).toBe(2);
    expect(evaluateFormula('SUM_IF(items, price, score, ">=", 90)', env)).toBe(600);
    expect(evaluateFormula('AVG_IF(items, score, price, "<=", 200)', env)).toBe(85);
    expect(evaluateFormula('SUMPRODUCT(items, price, qty)', env)).toBe(100 * 2 + 200 * 3 + 400 * 1 + 500 * 4);
    expect(evaluateFormula('PERCENTILE(items, score, 50)', env)).toBe(85);
    expect(evaluateFormula('PERCENTILE(items, score, 100)', env)).toBe(100);
    expect(evaluateFormula('ROUND(STDEV(items, score), 2)', env)).toBeCloseTo(11.18, 2);
    expect(evaluateFormula('DAYS_BETWEEN("2026-01-01", "2026-01-11")', env)).toBe(10);
    expect(evaluateFormula('CONTAINS("MorphUI Engine", "morph")', env)).toBe(true);
    expect(evaluateFormula('LEN(UPPER("abc"))', env)).toBe(3);
    expect(evaluateFormula('LOWER("A2UI")', env)).toBe('a2ui');
    expect(evaluateFormula('ROUND(LOG(100, 10), 4)', env)).toBe(2);
    expect(evaluateFormula('ROUND(EXP(0), 4)', env)).toBe(1);
    expect(String(evaluateFormula('TODAY()', env))).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    expect(validateFormulaSyntax('SUM(items, price) * 1.1').ok).toBe(true);
    expect(validateFormulaSyntax('SUM(items,').ok).toBe(false);
    expect(FORMULA_FUNCTION_DOCS.length).toBeGreaterThanOrEqual(20);
  });

  it('computes niceAxisRange across positive, negative, and mixed spans', () => {
    const mixed = niceAxisRange(-35, 82, 4);
    expect(mixed.min).toBeLessThanOrEqual(-35);
    expect(mixed.max).toBeGreaterThanOrEqual(82);
    expect(mixed.step).toBeGreaterThan(0);

    const allNeg = niceAxisRange(-120, -10, 4);
    expect(allNeg.min).toBeLessThanOrEqual(-120);
    expect(allNeg.max).toBe(0);
  });

  it('blocks prototype traversal and arbitrary JS execution attempts', () => {
    expect(evaluateFormula('vars.__proto__', { vars: { a: 1 } })).toBe(0);
    expect(evaluateFormula('vars.constructor', { vars: { a: 1 } })).toBe(0);
    const badCall = tryEvaluateFormula('process.exit(1)', {});
    expect(badCall.ok).toBe(false);
    const badFunc = tryEvaluateFormula('eval("1+1")', {});
    expect(badFunc.ok).toBe(false);
  });
});

describe('Runtime Evaluator (Multi-Pass Computed Fields, Lower-Is-Better Matrix, Progress List, Reports)', () => {
  it('resolves chained computed fields regardless of declaration order', () => {
    const spec = validateAndNormalizeAppSpec({
      title: 'Chained Formula Test',
      collections: [
        {
          id: 'items',
          name: 'Items',
          fields: [
            { id: 'price', label: '单价', type: 'number' },
            { id: 'qty', label: '数量', type: 'number' },
            { id: 'with_tax', label: '含税总价', type: 'number', computedFormula: 'row.subtotal * 1.1' },
            { id: 'subtotal', label: '小计', type: 'number', computedFormula: 'row.price * row.qty' },
          ],
          records: [{ id: 'r1', price: 100, qty: 2 }],
        },
      ],
      surface: [{ id: 't1', type: 'data-table', collectionId: 'items' }],
    });
    const resolved = resolveCollectionRecords(spec, spec.collections[0]);
    expect(resolved[0].subtotal).toBe(200);
    expect(resolved[0].with_tax).toBeCloseTo(220, 4);
  });

  it('supports lower-is-better criteria in evaluateDecisionMatrix', () => {
    const spec = validateAndNormalizeAppSpec({
      title: 'Latency vs Quality',
      variables: [
        { id: 'w_lat', label: '延迟权重', type: 'number', value: 100, min: 0, max: 100 },
      ],
      collections: [
        {
          id: 'models',
          name: 'Models',
          fields: [
            { id: 'name', label: '名称', type: 'text' },
            { id: 'latency', label: '延迟(ms)', type: 'number' },
          ],
          records: [
            { id: 'm1', name: 'Fast', latency: 100 },
            { id: 'm2', name: 'Slow', latency: 900 },
          ],
        },
      ],
      surface: [
        {
          id: 'dm1',
          type: 'decision-matrix',
          collectionId: 'models',
          labelField: 'name',
          criteria: [{ field: 'latency', label: '延迟', weightVarId: 'w_lat', direction: 'lower' }],
        },
      ],
    });
    const matrixNode = spec.surface[0];
    expect(matrixNode.type).toBe('decision-matrix');
    if (matrixNode.type === 'decision-matrix') {
      const ranked = evaluateDecisionMatrix(spec, matrixNode);
      expect(ranked[0].label).toBe('Fast');
      expect(ranked[0].weightedScore).toBe(100);
      expect(ranked[1].label).toBe('Slow');
      expect(ranked[1].weightedScore).toBe(0);
      expect(ranked[0].breakdown[0].direction).toBe('lower');
    }
  });

  it('evaluates progress-list nodes and generates Markdown reports', () => {
    const { spec } = synthesizeAppLocally('Q1 产品研发 OKR 目标进度追踪');
    const progNode = spec.surface.find((n) => n.type === 'progress-list');
    expect(progNode?.type).toBe('progress-list');
    if (progNode && progNode.type === 'progress-list') {
      const evaluated = evaluateProgressList(spec, progNode);
      expect(evaluated.length).toBeGreaterThanOrEqual(4);
      expect(evaluated[0].percent).toBeGreaterThan(0);
    }

    const md = generateMarkdownReport(spec);
    expect(md).toContain(`# ${spec.title}`);
    expect(md).toContain('## 核心指标');
    expect(md).toContain('| 关键结果 |');
  });

  it('keeps KPI/formula evaluation consistent with active global view filters', () => {
    const { spec } = synthesizeAppLocally('SaaS 采购报价对比', SAMPLE_SAAS_CSV);
    const totalAll = evaluateFormula('COUNT(items)', buildFormulaEnv(spec));
    expect(totalAll).toBe(6);

    const filtered = morphAppLocally(spec, '只看 已采购').nextSpec;
    const totalFiltered = evaluateFormula('COUNT(items)', buildFormulaEnv(filtered));
    expect(totalFiltered).toBe(3);
    const totalUnfiltered = evaluateFormula('COUNT(items)', buildFormulaEnv(filtered, { applyFilter: false }));
    expect(totalUnfiltered).toBe(6);
  });

  it('evaluates pivot-summary, timeline (date & numeric), and 2D scatter quadrant nodes', () => {
    const { spec: rmSpec } = synthesizeAppLocally('产品发布路线图与甘特时间轴排期');
    const tlNode = rmSpec.surface.find((n) => n.type === 'timeline');
    expect(tlNode?.type).toBe('timeline');
    if (tlNode && tlNode.type === 'timeline') {
      const tl = evaluateTimeline(rmSpec, tlNode);
      expect(tl.mode).toBe('date');
      expect(tl.items.length).toBe(6);
      expect(tl.ticks.length).toBe(5);
      expect(tl.items.every((i) => i.widthPct >= 4 && i.durationDays >= 1)).toBe(true);
    }

    const pivotNode = rmSpec.surface.find((n) => n.type === 'pivot-summary');
    expect(pivotNode?.type).toBe('pivot-summary');
    if (pivotNode && pivotNode.type === 'pivot-summary') {
      const pv = evaluatePivotSummary(rmSpec, pivotNode);
      expect(pv.totalCount).toBe(6);
      expect(pv.rows.length).toBeGreaterThanOrEqual(3);
      expect(pv.rows[0].metricValue).toBeGreaterThanOrEqual(pv.rows[pv.rows.length - 1].metricValue);
    }

    const { spec: aiSpec } = synthesizeAppLocally('AI 模型性价比二维象限评测');
    const scatterNode = aiSpec.surface.find((n) => n.type === 'chart' && n.chartType === 'scatter');
    expect(scatterNode?.type).toBe('chart');
    if (scatterNode && scatterNode.type === 'chart') {
      const sc = evaluateScatterData(aiSpec, scatterNode);
      expect(sc.points.length).toBe(6);
      expect(sc.showQuadrants).toBe(true);
      expect(sc.xMedian).toBeGreaterThan(0);
      expect(sc.yMedian).toBeGreaterThan(80);
    }
  });

  it('generates XSS-safe standalone HTML reports for offline sharing & PDF print', () => {
    const { spec } = synthesizeAppLocally('产品发布路线图与甘特时间轴排期');
    spec.title = 'Q2 <script>alert("xss")</script> 路线图';
    const html = generateStandaloneHtmlReport(spec);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert("xss")</script>');
    expect(html).toContain('@media print');
  });

  it('evaluates numeric-mode timeline with durationField and agent summary with pivotSummaries & filtered counts', () => {
    const spec = validateAndNormalizeAppSpec({
      title: 'Numeric Sprint Timeline',
      collections: [
        {
          id: 'tasks',
          name: 'Tasks',
          fields: [
            { id: 'name', label: '任务', type: 'text' },
            { id: 'day', label: '开始天', type: 'number' },
            { id: 'dur', label: '工期', type: 'number' },
            { id: 'status', label: '状态', type: 'status', options: ['进行中', '已完成'] },
          ],
          records: [
            { id: 't1', name: 'A', day: 1, dur: 3, status: '已完成' },
            { id: 't2', name: 'B', day: 4, dur: 5, status: '进行中' },
          ],
        },
      ],
      surface: [
        { id: 'tl1', type: 'timeline', collectionId: 'tasks', labelField: 'name', startField: 'day', durationField: 'dur', statusField: 'status' },
        { id: 'pv1', type: 'pivot-summary', collectionId: 'tasks', groupField: 'status', valueField: 'dur', aggregate: 'sum' },
      ],
    });

    const tlNode = spec.surface[0];
    expect(tlNode.type).toBe('timeline');
    if (tlNode.type === 'timeline') {
      const tl = evaluateTimeline(spec, tlNode);
      expect(tl.mode).toBe('numeric');
      expect(tl.items[0].startRaw).toBe('D1');
      expect(tl.items[0].durationDays).toBe(3);
      expect(tl.todayPct).toBeNull();
    }

    const filtered = morphAppLocally(spec, '只看 已完成').nextSpec;
    const summary = summarizeAppStateForAgent(filtered);
    expect(summary.collections[0].recordCount).toBe(1);
    expect(summary.collections[0].totalRecordCount).toBe(2);
    expect(summary.pivotSummaries.length).toBe(1);

    const md = generateMarkdownReport(spec);
    expect(md).toContain('| 状态 | 记录数 | 占比 |');
  });

  it('safely drops or normalizes malformed pivot-summary, timeline, and scatter nodes', () => {
    const normalized = validateAndNormalizeAppSpec({
      title: 'Malformed v3 Nodes',
      collections: [
        {
          id: 'c1',
          name: 'C1',
          fields: [{ id: 'title', label: '标题', type: 'text' }],
          records: [{ id: 'r1', title: 'Only Text' }],
        },
      ],
      surface: [
        { type: 'chart', chartType: 'scatter', collectionId: 'c1', xField: 'missing', yField: 'missing' },
        { type: 'pivot-summary', collectionId: 'nonexistent', groupField: 'x' },
        { type: 'timeline', collectionId: 'c1', labelField: 'title', startField: 'missing' },
        { type: 'pivot-summary', collectionId: 'c1', groupField: 'missing_fallback' },
      ],
    });
    // Scatter (needs numeric fields), missing-collection pivot, and missing-date/num timeline are dropped; valid pivot falls back to 'title'
    expect(normalized.surface.length).toBe(1);
    expect(normalized.surface[0].type).toBe('pivot-summary');
  });
});

describe('Structured Data & Domain Intent Compilers', () => {
  it('parses CSV (comma & semicolon with BOM), Markdown table, and JSON arrays accurately', () => {
    const csv = parseStructuredData(`\uFEFF${SAMPLE_SAAS_CSV}`);
    expect(csv?.format).toBe('csv');
    expect(csv?.headers.length).toBe(6);
    expect(csv?.rows.length).toBe(6);

    const semiCsv = parseStructuredData('Name;Cost;Status\nAlpha;120;Done\nBeta;240;Open');
    expect(semiCsv?.format).toBe('csv');
    expect(semiCsv?.rows.length).toBe(2);
    expect(semiCsv?.rows[0].Cost).toBe('120');

    const quotedCsv = parseStructuredData('Name,Notes,Price\n"Acme, Inc.","Tier ""A""",450');
    expect(quotedCsv?.format).toBe('csv');
    expect(quotedCsv?.rows[0].Name).toBe('Acme, Inc.');
    expect(quotedCsv?.rows[0].Notes).toBe('Tier "A"');

    const tsv = parseStructuredData('Tool\tCost\tTier\nLinear\t160\tPro\nVercel\t240\tTeam');
    expect(tsv?.format).toBe('tsv');
    expect(tsv?.rows.length).toBe(2);

    const md = parseStructuredData(`| 名称 | 费用 | 状态 |\n| --- | --- | --- |\n| A | $120 | 进行中 |\n| B | $300 | 已完成 |`);
    expect(md?.format).toBe('markdown');
    expect(md?.rows.length).toBe(2);

    const json = parseStructuredData(JSON.stringify([{ name: 'Alpha', score: 92 }, { name: 'Beta', score: 85 }]));
    expect(json?.format).toBe('json');
    expect(json?.rows.length).toBe(2);
  });

  it('ships 8 curated starter scenarios that all compile cleanly', () => {
    expect(STARTER_SCENARIOS.length).toBe(8);
    for (const sc of STARTER_SCENARIOS) {
      const { spec } = synthesizeAppLocally(sc.intent, sc.rawData);
      expect(spec.surface.length).toBeGreaterThanOrEqual(3);
      expect(spec.collections.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('compiles Offer Decision Matrix with working dynamic weight rankings', () => {
    const { spec } = synthesizeAppLocally('比较 4 个工作 Offer 加权评分器');
    expect(spec.domain).toBe('decision');
    const matrixNode = spec.surface.find((n) => n.type === 'decision-matrix');
    expect(matrixNode).toBeDefined();
    if (matrixNode && matrixNode.type === 'decision-matrix') {
      const ranked = evaluateDecisionMatrix(spec, matrixNode);
      expect(ranked.length).toBe(4);
      expect(ranked[0].rank).toBe(1);
      expect(ranked[0].weightedScore).toBeGreaterThanOrEqual(ranked[1].weightedScore);
    }
  });

  it('compiles Compound Financial Simulator with reactive projection curves', () => {
    const { spec } = synthesizeAppLocally('复利与通胀折现推演模拟器');
    expect(spec.domain).toBe('finance');
    const env = buildFormulaEnv(spec);
    const finalBalance = evaluateFormula('MAX(projection, balance)', env);
    expect(Number(finalBalance)).toBeGreaterThan(200000);
    const chartNode = spec.surface.find((n) => n.type === 'chart');
    expect(chartNode?.type).toBe('chart');
    if (chartNode && chartNode.type === 'chart') {
      const chartData = evaluateChartData(spec, chartNode);
      expect(chartData.categories.length).toBe(15);
      expect(chartData.series.length).toBe(3);
    }
  });

  it('compiles Budget Ledger with SUM_WHERE KPIs and negative variance highlights', () => {
    const { spec } = synthesizeAppLocally('团队产品发布会活动预算与支出台账');
    expect(spec.domain).toBe('finance');
    expect(spec.surface.some((n) => n.type === 'progress-list')).toBe(true);
    const env = buildFormulaEnv(spec);
    expect(Number(evaluateFormula('SUM_WHERE(expenses, actual, status, "已支付")', env))).toBeGreaterThan(10000);
  });

  it('synthesizes raw CSV into a typed interactive dashboard', () => {
    const { spec } = synthesizeAppLocally('SaaS 采购报价对比', SAMPLE_SAAS_CSV);
    expect(spec.domain).toBe('data');
    expect(spec.collections[0].records.length).toBe(6);
    expect(spec.collections[0].fields.some((f) => f.type === 'currency')).toBe(true);
    expect(spec.surface.some((n) => n.type === 'data-table')).toBe(true);
    expect(spec.surface.some((n) => n.type === 'chart')).toBe(true);
  });
});

describe('Natural-Language In-Place Morph Engine (v2.0)', () => {
  it('morphs existing apps in-place while preserving user records', () => {
    const { spec } = synthesizeAppLocally('SaaS 采购报价对比', SAMPLE_SAAS_CSV);

    const m1 = morphAppLocally(spec, '切换成看板视图');
    expect(m1.nextSpec.version).toBe(2);
    expect(m1.nextSpec.surface.some((n) => n.type === 'kanban')).toBe(true);
    expect(m1.nextSpec.collections[0].records.length).toBe(6);

    const m2 = morphAppLocally(m1.nextSpec, '增加一列 负责人');
    expect(m2.nextSpec.collections[0].fields.some((f) => f.label === '负责人')).toBe(true);

    const m3 = morphAppLocally(m2.nextSpec, '把超过 500 的标红');
    expect(m3.nextSpec.highlights.some((h) => h.operator === '>' && h.value === 500 && h.tone === 'danger')).toBe(true);

    const m4 = morphAppLocally(m3.nextSpec, '把标题改为 年度 SaaS 采购台账');
    expect(m4.nextSpec.title).toBe('年度 SaaS 采购台账');
  });

  it('supports global filters, theme switch, sort, computed columns, block removal, and compound instructions', () => {
    const { spec } = synthesizeAppLocally('SaaS 采购报价对比', SAMPLE_SAAS_CSV);

    // Filter + clear filter
    const f1 = morphAppLocally(spec, '只看 已采购');
    expect(f1.nextSpec.filter?.value).toBe('已采购');
    const f2 = morphAppLocally(f1.nextSpec, '清除筛选');
    expect(f2.nextSpec.filter).toBeUndefined();

    // Computed formula column
    const c1 = morphAppLocally(spec, '新增计算列 年费 = 月费(USD) * 12');
    const annualField = c1.nextSpec.collections[0].fields.find((f) => f.label === '年费');
    expect(annualField?.computedFormula).toContain('* 12');
    const resolved = resolveCollectionRecords(c1.nextSpec, c1.nextSpec.collections[0]);
    expect(resolved[0][annualField!.id]).toBe(160 * 12);

    // Sort + Theme + Progress list + Remove block
    const s1 = morphAppLocally(spec, '按 月费(USD) 降序，并且换成紫色主题，并且加一个进度条视图');
    expect(s1.nextSpec.themeAccent).toBe('violet');
    expect(s1.nextSpec.surface.some((n) => n.type === 'progress-list')).toBe(true);
    const tbl = s1.nextSpec.surface.find((n) => n.type === 'data-table');
    expect(tbl?.type === 'data-table' ? tbl.defaultSort?.dir : null).toBe('desc');

    const r1 = morphAppLocally(s1.nextSpec, '删除 图表');
    expect(r1.nextSpec.surface.some((n) => n.type === 'chart')).toBe(false);

    // v3.0 NL morphs: pivot-summary, timeline, scatter quadrant, area chart, bulk update
    const p1 = morphAppLocally(spec, '按 当前状态 分组汇总，并且加一个散点象限图，并且加一个时间轴');
    expect(p1.nextSpec.surface.some((n) => n.type === 'pivot-summary')).toBe(true);
    expect(p1.nextSpec.surface.some((n) => n.type === 'chart' && n.chartType === 'scatter')).toBe(true);
    expect(p1.nextSpec.surface.some((n) => n.type === 'timeline')).toBe(true);

    const a1 = morphAppLocally(spec, '加一个面积图');
    expect(a1.nextSpec.surface.some((n) => n.type === 'chart' && n.chartType === 'area')).toBe(true);

    const b1 = morphAppLocally(spec, '把所有 评估中 改为 已审批');
    expect(b1.nextSpec.collections[0].records.filter((r) => r.当前状态 === '已审批').length).toBe(2);

    // Granular diff patches
    const diffPatches = computeSpecDiffPatches(spec, s1.nextSpec);
    expect(diffPatches.some((p) => p.path === '/themeAccent')).toBe(true);
    expect(diffPatches.some((p) => p.op === 'add' && p.path.startsWith('/surface/'))).toBe(true);
  });

  it('safely normalizes malformed LLM JSON specs without throwing', () => {
    const normalized = validateAndNormalizeAppSpec({
      title: 12345,
      domain: 'unknown_domain',
      collections: [{ id: 'c1', fields: [{ id: 'a', label: 'A', type: 'number' }], records: [{ a: '42' }] }],
      surface: [{ type: 'invalid-widget' }, { type: 'data-table', collectionId: 'c1' }],
    });
    expect(normalized.domain).toBe('general');
    expect(normalized.surface.length).toBe(1);
    expect(normalized.collections[0].records[0].a).toBe(42);
  });
});

describe('Share Link Codec & Security Guards', () => {
  it('roundtrips MorphAppSpec cleanly via sync and async compressed share tokens', async () => {
    const { spec } = synthesizeAppLocally('比较 4 个工作 Offer 加权评分器');
    const syncToken = encodeSpecToTokenSync(spec);
    const decodedSync = decodeSpecFromTokenSync(syncToken);
    expect(decodedSync?.title).toBe(spec.title);
    expect(decodedSync?.collections[0].records.length).toBe(4);

    const asyncToken = await encodeSpecToShareToken(spec);
    const decodedAsync = await decodeSpecFromShareToken(asyncToken);
    expect(decodedAsync?.title).toBe(spec.title);
    expect(decodedAsync?.surface.length).toBe(spec.surface.length);
  });

  it('rejects non-HTTP(S) LLM base URLs', () => {
    expect(validateLlmBaseUrl('https://api.deepseek.com/v1').ok).toBe(true);
    expect(validateLlmBaseUrl('http://127.0.0.1:11434/v1').ok).toBe(true);
    expect(validateLlmBaseUrl('file:///etc/passwd').ok).toBe(false);
    expect(validateLlmBaseUrl('javascript:alert(1)').ok).toBe(false);
  });
});

describe('AG-UI Express SSE Backend API', () => {
  const app = createApp();

  it('responds healthy on GET /api/health with v3.0 metadata and security headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.version).toBe('3.0.0');
    expect(res.body.protocols).toContain('A2UI-1.0');
    expect(res.body.protocols).toContain('W3C-WebMCP-11');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rejects invalid protocol on POST /api/models/test, validates specs, and exports HTML via POST /api/export/html', async () => {
    const badRes = await request(app)
      .post('/api/models/test')
      .send({ llm: { baseUrl: 'file:///tmp/x', model: 'test' } });
    expect(badRes.status).toBe(400);
    expect(badRes.body.ok).toBe(false);

    const { spec } = synthesizeAppLocally('14 天冲刺任务看板');
    const valRes = await request(app)
      .post('/api/ag-ui/validate')
      .send({ spec });
    expect(valRes.status).toBe(200);
    expect(valRes.body.ok).toBe(true);
    expect(valRes.body.tools.length).toBe(11);

    const htmlRes = await request(app)
      .post('/api/export/html')
      .send({ spec });
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers['content-type']).toContain('text/html');
    expect(htmlRes.text).toContain(spec.title);

    const badHtml = await request(app).post('/api/export/html').send({});
    expect(badHtml.status).toBe(400);

    const badSynth = await request(app).post('/api/ag-ui/synthesize').send({});
    expect(badSynth.status).toBe(400);
  });

  it('streams valid AG-UI SSE events for /api/ag-ui/synthesize and /api/ag-ui/morph with 11 WebMCP contracts', async () => {
    const synthRes = await request(app)
      .post('/api/ag-ui/synthesize')
      .send({ intent: '14 天冲刺任务看板' });
    expect(synthRes.status).toBe(200);
    expect(synthRes.headers['content-type']).toContain('text/event-stream');
    const { events } = parseSseBuffer(synthRes.text);
    const types = events.map((e) => e.type);
    expect(types).toContain('RUN_STARTED');
    expect(types).toContain('STATE_SNAPSHOT');
    expect(types).toContain('TOOL_CONTRACT_READY');
    expect(types).toContain('RUN_FINISHED');

    const contractEv = events.find((e) => e.type === 'TOOL_CONTRACT_READY');
    expect(contractEv?.type === 'TOOL_CONTRACT_READY' ? contractEv.tools.length : 0).toBe(11);

    const snapshotEv = events.find((e) => e.type === 'STATE_SNAPSHOT');
    expect(snapshotEv?.type).toBe('STATE_SNAPSHOT');
    if (snapshotEv && snapshotEv.type === 'STATE_SNAPSHOT') {
      const morphRes = await request(app)
        .post('/api/ag-ui/morph')
        .send({ spec: snapshotEv.spec, instruction: '增加一列 备注说明，并且换成蓝色主题' });
      expect(morphRes.status).toBe(200);
      const parsedMorph = parseSseBuffer(morphRes.text);
      expect(parsedMorph.events.some((e) => e.type === 'UI_SURFACE_PATCH')).toBe(true);
      const nextSnap = parsedMorph.events.find((e) => e.type === 'STATE_SNAPSHOT');
      expect(nextSnap?.type).toBe('STATE_SNAPSHOT');
      if (nextSnap && nextSnap.type === 'STATE_SNAPSHOT') {
        expect(nextSnap.spec.collections[0].fields.some((f) => f.label === '备注说明')).toBe(true);
        expect(nextSnap.spec.themeAccent).toBe('cobalt');
      }
    }
  });
});

describe('W3C WebMCP ModelContext Registry', () => {
  it('installs polyfill on document.modelContext, registers/invokes/unregisters tools cleanly', async () => {
    const fakeDoc: Record<string, any> = {};
    const reg = new WebMcpRegistry({ document: fakeDoc, navigator: {} });
    expect(reg.mode).toBe('polyfill');
    expect(typeof fakeDoc.modelContext.registerTool).toBe('function');

    await fakeDoc.modelContext.registerTool({
      name: 'demo_ping',
      description: 'Ping test',
      inputSchema: { type: 'object', properties: { msg: { type: 'string' } } },
      execute: ({ msg }: any) => ({ pong: msg }),
    });

    expect(reg.listTools().map((t) => t.name)).toContain('demo_ping');
    const invocation = await reg.invokeTool('demo_ping', { msg: 'webmcp' });
    expect(invocation.ok).toBe(true);
    expect(invocation.result).toEqual({ pong: 'webmcp' });
    expect(invocation.durationMs).toBeGreaterThanOrEqual(0);

    await fakeDoc.modelContext.unregisterTool('demo_ping');
    expect(reg.listTools().length).toBe(0);
  });

  it('validates tool arguments against JSON Schema (required, type, enum) before execution', async () => {
    const reg = new WebMcpRegistry({ document: {}, navigator: {} });
    let executed = false;
    await reg.registerTool({
      name: 'strict_tool',
      description: 'Strict schema test',
      inputSchema: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['fast', 'accurate'] },
          limit: { type: 'number' },
        },
        required: ['mode'],
      },
      execute: (args) => {
        executed = true;
        return args;
      },
    });

    const missingReq = await reg.invokeTool('strict_tool', {});
    expect(missingReq.ok).toBe(false);
    expect(missingReq.error).toContain('missing required parameter "mode"');
    expect(executed).toBe(false);

    const badEnum = await reg.invokeTool('strict_tool', { mode: 'turbo' });
    expect(badEnum.ok).toBe(false);
    expect(badEnum.error).toContain('must be one of');
    expect(executed).toBe(false);

    const badType = await reg.invokeTool('strict_tool', { mode: 'fast', limit: 'ten' });
    expect(badType.ok).toBe(false);
    expect(badType.error).toContain('must be a finite number');

    const good = await reg.invokeTool('strict_tool', { mode: 'fast', limit: 10 });
    expect(good.ok).toBe(true);
    expect(executed).toBe(true);

    reg.clearHistory();
    expect(reg.getHistory().length).toBe(0);
  });

  it('builds 11 strongly-typed WebMCP tool contracts for any spec', () => {
    const { spec } = synthesizeAppLocally('SaaS 采购报价对比', SAMPLE_SAAS_CSV);
    const contracts = buildWebMcpContracts(spec);
    expect(contracts.map((c) => c.name)).toEqual([
      'morphui_get_app_state',
      'morphui_set_variable',
      'morphui_add_record',
      'morphui_update_record',
      'morphui_delete_record',
      'morphui_filter_app',
      'morphui_evaluate_formula',
      'morphui_undo_redo',
      'morphui_bulk_mutate',
      'morphui_add_block',
      'morphui_morph_app',
    ]);
  });
});
