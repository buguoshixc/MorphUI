import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Database,
  Download,
  FileUp,
  Layers,
  Loader2,
  Moon,
  Plus,
  Redo2,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react';
import type { MorphAppSpec } from '@shared/a2ui';
import { deepClone, isoNow, newSpecId, normalizeRecordForCollection, parseImportedSpec } from '@shared/a2ui';
import type { AgUiEvent } from '@shared/agui';
import { SAMPLE_SAAS_CSV, STARTER_SCENARIOS } from '@shared/compiler';
import type { LlmConfig } from '@shared/llmAdapter';
import { summarizeAppStateForAgent } from '@shared/runtime';
import { A2UiSurface, SurfaceActions } from '@/components/A2UiSurface';
import { HistorySnapshot, ProtocolInspector } from '@/components/ProtocolInspector';
import { SettingsModal } from '@/components/SettingsModal';
import { streamMorph, streamSynthesize } from '@/services/aguiClient';
import { getWebMcpRegistry } from '@/webmcp/modelContext';

const STORAGE_APPS_KEY = 'morphui_saved_apps_v1';
const STORAGE_LLM_KEY = 'morphui_llm_config_v1';
const STORAGE_THEME_KEY = 'morphui_theme_v1';

const DEFAULT_LLM: LlmConfig = {
  enabled: false,
  baseUrl: 'http://127.0.0.1:11434/v1',
  apiKey: '',
  model: 'qwen2.5:7b',
};

