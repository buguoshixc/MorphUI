/**
 * W3C WebMCP (`document.modelContext` / `navigator.modelContext`) Adapter & Polyfill.
 *
 * Feature-detects native Chromium WebMCP when present, and installs a spec-compliant
 * ModelContext polyfill on `document.modelContext` otherwise so every generated MorphUI
 * micro-app exposes live JSON-Schema typed tools for <1ms in-process invocation.
 */

export interface ModelContextTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
  };
  execute: (args: Record<string, any>) => Promise<unknown> | unknown;
}

export interface WebMcpInvocationRecord {
  id: string;
  toolName: string;
  args: Record<string, any>;
  ok: boolean;
  result?: unknown;
  error?: string;
  durationMs: number;
  timestamp: string;
}

export interface ModelContextLike {
  registerTool: (tool: ModelContextTool) => Promise<void> | void;
  unregisterTool: (name: string) => Promise<void> | void;
}

export function validateArgsAgainstSchema(
  schema: Record<string, unknown> | undefined,
  args: Record<string, any>,
): string | null {
  if (!schema || typeof schema !== 'object') return null;
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  for (const key of required) {
    if (args[key] === undefined || args[key] === null) {
      return `Schema validation failed: missing required parameter "${key}"`;
    }
  }
  const props = (schema.properties && typeof schema.properties === 'object'
    ? schema.properties
    : {}) as Record<string, Record<string, unknown>>;
  for (const [key, propSchema] of Object.entries(props)) {
    if (args[key] === undefined) continue;
    const val = args[key];
    const expectedType = propSchema?.type;
    if (expectedType === 'string' && typeof val !== 'string') {
      return `Schema validation failed: parameter "${key}" must be a string`;
    }
    if (expectedType === 'number' && (typeof val !== 'number' || !Number.isFinite(val))) {
      return `Schema validation failed: parameter "${key}" must be a finite number`;
    }
    if (expectedType === 'boolean' && typeof val !== 'boolean') {
      return `Schema validation failed: parameter "${key}" must be a boolean`;
    }
    if (expectedType === 'array' && !Array.isArray(val)) {
      return `Schema validation failed: parameter "${key}" must be an array`;
    }
    if (expectedType === 'object' && (!val || typeof val !== 'object' || Array.isArray(val))) {
      return `Schema validation failed: parameter "${key}" must be an object`;
    }
    if (Array.isArray(propSchema?.enum) && propSchema.enum.length > 0 && !propSchema.enum.includes(val)) {
      return `Schema validation failed: parameter "${key}" must be one of [${propSchema.enum.join(', ')}]`;
    }
  }
  return null;
}

export class WebMcpRegistry {
  private tools = new Map<string, ModelContextTool>();
  private listeners = new Set<() => void>();
  private history: WebMcpInvocationRecord[] = [];
  private nativeContext: ModelContextLike | null = null;
  public readonly mode: 'native' | 'polyfill';

  constructor(host?: { document?: any; navigator?: any }) {
    const doc = host?.document ?? (typeof document !== 'undefined' ? document : undefined);
    const nav = host?.navigator ?? (typeof navigator !== 'undefined' ? navigator : undefined);
    const native = (doc?.modelContext ?? nav?.modelContext) as ModelContextLike | undefined;

    if (native && typeof native.registerTool === 'function' && typeof native.unregisterTool === 'function') {
      this.nativeContext = native;
      this.mode = 'native';
    } else {
      this.mode = 'polyfill';
      if (doc && !doc.modelContext) {
        const polyfill: ModelContextLike & { listTools: () => ModelContextTool[] } = {
          registerTool: (tool: ModelContextTool) => this.registerTool(tool),
          unregisterTool: (name: string) => this.unregisterTool(name),
          listTools: () => this.listTools(),
        };
        try {
          Object.defineProperty(doc, 'modelContext', {
            value: polyfill,
            configurable: true,
            writable: true,
          });
        } catch {
          doc.modelContext = polyfill;
        }
      }
    }
  }

  async registerTool(tool: ModelContextTool): Promise<void> {
    if (!tool?.name) throw new Error('WebMCP tool requires a non-empty name');
    this.tools.set(tool.name, tool);
    if (this.nativeContext) {
      try {
        await this.nativeContext.registerTool(tool);
      } catch {
        // Keep local registry operational even if native origin trial rejects
      }
    }
    this.emit();
  }

  async unregisterTool(name: string): Promise<void> {
    if (!this.tools.has(name)) return;
    this.tools.delete(name);
    if (this.nativeContext) {
      try {
        await this.nativeContext.unregisterTool(name);
      } catch {
        // Ignore native cleanup error
      }
    }
    this.emit();
  }

  listTools(): ModelContextTool[] {
    return Array.from(this.tools.values());
  }

  getHistory(): WebMcpInvocationRecord[] {
    return this.history;
  }

  clearHistory(): void {
    this.history = [];
    this.emit();
  }

  async invokeTool(name: string, args: Record<string, any> = {}): Promise<WebMcpInvocationRecord> {
    const tool = this.tools.get(name);
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!tool) {
      const rec: WebMcpInvocationRecord = {
        id: `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        toolName: name,
        args,
        ok: false,
        error: `Tool "${name}" is not registered in document.modelContext`,
        durationMs: 0,
        timestamp: new Date().toISOString(),
      };
      this.history = [rec, ...this.history].slice(0, 60);
      this.emit();
      return rec;
    }

    const safeArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    const schemaError = validateArgsAgainstSchema(tool.inputSchema, safeArgs);
    if (schemaError) {
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const rec: WebMcpInvocationRecord = {
        id: `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        toolName: name,
        args: safeArgs,
        ok: false,
        error: schemaError,
        durationMs: Math.max(0.01, Math.round((t1 - t0) * 100) / 100),
        timestamp: new Date().toISOString(),
      };
      this.history = [rec, ...this.history].slice(0, 60);
      this.emit();
      return rec;
    }

    try {
      const result = await tool.execute(safeArgs);
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const rec: WebMcpInvocationRecord = {
        id: `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        toolName: name,
        args: safeArgs,
        ok: true,
        result,
        durationMs: Math.max(0.01, Math.round((t1 - t0) * 100) / 100),
        timestamp: new Date().toISOString(),
      };
      this.history = [rec, ...this.history].slice(0, 60);
      this.emit();
      return rec;
    } catch (err) {
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const rec: WebMcpInvocationRecord = {
        id: `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        toolName: name,
        args: safeArgs,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        durationMs: Math.max(0.01, Math.round((t1 - t0) * 100) / 100),
        timestamp: new Date().toISOString(),
      };
      this.history = [rec, ...this.history].slice(0, 60);
      this.emit();
      return rec;
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }
}

let singleton: WebMcpRegistry | null = null;

export function getWebMcpRegistry(): WebMcpRegistry {
  if (!singleton) {
    singleton = new WebMcpRegistry();
  }
  return singleton;
}
