import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Info,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { ficoApi } from '../../services/api';

export interface AiSmartFillBarProps {
  formType: 'vendor-invoice' | 'customer-invoice' | 'cost-centre-expense' | 'gl-account';
  title?: string;
  placeholder: string;
  presets: { label: string; prompt: string }[];
  onApplyFields: (fields: Record<string, string | number>, rationale: string) => void;
}

export function AiSmartFillBar({
  formType,
  title = 'AI Smart-Fill Assistant',
  placeholder,
  presets,
  onApplyFields,
}: AiSmartFillBarProps) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [rationale, setRationale] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runFill = async (textToUse: string) => {
    const trimmed = textToUse.trim();
    if (!trimmed || loading) return;
    setError(null);
    setRationale(null);
    setLoading(true);
    try {
      const res = await ficoApi.suggestAiFormFill(formType, trimmed);
      setRationale(res.suggestion.rationale);
      onApplyFields(res.suggestion.fields, res.suggestion.rationale);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate AI form suggestions.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#F2F7FE] border border-[#C6DDFB] rounded-lg p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0052B4]">
          <Sparkles className="w-3.5 h-3.5 text-[#006CE0]" />
          <span>{title}</span>
        </div>
        <span className="text-[11px] text-[#5A6B7C]">
          Describe in plain English or click a quick suggestion
        </span>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void runFill(prompt);
            }
          }}
          disabled={loading}
          placeholder={placeholder}
          className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#C6DDFB] rounded-md text-[#152232] placeholder-[#7B8B9D] focus:outline-none focus:border-[#006CE0]"
        />
        <button
          type="button"
          disabled={loading || !prompt.trim()}
          onClick={() => void runFill(prompt)}
          className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0057B8] rounded-md inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
          <span>{loading ? 'Filling Form...' : 'AI Auto-Fill'}</span>
        </button>
      </div>

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5A6B7C] mr-0.5">
            Try:
          </span>
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={loading}
              onClick={() => {
                setPrompt(preset.prompt);
                void runFill(preset.prompt);
              }}
              className="px-2.5 py-1 text-[11px] text-[#0052B4] bg-white border border-[#C6DDFB] hover:bg-[#EBF4FF] rounded transition-colors disabled:opacity-50 cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="text-[11px] text-[#C81E1E] bg-[#FDF2F2] border border-[#F5C2C7] rounded px-2.5 py-1.5">
          {error}
        </div>
      )}

      {rationale && (
        <div className="text-[11px] text-[#107E3E] bg-white border border-[#B7E4C7] rounded px-2.5 py-1.5 flex items-start gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            <strong>AI Filled:</strong> {rationale} Review the pre-filled fields below before posting.
          </span>
        </div>
      )}
    </div>
  );
}

export interface ModuleAnalysisData {
  headline: string;
  summary: string;
  keyMetrics: { label: string; value: string }[];
  findings: {
    title: string;
    detail: string;
    tone: 'positive' | 'warning' | 'critical' | 'info';
  }[];
  recommendedActions: string[];
}

interface AiInsightPanelProps {
  badgeLabel?: string;
  analysis: ModuleAnalysisData;
  onClose?: () => void;
  footerAction?: React.ReactNode;
}

export function AiInsightPanel({
  badgeLabel = 'AI Financial Analysis',
  analysis,
  onClose,
  footerAction,
}: AiInsightPanelProps) {
  return (
    <div className="bg-white border border-[#BBD9FB] rounded-lg overflow-hidden shadow-xs">
      <div className="px-5 py-3.5 bg-[#F2F7FE] border-b border-[#D8E8FC] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-md bg-[#006CE0] text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#0052B4]">
              {badgeLabel}
            </div>
            <div className="text-sm font-semibold text-[#152232] truncate">{analysis.headline}</div>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#5A6B7C] hover:text-[#152232] rounded cursor-pointer"
            aria-label="Dismiss AI analysis"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-5 space-y-4">
        <p className="text-xs text-[#2D3E50] leading-relaxed">{analysis.summary}</p>

        {analysis.keyMetrics.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {analysis.keyMetrics.map((m, idx) => (
              <div
                key={idx}
                className="px-3 py-2.5 rounded-md bg-[#F8FAFC] border border-[#E2E7EE]"
              >
                <div className="text-[11px] text-[#5A6B7C] truncate">{m.label}</div>
                <div className="text-sm font-mono font-bold text-[#152232] tabular-nums mt-0.5 truncate">
                  {m.value}
                </div>
              </div>
            ))}
          </div>
        )}

        {analysis.findings.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {analysis.findings.map((f, idx) => {
              const Icon =
                f.tone === 'positive'
                  ? CheckCircle2
                  : f.tone === 'critical' || f.tone === 'warning'
                  ? AlertTriangle
                  : Info;
              const toneStyle =
                f.tone === 'positive'
                  ? 'border-[#B7E4C7] bg-[#F5FBF7] text-[#107E3E]'
                  : f.tone === 'critical'
                  ? 'border-[#F5C2C7] bg-[#FDF2F2] text-[#C81E1E]'
                  : f.tone === 'warning'
                  ? 'border-[#F6D59B] bg-[#FFFBF2] text-[#B45309]'
                  : 'border-[#D8E8FC] bg-[#F6FAFF] text-[#0052B4]';
              return (
                <div key={idx} className={`p-3 rounded-md border ${toneStyle}`}>
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{f.title}</span>
                  </div>
                  <p className="text-[11px] text-[#2D3E50] mt-1 leading-relaxed">{f.detail}</p>
                </div>
              );
            })}
          </div>
        )}

        {analysis.recommendedActions.length > 0 && (
          <div className="pt-3 border-t border-[#EDF1F5] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6B7C]">
                Recommended Next Steps
              </div>
              <ul className="space-y-1">
                {analysis.recommendedActions.map((act, idx) => (
                  <li key={idx} className="text-xs text-[#152232] flex items-start gap-2">
                    <span className="font-mono text-[#006CE0] font-semibold">{idx + 1}.</span>
                    <span>{act}</span>
                  </li>
                ))}
              </ul>
            </div>
            {footerAction && <div className="shrink-0">{footerAction}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
