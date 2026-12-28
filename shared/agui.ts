/**
 * AG-UI (Agent-User Interaction) Streaming Event Protocol + WebMCP Tool Contract types.
 */

import type { MorphAppSpec } from './a2ui';

export type EngineMode = 'local-compiler' | 'llm';

export interface SurfacePatchOp {
  op: 'add' | 'replace' | 'remove';
  path: string;
  summary: string;
  value?: unknown;
}

export interface WebMcpToolContract {
  name: string;
  title: string;
  description: string;
  readOnlyHint: boolean;
  inputSchema: Record<string, unknown>;
}

export type AgUiEvent =
  | {
      type: 'RUN_STARTED';
      runId: string;
      timestamp: string;
      mode: EngineMode;
      action: 'synthesize' | 'morph';
      intent: string;
    }
  | {
      type: 'STEP_STARTED';
      runId: string;
      timestamp: string;
      step: string;
      label: string;
    }
  | {
      type: 'STEP_FINISHED';
      runId: string;
      timestamp: string;
      step: string;
      durationMs: number;
    }
  | {
      type: 'TEXT_MESSAGE_DELTA';
      runId: string;
      timestamp: string;
      delta: string;
    }
  | {
      type: 'STATE_SNAPSHOT';
      runId: string;
      timestamp: string;
      spec: MorphAppSpec;
    }
  | {
      type: 'UI_SURFACE_PATCH';
      runId: string;
      timestamp: string;
      patches: SurfacePatchOp[];
    }
  | {
      type: 'TOOL_CONTRACT_READY';
      runId: string;
      timestamp: string;
      tools: WebMcpToolContract[];
    }
  | {
      type: 'RUN_FINISHED';
      runId: string;
      timestamp: string;
      durationMs: number;
      summary: string;
      engineUsed: EngineMode;
      model?: string;
    }
  | {
      type: 'RUN_ERROR';
      runId: string;
      timestamp: string;
      message: string;
      recoverable: boolean;
      fallbackUsed?: boolean;
    };

export function encodeSseEvent(event: AgUiEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/**
 * Incremental SSE parser for browser fetch ReadableStream chunks.
 */
export function parseSseBuffer(buffer: string): { events: AgUiEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: AgUiEvent[] = [];

  for (const block of blocks) {
    const lines = block.split('\n');
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (!dataLines.length) continue;
    try {
      const parsed = JSON.parse(dataLines.join('\n')) as AgUiEvent;
      if (parsed && typeof parsed.type === 'string') {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed SSE frames
    }
  }
  return { events, rest };
}

export function buildWebMcpContracts(spec: MorphAppSpec): WebMcpToolContract[] {
  const varIds = spec.variables.map((v) => v.id);
  const collIds = spec.collections.map((c) => c.id);

  return [
    {
      name: 'morphui_get_app_state',
      title: '读取当前微应用实时状态',
      description: `读取「${spec.title}」的实时变量、公式 KPI、数据集记录与 A2UI 结构。`,
      readOnlyHint: true,
      inputSchema: {
        type: 'object',
        properties: {},
      },
    },
    {
      name: 'morphui_set_variable',
      title: '修改交互变量/滑块',
      description: `更新「${spec.title}」中的响应式变量，触发实时公式与图表重算。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          variableId: {
            type: 'string',
            description: '目标变量 ID',
            ...(varIds.length ? { enum: varIds } : {}),
          },
          value: {
            description: '新的数值、布尔值或字符串选项',
          },
        },
        required: ['variableId', 'value'],
      },
    },
    {
      name: 'morphui_add_record',
      title: '新增数据记录',
      description: `向「${spec.title}」的数据集合中插入一条新记录。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: {
            type: 'string',
            description: '目标集合 ID',
            ...(collIds.length ? { enum: collIds } : {}),
          },
          record: {
            type: 'object',
            description: '字段键值对对象',
          },
        },
        required: ['record'],
      },
    },
    {
      name: 'morphui_update_record',
      title: '更新指定记录',
      description: `按记录 ID 原位更新「${spec.title}」中的字段值。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: {
            type: 'string',
            ...(collIds.length ? { enum: collIds } : {}),
          },
          recordId: {
            type: 'string',
            description: '记录 ID',
          },
          patch: {
            type: 'object',
            description: '要修改的字段键值对',
          },
        },
        required: ['recordId', 'patch'],
      },
    },
    {
      name: 'morphui_delete_record',
      title: '删除指定记录',
      description: `按记录 ID 从「${spec.title}」中删除一条记录。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: {
            type: 'string',
            ...(collIds.length ? { enum: collIds } : {}),
          },
          recordId: {
            type: 'string',
            description: '记录 ID',
          },
        },
        required: ['recordId'],
      },
    },
    {
      name: 'morphui_morph_app',
      title: '自然语言原位重塑界面',
      description: `用自然语言指令实时改造「${spec.title}」的 A2UI 组件树（如切换看板、添加图表、新增阈值高亮或滑块）。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          instruction: {
            type: 'string',
            description: '自然语言重塑指令，例如“切换成看板视图”或“把超过 5000 的标红”',
          },
        },
        required: ['instruction'],
      },
    },
  ];
}
