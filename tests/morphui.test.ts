import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { validateAndNormalizeAppSpec } from '../shared/a2ui';
import { parseSseBuffer } from '../shared/agui';
import { SAMPLE_SAAS_CSV, morphAppLocally, parseStructuredData, synthesizeAppLocally } from '../shared/compiler';
import { evaluateFormula, evaluateTemplate, tryEvaluateFormula } from '../shared/formula';
import { buildFormulaEnv, evaluateChartData, evaluateDecisionMatrix } from '../shared/runtime';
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
    expect(evaluateFormula('COUNT(items)', env)).toBe(3);
    expect(evaluateFormula('COUNT_WHERE(items, status, "done")', env)).toBe(2);
    expect(evaluateFormula('IF(SUM(items, cost) >= vars.budget, "达标", "不足")', env)).toBe('达标');
    expect(evaluateFormula('ROUND(POW(1 + vars.rate, 2) * 100, 1)', env)).toBe(121);
    expect(evaluateTemplate('共 {{COUNT(items)}} 项，合计 ${{SUM(items, cost)}}', env)).toBe('共 3 项，合计 $1,000');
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

describe('Structured Data & Domain Intent Compilers', () => {
  it('parses CSV, Markdown table, and JSON arrays accurately', () => {
    const csv = parseStructuredData(SAMPLE_SAAS_CSV);
    expect(csv?.format).toBe('csv');
    expect(csv?.headers.length).toBe(6);
    expect(csv?.rows.length).toBe(6);

    const md = parseStructuredData(`| 名称 | 费用 | 状态 |\n| --- | --- | --- |\n| A | $120 | 进行中 |\n| B | $300 | 已完成 |`);
    expect(md?.format).toBe('markdown');
    expect(md?.rows.length).toBe(2);

    const json = parseStructuredData(JSON.stringify([{ name: 'Alpha', score: 92 }, { name: 'Beta', score: 85 }]));
    expect(json?.format).toBe('json');
    expect(json?.rows.length).toBe(2);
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

  it('synthesizes raw CSV into a typed interactive dashboard', () => {
    const { spec } = synthesizeAppLocally('SaaS 采购报价对比', SAMPLE_SAAS_CSV);
    expect(spec.domain).toBe('data');
    expect(spec.collections[0].records.length).toBe(6);
    expect(spec.collections[0].fields.some((f) => f.type === 'currency')).toBe(true);
    expect(spec.surface.some((n) => n.type === 'data-table')).toBe(true);
    expect(spec.surface.some((n) => n.type === 'chart')).toBe(true);
  });
});

describe('Natural-Language In-Place Morph Engine', () => {
  it('morphs existing apps in-place while preserving user records', () => {
    const { spec } = synthesizeAppLocally('SaaS 采购报价对比', SAMPLE_SAAS_CSV);
    spec.collections[0].records[0].customMarker = 'kept';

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

describe('AG-UI Express SSE Backend API', () => {
  const app = createApp();

  it('responds healthy on GET /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.protocols).toContain('A2UI-1.0');
  });

  it('streams valid AG-UI SSE events for /api/ag-ui/synthesize and /api/ag-ui/morph', async () => {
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

    const snapshotEv = events.find((e) => e.type === 'STATE_SNAPSHOT');
    expect(snapshotEv?.type).toBe('STATE_SNAPSHOT');
    if (snapshotEv && snapshotEv.type === 'STATE_SNAPSHOT') {
      const morphRes = await request(app)
        .post('/api/ag-ui/morph')
        .send({ spec: snapshotEv.spec, instruction: '增加一列 备注说明' });
      expect(morphRes.status).toBe(200);
      const parsedMorph = parseSseBuffer(morphRes.text);
      expect(parsedMorph.events.some((e) => e.type === 'UI_SURFACE_PATCH')).toBe(true);
      const nextSnap = parsedMorph.events.find((e) => e.type === 'STATE_SNAPSHOT');
      expect(nextSnap?.type).toBe('STATE_SNAPSHOT');
      if (nextSnap && nextSnap.type === 'STATE_SNAPSHOT') {
        expect(nextSnap.spec.collections[0].fields.some((f) => f.label === '备注说明')).toBe(true);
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
});
