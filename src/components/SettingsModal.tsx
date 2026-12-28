import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Loader2, PlugZap, X, XCircle } from 'lucide-react';
import type { LlmConfig } from '@shared/llmAdapter';
import { testModelEndpoint } from '@/services/aguiClient';

interface SettingsModalProps {
  open: boolean;
  config: LlmConfig;
  onClose: () => void;
  onSave: (config: LlmConfig) => void;
}

const PRESETS = [
  { label: '本地 Ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', apiKey: '' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', apiKey: '' },
  { label: 'Gemini OpenAI 兼容', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', apiKey: '' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, config, onClose, onSave }) => {
  const [draft, setDraft] = useState<LlmConfig>(config);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; latencyMs: number; message: string } | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(config);
      setTestResult(null);
    }
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testModelEndpoint({ ...draft, enabled: true });
    setTestResult(res);
    setTesting(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-panel p-6 shadow-pop">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink">合成引擎与模型配置</h2>
              <p className="text-xs text-muted">默认内置零配置本地语义引擎；可随时接入任意 OpenAI 兼容或本地 Ollama 模型</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-panel-2 hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-line bg-panel-2/50 p-3.5">
            <div>
              <div className="text-xs font-semibold text-ink">启用外部 LLM / 本地 Ollama 合成</div>
              <div className="text-[11px] text-muted">关闭时使用内置零配置语义编译器（毫秒级响应、无 API 费用）</div>
            </div>
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
              className={`relative h-6 w-11 rounded-full transition-colors ${
                draft.enabled ? 'bg-accent' : 'bg-line'
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  draft.enabled ? 'left-5' : 'left-0.5'
                }`}
              />
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-muted">快捷预设</div>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, enabled: true, baseUrl: p.baseUrl, model: p.model }))}
                  className="rounded-md border border-line bg-panel-2/40 px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent hover:text-accent"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Base URL</label>
              <input
                type="text"
                value={draft.baseUrl}
                onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
                placeholder="https://api.deepseek.com/v1 或 http://127.0.0.1:11434/v1"
                className="w-full rounded-lg border border-line bg-panel-2/40 px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Model ID</label>
                <input
                  type="text"
                  value={draft.model}
                  onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                  placeholder="deepseek-chat / qwen2.5:7b"
                  className="w-full rounded-lg border border-line bg-panel-2/40 px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">API Key (本地 Ollama 可留空)</label>
                <input
                  type="password"
                  value={draft.apiKey}
                  onChange={(e) => setDraft((prev) => ({ ...prev, apiKey: e.target.value }))}
                  placeholder="sk-..."
                  className="w-full rounded-lg border border-line bg-panel-2/40 px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </div>

          <p className="text-[11px] text-faint">
            安全说明：密钥仅保存在当前浏览器 localStorage 中，随请求发往本地 AG-UI 代理服务，绝不写入仓库文件。
          </p>

          {testResult && (
            <div
              className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                testResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {testResult.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
              <div>
                <div>{testResult.message}</div>
                {testResult.latencyMs > 0 && <div className="mt-0.5 font-mono text-[10px]">延迟：{testResult.latencyMs} ms</div>}
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={testing || !draft.baseUrl.trim() || !draft.model.trim()}
            onClick={handleTest}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel-2/60 px-3.5 py-2 text-xs font-medium text-ink hover:border-accent disabled:opacity-40"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
            测试连通性
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line px-3.5 py-2 text-xs font-medium text-muted hover:text-ink"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
              className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90"
            >
              保存配置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
