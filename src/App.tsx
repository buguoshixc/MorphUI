import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Command,
  Copy,
  Cpu,
  Database,
  Download,
  FileCode2,
  FileText,
  FileUp,
  Layers,
  Loader2,
  Moon,
  Plus,
  Redo2,
  Search,
  Share2,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Undo2,
  UploadCloud,
  Wand2,
} from 'lucide-react';
import type { ChartType, FieldDef, FilterOperator, MorphAppSpec, SurfaceNode, ThemeAccent, ViewFilterDef } from '@shared/a2ui';
import {
  FILTER_OPERATORS,
  deepClone,
  defaultFieldValue,
  isNumericFieldType,
  isoNow,
  newSpecId,
  normalizeRecordForCollection,
  parseImportedSpec,
  validateAndNormalizeAppSpec,
} from '@shared/a2ui';
import type { AgUiEvent } from '@shared/agui';
import { SAMPLE_SAAS_CSV, STARTER_SCENARIOS } from '@shared/compiler';
import { toNumberOrNull, tryEvaluateFormula } from '@shared/formula';
import type { LlmConfig } from '@shared/llmAdapter';
import {
  buildFormulaEnv,
  buildVarsMap,
  generateMarkdownReport,
  generateStandaloneHtmlReport,
  matchesViewFilter,
  resolveCollectionRecords,
  summarizeAppStateForAgent,
} from '@shared/runtime';
import { decodeSpecFromShareToken, encodeSpecToShareToken } from '@shared/shareCodec';
import { A2UiSurface, SurfaceActions } from '@/components/A2UiSurface';
import { CommandPalette } from '@/components/CommandPalette';
import { HistorySnapshot, ProtocolInspector } from '@/components/ProtocolInspector';
import { SettingsModal } from '@/components/SettingsModal';
import { BlockBuilderModal, ColumnBuilderModal } from '@/components/VisualBuilders';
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
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [blockBuilderOpen, setBlockBuilderOpen] = useState(false);
  const [columnBuilderCollId, setColumnBuilderCollId] = useState<string | null>(null);
  const [savedAppSearch, setSavedAppSearch] = useState('');
  const [webMcpToolCount, setWebMcpToolCount] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [fileDragActive, setFileDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const morphInputRef = useRef<HTMLInputElement>(null);
  const intentInputRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const activeSpecRef = useRef<MorphAppSpec | null>(null);
  const snapshotsRef = useRef<HistorySnapshot[]>([]);
  const snapshotIdxRef = useRef<number>(-1);

  activeSpecRef.current = activeSpec;
  snapshotsRef.current = snapshots;
  snapshotIdxRef.current = snapshotIdx;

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
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [activeSpec?.id]);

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
          const base = prev.slice(0, snapshotIdxRef.current + 1);
          const next = [...base, snap].slice(-30);
          setSnapshotIdx(next.length - 1);
          return next;
        });
      }
    },
    [upsertSavedApp],
  );

  // Hydrate shared micro-app from URL hash (`#morph=...`) on initial load
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith('#morph=')) return;
    const token = decodeURIComponent(hash.slice('#morph='.length));
    if (!token) return;
    void (async () => {
      const decoded = await decodeSpecFromShareToken(token);
      if (decoded) {
        pushSnapshot(decoded, `从分享链接加载：${decoded.title}`, true);
        showToast(`已从分享链接加载微应用「${decoded.title}」`);
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch {
          // ignore
        }
      }
    })();
  }, [pushSnapshot, showToast]);

  const handleRestoreSnapshot = useCallback(
    (idx: number) => {
      const snap = snapshotsRef.current[idx];
      if (!snap) return;
      setSnapshotIdx(idx);
      const restored = deepClone(snap.spec);
      setActiveSpec(restored);
      upsertSavedApp(restored);
      showToast(`已回滚至 v${snap.version}`);
    },
    [upsertSavedApp, showToast],
  );

  // Global keyboard shortcuts: Ctrl/Cmd+K (Command Palette), Ctrl/Cmd+Z (undo), Ctrl/Cmd+Shift+Z / Ctrl+Y (redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }

      if (isEditing || !activeSpecRef.current) return;

      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (snapshotIdxRef.current > 0) {
          e.preventDefault();
          handleRestoreSnapshot(snapshotIdxRef.current - 1);
        }
      } else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') {
        if (snapshotIdxRef.current < snapshotsRef.current.length - 1) {
          e.preventDefault();
          handleRestoreSnapshot(snapshotIdxRef.current + 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRestoreSnapshot]);

  const mutateActiveSpec = useCallback(
    (mutator: (draft: MorphAppSpec) => void) => {
      const current = activeSpecRef.current;
      if (!current) return;
      const draft = deepClone(current);
      mutator(draft);
      draft.updatedAt = isoNow();
      activeSpecRef.current = draft;
      setActiveSpec(draft);
      upsertSavedApp(draft);
      // Keep current snapshot synchronized so slider/typing edits survive undo/redo roundtrips
      const idx = snapshotIdxRef.current;
      if (idx >= 0) {
        setSnapshots((snaps) => {
          if (!snaps[idx]) return snaps;
          const copy = [...snaps];
          copy[idx] = { ...copy[idx], spec: deepClone(draft) };
          return copy;
        });
      }
    },
    [upsertSavedApp],
  );

  const applyStructuralChange = useCallback(
    (label: string, mutator: (draft: MorphAppSpec) => void) => {
      const current = activeSpecRef.current;
      if (!current) return;
      const draft = deepClone(current);
      mutator(draft);
      draft.version = (current.version ?? 1) + 1;
      draft.updatedAt = isoNow();
      const normalized = validateAndNormalizeAppSpec(draft);
      pushSnapshot(normalized, label, false);
    },
    [pushSnapshot],
  );

  const handleAddBlock = useCallback(
    (block: SurfaceNode, position: 'top' | 'bottom' = 'bottom') => {
      applyStructuralChange(`添加区块：${block.title ?? block.type}`, (draft) => {
        if (position === 'top') draft.surface.unshift(block);
        else draft.surface.push(block);
      });
      showToast(`已添加区块「${block.title ?? block.type}」`);
    },
    [applyStructuralChange, showToast],
  );

  const handleAddColumn = useCallback(
    (collectionId: string, field: FieldDef) => {
      applyStructuralChange(`新增列：${field.label}`, (draft) => {
        const coll = draft.collections.find((c) => c.id === collectionId);
        if (!coll || coll.dynamic) return;
        coll.fields.push(field);
        if (!field.computedFormula) {
          const defVal = defaultFieldValue(field);
          for (const rec of coll.records) {
            rec[field.id] = defVal;
          }
        }
        for (const node of draft.surface) {
          if (node.type === 'data-table' && node.collectionId === collectionId && node.visibleFields) {
            if (!node.visibleFields.includes(field.id)) node.visibleFields.push(field.id);
          }
          if (node.type === 'quick-add' && node.collectionId === collectionId && node.fields && !field.computedFormula) {
            if (!node.fields.includes(field.id)) node.fields.push(field.id);
          }
        }
      });
      showToast(`已新增列「${field.label}」`);
    },
    [applyStructuralChange, showToast],
  );

  const handleChangeThemeAccent = useCallback(
    (accent: ThemeAccent) => {
      applyStructuralChange(`切换主题强调色为 ${accent}`, (draft) => {
        draft.themeAccent = accent;
      });
    },
    [applyStructuralChange],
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
        applyStructuralChange('新增数据记录', (draft) => {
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
        applyStructuralChange('删除数据记录', (draft) => {
          const coll = draft.collections.find((c) => c.id === collectionId);
          if (!coll || coll.dynamic) return;
          coll.records = coll.records.filter((r) => r.id !== recordId);
        });
      },
      onDuplicateRecord: (collectionId, recordId) => {
        applyStructuralChange('复制数据记录', (draft) => {
          const coll = draft.collections.find((c) => c.id === collectionId);
          if (!coll || coll.dynamic) return;
          const idx = coll.records.findIndex((r) => r.id === recordId);
          if (idx < 0) return;
          const clone = deepClone(coll.records[idx]);
          clone.id = newSpecId('row');
          const firstText = coll.fields.find((f) => f.type === 'text' && !f.computedFormula);
          if (firstText && typeof clone[firstText.id] === 'string') {
            clone[firstText.id] = `${clone[firstText.id]} (副本)`;
          }
          coll.records.splice(idx + 1, 0, clone);
        });
      },
      onSetFilter: (filter: ViewFilterDef) => {
        applyStructuralChange(`交叉筛选：${filter.label ?? `${filter.field} = ${String(filter.value)}`}`, (draft) => {
          draft.filter = filter;
        });
      },
      onClearFilter: () => {
        applyStructuralChange('清除全局视图筛选', (draft) => {
          delete draft.filter;
        });
      },
      onMoveNode: (nodeId, direction) => {
        applyStructuralChange(direction === 'up' ? '上移界面区块' : '下移界面区块', (draft) => {
          const idx = draft.surface.findIndex((n) => n.id === nodeId);
          if (idx < 0) return;
          const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
          if (targetIdx < 0 || targetIdx >= draft.surface.length) return;
          const [moved] = draft.surface.splice(idx, 1);
          draft.surface.splice(targetIdx, 0, moved);
        });
      },
      onRemoveNode: (nodeId) => {
        applyStructuralChange('移除界面区块', (draft) => {
          if (draft.surface.length <= 1) return;
          draft.surface = draft.surface.filter((n) => n.id !== nodeId);
        });
      },
      onChangeChartType: (nodeId, chartType: ChartType) => {
        applyStructuralChange(`切换图表类型为 ${chartType}`, (draft) => {
          const node = draft.surface.find((n) => n.id === nodeId);
          if (node && node.type === 'chart') {
            node.chartType = chartType;
            if (chartType === 'scatter' && node.collectionId) {
              const coll = draft.collections.find((c) => c.id === node.collectionId);
              const nums = coll?.fields.filter((f) => isNumericFieldType(f.type)) ?? [];
              if (nums.length >= 2) {
                node.xField = node.xField ?? nums[0].id;
                node.yField = node.yField ?? nums[1].id;
                node.xLabel = node.xLabel ?? nums[0].label;
                node.yLabel = node.yLabel ?? nums[1].label;
                node.showQuadrants = true;
              }
            }
          }
        });
      },
      onToggleChartStacked: (nodeId) => {
        applyStructuralChange('切换柱状图堆叠模式', (draft) => {
          const node = draft.surface.find((n) => n.id === nodeId);
          if (node && node.type === 'chart') {
            node.stacked = !node.stacked;
          }
        });
      },
      onOpenColumnBuilder: (collectionId) => {
        setColumnBuilderCollId(collectionId);
      },
      onSwitchCollectionView: (nodeId, targetType) => {
        applyStructuralChange(
          `切换视图为 ${targetType === 'kanban' ? '看板' : targetType === 'card-grid' ? '卡片' : '数据表'}`,
          (draft) => {
            const idx = draft.surface.findIndex((n) => n.id === nodeId);
            if (idx < 0) return;
            const node = draft.surface[idx];
            if (!('collectionId' in node) || !node.collectionId) return;
            const coll = draft.collections.find((c) => c.id === node.collectionId);
            if (!coll) return;

            let replacement: SurfaceNode;
            if (targetType === 'kanban') {
              let statusField = coll.fields.find((f) => f.type === 'status') ?? coll.fields.find((f) => f.type === 'tag');
              if (!statusField) {
                statusField = { id: 'status', label: '状态', type: 'status', options: ['待处理', '进行中', '已完成'] };
                coll.fields.push(statusField);
                coll.records.forEach((r, i) => {
                  r.status = statusField!.options![i % statusField!.options!.length];
                });
              }
              const opts = statusField.options?.length ? statusField.options : ['待处理', '进行中', '已完成'];
              replacement = {
                id: node.id,
                type: 'kanban',
                title: `${coll.name} · 看板视图`,
                collectionId: coll.id,
                groupField: statusField.id,
                columns: opts.map((k, i) => ({
                  key: k,
                  label: k,
                  tone: (['neutral', 'info', 'success', 'warning'] as const)[i % 4],
                })),
                titleField: coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0].id,
                editable: !coll.dynamic,
              };
            } else if (targetType === 'card-grid') {
              const titleField = coll.fields.find((f) => f.type === 'text')?.id ?? coll.fields[0].id;
              const metricField = coll.fields.find((f) => isNumericFieldType(f.type))?.id;
              const badgeField = coll.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id;
              replacement = {
                id: node.id,
                type: 'card-grid',
                title: `${coll.name} · 卡片视图`,
                collectionId: coll.id,
                titleField,
                ...(badgeField ? { badgeField, actionField: badgeField } : {}),
                ...(metricField ? { metricField } : {}),
              };
            } else {
              replacement = {
                id: node.id,
                type: 'data-table',
                title: `${coll.name} · 明细数据表`,
                collectionId: coll.id,
                sortable: true,
                filterable: true,
                editable: !coll.dynamic,
                exportable: true,
              };
            }
            draft.surface.splice(idx, 1, replacement);
          },
        );
      },
    }),
    [mutateActiveSpec, applyStructuralChange],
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

  // Sync all 11 W3C WebMCP tools into `document.modelContext` whenever an app is active
  useEffect(() => {
    if (!activeSpec) return;
    const toolNames = [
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
        const target = cur.variables.find((v) => v.id === variableId);
        if (!target) throw new Error(`未找到变量 "${variableId}"`);
        let nextVal: number | boolean | string = value;
        if (target.type === 'number') {
          const parsed = toNumberOrNull(value);
          if (parsed === null) throw new Error(`变量 "${variableId}" 需要数值类型`);
          const lo = target.min ?? -Infinity;
          const hi = target.max ?? Infinity;
          nextVal = Math.min(Math.max(parsed, lo), hi);
        } else if (target.type === 'boolean') {
          nextVal = Boolean(value);
        } else if (target.type === 'select') {
          const s = String(value);
          if (target.options?.length && !target.options.includes(s)) {
            throw new Error(`变量 "${variableId}" 仅允许选项：${target.options.join(', ')}`);
          }
          nextVal = s;
        } else {
          nextVal = String(value ?? '');
        }
        const previousValue = target.value;
        surfaceActions.onUpdateVariable(variableId, nextVal);
        return { ok: true, variableId, previousValue, value: nextVal };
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
        const targetColl = collectionId
          ? cur.collections.find((c) => c.id === collectionId)
          : cur.collections.find((c) => !c.dynamic);
        if (!targetColl) throw new Error(`未找到可写入的数据集合 "${collectionId ?? ''}"`);
        if (targetColl.dynamic) throw new Error(`数据集合 "${targetColl.id}" 为动态计算集合，不支持手动插入`);
        if (!record || typeof record !== 'object' || Array.isArray(record)) {
          throw new Error('record 必须为字段键值对对象');
        }
        const recordId = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : newSpecId('row');
        surfaceActions.onAddRecord(targetColl.id, { ...record, id: recordId });
        return { ok: true, collectionId: targetColl.id, recordId, added: record };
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
        const targetColl = collectionId
          ? cur.collections.find((c) => c.id === collectionId)
          : cur.collections.find((c) => !c.dynamic);
        if (!targetColl || targetColl.dynamic) throw new Error('未找到可更新的数据集合');
        if (!targetColl.records.some((r) => r.id === recordId)) {
          throw new Error(`集合 "${targetColl.id}" 中未找到记录 ID "${recordId}"`);
        }
        surfaceActions.onUpdateRecord(targetColl.id, recordId, patch ?? {});
        return { ok: true, collectionId: targetColl.id, recordId, patch };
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
        const targetColl = collectionId
          ? cur.collections.find((c) => c.id === collectionId)
          : cur.collections.find((c) => !c.dynamic);
        if (!targetColl || targetColl.dynamic) throw new Error('未找到可删除的数据集合');
        if (!targetColl.records.some((r) => r.id === recordId)) {
          throw new Error(`集合 "${targetColl.id}" 中未找到记录 ID "${recordId}"`);
        }
        surfaceActions.onDeleteRecord(targetColl.id, recordId);
        return { ok: true, collectionId: targetColl.id, deletedId: recordId };
      },
    });

    void registry.registerTool({
      name: 'morphui_filter_app',
      title: '筛选与查询微应用记录',
      description: `在「${activeSpec.title}」上设置/清除全局筛选，或只读检索匹配记录`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['set', 'clear', 'query'] },
          collectionId: { type: 'string', ...(collIds.length ? { enum: collIds } : {}) },
          field: { type: 'string' },
          operator: { type: 'string', enum: ['>', '<', '>=', '<=', '==', '!=', 'contains'] },
          value: {},
        },
        required: ['action'],
      },
      execute: ({ action, collectionId, field, operator = '==', value }) => {
        const cur = activeSpecRef.current;
        if (!cur) throw new Error('当前无激活微应用');
        if (action === 'clear') {
          surfaceActions.onClearFilter?.();
          return { ok: true, action: 'clear', filter: null };
        }
        const coll = collectionId ? cur.collections.find((c) => c.id === collectionId) : cur.collections[0];
        if (!coll) throw new Error('未找到目标数据集合');
        const fieldDef = coll.fields.find((f) => f.id === field);
        if (!fieldDef) throw new Error(`集合 "${coll.id}" 中不存在字段 "${field}"`);
        if (!FILTER_OPERATORS.includes(operator as FilterOperator)) {
          throw new Error(`不支持的运算符 "${operator}"`);
        }
        const filterObj = {
          collectionId: coll.id,
          field: fieldDef.id,
          operator: operator as FilterOperator,
          value,
          label: `${fieldDef.label} ${operator} ${String(value)}`,
        };
        const vars = buildVarsMap(cur);
        const matched = resolveCollectionRecords(cur, coll, vars).filter((r) =>
          matchesViewFilter(r, filterObj, coll.id),
        );
        if (action === 'query') {
          return { ok: true, action: 'query', count: matched.length, records: matched };
        }
        if (action === 'set') {
          applyStructuralChange(`WebMCP 筛选：${filterObj.label}`, (draft) => {
            draft.filter = filterObj;
          });
          return { ok: true, action: 'set', filter: filterObj, matchedCount: matched.length };
        }
        throw new Error(`未知 action "${action}"，仅支持 set / clear / query`);
      },
    });

    void registry.registerTool({
      name: 'morphui_evaluate_formula',
      title: '安全执行实时公式',
      description: `在「${activeSpec.title}」的实时状态中安全求值（支持 SUM / SUM_WHERE / AVG / MEDIAN / IF / PMT）`,
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: { formula: { type: 'string' } },
        required: ['formula'],
      },
      execute: ({ formula }) => {
        const cur = activeSpecRef.current;
        if (!cur) throw new Error('当前无激活微应用');
        if (!formula || typeof formula !== 'string') throw new Error('formula 必须为非空字符串');
        const res = tryEvaluateFormula(formula, buildFormulaEnv(cur));
        if (!res.ok) throw new Error(res.error);
        return { ok: true, formula, value: res.value };
      },
    });

    void registry.registerTool({
      name: 'morphui_undo_redo',
      title: '时光机撤销/重做',
      description: `在「${activeSpec.title}」的版本快照之间回退或重做`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: { direction: { type: 'string', enum: ['undo', 'redo'] } },
        required: ['direction'],
      },
      execute: ({ direction }) => {
        if (direction === 'undo') {
          if (snapshotIdxRef.current <= 0) throw new Error('已在最早版本，无法继续撤销');
          const nextIdx = snapshotIdxRef.current - 1;
          handleRestoreSnapshot(nextIdx);
          return { ok: true, direction: 'undo', version: snapshotsRef.current[nextIdx]?.version };
        }
        if (direction === 'redo') {
          if (snapshotIdxRef.current >= snapshotsRef.current.length - 1) throw new Error('已在最新版本，无法继续重做');
          const nextIdx = snapshotIdxRef.current + 1;
          handleRestoreSnapshot(nextIdx);
          return { ok: true, direction: 'redo', version: snapshotsRef.current[nextIdx]?.version };
        }
        throw new Error('direction 必须为 undo 或 redo');
      },
    });

    void registry.registerTool({
      name: 'morphui_bulk_mutate',
      title: '批量增删改记录',
      description: `原子批量插入、更新或删除「${activeSpec.title}」中的多条记录`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: { type: 'string', ...(collIds.length ? { enum: collIds } : {}) },
          operations: { type: 'array' },
        },
        required: ['operations'],
      },
      execute: ({ collectionId, operations }) => {
        const cur = activeSpecRef.current;
        if (!cur) throw new Error('当前无激活微应用');
        const targetColl = collectionId
          ? cur.collections.find((c) => c.id === collectionId)
          : cur.collections.find((c) => !c.dynamic);
        if (!targetColl || targetColl.dynamic) throw new Error('未找到可批量修改的数据集合');
        if (!Array.isArray(operations) || !operations.length) throw new Error('operations 必须为非空数组');

        let added = 0;
        let updated = 0;
        let deleted = 0;
        applyStructuralChange(`WebMCP 批量变更 (${operations.length} 项)`, (draft) => {
          const coll = draft.collections.find((c) => c.id === targetColl.id);
          if (!coll) return;
          for (const item of operations) {
            if (!item || typeof item !== 'object') continue;
            if (item.op === 'add' && item.record && typeof item.record === 'object') {
              const normalized = normalizeRecordForCollection(coll, item.record, newSpecId('row'));
              coll.records.push(normalized);
              added += 1;
            } else if (item.op === 'update' && typeof item.recordId === 'string' && item.patch && typeof item.patch === 'object') {
              const rec = coll.records.find((r) => r.id === item.recordId);
              if (rec) {
                Object.assign(rec, item.patch);
                updated += 1;
              }
            } else if (item.op === 'delete' && typeof item.recordId === 'string') {
              const before = coll.records.length;
              coll.records = coll.records.filter((r) => r.id !== item.recordId);
              if (coll.records.length < before) deleted += 1;
            }
          }
        });
        return { ok: true, collectionId: targetColl.id, added, updated, deleted };
      },
    });

    void registry.registerTool({
      name: 'morphui_add_block',
      title: '动态添加 A2UI 区块',
      description: `向「${activeSpec.title}」画布动态插入受控 A2UI 组件区块`,
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          block: { type: 'object' },
          position: { type: 'string', enum: ['top', 'bottom'] },
        },
        required: ['block'],
      },
      execute: ({ block, position = 'bottom' }) => {
        const cur = activeSpecRef.current;
        if (!cur) throw new Error('当前无激活微应用');
        if (!block || typeof block !== 'object') throw new Error('block 必须为有效的 A2UI 节点对象');
        const beforeLen = cur.surface.length;
        const blockId = typeof block.id === 'string' && block.id.trim() ? block.id.trim() : newSpecId(String(block.type ?? 'block'));
        const candidate = { ...block, id: blockId } as SurfaceNode;
        const testDraft = deepClone(cur);
        if (position === 'top') testDraft.surface.unshift(candidate);
        else testDraft.surface.push(candidate);
        const validated = validateAndNormalizeAppSpec(testDraft);
        if (validated.surface.length <= beforeLen) {
          throw new Error(`A2UI 区块校验未通过：请检查 type("${String(block.type)}") 与引用字段是否有效`);
        }
        applyStructuralChange(`WebMCP 添加区块：${String(block.title ?? block.type)}`, (draft) => {
          if (position === 'top') draft.surface.unshift(candidate);
          else draft.surface.push(candidate);
        });
        return { ok: true, addedBlockId: blockId, totalBlocks: validated.surface.length };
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
  }, [activeSpec?.id, activeSpec?.version, registry, surfaceActions, applyStructuralChange, handleMorph, handleRestoreSnapshot]);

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

  const handleExportMarkdown = () => {
    if (!activeSpec) return;
    const md = generateMarkdownReport(activeSpec);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSpec.title || activeSpec.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 Markdown 分析报告 (.md)');
  };

  const handleExportHtml = () => {
    if (!activeSpec) return;
    const html = generateStandaloneHtmlReport(activeSpec);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSpec.title || activeSpec.id}.html`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出离线单文件 HTML 报告（可直接打印为 PDF）');
  };

  const handleCopyShareLink = async () => {
    if (!activeSpec) return;
    const token = await encodeSpecToShareToken(activeSpec);
    const shareUrl = `${window.location.origin}${window.location.pathname}#morph=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('已复制可移植分享链接到剪贴板');
    } catch {
      window.location.hash = `morph=${encodeURIComponent(token)}`;
      showToast('已将分享状态写入地址栏，直接复制网址即可分享');
    }
  };

  const ingestFile = useCallback(
    async (file: File) => {
      const text = await file.text();
      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith('.morph.json')) {
        const { spec, error } = parseImportedSpec(text);
        if (error || !spec) {
          showToast(error ?? '导入失败');
          return;
        }
        pushSnapshot(spec, `导入：${spec.title}`, true);
        showToast(`已导入微应用「${spec.title}」`);
        return;
      }
      if (lowerName.endsWith('.json')) {
        const imported = parseImportedSpec(text);
        if (imported.spec) {
          pushSnapshot(imported.spec, `导入：${imported.spec.title}`, true);
          showToast(`已导入微应用「${imported.spec.title}」`);
          return;
        }
      }
      // Treat CSV / TSV / Markdown / JSON data arrays as instant raw data synthesis
      const baseTitle = file.name.replace(/\.[^.]+$/, '');
      await handleSynthesize(baseTitle, text);
    },
    [handleSynthesize, pushSnapshot, showToast],
  );

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await ingestFile(file);
  };

  const handleOpenSavedApp = (app: MorphAppSpec) => {
    pushSnapshot(deepClone(app), `打开已保存微应用：${app.title}`, true);
  };

  const handleDuplicateSavedApp = (app: MorphAppSpec) => {
    const copy = deepClone(app);
    copy.id = newSpecId(app.domain);
    copy.title = `${app.title} (副本)`;
    copy.createdAt = isoNow();
    copy.updatedAt = isoNow();
    setSavedApps((prev) => [copy, ...prev].slice(0, 20));
    showToast(`已复制微应用「${copy.title}」`);
  };

  const handleDeleteSavedApp = (id: string) => {
    setSavedApps((prev) => prev.filter((a) => a.id !== id));
    if (activeSpec?.id === id) {
      setActiveSpec(null);
      setSnapshots([]);
      setSnapshotIdx(-1);
    }
  };

  const filteredSavedApps = useMemo(() => {
    const q = savedAppSearch.trim().toLowerCase();
    if (!q) return savedApps;
    return savedApps.filter(
      (a) => a.title.toLowerCase().includes(q) || a.domain.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q),
    );
  }, [savedApps, savedAppSearch]);

  return (
    <div
      className="relative flex h-screen flex-col overflow-hidden bg-canvas text-ink"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setFileDragActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setFileDragActive(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          setFileDragActive(false);
          const file = e.dataTransfer.files[0];
          if (file) void ingestFile(file);
        }
      }}
    >
      {/* File Drop Overlay */}
      {fileDragActive && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/85 backdrop-blur-sm"
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={() => setFileDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setFileDragActive(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void ingestFile(file);
          }}
        >
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-accent bg-panel px-12 py-10 text-center shadow-pop">
            <UploadCloud className="h-10 w-10 text-accent" />
            <div className="text-base font-bold text-ink">松开即可导入或即时瞬构</div>
            <div className="text-xs text-muted">支持 .morph.json 规格文件，或任意 .csv / .tsv / .json / .md 表格数据</div>
          </div>
        </div>
      )}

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
                <span className="truncate max-w-[180px] text-xs font-semibold text-ink">{activeSpec.title}</span>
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
                title="撤销上一次重塑 (Ctrl+Z)"
                className="rounded-lg border border-line bg-panel p-1.5 text-muted hover:text-ink disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={snapshotIdx >= snapshots.length - 1}
                onClick={() => handleRestoreSnapshot(snapshotIdx + 1)}
                title="重做 (Ctrl+Shift+Z)"
                className="rounded-lg border border-line bg-panel p-1.5 text-muted hover:text-ink disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleCopyShareLink()}
                title="复制可移植 URL 分享链接"
                className="hidden items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-muted hover:border-accent hover:text-accent lg:inline-flex"
              >
                <Share2 className="h-3.5 w-3.5" /> 分享
              </button>
              <button
                type="button"
                onClick={handleExportHtml}
                title="导出离线单文件 HTML 报告（可打印 PDF）"
                className="hidden items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-muted hover:border-accent hover:text-accent xl:inline-flex"
              >
                <FileCode2 className="h-3.5 w-3.5" /> HTML
              </button>
              <button
                type="button"
                onClick={handleExportMarkdown}
                title="导出 Markdown 分析报告 (.md)"
                className="hidden items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-muted hover:text-ink 2xl:inline-flex"
              >
                <FileText className="h-3.5 w-3.5" /> MD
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

          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title="打开全局命令面板 (Ctrl+K)"
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel-2/60 px-2 py-1.5 font-mono text-[11px] font-medium text-muted hover:border-accent hover:text-accent"
          >
            <Command className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ctrl+K</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.morph.json,.csv,.tsv,.md,.txt"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="导入 .morph.json 或 CSV/TSV/JSON/Markdown 数据"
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
            <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 py-10 sm:px-8">
              <div className="mx-auto max-w-4xl space-y-8">
                <div className="space-y-3 text-center">
                  <div className="inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-3 py-1 text-[11px] font-semibold text-accent">
                    <Sparkles className="h-3.5 w-3.5" />
                    2028 下一代软件范式 · 可塑生成式微应用引擎 v3.0
                  </div>
                  <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
                    说清你的意图，或拖入原始数据
                    <br />
                    <span className="text-accent">瞬间长出可交互、可重塑的专属微应用</span>
                  </h1>
                  <p className="mx-auto max-w-2xl text-sm text-muted">
                    告别僵化的聊天文字墙与笨重软件。MorphUI 基于 <span className="font-mono text-ink">A2UI</span>{' '}
                    12 类声明式组件树、<span className="font-mono text-ink">AG-UI</span> 流式事件协议与{' '}
                    <span className="font-mono text-ink">W3C WebMCP</span>，让每个临时任务都在秒级拥有实时滑块、条件公式 KPI、二维象限图、甘特时间轴、透视汇总与交叉筛选，并原生暴露 11 个带 Schema 校验的工具给浏览器智能体调用。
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
                    ref={intentInputRef}
                    rows={3}
                    value={intentInput}
                    onChange={(e) => setIntentInput(e.target.value)}
                    placeholder="例如：帮我做一个比较 4 个工作 Offer 的加权评分器，包含薪资、成长、WLB 权重滑块和排名图（支持 Ctrl+K 快速聚焦，或直接拖入 CSV/JSON 文件）..."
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
                    <div className="flex flex-wrap items-center gap-2">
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
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel-2/50 px-3 py-1.5 text-xs font-medium text-muted hover:text-ink"
                      >
                        <UploadCloud className="h-3.5 w-3.5" /> 上传 / 拖入文件
                      </button>
                    </div>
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
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted">一键体验精选场景 ({STARTER_SCENARIOS.length})</div>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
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
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                        本地已保存微应用 ({filteredSavedApps.length}/{savedApps.length})
                      </div>
                      {savedApps.length >= 3 && (
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-faint" />
                          <input
                            type="text"
                            value={savedAppSearch}
                            onChange={(e) => setSavedAppSearch(e.target.value)}
                            placeholder="搜索已保存微应用..."
                            className="w-48 rounded-lg border border-line bg-panel py-1 pl-8 pr-2.5 text-xs text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {filteredSavedApps.map((app) => (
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
                          <div className="ml-2 flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleDuplicateSavedApp(app)}
                              title="复制微应用"
                              className="rounded p-1.5 text-faint hover:bg-accent/10 hover:text-accent"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSavedApp(app.id)}
                              title="移除"
                              className="rounded p-1.5 text-faint hover:bg-rose-500/10 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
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
              <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 py-6 pb-48 sm:px-8">
                <div className="mx-auto max-w-5xl space-y-5">
                  {/* Live App Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                    <div className="min-w-0">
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
                    <div className="flex flex-wrap items-center gap-2">
                      {/* 6-Dot Instant Theme Accent Switcher */}
                      <div
                        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-1.5"
                        title="切换微应用主题强调色"
                      >
                        {(
                          [
                            ['emerald', '#059669'],
                            ['cobalt', '#2563eb'],
                            ['violet', '#7c3aed'],
                            ['amber', '#d97706'],
                            ['rose', '#e11d48'],
                            ['slate', '#475569'],
                          ] as Array<[ThemeAccent, string]>
                        ).map(([acc, hex]) => (
                          <button
                            key={acc}
                            type="button"
                            onClick={() => acc !== activeSpec.themeAccent && handleChangeThemeAccent(acc)}
                            aria-label={`切换主题色 ${acc}`}
                            className={`h-3.5 w-3.5 rounded-full transition-transform ${
                              activeSpec.themeAccent === acc
                                ? 'scale-125 ring-2 ring-ink/60 ring-offset-1 ring-offset-panel'
                                : 'opacity-70 hover:scale-110 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setBlockBuilderOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-ink"
                      >
                        <Plus className="h-3.5 w-3.5" /> 添加区块
                      </button>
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
                      ref={morphInputRef}
                      type="text"
                      value={morphInput}
                      onChange={(e) => setMorphInput(e.target.value)}
                      placeholder="自然语言原位重塑（支持多指令组合：如“只看 进行中，并且换成蓝色主题”、“新增计算列 年费 = 月费 * 12”）[Ctrl+K]"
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
          onApplySpec={(nextSpec, label) => {
            pushSnapshot(nextSpec, label, false);
            showToast('已应用修改后的 A2UI 规格');
          }}
        />
      </div>

      {/* Visual Block & Column Builders + Global Command Palette */}
      <BlockBuilderModal
        open={blockBuilderOpen}
        spec={activeSpec}
        onClose={() => setBlockBuilderOpen(false)}
        onAddBlock={handleAddBlock}
      />

      <ColumnBuilderModal
        open={Boolean(columnBuilderCollId)}
        spec={activeSpec}
        collectionId={columnBuilderCollId}
        onClose={() => setColumnBuilderCollId(null)}
        onAddColumn={handleAddColumn}
      />

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        activeSpec={activeSpec}
        savedApps={savedApps}
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleInspector={() => setInspectorOpen((o) => !o)}
        onOpenBlockBuilder={() => setBlockBuilderOpen(true)}
        onOpenColumnBuilder={() => {
          const firstEditable = activeSpec?.collections.find((c) => !c.dynamic);
          if (firstEditable) setColumnBuilderCollId(firstEditable.id);
        }}
        onSynthesizeScenario={(intent, rawData) => void handleSynthesize(intent, rawData ?? '')}
        onOpenSavedApp={handleOpenSavedApp}
        onMorph={(instruction) => void handleMorph(instruction)}
        onChangeThemeAccent={handleChangeThemeAccent}
        onCopyShareLink={() => void handleCopyShareLink()}
        onExportHtml={handleExportHtml}
        onExportMarkdown={handleExportMarkdown}
        onExportSpec={handleExportSpec}
      />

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
