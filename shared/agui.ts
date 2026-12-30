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

export function computeSpecDiffPatches(prev: MorphAppSpec, next: MorphAppSpec): SurfacePatchOp[] {
  const patches: SurfacePatchOp[] = [];

  if (prev.title !== next.title) {
    patches.push({ op: 'replace', path: '/title', summary: `标题变更为「${next.title}」`, value: next.title });
  }
  if (prev.themeAccent !== next.themeAccent) {
    patches.push({ op: 'replace', path: '/themeAccent', summary: `主题色切换为 ${next.themeAccent}`, value: next.themeAccent });
  }

  const prevFilter = JSON.stringify(prev.filter ?? null);
  const nextFilter = JSON.stringify(next.filter ?? null);
  if (prevFilter !== nextFilter) {
    if (!next.filter) {
      patches.push({ op: 'remove', path: '/filter', summary: '清除全局视图筛选' });
    } else {
      patches.push({
        op: prev.filter ? 'replace' : 'add',
        path: '/filter',
        summary: `设置全局筛选：${next.filter.label ?? `${next.filter.field} ${next.filter.operator} ${String(next.filter.value)}`}`,
        value: next.filter,
      });
    }
  }

  const prevVarIds = new Set(prev.variables.map((v) => v.id));
  const nextVarIds = new Set(next.variables.map((v) => v.id));
  for (const v of next.variables) {
    if (!prevVarIds.has(v.id)) {
      patches.push({ op: 'add', path: `/variables/${v.id}`, summary: `新增交互变量「${v.label}」`, value: v });
    }
  }
  for (const v of prev.variables) {
    if (!nextVarIds.has(v.id)) {
      patches.push({ op: 'remove', path: `/variables/${v.id}`, summary: `移除交互变量「${v.label}」` });
    }
  }

  const prevCollMap = new Map(prev.collections.map((c) => [c.id, c]));
  for (const coll of next.collections) {
    const oldColl = prevCollMap.get(coll.id);
    if (!oldColl) {
      patches.push({ op: 'add', path: `/collections/${coll.id}`, summary: `新增数据集合「${coll.name}」` });
      continue;
    }
    const oldFieldIds = new Set(oldColl.fields.map((f) => f.id));
    const newFieldIds = new Set(coll.fields.map((f) => f.id));
    for (const f of coll.fields) {
      if (!oldFieldIds.has(f.id)) {
        patches.push({ op: 'add', path: `/collections/${coll.id}/fields/${f.id}`, summary: `新增字段「${f.label}」`, value: f });
      }
    }
    for (const f of oldColl.fields) {
      if (!newFieldIds.has(f.id)) {
        patches.push({ op: 'remove', path: `/collections/${coll.id}/fields/${f.id}`, summary: `移除字段「${f.label}」` });
      }
    }
    if (oldColl.records.length !== coll.records.length) {
      const delta = coll.records.length - oldColl.records.length;
      patches.push({
        op: 'replace',
        path: `/collections/${coll.id}/records`,
        summary: `集合「${coll.name}」记录数变更 (${delta > 0 ? `+${delta}` : delta}，当前 ${coll.records.length} 条)`,
      });
    }
  }

  const prevHlIds = new Set(prev.highlights.map((h) => h.id));
  const nextHlIds = new Set(next.highlights.map((h) => h.id));
  for (const h of next.highlights) {
    if (!prevHlIds.has(h.id)) {
      patches.push({ op: 'add', path: `/highlights/${h.id}`, summary: `新增高亮规则「${h.label ?? h.field}」`, value: h });
    }
  }
  for (const h of prev.highlights) {
    if (!nextHlIds.has(h.id)) {
      patches.push({ op: 'remove', path: `/highlights/${h.id}`, summary: `移除高亮规则「${h.label ?? h.field}」` });
    }
  }

  const prevNodeMap = new Map(prev.surface.map((n) => [n.id, n]));
  const nextNodeMap = new Map(next.surface.map((n) => [n.id, n]));
  for (const node of next.surface) {
    const oldNode = prevNodeMap.get(node.id);
    if (!oldNode) {
      patches.push({ op: 'add', path: `/surface/${node.id}`, summary: `新增 ${node.type} 区块「${node.title ?? node.id}」` });
    } else if (JSON.stringify(oldNode) !== JSON.stringify(node)) {
      patches.push({ op: 'replace', path: `/surface/${node.id}`, summary: `更新 ${node.type} 区块「${node.title ?? node.id}」` });
    }
  }
  for (const node of prev.surface) {
    if (!nextNodeMap.has(node.id)) {
      patches.push({ op: 'remove', path: `/surface/${node.id}`, summary: `移除 ${node.type} 区块「${node.title ?? node.id}」` });
    }
  }

  return patches;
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
      name: 'morphui_filter_app',
      title: '筛选与查询微应用记录',
      description: `在「${spec.title}」上设置或清除全局视图筛选器，或只读查询匹配记录。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['set', 'clear', 'query'],
            description: 'set=应用全局筛选，clear=清除筛选，query=只读检索匹配记录',
          },
          collectionId: {
            type: 'string',
            ...(collIds.length ? { enum: collIds } : {}),
          },
          field: {
            type: 'string',
            description: '要筛选的字段 ID',
          },
          operator: {
            type: 'string',
            enum: ['>', '<', '>=', '<=', '==', '!=', 'contains'],
            description: '比较运算符',
          },
          value: {
            description: '比较目标值',
          },
        },
        required: ['action'],
      },
    },
    {
      name: 'morphui_evaluate_formula',
      title: '安全执行实时公式',
      description: `在「${spec.title}」的实时状态上下文中执行安全公式（如 SUM / SUM_WHERE / AVG / MEDIAN / IF / PMT）。`,
      readOnlyHint: true,
      inputSchema: {
        type: 'object',
        properties: {
          formula: {
            type: 'string',
            description: 'MorphUI 安全公式表达式',
          },
        },
        required: ['formula'],
      },
    },
    {
      name: 'morphui_undo_redo',
      title: '时光机撤销/重做',
      description: `在「${spec.title}」的不可变版本快照之间执行撤销（undo）或重做（redo）。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          direction: {
            type: 'string',
            enum: ['undo', 'redo'],
            description: 'undo=撤销至上一版本，redo=重做至下一版本',
          },
        },
        required: ['direction'],
      },
    },
    {
      name: 'morphui_bulk_mutate',
      title: '批量增删改记录',
      description: `在一次原子操作中批量插入、更新或删除「${spec.title}」中的多条记录，并自动生成时光机快照。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: {
            type: 'string',
            ...(collIds.length ? { enum: collIds } : {}),
          },
          operations: {
            type: 'array',
            description: '批量操作数组，每项包含 op (add|update|delete) 及对应参数',
          },
        },
        required: ['operations'],
      },
    },
    {
      name: 'morphui_add_block',
      title: '动态添加 A2UI 区块',
      description: `向「${spec.title}」画布中动态追加一个受控 A2UI 组件区块（如 chart / pivot-summary / timeline / progress-list / kpi-row / callout）。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          block: {
            type: 'object',
            description: 'A2UI SurfaceNode 规格对象，将自动通过 schema 校验器归一化',
          },
          position: {
            type: 'string',
            enum: ['top', 'bottom'],
            description: '插入位置（默认 bottom）',
          },
        },
        required: ['block'],
      },
    },
    {
      name: 'morphui_morph_app',
      title: '自然语言原位重塑界面',
      description: `用自然语言指令实时改造「${spec.title}」的 A2UI 组件树（如切换看板、添加图表/时间轴/透视汇总、新增阈值高亮或滑块）。`,
      readOnlyHint: false,
      inputSchema: {
        type: 'object',
        properties: {
          instruction: {
            type: 'string',
            description: '自然语言重塑指令，例如“切换成看板视图”或“按状态分组汇总”',
          },
        },
        required: ['instruction'],
      },
    },
  ];
}
