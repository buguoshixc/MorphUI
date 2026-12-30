/**
 * OpenAI-compatible Live LLM Adapter (DeepSeek / OpenAI / OpenRouter / Gemini OpenAI-compat / Local Ollama).
 *
 * Strictly validates LLM JSON output via `validateAndNormalizeAppSpec` so malformed
 * responses never break the UI and cleanly fall back to the local compiler.
 */

import { MorphAppSpec, isoNow, validateAndNormalizeAppSpec } from './a2ui';
import { computeSpecDiffPatches, type SurfacePatchOp } from './agui';

export interface LlmConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

const A2UI_SYSTEM_PROMPT = `You are MorphUI's A2UI 1.0 Declarative Interface Architect.
Output ONLY valid JSON matching the MorphAppSpec schema (no markdown fences, no commentary).

Schema overview:
{
  "title": string,
  "subtitle": string,
  "domain": "decision" | "finance" | "planning" | "metrics" | "data" | "general",
  "themeAccent": "emerald" | "cobalt" | "violet" | "amber" | "rose" | "slate",
  "variables": [{ "id": string, "label": string, "type": "number"|"boolean"|"select"|"text", "value": any, "min"?: number, "max"?: number, "step"?: number, "unit"?: string, "options"?: string[] }],
  "collections": [{
    "id": string, "name": string,
    "fields": [{ "id": string, "label": string, "type": "text"|"number"|"currency"|"percent"|"status"|"tag"|"date"|"boolean", "options"?: string[], "computedFormula"?: string }],
    "records": [{ "id": string, ... }]
  }],
  "highlights": [{ "id": string, "collectionId": string, "field": string, "operator": ">"|"<"|">="|"<="|"=="|"!=", "value"?: any, "varRef"?: string, "tone": "danger"|"warning"|"success"|"info", "label"?: string }],
  "surface": [
    { "id": string, "type": "kpi-row", "title"?: string, "items": [{ "label": string, "formula": string, "format": "number"|"currency"|"percent"|"text", "unit"?: string, "tone"?: "accent"|"success"|"warning"|"danger"|"info"|"neutral" }] },
    { "id": string, "type": "controls", "title"?: string, "variableIds": string[], "columns"?: number },
    { "id": string, "type": "decision-matrix", "title"?: string, "collectionId": string, "labelField": string, "criteria": [{ "field": string, "label": string, "weightVarId": string, "direction"?: "higher"|"lower" }] },
    { "id": string, "type": "chart", "title"?: string, "chartType": "bar"|"horizontal-bar"|"line"|"area"|"donut"|"scatter", "collectionId": string, "categoryField": string, "stacked"?: boolean, "xField"?: string, "yField"?: string, "sizeField"?: string, "showQuadrants"?: boolean, "series": [{ "id": string, "label": string, "source": "field", "field": string, "aggregate": "sum"|"avg"|"min"|"max"|"count" }] },
    { "id": string, "type": "pivot-summary", "title"?: string, "collectionId": string, "groupField": string, "valueField"?: string, "aggregate"?: "sum"|"avg"|"min"|"max" },
    { "id": string, "type": "timeline", "title"?: string, "collectionId": string, "labelField": string, "startField": string, "endField"?: string, "durationField"?: string, "statusField"?: string, "ownerField"?: string, "progressField"?: string },
    { "id": string, "type": "progress-list", "title"?: string, "collectionId"?: string, "labelField"?: string, "valueField"?: string, "targetField"?: string, "items"?: [{ "label": string, "currentFormula": string, "targetFormula": string, "unit"?: string }] },
    { "id": string, "type": "kanban", "title"?: string, "collectionId": string, "groupField": string, "columns": [{ "key": string, "label": string, "tone"?: string, "wipLimit"?: number }] },
    { "id": string, "type": "card-grid", "title"?: string, "collectionId": string, "titleField": string, "badgeField"?: string, "metricField"?: string },
    { "id": string, "type": "data-table", "title"?: string, "collectionId": string, "sortable": true, "filterable": true, "editable": true, "exportable": true, "pageSize"?: number },
    { "id": string, "type": "quick-add", "title"?: string, "collectionId": string, "submitLabel"?: string },
    { "id": string, "type": "callout", "title"?: string, "body": string, "tone"?: "info"|"success"|"warning"|"danger" }
  ],
  "filter"?: { "collectionId": string, "field": string, "operator": ">"|"<"|">="|"<="|"=="|"!="|"contains", "value": any, "label"?: string },
  "suggestedMorphs": string[]
}

Formula functions allowed: SUM, AVG, MIN, MAX, MEDIAN, STDEV, PERCENTILE(coll, field, p), SUMPRODUCT(coll, fieldA, fieldB), COUNT, COUNT_WHERE, SUM_WHERE, AVG_WHERE, COUNT_IF(coll, field, op, val), SUM_IF(coll, targetField, condField, op, val), AVG_IF(coll, targetField, condField, op, val), ROUND, FLOOR, CEIL, SQRT, LOG, EXP, ABS, POW, IF, CLAMP, MIN_VAL, MAX_VAL, COALESCE, CONCAT, LOWER, UPPER, LEN, CONTAINS, DAYS_BETWEEN, TODAY, PMT. Use vars.<id> and row.<field>.
Match the user's language (Chinese or English). Provide realistic, rich sample records if no raw data is given.`;

