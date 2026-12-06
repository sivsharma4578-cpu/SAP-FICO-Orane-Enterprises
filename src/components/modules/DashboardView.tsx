import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  FilePlus2,
  Globe,
  Info,
  Loader2,
  Receipt,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import { formatDateIN, formatINR, formatINRCompact, getTodayISO, round2 } from '../../utils/format';
import {
  computeAccountBalances,
  computeCostCentreReport,
  computeGstComplianceSummary,
  computeManagementObservations,
  computeMonthlyTrend,
  computeProfitAndLoss,
  computeTrialBalance,
} from '../../utils/reportsEngine';
import { ErrorBanner, PageHeaderBand, StatusText } from '../ui/FioriPrimitives';

export function DashboardView() {
  const { db, setActiveSection, openDocumentViewer, setAiDrawerOpen, notify } = useFico();
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [aiBrief, setAiBrief] = useState<{
    headline: string;
    executiveSummary: string;
    highlights: { title: string; detail: string; tone: 'positive' | 'warning' | 'critical' | 'info' }[];
    actionItems: string[];
  } | null>(null);

  const metrics = useMemo(() => {
    if (!db) return null;
    const today = getTodayISO();
    const balances = computeAccountBalances(db);
    const cashAndBank = round2(
      db.accounts
        .filter((a) => a.subType === 'Bank' || a.subType === 'Cash')
        .reduce((sum, a) => sum + (balances[a.code]?.balance || 0), 0)
    );

    const pnl = computeProfitAndLoss(db, db.settings.fiscalYearStart, db.settings.fiscalYearEnd);
    const trialBalance = computeTrialBalance(db);
    const apOutstanding = round2(
      db.vendorInvoices.reduce((s, i) => s + i.outstandingAmount, 0)
    );
    const apOverdueCount = db.vendorInvoices.filter(
      (i) => i.outstandingAmount > 0.005 && i.dueDate < today
    ).length;

    const arOutstanding = round2(
      db.customerInvoices.reduce((s, i) => s + i.outstandingAmount, 0)
    );
    const arOverdueCount = db.customerInvoices.filter(
      (i) => i.outstandingAmount > 0.005 && i.dueDate < today
    ).length;

    const monthlyTrend = computeMonthlyTrend(db);
    const costCentres = computeCostCentreReport(db);
    const gstSummary = computeGstComplianceSummary(db);
    const observations = computeManagementObservations(db, today);

    return {
      cashAndBank,
      pnl,
      trialBalance,
      apOutstanding,
      apOverdueCount,
      arOutstanding,
      arOverdueCount,
      monthlyTrend,
      costCentres,
      gstSummary,
      observations,
      recentEntries: db.journalEntries.slice(0, 7),
    };
  }, [db]);

  if (!db || !metrics) return null;

  const costCentreChartData = metrics.costCentres.rows.map((r) => ({
    department: r.department.replace('Human Resources', 'HR').replace('Administration', 'Admin'),
    Budget: r.budget,
    Actual: r.actualExpenses,
  }));

  const [activeFocusLabel, setActiveFocusLabel] = useState<string>('Full Enterprise Health');

  const handleGenerateBrief = async (focusArea?: string, label?: string) => {
    setBriefError(null);
    setBriefLoading(true);
    setActiveFocusLabel(label || 'Full Enterprise Health');
    try {
      const res = await ficoApi.getAiExecutiveBrief(focusArea);
      setAiBrief(res.brief);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI Executive Brief.';
      setBriefError(msg);
      notify('error', 'AI Executive Brief Unavailable', msg);
    } finally {
      setBriefLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeaderBand
        tcodes={['OVP']}
        breadcrumb={`Overview · Executive Financial Cockpit · CoCd ${db.settings.companyCode}`}
        title="Executive Financial Overview"
        subtitle={`${db.settings.companyName} · ${db.settings.fiscalYear} · Real-time accrual double-entry accounting across FI & CO (Ledger 0L).`}
        actions={
          <>
            <button
              type="button"
              onClick={() => void handleGenerateBrief()}
              disabled={briefLoading}
              className="px-3.5 py-2 text-xs font-medium text-[#006CE0] bg-[#EBF4FF] border border-[#BBD9FB] hover:bg-[#DCEBFF] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {briefLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
              <span>{briefLoading ? 'Generating Brief...' : 'AI Executive Brief'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('accounts-payable')}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5 text-[#006CE0]" />
              <span>FB60 · Vendor Invoice</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('accounts-receivable')}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5 text-[#006CE0]" />
              <span>FB70 · Customer Invoice</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('general-ledger')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>FB50 · New Journal Entry</span>
            </button>
          </>
        }
        kpis={[
          {
            label: 'Cash & Bank Liquidity',
            value: formatINR(metrics.cashAndBank),
            subtext: 'HDFC, ICICI & Petty Cash (GL 1001–1010)',
            tone: 'accent',
          },
          {
            label: 'Total Operating Revenue',
            value: formatINR(metrics.pnl.totalRevenue),
            subtext: `Gross Margin ${metrics.pnl.grossMarginPct.toFixed(1)}% · ${db.settings.fiscalYear}`,
          },
          {
            label: 'Net Profit Before Tax',
            value: formatINR(metrics.pnl.netProfitBeforeTax),
            subtext: `Net Margin ${metrics.pnl.netProfitMarginPct.toFixed(1)}% · Accrual P&L`,
            tone: metrics.pnl.netProfitBeforeTax >= 0 ? 'positive' : 'negative',
          },
          {
            label: 'Trial Balance Integrity',
            value: metrics.trialBalance.isBalanced ? 'Balanced' : 'Out of Balance',
            subtext: `Dr ${formatINRCompact(metrics.trialBalance.totals.closingDebit)} = Cr ${formatINRCompact(metrics.trialBalance.totals.closingCredit)}`,
            tone: metrics.trialBalance.isBalanced ? 'positive' : 'negative',
          },
        ]}
      />

      {/* One-Click AI Quick Analysis Bar */}
      <div className="bg-white border border-[#DDE2E8] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#152232]">
          <Sparkles className="w-3.5 h-3.5 text-[#006CE0]" />
          <span>Instant AI Analysis:</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            {
              label: 'Cash & Liquidity',
              focus: 'Cash reserves, bank balances, 30-day liquidity runway, and immediate working capital needs',
            },
            {
              label: 'Overdue AP & AR',
              focus: 'Overdue customer collections (AR 1100) and overdue vendor bills (AP 2001) prioritized by urgency',
            },
            {
              label: 'Cost Overruns',
              focus: 'Cost Centre budget variances, over-budget departments, and recommended budget adjustments',
            },
            {
              label: 'GST Cash Outflow',
              focus: 'Output GST liability (GL 2100), Input Tax Credit (GL 1200) set-off, and GSTR-3B cash payable',
            },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={briefLoading}
              onClick={() => void handleGenerateBrief(item.focus, item.label)}
              className="px-2.5 py-1 text-[11px] font-medium text-[#0052B4] bg-[#F2F7FE] border border-[#C6DDFB] hover:bg-[#DCEBFF] rounded transition-colors disabled:opacity-50 cursor-pointer"
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setActiveSection('company-financials')}
            className="px-2.5 py-1 text-[11px] font-medium text-[#107E3E] bg-[#F5FBF7] border border-[#B7E4C7] hover:bg-[#E6F6EC] rounded inline-flex items-center gap-1 cursor-pointer"
          >
            <Globe className="w-3 h-3" />
            <span>Fetch Real Company (MKT1)</span>
          </button>
          <button
            type="button"
            onClick={() => setAiDrawerOpen(true)}
            className="px-2.5 py-1 text-[11px] font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded inline-flex items-center gap-1 cursor-pointer"
          >
            <Bot className="w-3 h-3 text-[#006CE0]" />
            <span>Open AI Studio</span>
          </button>
        </div>
      </div>

      {briefError && <ErrorBanner message={briefError} />}

      {aiBrief && (
        <div className="bg-white border border-[#BBD9FB] rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded bg-[#EBF4FF] text-[#006CE0] flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-[#006CE0]">
                  CFO Executive Brief · {activeFocusLabel} · Grounded in Live Ledger
                </div>
                <h2 className="text-sm font-semibold text-[#152232] mt-0.5">{aiBrief.headline}</h2>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setAiDrawerOpen(true)}
                className="text-xs font-medium text-[#006CE0] hover:underline whitespace-nowrap cursor-pointer"
              >
                Ask Follow-up in Copilot
              </button>
              <button
                type="button"
                onClick={() => setAiBrief(null)}
                className="p-1 text-[#5A6B7C] hover:text-[#152232] cursor-pointer"
                aria-label="Close AI Executive Brief"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <p className="text-xs text-[#2D3E50] leading-relaxed">{aiBrief.executiveSummary}</p>

          {aiBrief.highlights.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {aiBrief.highlights.map((h, i) => (
                <div key={i} className="border border-[#E2E7EE] bg-[#F8FAFC] rounded-md p-3">
                  <div
                    className={`text-xs font-semibold ${
                      h.tone === 'critical'
                        ? 'text-[#C81E1E]'
                        : h.tone === 'warning'
                        ? 'text-[#C26A00]'
                        : h.tone === 'positive'
                        ? 'text-[#107E3E]'
                        : 'text-[#006CE0]'
                    }`}
                  >
                    {h.title}
                  </div>
                  <p className="text-[11px] text-[#5A6B7C] mt-1 leading-relaxed">{h.detail}</p>
                </div>
              ))}
            </div>
          )}

          {aiBrief.actionItems.length > 0 && (
            <div className="pt-3 border-t border-[#EDF1F5]">
              <div className="text-[11px] font-semibold text-[#5A6B7C] mb-1.5">
                Priority Controller Action Plan
              </div>
              <ul className="text-xs text-[#152232] space-y-1 list-disc pl-4">
                {aiBrief.actionItems.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Subledger, GST & Budget KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setActiveSection('accounts-payable')}
          className="text-left bg-white border border-[#D9DDE3] hover:border-[#0064D9]/50 rounded-lg px-5 py-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#556B82]">Accounts Payable (FBL1N)</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#556B82]" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#1D2D3E] mt-1.5">
            {formatINR(metrics.apOutstanding)}
          </div>
          <div className="text-xs text-[#556B82] mt-1">
            {db.vendorInvoices.length} vendor invoices ·{' '}
            <span className={metrics.apOverdueCount > 0 ? 'text-[#BB0000] font-medium' : ''}>
              {metrics.apOverdueCount} overdue
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('accounts-receivable')}
          className="text-left bg-white border border-[#D9DDE3] hover:border-[#0064D9]/50 rounded-lg px-5 py-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#556B82]">Accounts Receivable (FBL5N)</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#556B82]" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#1D2D3E] mt-1.5">
            {formatINR(metrics.arOutstanding)}
          </div>
          <div className="text-xs text-[#556B82] mt-1">
            {db.customerInvoices.length} customer invoices ·{' '}
            <span className={metrics.arOverdueCount > 0 ? 'text-[#BB0000] font-medium' : ''}>
              {metrics.arOverdueCount} overdue
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('gst-compliance')}
          className="text-left bg-white border border-[#D9DDE3] hover:border-[#0064D9]/50 rounded-lg px-5 py-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#556B82]">Net GST Payable (J1IG)</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#556B82]" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#1D2D3E] mt-1.5">
            {formatINR(metrics.gstSummary.netGlPayable)}
          </div>
          <div className="text-xs text-[#556B82] mt-1">
            Output {formatINRCompact(metrics.gstSummary.glOutputGstBalance)} · ITC{' '}
            {formatINRCompact(metrics.gstSummary.glInputItcBalance)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('cost-centres')}
          className="text-left bg-white border border-[#D9DDE3] hover:border-[#0064D9]/50 rounded-lg px-5 py-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#556B82]">Cost Centre Spend (KSB1)</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#556B82]" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#1D2D3E] mt-1.5">
            {metrics.costCentres.totals.utilizationPct.toFixed(1)}%
          </div>
          <div className="text-xs text-[#556B82] mt-1">
            {formatINRCompact(metrics.costCentres.totals.actualExpenses)} of{' '}
            {formatINRCompact(metrics.costCentres.totals.budget)} budget
          </div>
        </button>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Monthly Revenue vs Expense Chart */}
        <div className="bg-white border border-[#D9DDE3] rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                Monthly Revenue vs Expenditure
              </h2>
              <p className="text-xs text-[#556B82]">
                Accrual-basis ledger activity across {db.settings.fiscalYear} (INR)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('financial-reports')}
              className="text-xs font-medium text-[#0064D9] hover:underline whitespace-nowrap cursor-pointer"
            >
              Open P&amp;L Report
            </button>
          </div>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={metrics.monthlyTrend} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAECEF" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#556B82' }} axisLine={{ stroke: '#D9DDE3' }} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#556B82' }}
                  tickFormatter={(v) => formatINRCompact(Number(v))}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                />
                <Tooltip
                  formatter={(value: unknown) => formatINR(Number(value ?? 0))}
                  contentStyle={{
                    borderRadius: '6px',
                    border: '1px solid #D9DDE3',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="revenue" name="Revenue" fill="#0064D9" radius={[3, 3, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#94A3B8" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Cost Centre Budget vs Actual Chart */}
        <div className="bg-white border border-[#D9DDE3] rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                Department Cost Centre Budget vs Actual
              </h2>
              <p className="text-xs text-[#556B82]">
                Direct GL expense allocations by department (INR)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('cost-centres')}
              className="text-xs font-medium text-[#0064D9] hover:underline whitespace-nowrap cursor-pointer"
            >
              Manage Cost Centres
            </button>
          </div>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={costCentreChartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAECEF" vertical={false} />
                <XAxis dataKey="department" tick={{ fontSize: 11, fill: '#556B82' }} axisLine={{ stroke: '#D9DDE3' }} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#556B82' }}
                  tickFormatter={(v) => formatINRCompact(Number(v))}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                />
                <Tooltip
                  formatter={(value: unknown) => formatINR(Number(value ?? 0))}
                  contentStyle={{
                    borderRadius: '6px',
                    border: '1px solid #D9DDE3',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Budget" fill="#CBD5E1" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Actual" fill="#0064D9" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Split: Management Decision Support & Recent Ledger Postings */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Automated Management Observations */}
        <div className="xl:col-span-2 bg-white border border-[#D9DDE3] rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                Management Decision Support
              </h2>
              <p className="text-xs text-[#556B82]">
                Automated observations calculated from live ledger records
              </p>
            </div>
            <BarChart3 className="w-4 h-4 text-[#556B82]" />
          </div>

          <div className="divide-y divide-[#EAECEF]">
            {metrics.observations.slice(0, 5).map((obs) => {
              const Icon =
                obs.severity === 'critical' || obs.severity === 'warning'
                  ? AlertTriangle
                  : obs.severity === 'positive'
                  ? CheckCircle2
                  : Info;
              const iconColor =
                obs.severity === 'critical'
                  ? 'text-[#BB0000]'
                  : obs.severity === 'warning'
                  ? 'text-[#B45309]'
                  : obs.severity === 'positive'
                  ? 'text-[#107E3E]'
                  : 'text-[#0064D9]';

              return (
                <div key={obs.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                  <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1D2D3E]">{obs.title}</span>
                      <span className={`text-xs font-mono tabular-nums font-medium shrink-0 ${iconColor}`}>
                        {obs.metric}
                      </span>
                    </div>
                    <p className="text-xs text-[#556B82] mt-1 leading-relaxed">{obs.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Recent General Ledger Documents */}
        <div className="xl:col-span-3 bg-white border border-[#D9DDE3] rounded-lg p-5 overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                Recent General Ledger Postings
              </h2>
              <p className="text-xs text-[#556B82]">
                Unified accounting documents across GL, AP, AR, and Cost Centres
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('general-ledger')}
              className="text-xs font-medium text-[#0064D9] hover:underline flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>View General Ledger</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                  <th className="py-2 pr-3">Document #</th>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Description</th>
                  <th className="py-2 px-3 text-right">Amount (INR)</th>
                  <th className="py-2 pl-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECEF] text-xs">
                {metrics.recentEntries.map((je) => (
                  <tr key={je.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-2.5 pr-3 font-mono font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDocumentViewer(je.documentNumber)}
                        className="text-[#0064D9] hover:underline cursor-pointer"
                        title="Display Document (SAP FB03)"
                      >
                        {je.documentNumber}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#556B82] whitespace-nowrap">
                      {formatDateIN(je.postingDate)}
                    </td>
                    <td className="py-2.5 px-3 text-[#354A5F] whitespace-nowrap">
                      {je.transactionType}
                    </td>
                    <td className="py-2.5 px-3 text-[#1D2D3E] max-w-[240px] truncate">
                      {je.description}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-[#1D2D3E] whitespace-nowrap">
                      {formatINR(je.totalDebit)}
                    </td>
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                      <StatusText status={je.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
