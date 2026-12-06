import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  FilePlus2,
  Landmark,
  Layers,
  Loader2,
  Receipt,
  RefreshCw,
  Send,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import type { NavigationSection } from '../../types/fico';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  keyMetrics?: { label: string; value: string }[];
  suggestedQuestions?: string[];
  recommendedSection?: NavigationSection;
  recommendedLabel?: string;
  error?: boolean;
}

interface HealthScanData {
  healthScore: number;
  healthGrade: string;
  summary: string;
  ratios: { label: string; value: string; status: 'healthy' | 'watch' | 'risk'; note: string }[];
  risksAndOpportunities: {
    title: string;
    detail: string;
    severity: 'critical' | 'warning' | 'positive';
    recommendedSection: NavigationSection;
    actionLabel: string;
  }[];
  cashOutlook30Days: string;
  generatedAt: string;
}

type CopilotTab = 'chat' | 'health' | 'workflows';

const CONTEXT_STARTERS: Record<NavigationSection, string[]> = {
  dashboard: [
    'Summarize our current FY 2026-27 profitability, cash liquidity, and top financial risks.',
    'Which overdue customer invoices should we prioritize collecting this week?',
    'Explain our Cost Centre budget overruns and departmental variance.',
  ],
  'general-ledger': [
    'Verify our Trial Balance equilibrium and explain recent ledger postings.',
    'What is the difference between Posted, Draft, and Reversed documents in our GL?',
  ],
  'accounts-payable': [
    'Summarize our open Accounts Payable balance and reconcile it to GL 2001.',
    'Which vendor invoices are currently overdue or partially paid?',
  ],
  'accounts-receivable': [
    'Which customers owe the largest overdue balances right now?',
    'Compare total billed AR, collections received, and GL 1100 balance.',
  ],
  'gst-compliance': [
    'Break down our Output GST (GL 2100), Input ITC (GL 1200), and net GSTR-3B cash payable.',
    'How does our intra-state CGST+SGST vs inter-state IGST posting work?',
  ],
  'cost-centres': [
    'Which cost centre has the highest budget utilization and why?',
    'Confirm how our Cost Centre actuals avoid double counting with AP invoices.',
  ],
  'financial-reports': [
    'Give me a CFO executive commentary on our P&L margins and Balance Sheet health.',
    'Explain our AP and AR due-date ageing exposure.',
  ],
  'company-financials': [
    'Compare our current SAP FICO margins and liquidity against top Indian IT peers.',
    'Explain how loaded real-company financials reconcile across GL, AP, AR, and Cost Centres.',
  ],
  'chart-of-accounts': [
    'Which GL accounts are locked as SAP Control Accounts and why?',
    'Summarize our current asset and liability account balances.',
  ],
  'transaction-history': [
    'Summarize the latest audit trail postings and user role attribution.',
    'How does SAP FB08 reversal protect audit integrity?',
  ],
  settings: [
    'Walk me through our pre-final academic audit reconciliation results.',
    'Compare what this prototype demonstrates vs full SAP S/4HANA FICO.',
  ],
};

const AI_WORKFLOW_CARDS: {
  tcode: string;
  title: string;
  desc: string;
  section: NavigationSection;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    tcode: 'FB50',
    title: 'AI Draft Journal Entry',
    desc: 'Describe any transaction in plain English to generate a balanced Debit/Credit entry.',
    section: 'general-ledger',
    icon: FilePlus2,
  },
  {
    tcode: 'FB60',
    title: 'AI Auto-Fill Vendor Invoice',
    desc: 'Auto-select Vendor, Expense GL, Input GST (V0–V4), and Cost Centre from a short note.',
    section: 'accounts-payable',
    icon: Receipt,
  },
  {
    tcode: 'FB70',
    title: 'AI Customer Billing & Follow-ups',
    desc: 'Auto-fill customer tax invoices and draft polite B2B collection reminders in one click.',
    section: 'accounts-receivable',
    icon: Wallet,
  },
  {
    tcode: 'KSB1',
    title: 'AI Cost Centre Expense & Variance',
    desc: 'Smart-fill departmental expenses and diagnose budget overruns with reallocation advice.',
    section: 'cost-centres',
    icon: Layers,
  },
  {
    tcode: 'J1IG',
    title: 'AI GST & ITC Optimization',
    desc: 'Review Output GST vs Input ITC set-off efficiency and prepare GSTR-3B settlement.',
    section: 'gst-compliance',
    icon: Landmark,
  },
  {
    tcode: 'FS00',
    title: 'AI Suggest New GL Account',
    desc: 'Generate unused SAP 4-digit GL codes, account groups, and audit descriptions.',
    section: 'chart-of-accounts',
    icon: Sparkles,
  },
];

