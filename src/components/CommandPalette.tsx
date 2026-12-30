import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Columns3,
  Cpu,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  Layers,
  Moon,
  Palette,
  Plus,
  Search,
  Share2,
  Sparkles,
  Sun,
  Terminal,
  Wand2,
  X,
} from 'lucide-react';
import type { MorphAppSpec, ThemeAccent } from '@shared/a2ui';
import { STARTER_SCENARIOS } from '@shared/compiler';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  activeSpec: MorphAppSpec | null;
  savedApps: MorphAppSpec[];
  dark: boolean;
  onToggleDark: () => void;
  onOpenSettings: () => void;
  onToggleInspector: () => void;
  onOpenBlockBuilder: () => void;
  onOpenColumnBuilder: () => void;
  onSynthesizeScenario: (intent: string, rawData?: string) => void;
  onOpenSavedApp: (app: MorphAppSpec) => void;
  onMorph: (instruction: string) => void;
  onChangeThemeAccent: (accent: ThemeAccent) => void;
  onCopyShareLink: () => void;
  onExportHtml: () => void;
  onExportMarkdown: () => void;
  onExportSpec: () => void;
}

const THEME_LABELS: Array<{ accent: ThemeAccent; label: string }> = [
  { accent: 'emerald', label: '翡翠绿 (Emerald)' },
  { accent: 'cobalt', label: '钴蓝色 (Cobalt)' },
  { accent: 'violet', label: '星云紫 (Violet)' },
  { accent: 'amber', label: '琥珀橙 (Amber)' },
  { accent: 'rose', label: '玫瑰红 (Rose)' },
  { accent: 'slate', label: '石板灰 (Slate)' },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  activeSpec,
  savedApps,
  dark,
  onToggleDark,
  onOpenSettings,
  onToggleInspector,
  onOpenBlockBuilder,
  onOpenColumnBuilder,
  onSynthesizeScenario,
  onOpenSavedApp,
  onMorph,
  onChangeThemeAccent,
  onCopyShareLink,
  onExportHtml,
  onExportMarkdown,
  onExportSpec,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];

    if (activeSpec) {
      list.push(
        {
          id: 'act_add_block',
          group: '当前微应用 · 画布构建',
          label: '添加 A2UI 区块（图表 / 透视汇总 / 时间轴 / 看板）',
          subtitle: '可视化组装受控组件并自动生成时光机快照',
          keywords: 'add block chart pivot timeline kanban',
          icon: <Plus className="h-4 w-4 text-accent" />,
          run: onOpenBlockBuilder,
        },
        {
          id: 'act_add_col',
          group: '当前微应用 · 画布构建',
          label: '新增数据列 / 安全公式计算列',
          subtitle: '打开实时公式编辑器与首行试算预览',
          keywords: 'add column formula computed',
          icon: <Columns3 className="h-4 w-4 text-accent" />,
          run: onOpenColumnBuilder,
        },
        {
          id: 'act_share',
          group: '当前微应用 · 导出与分享',
          label: '复制 URL 压缩分享链接 (#morph=...)',
          keywords: 'share url link copy',
          icon: <Share2 className="h-4 w-4 text-accent" />,
          run: onCopyShareLink,
        },
        {
          id: 'act_html',
          group: '当前微应用 · 导出与分享',
          label: '导出离线单文件 HTML 报告 (.html)',
          subtitle: '支持直接浏览器离线打开或打印为 PDF',
          keywords: 'export html pdf report',
          icon: <FileCode2 className="h-4 w-4 text-accent" />,
          run: onExportHtml,
        },
        {
          id: 'act_md',
          group: '当前微应用 · 导出与分享',
          label: '导出 Markdown 分析报告 (.md)',
          keywords: 'export markdown report',
          icon: <FileText className="h-4 w-4 text-muted" />,
          run: onExportMarkdown,
        },
        {
          id: 'act_json',
          group: '当前微应用 · 导出与分享',
          label: '导出可移植 .morph.json 规格文件',
          keywords: 'export json spec',
          icon: <Download className="h-4 w-4 text-muted" />,
          run: onExportSpec,
        },
      );

      for (const chip of activeSpec.suggestedMorphs.slice(0, 5)) {
        list.push({
          id: `morph_${chip}`,
          group: '快捷原位重塑',
          label: chip,
          keywords: 'morph 重塑',
          icon: <Wand2 className="h-4 w-4 text-accent" />,
          run: () => onMorph(chip),
        });
      }

      for (const t of THEME_LABELS) {
        list.push({
          id: `theme_${t.accent}`,
          group: '切换主题强调色',
          label: `切换强调色：${t.label}`,
          keywords: `theme color accent ${t.accent}`,
          icon: <Palette className="h-4 w-4 text-muted" />,
          run: () => onChangeThemeAccent(t.accent),
        });
      }
    }

    for (const sc of STARTER_SCENARIOS) {
      list.push({
        id: `sc_${sc.id}`,
        group: '精选场景 · 一键瞬构',
        label: sc.title,
        subtitle: `${sc.badge} · ${sc.description}`,
        keywords: `${sc.badge} ${sc.intent}`,
        icon: <Sparkles className="h-4 w-4 text-accent" />,
        run: () => onSynthesizeScenario(sc.intent, sc.rawData),
      });
    }

    for (const app of savedApps.slice(0, 8)) {
      list.push({
        id: `saved_${app.id}`,
        group: '本地已保存微应用',
        label: app.title,
        subtitle: `A2UI v${app.version} · ${app.surface.length} 区块`,
        keywords: `${app.domain} saved`,
        icon: <FolderOpen className="h-4 w-4 text-muted" />,
        run: () => onOpenSavedApp(app),
      });
    }

    list.push(
      {
        id: 'sys_inspector',
        group: '工作台控制',
        label: '切换协议检查器（WebMCP 11 工具 / AG-UI / A2UI / 时光机）',
        keywords: 'inspector webmcp agui a2ui',
        icon: <Terminal className="h-4 w-4 text-muted" />,
        run: onToggleInspector,
      },
      {
        id: 'sys_settings',
        group: '工作台控制',
        label: '配置外部 LLM / 本地 Ollama 引擎',
        keywords: 'settings llm ollama deepseek openai model',
        icon: <Cpu className="h-4 w-4 text-muted" />,
        run: onOpenSettings,
      },
      {
        id: 'sys_dark',
        group: '工作台控制',
        label: dark ? '切换为浅色模式 (Light)' : '切换为深色模式 (Dark)',
        keywords: 'dark light mode theme',
        icon: dark ? <Sun className="h-4 w-4 text-muted" /> : <Moon className="h-4 w-4 text-muted" />,
        run: onToggleDark,
      },
    );

    return list;
  }, [
    activeSpec,
    savedApps,
    dark,
    onToggleDark,
    onOpenSettings,
    onToggleInspector,
    onOpenBlockBuilder,
    onOpenColumnBuilder,
    onSynthesizeScenario,
    onOpenSavedApp,
    onMorph,
    onChangeThemeAccent,
    onCopyShareLink,
    onExportHtml,
    onExportMarkdown,
    onExportSpec,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 14);
    return allItems.filter((item) =>
      `${item.label} ${item.subtitle ?? ''} ${item.group} ${item.keywords ?? ''}`.toLowerCase().includes(q),
    );
  }, [allItems, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter') {
        const chosen = filtered[activeIdx];
        if (chosen) {
          e.preventDefault();
          onClose();
          chosen.run();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-[10vh] backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-panel shadow-pop">
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-accent" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索命令、场景、添加区块、导出报告、切换主题..."
            className="flex-1 bg-transparent text-sm text-ink placeholder:text-faint focus:outline-none"
          />
          <button type="button" onClick={onClose} className="rounded p-1 text-faint hover:bg-panel-2 hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-2">
          {!filtered.length ? (
            <div className="py-10 text-center text-xs text-muted">未找到匹配的命令或场景</div>
          ) : (
            filtered.map((item, idx) => {
              const showHeader = idx === 0 || filtered[idx - 1].group !== item.group;
              const isSelected = idx === activeIdx;
              return (
                <React.Fragment key={item.id}>
                  {showHeader && (
                    <div className="px-2.5 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-wider text-faint">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      onClose();
                      item.run();
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                      isSelected ? 'bg-accent/10 text-accent' : 'text-ink hover:bg-panel-2/60'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="shrink-0">{item.icon}</span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold">{item.label}</div>
                        {item.subtitle && (
                          <div className="truncate text-[11px] text-muted">{item.subtitle}</div>
                        )}
                      </div>
                    </div>
                    <ArrowRight className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-accent' : 'text-faint'}`} />
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-panel-2/40 px-4 py-2 text-[10.5px] text-faint">
          <span className="inline-flex items-center gap-1.5">
            <Layers className="h-3 w-3 text-accent" /> MorphUI Command Palette
          </span>
          <span className="font-mono">↑↓ 选择 · Enter 执行 · Esc 关闭</span>
        </div>
      </div>
    </div>
  );
};
