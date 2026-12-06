import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  X,
  XCircle,
} from 'lucide-react';

export interface HeaderKpiItem {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'default' | 'positive' | 'negative' | 'warning' | 'accent';
}

/**
 * Crisp unboxed SAP Horizon status label with semantic inline icon + text.
 * Optionally shows trailing inline detail (e.g. "· 45d overdue") in red/muted.
 */
export function StatusText({
  status,
  detail,
  detailTone = 'negative',
}: {
  status: string;
  detail?: string;
  detailTone?: 'negative' | 'muted' | 'warning';
}) {
  const normalized = status.toLowerCase();
  let tone = 'text-[#5A6B7C]';
  let Icon: React.ComponentType<{ className?: string }> = Clock;

  if (
    normalized === 'posted' ||
    normalized === 'paid' ||
    normalized === 'active' ||
    normalized === 'balanced' ||
    normalized === 'within budget' ||
    normalized === 'passed' ||
    normalized === 'settled'
  ) {
    tone = 'text-[#107E3E]';
    Icon = CheckCircle2;
  } else if (
    normalized === 'partially paid' ||
    normalized === 'draft' ||
    normalized === 'nearing limit' ||
    normalized === 'near limit'
  ) {
    tone = 'text-[#C26A00]';
    Icon = Clock;
  } else if (normalized === 'unpaid') {
    tone = 'text-[#5A6B7C]';
    Icon = XCircle;
  } else if (
    normalized === 'overdue' ||
    normalized === 'reversed' ||
    normalized === 'inactive' ||
    normalized === 'blocked' ||
    normalized === 'over budget' ||
    normalized === 'imbalanced' ||
    normalized === 'failed'
  ) {
    tone = 'text-[#C81E1E]';
    Icon = normalized === 'overdue' || normalized === 'over budget' ? AlertTriangle : XCircle;
  }

  const detailClass =
    detailTone === 'negative'
      ? 'text-[#C81E1E] font-medium'
      : detailTone === 'warning'
      ? 'text-[#C26A00] font-medium'
      : 'text-[#6B7C8E]';

  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
      <span className={`inline-flex items-center gap-1 font-medium ${tone}`}>
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span>{status}</span>
      </span>
      {detail && <span className={`text-[11px] ${detailClass}`}>· {detail}</span>}
    </span>
  );
}

/**
 * Full-bleed SAP Horizon white page header band with blue monospace T-code trail,
 * bold title, action buttons, and open borderless 4-column KPI strip.
 */
