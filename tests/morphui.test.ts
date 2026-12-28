import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { validateAndNormalizeAppSpec } from '../shared/a2ui';
import { buildWebMcpContracts, computeSpecDiffPatches, parseSseBuffer } from '../shared/agui';
import { SAMPLE_SAAS_CSV, STARTER_SCENARIOS, morphAppLocally, parseStructuredData, synthesizeAppLocally } from '../shared/compiler';
import { evaluateFormula, evaluateTemplate, niceAxisRange, tryEvaluateFormula } from '../shared/formula';
import { validateLlmBaseUrl } from '../shared/llmAdapter';
import {
  buildFormulaEnv,
  evaluateChartData,
  evaluateDecisionMatrix,
  evaluateProgressList,
  generateMarkdownReport,
  resolveCollectionRecords,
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

    const md = parseStructuredData(`| 名称 | 费用 | 状态 |\n| --- | --- | --- |\n| A | $120 | 进行中 |\n| B | $300 | 已完成 |`);
    expect(md?.format).toBe('markdown');
    expect(md?.rows.length).toBe(2);

    const json = parseStructuredData(JSON.stringify([{ name: 'Alpha', score: 92 }, { name: 'Beta', score: 85 }]));
    expect(json?.format).toBe('json');
    expect(json?.rows.length).toBe(2);
  });

  it('ships 6 curated starter scenarios that all compile cleanly', () => {
    expect(STARTER_SCENARIOS.length).toBe(6);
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

  it('responds healthy on GET /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.protocols).toContain('A2UI-1.0');
  });

  it('rejects invalid protocol on POST /api/models/test and validates specs on POST /api/ag-ui/validate', async () => {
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
    expect(valRes.body.tools.length).toBe(9);
  });

  it('streams valid AG-UI SSE events for /api/ag-ui/synthesize and /api/ag-ui/morph with 9 WebMCP contracts', async () => {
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
    expect(contractEv?.type === 'TOOL_CONTRACT_READY' ? contractEv.tools.length : 0).toBe(9);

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

  it('builds 9 strongly-typed WebMCP tool contracts for any spec', () => {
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
      'morphui_morph_app',
    ]);
  });
});
