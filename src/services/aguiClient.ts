/**
 * Browser AG-UI SSE client with graceful local-compiler fallback if the API server is offline.
 */

import type { MorphAppSpec } from '@shared/a2ui';
import { isoNow, newSpecId } from '@shared/a2ui';
import { AgUiEvent, buildWebMcpContracts, parseSseBuffer } from '@shared/agui';
import { morphAppLocally, synthesizeAppLocally } from '@shared/compiler';
import type { LlmConfig } from '@shared/llmAdapter';

async function consumeSse(
  url: string,
  body: Record<string, unknown>,
  onEvent: (event: AgUiEvent) => void,
): Promise<boolean> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => `HTTP ${res.status}`);
    throw new Error(errText || `HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSseBuffer(buffer);
    buffer = rest;
    for (const ev of events) {
      onEvent(ev);
    }
  }
  if (buffer.trim()) {
    const { events } = parseSseBuffer(`${buffer}\n\n`);
    for (const ev of events) onEvent(ev);
  }
  return true;
}

export async function streamSynthesize(params: {
  intent: string;
  rawData?: string;
  llm?: LlmConfig;
  onEvent: (event: AgUiEvent) => void;
}): Promise<MorphAppSpec> {
  let finalSpec: MorphAppSpec | null = null;

  const wrappedOnEvent = (ev: AgUiEvent) => {
    if (ev.type === 'STATE_SNAPSHOT') finalSpec = ev.spec;
    params.onEvent(ev);
  };

  try {
    await consumeSse(
      '/api/ag-ui/synthesize',
      { intent: params.intent, rawData: params.rawData, llm: params.llm },
      wrappedOnEvent,
    );
    if (finalSpec) return finalSpec;
  } catch {
    // Graceful client-side AG-UI synthesis if backend server isn't running
    const runId = newSpecId('local_run');
    const t0 = Date.now();
    wrappedOnEvent({
      type: 'RUN_STARTED',
      runId,
      timestamp: isoNow(),
      mode: 'local-compiler',
      action: 'synthesize',
      intent: params.intent || '数据工作台',
    });
    const { spec, narration } = synthesizeAppLocally(params.intent, params.rawData);
    wrappedOnEvent({ type: 'TEXT_MESSAGE_DELTA', runId, timestamp: isoNow(), delta: narration });
    wrappedOnEvent({ type: 'STATE_SNAPSHOT', runId, timestamp: isoNow(), spec });
    wrappedOnEvent({ type: 'TOOL_CONTRACT_READY', runId, timestamp: isoNow(), tools: buildWebMcpContracts(spec) });
    wrappedOnEvent({
      type: 'RUN_FINISHED',
      runId,
      timestamp: isoNow(),
      durationMs: Math.max(1, Date.now() - t0),
      summary: narration,
      engineUsed: 'local-compiler',
    });
    return spec;
  }

  const fallback = synthesizeAppLocally(params.intent, params.rawData);
  return fallback.spec;
}

export async function streamMorph(params: {
  spec: MorphAppSpec;
  instruction: string;
  llm?: LlmConfig;
  onEvent: (event: AgUiEvent) => void;
}): Promise<MorphAppSpec> {
  let finalSpec: MorphAppSpec | null = null;

  const wrappedOnEvent = (ev: AgUiEvent) => {
    if (ev.type === 'STATE_SNAPSHOT') finalSpec = ev.spec;
    params.onEvent(ev);
  };

  try {
    await consumeSse(
      '/api/ag-ui/morph',
      { spec: params.spec, instruction: params.instruction, llm: params.llm },
      wrappedOnEvent,
    );
    if (finalSpec) return finalSpec;
  } catch {
    const runId = newSpecId('local_morph');
    const t0 = Date.now();
    wrappedOnEvent({
      type: 'RUN_STARTED',
      runId,
      timestamp: isoNow(),
      mode: 'local-compiler',
      action: 'morph',
      intent: params.instruction,
    });
    const { nextSpec, patches, summary } = morphAppLocally(params.spec, params.instruction);
    wrappedOnEvent({ type: 'UI_SURFACE_PATCH', runId, timestamp: isoNow(), patches });
    wrappedOnEvent({ type: 'TEXT_MESSAGE_DELTA', runId, timestamp: isoNow(), delta: summary });
    wrappedOnEvent({ type: 'STATE_SNAPSHOT', runId, timestamp: isoNow(), spec: nextSpec });
    wrappedOnEvent({ type: 'TOOL_CONTRACT_READY', runId, timestamp: isoNow(), tools: buildWebMcpContracts(nextSpec) });
    wrappedOnEvent({
      type: 'RUN_FINISHED',
      runId,
      timestamp: isoNow(),
      durationMs: Math.max(1, Date.now() - t0),
      summary,
      engineUsed: 'local-compiler',
    });
    return nextSpec;
  }

  return morphAppLocally(params.spec, params.instruction).nextSpec;
}

export async function testModelEndpoint(llm: LlmConfig): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  try {
    const res = await fetch('/api/models/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ llm }),
    });
    return (await res.json()) as { ok: boolean; latencyMs: number; message: string };
  } catch (err) {
    return {
      ok: false,
      latencyMs: 0,
      message: `无法连接本地 AG-UI 服务：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