function loadSavedApps(): MorphAppSpec[] {
  try {
    const raw = localStorage.getItem(STORAGE_APPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadLlmConfig(): LlmConfig {
  try {
    const raw = localStorage.getItem(STORAGE_LLM_KEY);
    if (!raw) return DEFAULT_LLM;
    return { ...DEFAULT_LLM, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_LLM;
  }
}

export default function App() {
  const registry = useMemo(() => getWebMcpRegistry(), []);
  const [dark, setDark] = useState<boolean>(() => localStorage.getItem(STORAGE_THEME_KEY) === 'dark');
  const [savedApps, setSavedApps] = useState<MorphAppSpec[]>(loadSavedApps);
  const [activeSpec, setActiveSpec] = useState<MorphAppSpec | null>(null);
  const [snapshots, setSnapshots] = useState<HistorySnapshot[]>([]);
  const [snapshotIdx, setSnapshotIdx] = useState<number>(-1);
  const [aguiEvents, setAguiEvents] = useState<AgUiEvent[]>([]);
  const [llmConfig, setLlmConfig] = useState<LlmConfig>(loadLlmConfig);

  const [intentInput, setIntentInput] = useState('');
  const [rawDataInput, setRawDataInput] = useState('');
  const [showRawData, setShowRawData] = useState(false);
  const [morphInput, setMorphInput] = useState('');

  const [busy, setBusy] = useState(false);
  const [streamBanner, setStreamBanner] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [webMcpToolCount, setWebMcpToolCount] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeSpecRef = useRef<MorphAppSpec | null>(null);
  activeSpecRef.current = activeSpec;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', dark);
    localStorage.setItem(STORAGE_THEME_KEY, dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    const root = document.documentElement;
    if (activeSpec?.themeAccent) root.setAttribute('data-accent', activeSpec.themeAccent);
    else root.removeAttribute('data-accent');
  }, [activeSpec?.themeAccent]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_APPS_KEY, JSON.stringify(savedApps.slice(0, 20)));
    } catch {
      // ignore quota errors
    }
  }, [savedApps]);

  useEffect(() => {
    setWebMcpToolCount(registry.listTools().length);
    return registry.subscribe(() => setWebMcpToolCount(registry.listTools().length));
  }, [registry]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  const upsertSavedApp = useCallback((spec: MorphAppSpec) => {
    setSavedApps((prev) => {
      const idx = prev.findIndex((a) => a.id === spec.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = spec;
        return next;
      }
      return [spec, ...prev].slice(0, 20);
    });
  }, []);

  const pushSnapshot = useCallback(
    (spec: MorphAppSpec, label: string, resetHistory = false) => {
      const snap: HistorySnapshot = {
        id: newSpecId('snap'),
        version: spec.version,
        label,
        timestamp: isoNow(),
        spec: deepClone(spec),
      };
      setActiveSpec(spec);
      upsertSavedApp(spec);
      if (resetHistory) {
        setSnapshots([snap]);
        setSnapshotIdx(0);
      } else {
        setSnapshots((prev) => {
          const base = prev.slice(0, snapshotIdx + 1);
          const next = [...base, snap].slice(-30);
          setSnapshotIdx(next.length - 1);
          return next;
        });
      }
    },
    [snapshotIdx, upsertSavedApp],
  );

  const mutateActiveSpec = useCallback(
    (mutator: (draft: MorphAppSpec) => void) => {
      setActiveSpec((prev) => {
        if (!prev) return prev;
        const draft = deepClone(prev);
        mutator(draft);
        draft.updatedAt = isoNow();
        upsertSavedApp(draft);
        return draft;
      });
    },
    [upsertSavedApp],
  );

  const surfaceActions = useMemo<SurfaceActions>(
    () => ({
      onUpdateVariable: (varId, value) => {
        mutateActiveSpec((draft) => {
          const target = draft.variables.find((v) => v.id === varId);
          if (target) target.value = value;
        });
      },
      onAddRecord: (collectionId, record) => {
        mutateActiveSpec((draft) => {
          const coll = draft.collections.find((c) => c.id === collectionId);
          if (!coll || coll.dynamic) return;
          const normalized = normalizeRecordForCollection(coll, record, newSpecId('row'));
          coll.records.push(normalized);
        });
      },
      onUpdateRecord: (collectionId, recordId, patch) => {
        mutateActiveSpec((draft) => {
          const coll = draft.collections.find((c) => c.id === collectionId);
          if (!coll || coll.dynamic) return;
          const rec = coll.records.find((r) => r.id === recordId);
          if (!rec) return;
          Object.assign(rec, patch);
        });
      },
      onDeleteRecord: (collectionId, recordId) => {
        mutateActiveSpec((draft) => {
          const coll = draft.collections.find((c) => c.id === collectionId);
          if (!coll || coll.dynamic) return;
          coll.records = coll.records.filter((r) => r.id !== recordId);
        });
      },
    }),
    [mutateActiveSpec],
  );

  const handleSynthesize = useCallback(
    async (intent: string, rawData = '') => {
      if (!intent.trim() && !rawData.trim()) return;
      setBusy(true);
      setStreamBanner('AG-UI 引擎正在合成 A2UI 微应用...');
      try {
        const spec = await streamSynthesize({
          intent,
          rawData,
          llm: llmConfig.enabled ? llmConfig : undefined,
          onEvent: (ev) => {
            setAguiEvents((prev) => [...prev.slice(-80), ev]);
            if (ev.type === 'STEP_STARTED') setStreamBanner(ev.label);
            if (ev.type === 'TEXT_MESSAGE_DELTA') setStreamBanner(ev.delta);
            if (ev.type === 'RUN_ERROR') showToast(ev.message);
          },
        });
        pushSnapshot(spec, `合成微应用：${spec.title}`, true);
        setIntentInput('');
        setRawDataInput('');
      } finally {
        setBusy(false);
        setTimeout(() => setStreamBanner(null), 2400);
      }
    },
    [llmConfig, pushSnapshot, showToast],
  );

  const handleMorph = useCallback(
    async (instruction: string) => {
      const current = activeSpecRef.current;
      if (!current || !instruction.trim()) return;
      setBusy(true);
      setStreamBanner(`正在执行原位重塑：「${instruction.trim()}」...`);
      try {
        const nextSpec = await streamMorph({
          spec: current,
          instruction: instruction.trim(),
          llm: llmConfig.enabled ? llmConfig : undefined,
          onEvent: (ev) => {
            setAguiEvents((prev) => [...prev.slice(-80), ev]);
            if (ev.type === 'TEXT_MESSAGE_DELTA') setStreamBanner(ev.delta);
            if (ev.type === 'RUN_ERROR') showToast(ev.message);
          },
        });
        pushSnapshot(nextSpec, `重塑：${instruction.trim()}`, false);
        setMorphInput('');
      } finally {
        setBusy(false);
        setTimeout(() => setStreamBanner(null), 2600);
      }
    },
    [llmConfig, pushSnapshot, showToast],
  );

  // Sync W3C WebMCP tools into `document.modelContext` whenever an app is active
  useEffect(() => {
    if (!activeSpec) return;
    const toolNames = [
      'morphui_get_app_state',
      'morphui_set_variable',
      'morphui_add_record',
      'morphui_update_record',
      'morphui_delete_record',
      'morphui_morph_app',
    ];

    const varIds = activeSpec.variables.map((v) => v.id);
    const collIds = activeSpec.collections.map((c) => c.id);

    void registry.registerTool({
      name: 'morphui_get_app_state',
      title: '读取当前微应用实时状态',
      description: `读取「${activeSpec.title}」的实时变量、计算 KPI、记录与 A2UI 结构`,
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        const cur = activeSpecRef.current;
        return cur ? summarizeAppStateForAgent(cur) : { error: 'No active app' };
      },
    });

    void registry.registerTool({
      name: 'morphui_set_variable',
      title: '修改交互变量/滑块',
      description: `更新「${activeSpec.title}」中的响应式滑块或筛选变量`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          variableId: { type: 'string', ...(varIds.length ? { enum: varIds } : {}) },
          value: {},
        },
        required: ['variableId', 'value'],
      },
      execute: ({ variableId, value }) => {
        const cur = activeSpecRef.current;
        if (!cur) throw new Error('当前无激活微应用');
        const exists = cur.variables.some((v) => v.id === variableId);
        if (!exists) throw new Error(`未找到变量 "${variableId}"`);
        surfaceActions.onUpdateVariable(variableId, value);
        return { ok: true, variableId, value };
      },
    });

    void registry.registerTool({
      name: 'morphui_add_record',
      title: '新增数据记录',
      description: `向「${activeSpec.title}」插入一条新记录`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: { type: 'string', ...(collIds.length ? { enum: collIds } : {}) },
          record: { type: 'object' },
        },
        required: ['record'],
      },
      execute: ({ collectionId, record }) => {
        const cur = activeSpecRef.current;
        if (!cur) throw new Error('当前无激活微应用');
        const target = collectionId ?? cur.collections.find((c) => !c.dynamic)?.id;
        if (!target) throw new Error('当前应用无可写入的数据集合');
        surfaceActions.onAddRecord(target, record ?? {});
        return { ok: true, collectionId: target, added: record };
      },
    });

    void registry.registerTool({
      name: 'morphui_update_record',
      title: '更新指定记录',
      description: `按 ID 修改「${activeSpec.title}」中的字段值`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: { type: 'string', ...(collIds.length ? { enum: collIds } : {}) },
          recordId: { type: 'string' },
          patch: { type: 'object' },
        },
        required: ['recordId', 'patch'],
      },
      execute: ({ collectionId, recordId, patch }) => {
        const cur = activeSpecRef.current;
        if (!cur) throw new Error('当前无激活微应用');
        const target = collectionId ?? cur.collections.find((c) => !c.dynamic)?.id;
        if (!target) throw new Error('无可更新的数据集合');
        surfaceActions.onUpdateRecord(target, recordId, patch ?? {});
        return { ok: true, collectionId: target, recordId, patch };
      },
    });

    void registry.registerTool({
      name: 'morphui_delete_record',
      title: '删除指定记录',
      description: `按 ID 从「${activeSpec.title}」中删除记录`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: { type: 'string', ...(collIds.length ? { enum: collIds } : {}) },
          recordId: { type: 'string' },
        },
        required: ['recordId'],
      },
      execute: ({ collectionId, recordId }) => {
        const cur = activeSpecRef.current;
        if (!cur) throw new Error('当前无激活微应用');
        const target = collectionId ?? cur.collections.find((c) => !c.dynamic)?.id;
        if (!target) throw new Error('无可删除的数据集合');
        surfaceActions.onDeleteRecord(target, recordId);
        return { ok: true, collectionId: target, deletedId: recordId };
      },
    });

    void registry.registerTool({
      name: 'morphui_morph_app',
      title: '自然语言原位重塑界面',
      description: `通过自然语言指令原位重塑「${activeSpec.title}」`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: { instruction: { type: 'string' } },
        required: ['instruction'],
      },
      execute: async ({ instruction }) => {
        if (!instruction || typeof instruction !== 'string') throw new Error('instruction 必须为非空字符串');
        await handleMorph(instruction);
        return { ok: true, instruction, newVersion: activeSpecRef.current?.version };
      },
    });

    return () => {
      for (const name of toolNames) {
        void registry.unregisterTool(name);
      }
    };
  }, [activeSpec?.id, activeSpec?.version, registry, surfaceActions, handleMorph]);

  const handleRestoreSnapshot = (idx: number) => {
    const snap = snapshots[idx];
    if (!snap) return;
    setSnapshotIdx(idx);
    const restored = deepClone(snap.spec);
    setActiveSpec(restored);
    upsertSavedApp(restored);
    showToast(`已回滚至 v${snap.version}`);
  };

  const handleExportSpec = () => {
    if (!activeSpec) return;
    const blob = new Blob([JSON.stringify(activeSpec, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSpec.title || activeSpec.id}.morph.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出可移植的 .morph.json 规格文件');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const { spec, error } = parseImportedSpec(text);
    e.target.value = '';
    if (error || !spec) {
      showToast(error ?? '导入失败');
      return;
    }
    pushSnapshot(spec, `导入：${spec.title}`, true);
    showToast(`已导入微应用「${spec.title}」`);
  };

  const handleOpenSavedApp = (app: MorphAppSpec) => {
    pushSnapshot(deepClone(app), `打开已保存微应用：${app.title}`, true);
  };

  const handleDeleteSavedApp = (id: string) => {
    setSavedApps((prev) => prev.filter((a) => a.id !== id));
    if (activeSpec?.id === id) {
      setActiveSpec(null);
      setSnapshots([]);
      setSnapshotIdx(-1);
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas text-ink">
      {/* Top Studio Bar */}
      <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line bg-panel px-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setActiveSpec(null);
              setSnapshots([]);
              setSnapshotIdx(-1);
            }}
            className="flex items-center gap-2 text-left group"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-ink shadow-sm">
              <Layers className="h-4 w-4" />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5 text-sm font-bold tracking-tight text-ink">
                MorphUI <span className="font-normal text-muted">· 瞬构</span>
              </div>
              <div className="hidden text-[10px] font-mono text-faint sm:block">A2UI · AG-UI · WebMCP</div>
            </div>
          </button>

          {activeSpec && (
            <>
              <span className="hidden h-5 w-px bg-line sm:inline-block" />
              <div className="hidden items-center gap-2 sm:flex min-w-0">
                <span className="truncate max-w-[200px] text-xs font-semibold text-ink">{activeSpec.title}</span>
                <span className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">
                  v{activeSpec.version}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {activeSpec && (
            <>
              <button
                type="button"
                disabled={snapshotIdx <= 0}
                onClick={() => handleRestoreSnapshot(snapshotIdx - 1)}
                title="撤销上一次重塑"
                className="rounded-lg border border-line bg-panel p-1.5 text-muted hover:text-ink disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={snapshotIdx >= snapshots.length - 1}
                onClick={() => handleRestoreSnapshot(snapshotIdx + 1)}
                title="重做"
                className="rounded-lg border border-line bg-panel p-1.5 text-muted hover:text-ink disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleExportSpec}
                title="导出 .morph.json"
                className="hidden items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-muted hover:text-ink md:inline-flex"
              >
                <Download className="h-3.5 w-3.5" /> 导出
              </button>
            </>
          )}

          <input ref={fileInputRef} type="file" accept=".json,.morph.json" onChange={handleImportFile} className="hidden" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="导入 .morph.json"
            className="hidden items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-muted hover:text-ink md:inline-flex"
          >
            <FileUp className="h-3.5 w-3.5" /> 导入
          </button>

          {activeSpec && (
            <button
              type="button"
              onClick={() => {
                setActiveSpec(null);
                setSnapshots([]);
                setSnapshotIdx(-1);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-ink hover:border-accent"
            >
              <Plus className="h-3.5 w-3.5" /> 新建
            </button>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel-2/60 px-2.5 py-1.5 text-xs font-medium text-ink hover:border-accent"
          >
            <Cpu className="h-3.5 w-3.5 text-accent" />
            <span className="hidden max-w-[110px] truncate lg:inline">
              {llmConfig.enabled ? llmConfig.model : '本地语义引擎'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            title="切换明暗主题"
            className="rounded-lg border border-line bg-panel p-1.5 text-muted hover:text-ink"
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setInspectorOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              inspectorOpen
                ? 'border-accent bg-accent text-accent-ink'
                : 'border-line bg-panel text-ink hover:border-accent'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">协议检查器</span>
            {webMcpToolCount > 0 && (
              <span
                className={`rounded-full px-1.5 font-mono text-[10px] ${
                  inspectorOpen ? 'bg-black/20 text-accent-ink' : 'bg-accent/15 text-accent'
                }`}
              >
                {webMcpToolCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Split Body */}
      <div className="flex flex-1 overflow-hidden">
        <main className="relative flex flex-1 flex-col overflow-hidden">
          {!activeSpec ? (
            /* Launcher Hero View */
            <div className="flex-1 overflow-y-auto px-4 py-10 sm:px-8">
              <div className="mx-auto max-w-4xl space-y-8">
                <div className="space-y-3 text-center">
                  <div className="inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-3 py-1 text-[11px] font-semibold text-accent">
                    <Sparkles className="h-3.5 w-3.5" />
                    2028 下一代软件范式 · 可塑生成式微应用引擎
                  </div>
                  <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
                    说清你的意图，或贴入原始数据
                    <br />
                    <span className="text-accent">瞬间长出可交互、可重塑的专属微应用</span>
                  </h1>
                  <p className="mx-auto max-w-2xl text-sm text-muted">
                    告别僵化的聊天文字墙与笨重软件。MorphUI 基于 <span className="font-mono text-ink">A2UI</span>{' '}
                    声明式组件树、<span className="font-mono text-ink">AG-UI</span> 流式事件协议与{' '}
                    <span className="font-mono text-ink">W3C WebMCP</span>，让每个临时任务都在秒级拥有实时滑块、公式 KPI、图表与看板，并原生暴露给浏览器智能体调用。
                  </p>
                </div>

                {/* Intent Composer */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSynthesize(intentInput, rawDataInput);
                  }}
                  className="rounded-2xl border border-line bg-panel p-4 shadow-card"
                >
                  <textarea
                    rows={3}
                    value={intentInput}
                    onChange={(e) => setIntentInput(e.target.value)}
                    placeholder="例如：帮我做一个比较 4 个工作 Offer 的加权评分器，包含薪资、成长、WLB 权重滑块和排名图..."
                    className="w-full resize-none bg-transparent text-sm text-ink placeholder:text-faint focus:outline-none"
                  />

                  {showRawData && (
                    <div className="mt-3 rounded-xl border border-line bg-panel-2/50 p-3">
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-medium text-ink">粘贴结构化数据（CSV / TSV / JSON / Markdown 表格）</span>
                        <button
                          type="button"
                          onClick={() => setRawDataInput(SAMPLE_SAAS_CSV)}
                          className="text-[11px] font-medium text-accent hover:underline"
                        >
                          填入示例 SaaS 报价 CSV
                        </button>
                      </div>
                      <textarea
                        rows={5}
                        value={rawDataInput}
                        onChange={(e) => setRawDataInput(e.target.value)}
                        placeholder="工具名称,月费(USD),团队席位,AI能力评分,当前状态&#10;Linear,160,20,88,评估中..."
                        className="w-full rounded-lg border border-line bg-panel p-2.5 font-mono text-xs text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={() => setShowRawData((s) => !s)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        showRawData
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-line bg-panel-2/50 text-muted hover:text-ink'
                      }`}
                    >
                      <Database className="h-3.5 w-3.5" />
                      {showRawData ? '收起原始数据输入' : '粘贴 CSV / JSON / Markdown 数据'}
                    </button>
                    <button
                      type="submit"
                      disabled={busy || (!intentInput.trim() && !rawDataInput.trim())}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-accent-ink shadow-sm transition-opacity hover:opacity-90 disabled:opacity-40"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                      立即瞬构微应用
                    </button>
                  </div>
                </form>

                {/* Starter Scenarios */}
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted">一键体验典型场景</div>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {STARTER_SCENARIOS.map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSynthesize(sc.intent, sc.rawData ?? '')}
                        className="group flex flex-col justify-between rounded-xl border border-line bg-panel p-4 text-left shadow-card transition-all hover:border-accent hover:shadow-pop disabled:opacity-50"
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-[10px] font-semibold text-accent">
                              {sc.badge}
                            </span>
                            <ArrowRight className="h-4 w-4 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                          </div>
                          <h3 className="mt-2.5 text-sm font-bold text-ink">{sc.title}</h3>
                          <p className="mt-1 text-xs leading-relaxed text-muted">{sc.description}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Saved Apps */}
                {savedApps.length > 0 && (
                  <div className="space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                      本地已保存微应用 ({savedApps.length})
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {savedApps.map((app) => (
                        <div
                          key={app.id}
                          className="flex items-center justify-between rounded-xl border border-line bg-panel px-4 py-3 shadow-card"
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenSavedApp(app)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate text-xs font-semibold text-ink hover:text-accent">{app.title}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-faint">
                              v{app.version} · {app.surface.length} 区块 · {new Date(app.updatedAt).toLocaleString()}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSavedApp(app.id)}
                            title="移除"
                            className="ml-2 rounded p-1.5 text-faint hover:bg-rose-500/10 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Active Micro-App Surface */
            <>
              <div className="flex-1 overflow-y-auto px-4 py-6 pb-48 sm:px-8">
                <div className="mx-auto max-w-5xl space-y-5">
                  {/* Live App Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">{activeSpec.title}</h1>
                        <span className="rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-accent">
                          A2UI v{activeSpec.version}
                        </span>
                        <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 font-mono text-[10px] text-muted">
                          WebMCP: {webMcpToolCount} tools
                        </span>
                      </div>
                      {activeSpec.subtitle && <p className="mt-1 text-xs text-muted">{activeSpec.subtitle}</p>}
                    </div>
                  </div>

                  {/* AG-UI Live Stream Status Banner */}
                  {streamBanner && (
                    <div className="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-2.5 text-xs font-medium text-accent">
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" /> : <Sparkles className="h-3.5 w-3.5 shrink-0" />}
                      <span>{streamBanner}</span>
                    </div>
                  )}

                  {/* Declarative A2UI Renderer */}
                  <A2UiSurface spec={activeSpec} actions={surfaceActions} />
                </div>
              </div>

              {/* Persistent Bottom In-Place Morph Bar */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-canvas via-canvas/95 to-transparent px-4 pb-4 pt-6 sm:px-8">
                <div className="pointer-events-auto mx-auto max-w-4xl rounded-2xl border border-line bg-panel p-2.5 shadow-pop">
                  {activeSpec.suggestedMorphs.length > 0 && (
                    <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-faint">快捷重塑</span>
                      {activeSpec.suggestedMorphs.slice(0, 5).map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleMorph(chip)}
                          className="shrink-0 rounded-full border border-line bg-panel-2/60 px-2.5 py-0.5 text-[11px] font-medium text-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-40"
                        >
                          + {chip}
                        </button>
                      ))}
                    </div>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleMorph(morphInput);
                    }}
                    className="flex items-center gap-2"
                  >
                    <Wand2 className="ml-1.5 h-4 w-4 shrink-0 text-accent" />
                    <input
                      type="text"
                      value={morphInput}
                      onChange={(e) => setMorphInput(e.target.value)}
                      placeholder="自然语言原位重塑当前微应用（如：切换成看板视图、增加一列 备注、把超过 500 的标红、加一个环形图）..."
                      className="flex-1 bg-transparent text-xs text-ink placeholder:text-faint focus:outline-none sm:text-sm"
                    />
                    <button
                      type="submit"
                      disabled={busy || !morphInput.trim()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-40"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '原位重塑'}
                    </button>
                  </form>
                </div>
              </div>
            </>
          )}
        </main>

        {/* Right Protocol Inspector Drawer */}
        <ProtocolInspector
          open={inspectorOpen}
          onClose={() => setInspectorOpen(false)}
          spec={activeSpec}
          events={aguiEvents}
          registry={registry}
          snapshots={snapshots}
          currentSnapshotIndex={snapshotIdx}
          onRestoreSnapshot={handleRestoreSnapshot}
          onExportSpec={handleExportSpec}
        />
      </div>

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        config={llmConfig}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          setLlmConfig(next);
          localStorage.setItem(STORAGE_LLM_KEY, JSON.stringify(next));
          showToast(next.enabled ? `已切换至模型：${next.model}` : '已切换至本地零配置语义引擎');
        }}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-24 right-5 z-50 rounded-xl border border-line bg-ink px-4 py-2.5 text-xs font-medium text-canvas shadow-pop">
          {toast}
        </div>
      )}
    </div>
  );
}
