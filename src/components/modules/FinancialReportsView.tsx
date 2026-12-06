import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import { downloadCSV, formatDateIN, formatINR, getTodayISO } from '../../utils/format';
import { buildFinancialReportPrintJob } from '../../utils/printEngine';
import {
  computeAPAgeing,
  computeARAgeing,
  computeBalanceSheet,
  computeCostCentreReport,
  computeManagementObservations,
  computeProfitAndLoss,
  computeTrialBalance,
} from '../../utils/reportsEngine';
import { AiInsightPanel } from '../ui/AiAssistWidgets';
import type { ModuleAnalysisData } from '../ui/AiAssistWidgets';
import { ErrorBanner, PageHeaderBand, StatusText, UnderlineTabs } from '../ui/FioriPrimitives';

type ReportTab =
  | 'trial-balance'
  | 'profit-loss'
  | 'balance-sheet'
  | 'ap-ageing'
  | 'ar-ageing'
  | 'cost-centres';
type PnlPreset = 'fy' | 'q1' | 'q2' | 'q3' | 'q4' | 'month-nov' | 'custom';

export function FinancialReportsView() {
  const { db, openPrintPreview, notify } = useFico();
  const [reportTab, setReportTab] = useState<ReportTab>('trial-balance');
  const [aiBriefLoading, setAiBriefLoading] = useState(false);
  const [aiBriefError, setAiBriefError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<ModuleAnalysisData | null>(null);
  const [aiAnalysisTab, setAiAnalysisTab] = useState<string>('');

  // Trial Balance filters
  const [tbFromDate, setTbFromDate] = useState('2026-04-01');
  const [tbToDate, setTbToDate] = useState('2027-03-31');
  const [tbSearch, setTbSearch] = useState('');
  const [tbTypeFilter, setTbTypeFilter] = useState('All');

  // P&L Period filters
  const [pnlPreset, setPnlPreset] = useState<PnlPreset>('fy');
  const [pnlFrom, setPnlFrom] = useState('2026-04-01');
  const [pnlTo, setPnlTo] = useState('2027-03-31');

  // Ageing as-of date
  const [asOfDate, setAsOfDate] = useState(getTodayISO());

  const handlePnlPreset = (preset: PnlPreset) => {
    setPnlPreset(preset);
    switch (preset) {
      case 'fy':
        setPnlFrom('2026-04-01');
        setPnlTo('2027-03-31');
        break;
      case 'q1':
        setPnlFrom('2026-04-01');
        setPnlTo('2026-06-30');
        break;
      case 'q2':
        setPnlFrom('2026-07-01');
        setPnlTo('2026-09-30');
        break;
      case 'q3':
        setPnlFrom('2026-10-01');
        setPnlTo('2026-12-31');
        break;
      case 'q4':
        setPnlFrom('2027-01-01');
        setPnlTo('2027-03-31');
        break;
      case 'month-nov':
        setPnlFrom('2026-11-01');
        setPnlTo('2026-11-30');
        break;
      default:
        break;
    }
  };

  const trialBalance = useMemo(
    () => (db ? computeTrialBalance(db, tbFromDate, tbToDate) : null),
    [db, tbFromDate, tbToDate]
  );

  const filteredTbRows = useMemo(() => {
    if (!trialBalance) return [];
    const q = tbSearch.trim().toLowerCase();
    return trialBalance.rows.filter((r) => {
      if (tbTypeFilter !== 'All' && r.accountType !== tbTypeFilter) return false;
      if (q && !r.accountCode.toLowerCase().includes(q) && !r.accountName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [trialBalance, tbSearch, tbTypeFilter]);

  const pnl = useMemo(() => (db ? computeProfitAndLoss(db, pnlFrom, pnlTo) : null), [db, pnlFrom, pnlTo]);
  const balanceSheet = useMemo(() => (db ? computeBalanceSheet(db, asOfDate) : null), [db, asOfDate]);
  const apAgeing = useMemo(() => (db ? computeAPAgeing(db, asOfDate) : null), [db, asOfDate]);
  const arAgeing = useMemo(() => (db ? computeARAgeing(db, asOfDate) : null), [db, asOfDate]);
  const ccReport = useMemo(() => (db ? computeCostCentreReport(db) : null), [db]);
  const observations = useMemo(
    () => (db ? computeManagementObservations(db, asOfDate) : []),
    [db, asOfDate]
  );

  if (!db || !trialBalance || !pnl || !balanceSheet || !apAgeing || !arAgeing || !ccReport) return null;

  const handlePrint = () => {
    const job = buildFinancialReportPrintJob(db, reportTab, {
      tbFromDate,
      tbToDate,
      pnlFrom,
      pnlTo,
      asOfDate,
    });
    openPrintPreview(job);
  };

  const handleGenerateAiCommentary = async () => {
    const tabLabels: Record<ReportTab, string> = {
      'trial-balance': 'Trial Balance (F.08)',
      'profit-loss': 'Profit & Loss Statement',
      'balance-sheet': 'Balance Sheet (F.01)',
      'ap-ageing': 'Accounts Payable Ageing',
      'ar-ageing': 'Accounts Receivable Ageing',
      'cost-centres': 'Cost Centre Budget vs Actual',
    };
    setAiBriefError(null);
    setAiBriefLoading(true);
    try {
      const res = await ficoApi.analyzeAiModule(reportTab);
      setAiAnalysis(res.analysis);
      setAiAnalysisTab(tabLabels[reportTab]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI report commentary.';
      setAiBriefError(msg);
      notify('error', 'AI Report Analysis Unavailable', msg);
    } finally {
      setAiBriefLoading(false);
    }
  };

  const handleExportCurrentReport = () => {
    if (reportTab === 'trial-balance') {
      downloadCSV(
        `orane_trial_balance_${tbFromDate}_to_${tbToDate}.csv`,
        ['Account Code', 'Account Name', 'Type', 'Opening Debit', 'Opening Credit', 'Period Debit', 'Period Credit', 'Closing Debit', 'Closing Credit'],
        [
          ...filteredTbRows.map((r) => [
            r.accountCode,
            r.accountName,
            r.accountType,
            r.openingDebit.toFixed(2),
            r.openingCredit.toFixed(2),
            r.periodDebit.toFixed(2),
            r.periodCredit.toFixed(2),
            r.closingDebit.toFixed(2),
            r.closingCredit.toFixed(2),
          ]),
          [
            'TOTAL',
            'Grand Totals (All Accounts)',
            '',
            trialBalance.totals.openingDebit.toFixed(2),
            trialBalance.totals.openingCredit.toFixed(2),
            trialBalance.totals.periodDebit.toFixed(2),
            trialBalance.totals.periodCredit.toFixed(2),
            trialBalance.totals.closingDebit.toFixed(2),
            trialBalance.totals.closingCredit.toFixed(2),
          ],
        ]
      );
    } else if (reportTab === 'profit-loss') {
      const rows: (string | number)[][] = [
        ['REVENUE', '', ''],
        ...pnl.revenueLines.map((l) => [l.accountCode, l.accountName, l.amount.toFixed(2)]),
        ['', 'Total Revenue', pnl.totalRevenue.toFixed(2)],
        ['COST OF SERVICES', '', ''],
        ...pnl.cogsLines.map((l) => [l.accountCode, l.accountName, l.amount.toFixed(2)]),
        ['', 'Total Cost of Services', pnl.totalCogs.toFixed(2)],
        ['', `Gross Profit (${pnl.grossMarginPct.toFixed(1)}%)`, pnl.grossProfit.toFixed(2)],
        ['OPERATING EXPENSES', '', ''],
        ...pnl.operatingExpenseLines.map((l) => [l.accountCode, l.accountName, l.amount.toFixed(2)]),
        ['', 'Total Operating Expenses', pnl.totalOperatingExpenses.toFixed(2)],
        ['', `Operating Profit (${pnl.operatingMarginPct.toFixed(1)}%)`, pnl.operatingProfit.toFixed(2)],
        ['OTHER INCOME', '', ''],
        ...pnl.otherIncomeLines.map((l) => [l.accountCode, l.accountName, l.amount.toFixed(2)]),
        ['OTHER EXPENSES', '', ''],
        ...pnl.otherExpenseLines.map((l) => [l.accountCode, l.accountName, l.amount.toFixed(2)]),
        ['', `Net Profit Before Tax (${pnl.netProfitMarginPct.toFixed(1)}%)`, pnl.netProfitBeforeTax.toFixed(2)],
      ];
      downloadCSV(`orane_profit_and_loss_${pnlFrom}_to_${pnlTo}.csv`, ['Account Code', 'Line Item', 'Amount (INR)'], rows);
    } else if (reportTab === 'balance-sheet') {
      const rows: (string | number)[][] = [
        ['ASSETS', '', '', ''],
        ...balanceSheet.assets.map((a) => [a.code, a.name, a.subType, a.amount.toFixed(2)]),
        ['', 'Total Assets', '', balanceSheet.totalAssets.toFixed(2)],
        ['LIABILITIES', '', '', ''],
        ...balanceSheet.liabilities.map((l) => [l.code, l.name, l.subType, l.amount.toFixed(2)]),
        ['', 'Total Liabilities', '', balanceSheet.totalLiabilities.toFixed(2)],
        ['EQUITY & RESERVES', '', '', ''],
        ...balanceSheet.equity.map((e) => [e.code, e.name, e.subType, e.amount.toFixed(2)]),
        ['', 'Current Period Net Profit / (Loss)', 'Earnings', balanceSheet.currentEarnings.toFixed(2)],
        ['', 'Total Equity', '', balanceSheet.totalEquity.toFixed(2)],
        ['', 'Total Liabilities & Equity', '', balanceSheet.totalLiabilitiesAndEquity.toFixed(2)],
      ];
      downloadCSV(
        `orane_balance_sheet_${asOfDate}.csv`,
        ['GL Code', 'Account / Line Item', 'Category', 'Amount (INR)'],
        rows
      );
    } else if (reportTab === 'ap-ageing') {
      downloadCSV(
        `orane_ap_ageing_${asOfDate}.csv`,
        ['Vendor ID', 'Vendor Name', '0-30 Days', '31-60 Days', '61-90 Days', 'Above 90 Days', 'Total Outstanding', 'Overdue Amount'],
        apAgeing.rows.map((r) => [
          r.entityId,
          r.entityName,
          r.bucket0to30.toFixed(2),
          r.bucket31to60.toFixed(2),
          r.bucket61to90.toFixed(2),
          r.bucketAbove90.toFixed(2),
          r.totalOutstanding.toFixed(2),
          r.overdueAmount.toFixed(2),
        ])
      );
    } else if (reportTab === 'ar-ageing') {
      downloadCSV(
        `orane_ar_ageing_${asOfDate}.csv`,
        ['Customer ID', 'Customer Name', '0-30 Days', '31-60 Days', '61-90 Days', 'Above 90 Days', 'Total Outstanding', 'Overdue Amount'],
        arAgeing.rows.map((r) => [
          r.entityId,
          r.entityName,
          r.bucket0to30.toFixed(2),
          r.bucket31to60.toFixed(2),
          r.bucket61to90.toFixed(2),
          r.bucketAbove90.toFixed(2),
          r.totalOutstanding.toFixed(2),
          r.overdueAmount.toFixed(2),
        ])
      );
    } else {
      downloadCSV(
        'orane_cost_centre_report.csv',
        ['Code', 'Department', 'Cost Centre', 'Budget (INR)', 'Actual Expenses (INR)', 'Remaining Budget (INR)', 'Variance (INR)', 'Utilization (%)'],
        ccReport.rows.map((r) => [
          r.code,
          r.department,
          r.name,
          r.budget.toFixed(2),
          r.actualExpenses.toFixed(2),
          r.remainingBudget.toFixed(2),
          r.variance.toFixed(2),
          r.utilizationPct.toFixed(1),
        ])
      );
    }
  };

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['F.08', 'F.01', 'S_ALR']}
        breadcrumb={`Financial Reporting & Analytics · Ledger 0L · CoCd ${db.settings.companyCode}`}
        title="Financial Statements & Controlling Reports"
        subtitle="Dynamic statutory and management reports computed in real time from posted General Ledger and subledger balances."
        actions={
          <div className="flex items-center gap-2 flex-wrap no-print">
            <button
              type="button"
              onClick={handleGenerateAiCommentary}
              disabled={aiBriefLoading}
              className="px-3.5 py-2 text-xs font-medium text-[#006CE0] bg-[#EBF4FF] border border-[#BBD9FB] hover:bg-[#DCEBFF] rounded-md flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              {aiBriefLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
              <span>{aiBriefLoading ? 'Analyzing...' : 'AI Commentary'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCurrentReport}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Statement</span>
            </button>
          </div>
        }
      />

      {aiBriefError && <ErrorBanner message={aiBriefError} />}

      {aiAnalysis && (
        <div className="no-print">
          <AiInsightPanel
            badgeLabel={`AI Report Analysis · ${aiAnalysisTab || 'Financial Statement'}`}
            analysis={aiAnalysis}
            onClose={() => setAiAnalysis(null)}
          />
        </div>
      )}

      {/* Report Selector Underline Tabs matching Screenshot 6 */}
      <UnderlineTabs<ReportTab>
        tabs={[
          { id: 'trial-balance', label: '1. Trial Balance' },
          { id: 'profit-loss', label: '2. Profit & Loss Statement' },
          { id: 'balance-sheet', label: '3. Balance Sheet' },
          { id: 'ap-ageing', label: '4. AP Ageing' },
          { id: 'ar-ageing', label: '5. AR Ageing' },
          { id: 'cost-centres', label: '6. Cost Centre Budget vs Actual' },
        ]}
        activeTab={reportTab}
        onChange={setReportTab}
      />

      {/* REPORT 1: TRIAL BALANCE */}
      {reportTab === 'trial-balance' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#556B82] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={tbSearch}
                  onChange={(e) => setTbSearch(e.target.value)}
                  placeholder="Filter account code or name..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-[#D9DDE3] rounded-md w-56"
                />
              </div>
              <select
                value={tbTypeFilter}
                onChange={(e) => setTbTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                <option value="All">All Account Types</option>
                <option value="Asset">Assets</option>
                <option value="Liability">Liabilities</option>
                <option value="Equity">Equity</option>
                <option value="Revenue">Revenue</option>
                <option value="Expense">Expenses</option>
              </select>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[#556B82]">Period:</span>
              <input
                type="date"
                value={tbFromDate}
                onChange={(e) => setTbFromDate(e.target.value)}
                className="px-2 py-1.5 text-xs border border-[#D9DDE3] rounded-md"
              />
              <span className="text-[#556B82]">to</span>
              <input
                type="date"
                value={tbToDate}
                onChange={(e) => setTbToDate(e.target.value)}
                className="px-2 py-1.5 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EAECEF] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#1D2D3E]">
                  Trial Balance — {db.settings.companyName}
                </h2>
                <p className="text-xs text-[#556B82]">
                  Period: {formatDateIN(tbFromDate)} to {formatDateIN(tbToDate)} · Currency: Indian
                  Rupees (INR)
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#556B82]">Verification:</span>
                <StatusText status={trialBalance.isBalanced ? 'Balanced' : 'Imbalanced'} />
                <span className="font-mono text-[#556B82]">
                  (Diff: {formatINR(Math.abs(trialBalance.difference))})
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Account Name</th>
                    <th className="py-3 px-3 text-right">Opening Dr</th>
                    <th className="py-3 px-3 text-right">Opening Cr</th>
                    <th className="py-3 px-3 text-right">Period Dr</th>
                    <th className="py-3 px-3 text-right">Period Cr</th>
                    <th className="py-3 px-3 text-right">Closing Dr</th>
                    <th className="py-3 px-4 text-right">Closing Cr</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF] text-xs">
                  {filteredTbRows.map((row) => (
                    <tr key={row.accountCode} className="hover:bg-[#F9FAFB]">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#1D2D3E]">
                        {row.accountCode}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="text-[#1D2D3E] font-medium">{row.accountName}</span>
                        <span className="ml-2 text-[11px] text-[#788FA5]">{row.accountType}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#556B82]">
                        {row.openingDebit > 0 ? formatINR(row.openingDebit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#556B82]">
                        {row.openingCredit > 0 ? formatINR(row.openingCredit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {row.periodDebit > 0 ? formatINR(row.periodDebit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {row.periodCredit > 0 ? formatINR(row.periodCredit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-[#1D2D3E]">
                        {row.closingDebit > 0 ? formatINR(row.closingDebit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[#1D2D3E]">
                        {row.closingCredit > 0 ? formatINR(row.closingCredit) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#FAFBFD] border-t-2 border-[#D9DDE3] text-xs font-semibold text-[#1D2D3E]">
                    <td colSpan={2} className="py-3 px-4">
                      Grand Totals (Full Ledger)
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(trialBalance.totals.openingDebit)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(trialBalance.totals.openingCredit)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(trialBalance.totals.periodDebit)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(trialBalance.totals.periodCredit)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0064D9]">
                      {formatINR(trialBalance.totals.closingDebit)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0064D9]">
                      {formatINR(trialBalance.totals.closingCredit)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* REPORT 2: PROFIT AND LOSS STATEMENT */}
      {reportTab === 'profit-loss' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  ['fy', 'FY 2026-27'],
                  ['q1', 'Q1 (Apr–Jun)'],
                  ['q2', 'Q2 (Jul–Sep)'],
                  ['q3', 'Q3 (Oct–Dec)'],
                  ['q4', 'Q4 (Jan–Mar)'],
                  ['month-nov', 'Nov 2026'],
                  ['custom', 'Custom Range'],
                ] as [PnlPreset, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handlePnlPreset(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    pnlPreset === key
                      ? 'bg-[#EBF5FF] border-[#0064D9] text-[#0064D9]'
                      : 'bg-white border-[#D9DDE3] text-[#556B82] hover:text-[#1D2D3E]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                value={pnlFrom}
                onChange={(e) => {
                  setPnlPreset('custom');
                  setPnlFrom(e.target.value);
                }}
                className="px-2 py-1.5 border border-[#D9DDE3] rounded-md"
              />
              <span className="text-[#556B82]">to</span>
              <input
                type="date"
                value={pnlTo}
                onChange={(e) => {
                  setPnlPreset('custom');
                  setPnlTo(e.target.value);
                }}
                className="px-2 py-1.5 border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#EAECEF]">
              <h2 className="text-base font-semibold text-[#1D2D3E]">
                Statement of Profit and Loss — {db.settings.companyName}
              </h2>
              <p className="text-xs text-[#556B82]">
                For the period {formatDateIN(pnlFrom)} to {formatDateIN(pnlTo)} · Accrual Basis ·
                INR (₹)
              </p>
            </div>

            <div className="p-6">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-2 pr-4">GL Code</th>
                    <th className="py-2 px-4">Particulars</th>
                    <th className="py-2 pl-4 text-right">Amount (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F5]">
                  {/* Revenue */}
                  <tr className="bg-[#FAFBFD]">
                    <td colSpan={3} className="py-2.5 px-2 font-semibold text-[#1D2D3E]">
                      Operating Revenue
                    </td>
                  </tr>
                  {pnl.revenueLines.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-2.5 px-4 text-[#788FA5]">
                        No operating revenue recorded in selected period.
                      </td>
                    </tr>
                  ) : (
                    pnl.revenueLines.map((l) => (
                      <tr key={l.accountCode}>
                        <td className="py-2 pr-4 font-mono text-[#556B82]">{l.accountCode}</td>
                        <td className="py-2 px-4 text-[#1D2D3E]">{l.accountName}</td>
                        <td className="py-2 pl-4 text-right font-mono tabular-nums">
                          {formatINR(l.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="font-semibold border-t border-[#D9DDE3]">
                    <td colSpan={2} className="py-2.5 px-2 text-[#1D2D3E]">
                      Total Operating Revenue
                    </td>
                    <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                      {formatINR(pnl.totalRevenue)}
                    </td>
                  </tr>

                  {/* Cost of Services */}
                  <tr className="bg-[#FAFBFD]">
                    <td colSpan={3} className="py-2.5 px-2 font-semibold text-[#1D2D3E]">
                      Less: Cost of Services / Direct Delivery Costs
                    </td>
                  </tr>
                  {pnl.cogsLines.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-2.5 px-4 text-[#788FA5]">
                        No direct costs recorded in selected period.
                      </td>
                    </tr>
                  ) : (
                    pnl.cogsLines.map((l) => (
                      <tr key={l.accountCode}>
                        <td className="py-2 pr-4 font-mono text-[#556B82]">{l.accountCode}</td>
                        <td className="py-2 px-4 text-[#1D2D3E]">{l.accountName}</td>
                        <td className="py-2 pl-4 text-right font-mono tabular-nums">
                          {formatINR(l.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="font-semibold bg-[#F5F9FF] border-y border-[#D9DDE3]">
                    <td colSpan={2} className="py-3 px-2 text-[#1D2D3E]">
                      Gross Profit{' '}
                      <span className="font-normal text-[#556B82] ml-2">
                        (Gross Margin: {pnl.grossMarginPct.toFixed(1)}%)
                      </span>
                    </td>
                    <td className="py-3 pl-4 text-right font-mono tabular-nums text-[#0064D9]">
                      {formatINR(pnl.grossProfit)}
                    </td>
                  </tr>

                  {/* Operating Expenses */}
                  <tr className="bg-[#FAFBFD]">
                    <td colSpan={3} className="py-2.5 px-2 font-semibold text-[#1D2D3E]">
                      Less: Operating Expenses
                    </td>
                  </tr>
                  {pnl.operatingExpenseLines.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-2.5 px-4 text-[#788FA5]">
                        No operating expenses recorded in selected period.
                      </td>
                    </tr>
                  ) : (
                    pnl.operatingExpenseLines.map((l) => (
                      <tr key={l.accountCode}>
                        <td className="py-2 pr-4 font-mono text-[#556B82]">{l.accountCode}</td>
                        <td className="py-2 px-4 text-[#1D2D3E]">{l.accountName}</td>
                        <td className="py-2 pl-4 text-right font-mono tabular-nums">
                          {formatINR(l.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="font-semibold border-t border-[#D9DDE3]">
                    <td colSpan={2} className="py-2.5 px-2 text-[#1D2D3E]">
                      Total Operating Expenses
                    </td>
                    <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                      {formatINR(pnl.totalOperatingExpenses)}
                    </td>
                  </tr>

                  {/* Operating Profit */}
                  <tr className="font-semibold bg-[#F5F9FF] border-y border-[#D9DDE3]">
                    <td colSpan={2} className="py-3 px-2 text-[#1D2D3E]">
                      Operating Profit (EBIT){' '}
                      <span className="font-normal text-[#556B82] ml-2">
                        (Operating Margin: {pnl.operatingMarginPct.toFixed(1)}%)
                      </span>
                    </td>
                    <td className="py-3 pl-4 text-right font-mono tabular-nums">
                      {formatINR(pnl.operatingProfit)}
                    </td>
                  </tr>

                  {/* Other Income & Other Expenses */}
                  <tr className="bg-[#FAFBFD]">
                    <td colSpan={3} className="py-2.5 px-2 font-semibold text-[#1D2D3E]">
                      Other Income &amp; Finance Costs
                    </td>
                  </tr>
                  {pnl.otherIncomeLines.map((l) => (
                    <tr key={l.accountCode}>
                      <td className="py-2 pr-4 font-mono text-[#556B82]">{l.accountCode}</td>
                      <td className="py-2 px-4 text-[#107E3E]">Add: {l.accountName}</td>
                      <td className="py-2 pl-4 text-right font-mono tabular-nums text-[#107E3E]">
                        +{formatINR(l.amount)}
                      </td>
                    </tr>
                  ))}
                  {pnl.otherExpenseLines.map((l) => (
                    <tr key={l.accountCode}>
                      <td className="py-2 pr-4 font-mono text-[#556B82]">{l.accountCode}</td>
                      <td className="py-2 px-4 text-[#BB0000]">Less: {l.accountName}</td>
                      <td className="py-2 pl-4 text-right font-mono tabular-nums text-[#BB0000]">
                        -{formatINR(l.amount)}
                      </td>
                    </tr>
                  ))}

                  {/* Net Profit Before Tax */}
                  <tr className="text-sm font-bold border-t-2 border-[#1D2D3E] bg-[#FAFBFD]">
                    <td colSpan={2} className="py-3.5 px-2 text-[#1D2D3E]">
                      Net Profit Before Tax{' '}
                      <span className="text-xs font-medium text-[#556B82] ml-2">
                        (Net Margin: {pnl.netProfitMarginPct.toFixed(1)}%)
                      </span>
                    </td>
                    <td
                      className={`py-3.5 pl-4 text-right font-mono tabular-nums ${
                        pnl.netProfitBeforeTax >= 0 ? 'text-[#107E3E]' : 'text-[#BB0000]'
                      }`}
                    >
                      {formatINR(pnl.netProfitBeforeTax)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* REPORT 3: BALANCE SHEET (SAP F.01) */}
      {reportTab === 'balance-sheet' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex items-center justify-between flex-wrap gap-3 no-print">
            <div className="text-xs text-[#556B82]">
              SAP F.01 Financial Statement Version — Dynamic Balance Sheet reconciling{' '}
              <span className="font-mono text-[#1D2D3E]">Assets = Liabilities + Equity</span> as of
              the selected reporting date.
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[#556B82]">As of Date:</span>
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                className="px-2.5 py-1.5 border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#EAECEF] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#1D2D3E]">
                  Balance Sheet (Statement of Financial Position) — {db.settings.companyName}
                </h2>
                <p className="text-xs text-[#556B82]">
                  As of {formatDateIN(asOfDate)} · Company Code {db.settings.companyCode} · Currency:
                  INR (₹)
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#556B82]">Equation Check:</span>
                <StatusText status={balanceSheet.isBalanced ? 'Balanced' : 'Imbalanced'} />
                <span className="font-mono text-[#556B82]">
                  (Diff: {formatINR(Math.abs(balanceSheet.difference))})
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#D9DDE3]">
              {/* ASSETS COLUMN */}
              <div className="p-6">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#1D2D3E] pb-2 border-b border-[#D9DDE3]">
                  Assets
                </h3>
                <table className="w-full text-left border-collapse text-xs mt-2">
                  <tbody className="divide-y divide-[#F1F3F5]">
                    {balanceSheet.assets.map((a) => (
                      <tr key={a.code} className="hover:bg-[#FAFBFD]">
                        <td className="py-2 pr-3 font-mono text-[#556B82] w-16">{a.code}</td>
                        <td className="py-2 px-2">
                          <div className="text-[#1D2D3E] font-medium">{a.name}</div>
                          <div className="text-[11px] text-[#788FA5]">{a.subType}</div>
                        </td>
                        <td className="py-2 pl-3 text-right font-mono tabular-nums font-medium text-[#1D2D3E] whitespace-nowrap">
                          {formatINR(a.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-[#1D2D3E] bg-[#FAFBFD] font-bold text-xs">
                      <td colSpan={2} className="py-3 px-2 text-[#1D2D3E]">
                        Total Assets
                      </td>
                      <td className="py-3 pl-3 text-right font-mono tabular-nums text-[#0064D9] whitespace-nowrap">
                        {formatINR(balanceSheet.totalAssets)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* LIABILITIES & EQUITY COLUMN */}
              <div className="p-6 flex flex-col justify-between">
                <div className="space-y-6">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1D2D3E] pb-2 border-b border-[#D9DDE3]">
                      Liabilities
                    </h3>
                    <table className="w-full text-left border-collapse text-xs mt-2">
                      <tbody className="divide-y divide-[#F1F3F5]">
                        {balanceSheet.liabilities.map((l) => (
                          <tr key={l.code} className="hover:bg-[#FAFBFD]">
                            <td className="py-2 pr-3 font-mono text-[#556B82] w-16">{l.code}</td>
                            <td className="py-2 px-2">
                              <div className="text-[#1D2D3E] font-medium">{l.name}</div>
                              <div className="text-[11px] text-[#788FA5]">{l.subType}</div>
                            </td>
                            <td className="py-2 pl-3 text-right font-mono tabular-nums font-medium text-[#1D2D3E] whitespace-nowrap">
                              {formatINR(l.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-[#D9DDE3] font-semibold">
                          <td colSpan={2} className="py-2.5 px-2 text-[#1D2D3E]">
                            Total Liabilities
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatINR(balanceSheet.totalLiabilities)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1D2D3E] pb-2 border-b border-[#D9DDE3]">
                      Shareholders&apos; Equity &amp; Retained Earnings
                    </h3>
                    <table className="w-full text-left border-collapse text-xs mt-2">
                      <tbody className="divide-y divide-[#F1F3F5]">
                        {balanceSheet.equity.map((eq) => (
                          <tr key={eq.code} className="hover:bg-[#FAFBFD]">
                            <td className="py-2 pr-3 font-mono text-[#556B82] w-16">{eq.code}</td>
                            <td className="py-2 px-2">
                              <div className="text-[#1D2D3E] font-medium">{eq.name}</div>
                              <div className="text-[11px] text-[#788FA5]">{eq.subType}</div>
                            </td>
                            <td className="py-2 pl-3 text-right font-mono tabular-nums font-medium text-[#1D2D3E] whitespace-nowrap">
                              {formatINR(eq.amount)}
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-[#F5F9FF]">
                          <td className="py-2 pr-3 font-mono text-[#0064D9] w-16">P&amp;L</td>
                          <td className="py-2 px-2">
                            <div className="text-[#1D2D3E] font-medium">
                              Current Period Net Profit / (Loss)
                            </div>
                            <div className="text-[11px] text-[#556B82]">
                              Undistributed earnings through {formatDateIN(asOfDate)}
                            </div>
                          </td>
                          <td
                            className={`py-2 pl-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              balanceSheet.currentEarnings >= 0 ? 'text-[#107E3E]' : 'text-[#BB0000]'
                            }`}
                          >
                            {formatINR(balanceSheet.currentEarnings)}
                          </td>
                        </tr>
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-[#D9DDE3] font-semibold">
                          <td colSpan={2} className="py-2.5 px-2 text-[#1D2D3E]">
                            Total Equity
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatINR(balanceSheet.totalEquity)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                <div className="mt-6 pt-3 border-t-2 border-[#1D2D3E] bg-[#FAFBFD] px-2 py-3 flex items-center justify-between text-xs font-bold">
                  <span className="text-[#1D2D3E]">Total Liabilities &amp; Equity</span>
                  <span className="font-mono tabular-nums text-[#0064D9]">
                    {formatINR(balanceSheet.totalLiabilitiesAndEquity)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REPORT 4 & 5: AP AGEING & AR AGEING */}
      {(reportTab === 'ap-ageing' || reportTab === 'ar-ageing') && (() => {
        const isAP = reportTab === 'ap-ageing';
        const data = isAP ? apAgeing : arAgeing;
        return (
          <div className="space-y-4">
            <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex items-center justify-between flex-wrap gap-3 no-print">
              <div className="text-xs text-[#556B82]">
                Ageing calculated from <strong>invoice due date</strong> (days past due) and open
                outstanding balances across Current / 0–30, 31–60, 61–90, and &gt;90 day brackets.
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#556B82]">As of Date:</span>
                <input
                  type="date"
                  value={asOfDate}
                  onChange={(e) => setAsOfDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-[#D9DDE3] rounded-md"
                />
              </div>
            </div>

            <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EAECEF]">
                <h2 className="text-base font-semibold text-[#1D2D3E]">
                  {isAP ? 'Accounts Payable Ageing Schedule' : 'Accounts Receivable Ageing Schedule'}{' '}
                  — {db.settings.companyName}
                </h2>
                <p className="text-xs text-[#556B82]">
                  As of {formatDateIN(asOfDate)} · Open {isAP ? 'Vendor' : 'Customer'} Invoices (Due
                  Date Basis) · INR (₹)
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                      <th className="py-3 px-4">{isAP ? 'Vendor' : 'Customer'}</th>
                      <th className="py-3 px-3 text-right">Current / 0–30d</th>
                      <th className="py-3 px-3 text-right">31–60d Overdue</th>
                      <th className="py-3 px-3 text-right">61–90d Overdue</th>
                      <th className="py-3 px-3 text-right">&gt;90d Overdue</th>
                      <th className="py-3 px-3 text-right">Total Outstanding</th>
                      <th className="py-3 px-4 text-right">Total Past Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAECEF] text-xs">
                    {data.rows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 px-4 text-center text-[#556B82]">
                          No open outstanding balances as of {formatDateIN(asOfDate)}.
                        </td>
                      </tr>
                    ) : (
                      data.rows.map((r) => (
                        <tr key={r.entityId} className="hover:bg-[#F9FAFB]">
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#1D2D3E]">{r.entityName}</div>
                            <div className="text-[11px] font-mono text-[#556B82]">
                              {r.entityId} · {r.invoiceCount} open invoice
                              {r.invoiceCount === 1 ? '' : 's'}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            {r.bucket0to30 > 0 ? formatINR(r.bucket0to30) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            {r.bucket31to60 > 0 ? formatINR(r.bucket31to60) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[#B45309]">
                            {r.bucket61to90 > 0 ? formatINR(r.bucket61to90) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[#BB0000] font-medium">
                            {r.bucketAbove90 > 0 ? formatINR(r.bucketAbove90) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1D2D3E]">
                            {formatINR(r.totalOutstanding)}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                              r.overdueAmount > 0 ? 'text-[#BB0000]' : 'text-[#556B82]'
                            }`}
                          >
                            {r.overdueAmount > 0 ? formatINR(r.overdueAmount) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#FAFBFD] border-t-2 border-[#D9DDE3] text-xs font-semibold text-[#1D2D3E]">
                      <td className="py-3 px-4">Total Outstanding ({data.totals.invoiceCount} open)</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatINR(data.totals.bucket0to30)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatINR(data.totals.bucket31to60)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#B45309]">
                        {formatINR(data.totals.bucket61to90)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#BB0000]">
                        {formatINR(data.totals.bucketAbove90)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0064D9]">
                        {formatINR(data.totals.totalOutstanding)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#BB0000]">
                        {formatINR(data.totals.overdueAmount)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* REPORT 5: COST CENTRE BUDGET VS ACTUAL */}
      {reportTab === 'cost-centres' && (
        <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EAECEF]">
            <h2 className="text-base font-semibold text-[#1D2D3E]">
              Cost Centre Budget vs Actual Report — {db.settings.companyName}
            </h2>
            <p className="text-xs text-[#556B82]">
              {db.settings.fiscalYear} · Actuals sourced directly from Posted General Ledger Expense
              Lines · INR (₹)
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Cost Centre</th>
                  <th className="py-3 px-4 text-right">Budget</th>
                  <th className="py-3 px-4 text-right">Actual Expenses</th>
                  <th className="py-3 px-4 text-right">Remaining Budget</th>
                  <th className="py-3 px-4 text-right">Variance</th>
                  <th className="py-3 px-4 text-right">Utilization %</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECEF] text-xs">
                {ccReport.rows.map((r) => (
                  <tr key={r.costCentreId} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4 font-semibold text-[#1D2D3E]">{r.department}</td>
                    <td className="py-3 px-4 text-[#556B82]">
                      <span className="font-mono text-[#1D2D3E] mr-1.5">{r.code}</span>
                      {r.name}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(r.budget)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(r.actualExpenses)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(r.remainingBudget)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        r.variance < 0 ? 'text-[#BB0000]' : 'text-[#107E3E]'
                      }`}
                    >
                      {r.variance >= 0 ? '+' : ''}
                      {formatINR(r.variance)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                      {r.utilizationPct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#FAFBFD] border-t-2 border-[#D9DDE3] text-xs font-semibold">
                  <td colSpan={2} className="py-3 px-4 text-[#1D2D3E]">
                    Total All Departments
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatINR(ccReport.totals.budget)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatINR(ccReport.totals.actualExpenses)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatINR(ccReport.totals.remainingBudget)}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono tabular-nums ${
                      ccReport.totals.variance < 0 ? 'text-[#BB0000]' : 'text-[#107E3E]'
                    }`}
                  >
                    {ccReport.totals.variance >= 0 ? '+' : ''}
                    {formatINR(ccReport.totals.variance)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0064D9]">
                    {ccReport.totals.utilizationPct.toFixed(1)}%
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* MANAGEMENT DECISION SUPPORT PANEL (Calculated from Live Underlying Data) */}
      <div className="bg-white border border-[#D9DDE3] rounded-lg p-5">
        <div className="pb-3 border-b border-[#EAECEF]">
          <h3 className="text-sm font-semibold text-[#1D2D3E]">
            Automated Management Decision Support Observations
          </h3>
          <p className="text-xs text-[#556B82]">
            Rule-based financial observations calculated dynamically from Orane Enterprises live
            General Ledger, AP/AR subledgers, and Cost Centre actuals
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
          {observations.map((obs) => {
            const Icon =
              obs.severity === 'critical' || obs.severity === 'warning'
                ? AlertTriangle
                : obs.severity === 'positive'
                ? CheckCircle2
                : Info;
            const tone =
              obs.severity === 'critical'
                ? 'text-[#BB0000]'
                : obs.severity === 'warning'
                ? 'text-[#B45309]'
                : obs.severity === 'positive'
                ? 'text-[#107E3E]'
                : 'text-[#0064D9]';

            return (
              <div
                key={obs.id}
                className="p-3.5 border border-[#EAECEF] rounded-md bg-[#FAFBFD] flex items-start gap-3"
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${tone}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1D2D3E]">{obs.title}</span>
                    <span className={`text-xs font-mono font-semibold shrink-0 ${tone}`}>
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
    </div>
  );
}