export function validateLlmBaseUrl(baseUrl: string): { ok: true; normalized: string } | { ok: false; error: string } {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: false, error: 'Base URL 不能为空' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Base URL 格式无效，请填写以 http:// 或 https:// 开头的完整地址' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: `不支持的协议 "${parsed.protocol}"，仅允许 http:// 或 https://` };
  }
  return { ok: true, normalized: trimmed };
}

function normalizeBaseUrl(baseUrl: string): string {
  const checked = validateLlmBaseUrl(baseUrl);
  if (!checked.ok) throw new Error(checked.error);
  return checked.normalized;
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('LLM 未返回有效的 JSON 对象');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

async function callChatCompletion(config: LlmConfig, messages: Array<{ role: string; content: string }>): Promise<string> {
  const url = `${normalizeBaseUrl(config.baseUrl)}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model.trim(),
        messages,
        temperature: 0.25,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`LLM HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }
    const json = (await res.json()) as any;
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('LLM 返回内容为空');
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

export async function synthesizeWithLlm(
  config: LlmConfig,
  intent: string,
  rawData?: string,
): Promise<{ spec: MorphAppSpec; narration: string }> {
  const userPrompt = rawData?.trim()
    ? `User Intent: ${intent}\n\nRaw Data:\n${rawData.slice(0, 6000)}\n\nSynthesize a complete MorphAppSpec JSON.`
    : `User Intent: ${intent}\n\nSynthesize a complete, richly populated MorphAppSpec JSON.`;

  const content = await callChatCompletion(config, [
    { role: 'system', content: A2UI_SYSTEM_PROMPT },
    { role: 'user', content: userPrompt },
  ]);

  const parsed = extractJsonObject(content);
  const spec = validateAndNormalizeAppSpec(parsed);
  if (!spec.surface.length) {
    throw new Error('LLM 生成的 A2UI surface 为空');
  }
  return {
    spec,
    narration: `已通过模型 ${config.model} 生成 A2UI 声明式微应用，包含 ${spec.surface.length} 个交互区块与 ${spec.collections.length} 个数据集合。`,
  };
}

export async function morphWithLlm(
  config: LlmConfig,
  currentSpec: MorphAppSpec,
  instruction: string,
): Promise<{ nextSpec: MorphAppSpec; patches: SurfacePatchOp[]; summary: string }> {
  const userPrompt = `Current MorphAppSpec JSON:\n${JSON.stringify({
    title: currentSpec.title,
    subtitle: currentSpec.subtitle,
    domain: currentSpec.domain,
    themeAccent: currentSpec.themeAccent,
    variables: currentSpec.variables,
    collections: currentSpec.collections,
    highlights: currentSpec.highlights,
    filter: currentSpec.filter,
    surface: currentSpec.surface,
    suggestedMorphs: currentSpec.suggestedMorphs,
  })}\n\nMorph Instruction: ${instruction}\n\nReturn the COMPLETE updated MorphAppSpec JSON while preserving existing user records unless asked to modify them.`;

  const content = await callChatCompletion(config, [
    { role: 'system', content: A2UI_SYSTEM_PROMPT },
    { role: 'user', content: userPrompt },
  ]);

  const parsed = extractJsonObject(content);
  const validated = validateAndNormalizeAppSpec(parsed);
  validated.id = currentSpec.id;
  validated.version = (currentSpec.version ?? 1) + 1;
  validated.createdAt = currentSpec.createdAt;
  validated.updatedAt = isoNow();
  if (currentSpec.seed) validated.seed = currentSpec.seed;

  const computedPatches = computeSpecDiffPatches(currentSpec, validated);
  const patches: SurfacePatchOp[] = computedPatches.length
    ? computedPatches
    : [
        {
          op: 'replace',
          path: '/surface',
          summary: `模型 ${config.model} 完成原位重塑：${instruction}`,
        },
      ];

  return {
    nextSpec: validated,
    patches,
    summary: `已通过 ${config.model} 完成原位重塑：「${instruction}」`,
  };
}

export async function testLlmConnection(config: LlmConfig): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const started = Date.now();
  try {
    const reply = await callChatCompletion(config, [
      { role: 'user', content: 'Reply with OK only.' },
    ]);
    return {
      ok: true,
      latencyMs: Date.now() - started,
      message: `连接成功（${config.model}）：${reply.slice(0, 60)}`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: err instanceof Error ? err.message : '连接失败',
    };
  }
}