export function AiCopilotDrawer() {
  const {
    db,
    activeSection,
    setActiveSection,
    activeRole,
    aiDrawerOpen,
    setAiDrawerOpen,
  } = useFico();

  const [tab, setTab] = useState<CopilotTab>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const [healthScan, setHealthScan] = useState<HealthScanData | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (tab === 'chat') {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, aiDrawerOpen, tab]);

  if (!aiDrawerOpen || !db) return null;

  const starters = CONTEXT_STARTERS[activeSection] ?? CONTEXT_STARTERS.dashboard;

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    setTab('chat');
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const historyPayload = messages
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await ficoApi.askAiCopilot({
        question: trimmed,
        activeSection,
        activeRole,
        history: historyPayload,
      });
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.result.answer,
        keyMetrics: res.result.keyMetrics,
        suggestedQuestions: res.result.suggestedQuestions,
        recommendedSection: res.result.recommendedSection,
        recommendedLabel: res.result.recommendedLabel,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to reach AI Copilot service.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: errMsg,
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleRunHealthScan = async () => {
    setHealthError(null);
    setHealthLoading(true);
    try {
      const res = await ficoApi.runAiHealthScan();
      setHealthScan(res.scan);
    } catch (err) {
      setHealthError(
        err instanceof Error ? err.message : 'Unable to run Enterprise Financial Health Scan.'
      );
    } finally {
      setHealthLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const navigateAndClose = (section: NavigationSection) => {
    setActiveSection(section);
    setAiDrawerOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end no-print">
      <div
        className="fixed inset-0 bg-[#152232]/35 transition-opacity"
        onClick={() => setAiDrawerOpen(false)}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="FICO AI Finance Copilot"
        className="relative z-10 w-full max-w-lg bg-white border-l border-[#DDE2E8] shadow-xl flex flex-col h-full"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#283848] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded bg-[#0070F2] flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">FICO AI Intelligence Studio</div>
              <div className="text-[11px] text-[#B8C9D9] truncate">
                Live Ledger Grounded · CoCd {db.settings.companyCode} · {activeRole}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {tab === 'chat' && messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                title="Reset conversation"
                className="p-1.5 rounded text-[#D1DCE5] hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Clear conversation"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setAiDrawerOpen(false)}
              className="p-1.5 rounded text-[#D1DCE5] hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Close AI Copilot"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3-Tab Switcher */}
        <div className="bg-white border-b border-[#DDE2E8] px-4 flex items-center gap-1 shrink-0">
          {(
            [
              { id: 'chat', label: 'Ask Copilot', icon: Bot },
              { id: 'health', label: 'Health & Risk Scan', icon: Activity },
              { id: 'workflows', label: 'AI Smart-Fill Hub', icon: Sparkles },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id === 'health' && !healthScan && !healthLoading) {
                    void handleRunHealthScan();
                  }
                }}
                className={`px-3 py-2.5 text-xs font-medium inline-flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#006CE0] text-[#006CE0]'
                    : 'border-transparent text-[#5A6B7C] hover:text-[#152232]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: ASK COPILOT */}
        {tab === 'chat' && (
          <>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#F4F6F9]">
              {messages.length === 0 ? (
                <div className="space-y-4">
                  <div className="bg-white border border-[#DDE2E8] rounded-lg p-4 space-y-2">
                    <div className="text-xs font-semibold text-[#152232]">
                      Ask Anything About Orane Enterprises&apos; Live Books
                    </div>
                    <p className="text-xs text-[#5A6B7C] leading-relaxed">
                      Every answer is grounded in real-time General Ledger, AP/AR subledgers, GST
                      control accounts, and Cost Centre actuals.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-[#5A6B7C] px-1">
                      Suggested questions for this screen
                    </div>
                    {starters.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendQuestion(prompt)}
                        className="w-full text-left bg-white border border-[#DDE2E8] hover:border-[#006CE0] hover:bg-[#FAFBFD] rounded-md px-3.5 py-2.5 text-xs text-[#152232] transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-[#006CE0] text-white'
                          : m.error
                          ? 'bg-[#FDF2F2] border border-[#F5C2C7] text-[#C81E1E]'
                          : 'bg-white border border-[#DDE2E8] text-[#152232]'
                      }`}
                    >
                      <div className="whitespace-pre-line">{m.text}</div>

                      {m.keyMetrics && m.keyMetrics.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-[#EDF1F5] grid grid-cols-2 gap-2">
                          {m.keyMetrics.map((km, idx) => (
                            <div
                              key={idx}
                              className="bg-[#F8FAFC] border border-[#EDF1F5] rounded px-2.5 py-1.5"
                            >
                              <div className="text-[10px] text-[#5A6B7C] truncate">{km.label}</div>
                              <div className="text-xs font-mono font-semibold text-[#152232] tabular-nums truncate">
                                {km.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {m.recommendedSection && (
                        <div className="mt-3 pt-2 border-t border-[#EDF1F5]">
                          <button
                            type="button"
                            onClick={() => navigateAndClose(m.recommendedSection!)}
                            className="text-xs font-medium text-[#006CE0] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{m.recommendedLabel || 'Open Recommended Screen'}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {m.role === 'assistant' &&
                      m.suggestedQuestions &&
                      m.suggestedQuestions.length > 0 && (
                        <div className="mt-2 flex flex-col gap-1.5 w-full max-w-[92%]">
                          {m.suggestedQuestions.map((sq, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => void sendQuestion(sq)}
                              disabled={loading}
                              className="text-left text-[11px] text-[#006CE0] bg-white border border-[#DDE2E8] hover:border-[#006CE0] rounded px-2.5 py-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              {sq}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                ))
              )}

              {loading && (
                <div className="flex items-center gap-2 text-xs text-[#5A6B7C] bg-white border border-[#DDE2E8] rounded-lg px-3.5 py-2.5 w-fit">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#006CE0]" />
                  <span>Analyzing Orane Enterprises live ledger...</span>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            <form
              onSubmit={handleSubmit}
              className="p-3.5 bg-white border-t border-[#DDE2E8] flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={loading}
                placeholder="Ask about P&L, overdue AR/AP, GST, cost centres..."
                className="flex-1 px-3 py-2 text-xs border border-[#DDE2E8] rounded-md focus:outline-none focus:border-[#006CE0] disabled:bg-[#F8FAFC]"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0057B8] rounded-md inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                aria-label="Send question"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </>
        )}

        {/* TAB 2: ENTERPRISE HEALTH & RISK SCAN */}
        {tab === 'health' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#F4F6F9]">
            <div className="bg-white border border-[#DDE2E8] rounded-lg p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#152232]">
                  Live Financial Health &amp; Anomaly Scanner
                </div>
                <div className="text-[11px] text-[#5A6B7C] mt-0.5">
                  Scores profitability, liquidity, overdue AP/AR, GST, and Cost Centre variances.
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleRunHealthScan()}
                disabled={healthLoading}
                className="px-3 py-1.5 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0057B8] rounded-md inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
              >
                {healthLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{healthLoading ? 'Scanning...' : healthScan ? 'Re-Scan' : 'Run Scan'}</span>
              </button>
            </div>

            {healthError && (
              <div className="text-xs text-[#C81E1E] bg-[#FDF2F2] border border-[#F5C2C7] rounded-lg p-3">
                {healthError}
              </div>
            )}

            {healthLoading && !healthScan && (
              <div className="bg-white border border-[#DDE2E8] rounded-lg p-6 text-center space-y-2">
                <Loader2 className="w-5 h-5 animate-spin text-[#006CE0] mx-auto" />
                <div className="text-xs font-medium text-[#152232]">
                  Scanning Ledger 0L, AP/AR Ageing, GST &amp; Cost Centres...
                </div>
              </div>
            )}

            {healthScan && (
              <>
                {/* Score Card */}
                <div className="bg-white border border-[#DDE2E8] rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6B7C]">
                        Enterprise Health Score
                      </div>
                      <div className="flex items-baseline gap-2 mt-1">
                        <span
                          className={`text-3xl font-mono font-bold tabular-nums ${
                            healthScan.healthScore >= 80
                              ? 'text-[#107E3E]'
                              : healthScan.healthScore >= 65
                              ? 'text-[#B45309]'
                              : 'text-[#C81E1E]'
                          }`}
                        >
                          {healthScan.healthScore}
                        </span>
                        <span className="text-xs font-mono text-[#5A6B7C]">/ 100</span>
                        <span className="text-xs font-semibold text-[#152232] ml-1">
                          · {healthScan.healthGrade}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="h-2 bg-[#EDF1F5] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        healthScan.healthScore >= 80
                          ? 'bg-[#107E3E]'
                          : healthScan.healthScore >= 65
                          ? 'bg-[#D97706]'
                          : 'bg-[#C81E1E]'
                      }`}
                      style={{ width: `${healthScan.healthScore}%` }}
                    />
                  </div>
                  <p className="text-xs text-[#2D3E50] leading-relaxed">{healthScan.summary}</p>
                </div>

                {/* Key Financial Ratios */}
                <div className="grid grid-cols-2 gap-2.5">
                  {healthScan.ratios.map((ratio, idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-[#DDE2E8] rounded-lg p-3 space-y-1"
                    >
                      <div className="text-[11px] text-[#5A6B7C] truncate">{ratio.label}</div>
                      <div
                        className={`text-sm font-mono font-bold tabular-nums ${
                          ratio.status === 'healthy'
                            ? 'text-[#107E3E]'
                            : ratio.status === 'risk'
                            ? 'text-[#C81E1E]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {ratio.value}
                      </div>
                      <div className="text-[11px] text-[#5A6B7C] leading-snug">{ratio.note}</div>
                    </div>
                  ))}
                </div>

                {/* 30-Day Cash Outlook */}
                <div className="bg-[#F2F7FE] border border-[#C6DDFB] rounded-lg p-3.5 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#0052B4]">
                    30-Day Cash Flow Outlook
                  </div>
                  <p className="text-xs text-[#152232] leading-relaxed">
                    {healthScan.cashOutlook30Days}
                  </p>
                </div>

                {/* Risks & Actionable Fixes */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6B7C] px-0.5">
                    Detected Risks &amp; Opportunities
                  </div>
                  {healthScan.risksAndOpportunities.map((item, idx) => {
                    const Icon = item.severity === 'positive' ? CheckCircle2 : AlertTriangle;
                    const colorClass =
                      item.severity === 'critical'
                        ? 'text-[#C81E1E]'
                        : item.severity === 'positive'
                        ? 'text-[#107E3E]'
                        : 'text-[#B45309]';
                    return (
                      <div
                        key={idx}
                        className="bg-white border border-[#DDE2E8] rounded-lg p-3.5 space-y-2"
                      >
                        <div className={`flex items-center gap-1.5 text-xs font-semibold ${colorClass}`}>
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.title}</span>
                        </div>
                        <p className="text-[11px] text-[#2D3E50] leading-relaxed">{item.detail}</p>
                        <button
                          type="button"
                          onClick={() => navigateAndClose(item.recommendedSection)}
                          className="text-xs font-medium text-[#006CE0] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{item.actionLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: AI SMART-FILL WORKFLOW HUB */}
        {tab === 'workflows' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F4F6F9]">
            <div className="bg-white border border-[#DDE2E8] rounded-lg p-4 space-y-1">
              <div className="text-xs font-semibold text-[#152232]">
                AI Smart-Fill &amp; Automated Workflows Across SAP FICO
              </div>
              <p className="text-xs text-[#5A6B7C] leading-relaxed">
                Jump directly to any module below to use AI Auto-Fill inside posting forms, draft
                customer payment reminders, explain FB03 entries, or run one-click variance analysis.
              </p>
            </div>

            <div className="space-y-2.5">
              {AI_WORKFLOW_CARDS.map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.tcode}
                    type="button"
                    onClick={() => navigateAndClose(card.section)}
                    className="w-full text-left bg-white border border-[#DDE2E8] hover:border-[#006CE0] hover:bg-[#FAFBFD] rounded-lg p-3.5 flex items-start gap-3 transition-colors cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-md bg-[#EBF4FF] text-[#006CE0] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#152232]">{card.title}</span>
                        <span className="font-mono text-[10px] font-semibold text-[#006CE0] bg-[#EBF4FF] px-1.5 py-0.5 rounded">
                          {card.tcode}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5A6B7C] mt-1 leading-relaxed">{card.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