export function PageHeaderBand({
  tcodes,
  breadcrumb,
  title,
  subtitle,
  actions,
  kpis,
}: {
  tcodes?: string[];
  breadcrumb: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  kpis?: HeaderKpiItem[];
}) {
  return (
    <div className="bg-white border-b border-[#E2E7EE] -mx-4 sm:-mx-6 lg:-mx-7 -mt-4 sm:-mt-6 lg:-mt-7 px-5 sm:px-7 lg:px-8 pt-5 pb-6 mb-6">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#5A6B7C]">
            {tcodes && tcodes.length > 0 && (
              <>
                <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#006CE0]">
                  {tcodes.map((code, idx) => (
                    <React.Fragment key={code}>
                      {idx > 0 && <span className="text-[#94A3B8] font-normal">/</span>}
                      <span>{code}</span>
                    </React.Fragment>
                  ))}
                </span>
                <span className="text-[#CBD5E1]">·</span>
              </>
            )}
            <span>{breadcrumb}</span>
          </div>
          <h1 className="text-[22px] sm:text-2xl font-bold tracking-tight text-[#152232] leading-tight">
            {title}
          </h1>
          {subtitle && <p className="text-xs text-[#5A6B7C] leading-relaxed">{subtitle}</p>}
        </div>
        {actions && (
          <div className="flex items-center gap-2.5 flex-wrap shrink-0 lg:pt-1">{actions}</div>
        )}
      </div>

      {kpis && kpis.length > 0 && (
        <div
          className={`grid grid-cols-2 ${
            kpis.length >= 4 ? 'lg:grid-cols-4' : kpis.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
          } gap-x-6 gap-y-4 mt-5 pt-5 border-t border-[#EDF1F5]`}
        >
          {kpis.map((kpi) => {
            const valueTone =
              kpi.tone === 'positive'
                ? 'text-[#107E3E]'
                : kpi.tone === 'negative'
                ? 'text-[#C81E1E]'
                : kpi.tone === 'warning'
                ? 'text-[#C26A00]'
                : kpi.tone === 'accent'
                ? 'text-[#006CE0]'
                : 'text-[#152232]';
            return (
              <div key={kpi.label} className="min-w-0">
                <div className="text-xs text-[#5A6B7C] font-normal">{kpi.label}</div>
                <div
                  className={`text-xl sm:text-[22px] font-bold font-mono tabular-nums tracking-tight mt-1 ${valueTone}`}
                >
                  {kpi.value}
                </div>
                {kpi.subtext && (
                  <div className="text-[11px] text-[#6B7C8E] mt-0.5 truncate">{kpi.subtext}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Clean SAP Horizon underline sub-tab bar (replaces gray pill/segmented containers).
 */
export function UnderlineTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
}: {
  tabs: { id: T; label: string }[];
  activeTab: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex items-center gap-6 border-b border-[#DDE2E8] overflow-x-auto no-print">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`pb-2.5 text-xs transition-colors whitespace-nowrap border-b-2 -mb-px cursor-pointer ${
              isActive
                ? 'font-semibold text-[#006CE0] border-[#006CE0]'
                : 'font-medium text-[#5A6B7C] border-transparent hover:text-[#152232]'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function MetricTile({
  label,
  value,
  subtext,
  tone = 'default',
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'default' | 'positive' | 'negative' | 'warning' | 'accent';
}) {
  const valueTone =
    tone === 'positive'
      ? 'text-[#107E3E]'
      : tone === 'negative'
      ? 'text-[#C81E1E]'
      : tone === 'warning'
      ? 'text-[#C26A00]'
      : tone === 'accent'
      ? 'text-[#006CE0]'
      : 'text-[#152232]';

  return (
    <div className="bg-white border border-[#DDE2E8] rounded-lg px-5 py-4 flex flex-col justify-between gap-1.5">
      <div className="text-xs font-medium text-[#5A6B7C]">{label}</div>
      <div className={`text-xl font-bold font-mono tabular-nums tracking-tight ${valueTone}`}>
        {value}
      </div>
      {subtext && <div className="text-[11px] text-[#6B7C8E]">{subtext}</div>}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <PageHeaderBand breadcrumb="Orane Enterprises · CoCd ORAN-1000" title={title} subtitle={subtitle} actions={actions} />
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-2xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#152232]/45 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidth} bg-white border border-[#DDE2E8] rounded-xl shadow-2xl my-auto max-h-[90vh] flex flex-col`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#EDF1F5]">
          <div>
            <h2 className="text-base font-bold text-[#152232]">{title}</h2>
            {subtitle && <p className="text-xs text-[#5A6B7C] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-md text-[#5A6B7C] hover:text-[#152232] hover:bg-[#F4F6F9] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-6 py-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-[#F5C2C7] bg-[#FDF2F2] text-xs text-[#842029]"
    >
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#C81E1E]" />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="py-12 px-6 text-center bg-white border border-[#DDE2E8] rounded-lg">
      <div className="text-sm font-semibold text-[#152232]">{title}</div>
      <p className="text-xs text-[#5A6B7C] mt-1 max-w-md mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: { id: string; type: 'success' | 'error' | 'info'; title: string; detail?: string }[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-md w-full pointer-events-none no-print">
      {toasts.map((t) => {
        const Icon = t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
        const borderTone =
          t.type === 'success'
            ? 'border-[#107E3E]/30 bg-white'
            : t.type === 'error'
            ? 'border-[#C81E1E]/40 bg-[#FFF8F8]'
            : 'border-[#006CE0]/30 bg-white';
        const iconTone =
          t.type === 'success'
            ? 'text-[#107E3E]'
            : t.type === 'error'
            ? 'text-[#C81E1E]'
            : 'text-[#006CE0]';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-lg border shadow-lg ${borderTone}`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconTone}`} />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-[#152232]">{t.title}</div>
              {t.detail && <div className="text-xs text-[#5A6B7C] mt-0.5 break-words">{t.detail}</div>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-[#5A6B7C] hover:text-[#152232] p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
