/**
 * MorphUI AG-UI Streaming Backend Server (Express + SSE).
 *
 * Endpoints:
 *  - GET  /api/health
 *  - POST /api/ag-ui/synthesize   (SSE stream of AG-UI events -> MorphAppSpec)
 *  - POST /api/ag-ui/morph        (SSE stream of AG-UI patch events -> updated MorphAppSpec)
 *  - POST /api/models/test        (Test OpenAI-compatible / Ollama endpoint)
 *
 * In production (when `dist/` exists), also serves the built React SPA.
 */

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isoNow, newSpecId, validateAndNormalizeAppSpec } from '../shared/a2ui';
import { AgUiEvent, EngineMode, buildWebMcpContracts, encodeSseEvent } from '../shared/agui';
import { morphAppLocally, synthesizeAppLocally } from '../shared/compiler';
import { LlmConfig, morphWithLlm, synthesizeWithLlm, testLlmConnection, validateLlmBaseUrl } from '../shared/llmAdapter';
import { generateStandaloneHtmlReport } from '../shared/runtime';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function sendSse(res: express.Response, event: AgUiEvent) {
  if (res.writableEnded || res.destroyed) return;
  res.write(encodeSseEvent(event));
}

function isUsableLlmConfig(raw: unknown): raw is LlmConfig {
  if (!raw || typeof raw !== 'object') return false;
  const c = raw as Partial<LlmConfig>;
  return Boolean(c.enabled && typeof c.baseUrl === 'string' && c.baseUrl.trim() && typeof c.model === 'string' && c.model.trim());
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      version: '3.0.0',
      service: 'morphui-ag-ui-server',
      protocols: ['A2UI-1.0', 'AG-UI-SSE', 'W3C-WebMCP-11'],
      timestamp: isoNow(),
    });
  });

  app.post('/api/models/test', async (req, res) => {
    const llm = req.body?.llm;
    if (!llm || typeof llm.baseUrl !== 'string' || !llm.baseUrl.trim() || typeof llm.model !== 'string' || !llm.model.trim()) {
      res.status(400).json({ ok: false, latencyMs: 0, message: '请填写完整的 Base URL 和模型名称' });
      return;
    }
    const urlCheck = validateLlmBaseUrl(llm.baseUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ ok: false, latencyMs: 0, message: urlCheck.error });
      return;
    }
    const result = await testLlmConnection({
      enabled: true,
      baseUrl: urlCheck.normalized,
      apiKey: typeof llm.apiKey === 'string' ? llm.apiKey : '',
      model: llm.model,
    });
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.post('/api/ag-ui/validate', (req, res) => {
    const rawSpec = req.body?.spec;
    if (!rawSpec || typeof rawSpec !== 'object') {
      res.status(400).json({ ok: false, error: '请提供待校验的 A2UI spec 对象' });
      return;
    }
    const spec = validateAndNormalizeAppSpec(rawSpec);
    res.json({
      ok: true,
      spec,
      tools: buildWebMcpContracts(spec),
    });
  });

  app.post('/api/export/html', (req, res) => {
    const rawSpec = req.body?.spec;
    if (!rawSpec || typeof rawSpec !== 'object') {
      res.status(400).json({ ok: false, error: '请提供待导出的 A2UI spec 对象' });
      return;
    }
    const spec = validateAndNormalizeAppSpec(rawSpec);
    const html = generateStandaloneHtmlReport(spec);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  });

  app.post('/api/ag-ui/synthesize', async (req, res) => {
    const intent = typeof req.body?.intent === 'string' ? req.body.intent.trim() : '';
    const rawData = typeof req.body?.rawData === 'string' ? req.body.rawData : '';
    const llm = req.body?.llm;

    if (!intent && !rawData.trim()) {
      res.status(400).json({ error: '请提供应用意图或粘贴结构化数据' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    const runId = newSpecId('run');
    const startedAt = Date.now();
    let mode: EngineMode = isUsableLlmConfig(llm) ? 'llm' : 'local-compiler';

    sendSse(res, {
      type: 'RUN_STARTED',
      runId,
      timestamp: isoNow(),
      mode,
      action: 'synthesize',
      intent: intent || '粘贴数据即时成表',
    });

    const step1At = Date.now();
    sendSse(res, {
      type: 'STEP_STARTED',
      runId,
      timestamp: isoNow(),
      step: 'intent_analysis',
      label: rawData.trim() ? '解析结构化数据并推断字段类型' : '分析自然语言意图与领域组件树',
    });

    let spec;
    let narration = '';
    let usedModel: string | undefined;

    if (isUsableLlmConfig(llm)) {
      try {
        const result = await synthesizeWithLlm(llm, intent, rawData);
        spec = result.spec;
        narration = result.narration;
        usedModel = llm.model;
      } catch (err) {
        mode = 'local-compiler';
        sendSse(res, {
          type: 'RUN_ERROR',
          runId,
          timestamp: isoNow(),
          message: `外部模型调用失败（${err instanceof Error ? err.message : '未知错误'}），已自动回退到本地零配置语义引擎。`,
          recoverable: true,
          fallbackUsed: true,
        });
        const fallback = synthesizeAppLocally(intent, rawData);
        spec = fallback.spec;
        narration = fallback.narration;
      }
    } else {
      const result = synthesizeAppLocally(intent, rawData);
      spec = result.spec;
      narration = result.narration;
    }

    sendSse(res, {
      type: 'STEP_FINISHED',
      runId,
      timestamp: isoNow(),
      step: 'intent_analysis',
      durationMs: Math.max(1, Date.now() - step1At),
    });

    sendSse(res, {
      type: 'TEXT_MESSAGE_DELTA',
      runId,
      timestamp: isoNow(),
      delta: narration,
    });

    const step2At = Date.now();
    sendSse(res, {
      type: 'STEP_STARTED',
      runId,
      timestamp: isoNow(),
      step: 'a2ui_synthesis',
      label: '校验并输出 A2UI 声明式组件树',
    });

    sendSse(res, {
      type: 'STATE_SNAPSHOT',
      runId,
      timestamp: isoNow(),
      spec,
    });

    sendSse(res, {
      type: 'STEP_FINISHED',
      runId,
      timestamp: isoNow(),
      step: 'a2ui_synthesis',
      durationMs: Math.max(1, Date.now() - step2At),
    });

    sendSse(res, {
      type: 'TOOL_CONTRACT_READY',
      runId,
      timestamp: isoNow(),
      tools: buildWebMcpContracts(spec),
    });

    sendSse(res, {
      type: 'RUN_FINISHED',
      runId,
      timestamp: isoNow(),
      durationMs: Math.max(1, Date.now() - startedAt),
      summary: narration,
      engineUsed: mode,
      ...(usedModel ? { model: usedModel } : {}),
    });

    if (!clientClosed && !res.writableEnded) {
      res.end();
    }
  });

  app.post('/api/ag-ui/morph', async (req, res) => {
    const rawSpec = req.body?.spec;
    const instruction = typeof req.body?.instruction === 'string' ? req.body.instruction.trim() : '';
    const llm = req.body?.llm;

    if (!rawSpec || !instruction) {
      res.status(400).json({ error: '缺少当前微应用规格或重塑指令' });
      return;
    }

    const currentSpec = validateAndNormalizeAppSpec(rawSpec);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    const runId = newSpecId('morph');
    const startedAt = Date.now();
    let mode: EngineMode = isUsableLlmConfig(llm) ? 'llm' : 'local-compiler';

    sendSse(res, {
      type: 'RUN_STARTED',
      runId,
      timestamp: isoNow(),
      mode,
      action: 'morph',
      intent: instruction,
    });

    sendSse(res, {
      type: 'STEP_STARTED',
      runId,
      timestamp: isoNow(),
      step: 'in_place_morph',
      label: '解析原位重塑指令并计算 A2UI 结构增量',
    });

    let nextSpec = currentSpec;
    let patches = [];
    let summary = '';
    let usedModel: string | undefined;

    if (isUsableLlmConfig(llm)) {
      try {
        const resLlm = await morphWithLlm(llm, currentSpec, instruction);
        nextSpec = resLlm.nextSpec;
        patches = resLlm.patches;
        summary = resLlm.summary;
        usedModel = llm.model;
      } catch (err) {
        mode = 'local-compiler';
        sendSse(res, {
          type: 'RUN_ERROR',
          runId,
          timestamp: isoNow(),
          message: `外部模型重塑失败（${err instanceof Error ? err.message : '未知错误'}），已自动回退到本地原位重塑引擎。`,
          recoverable: true,
          fallbackUsed: true,
        });
        const local = morphAppLocally(currentSpec, instruction);
        nextSpec = local.nextSpec;
        patches = local.patches;
        summary = local.summary;
      }
    } else {
      const local = morphAppLocally(currentSpec, instruction);
      nextSpec = local.nextSpec;
      patches = local.patches;
      summary = local.summary;
    }

    sendSse(res, {
      type: 'UI_SURFACE_PATCH',
      runId,
      timestamp: isoNow(),
      patches,
    });

    sendSse(res, {
      type: 'TEXT_MESSAGE_DELTA',
      runId,
      timestamp: isoNow(),
      delta: summary,
    });

    sendSse(res, {
      type: 'STATE_SNAPSHOT',
      runId,
      timestamp: isoNow(),
      spec: nextSpec,
    });

    sendSse(res, {
      type: 'TOOL_CONTRACT_READY',
      runId,
      timestamp: isoNow(),
      tools: buildWebMcpContracts(nextSpec),
    });

    sendSse(res, {
      type: 'STEP_FINISHED',
      runId,
      timestamp: isoNow(),
      step: 'in_place_morph',
      durationMs: Math.max(1, Date.now() - startedAt),
    });

    sendSse(res, {
      type: 'RUN_FINISHED',
      runId,
      timestamp: isoNow(),
      durationMs: Math.max(1, Date.now() - startedAt),
      summary,
      engineUsed: mode,
      ...(usedModel ? { model: usedModel } : {}),
    });

    if (!clientClosed && !res.writableEnded) {
      res.end();
    }
  });

  // Serve built frontend in production
  const distDir = path.resolve(__dirname, '../dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

// Only listen when run directly (not imported by Vitest)
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  const port = Number(process.env.PORT ?? 3141);
  const app = createApp();
  app.listen(port, () => {
    console.log(`[MorphUI] AG-UI SSE Server listening at http://localhost:${port}`);
  });
}
