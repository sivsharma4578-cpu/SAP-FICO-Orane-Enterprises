import React, { useMemo, useState } from 'react';
import { Bot, Download, Edit3, Loader2, Plus, Receipt, Search } from 'lucide-react';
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
import type { CostCentre } from '../../types/fico';
import { downloadCSV, formatDateIN, formatINR, formatINRCompact, getTodayISO } from '../../utils/format';
import { computeCostCentreReport } from '../../utils/reportsEngine';
import { AiInsightPanel, AiSmartFillBar } from '../ui/AiAssistWidgets';
import type { ModuleAnalysisData } from '../ui/AiAssistWidgets';
import {
  ErrorBanner,
  Modal,
  PageHeaderBand,
  StatusText,
  UnderlineTabs,
} from '../ui/FioriPrimitives';

export function CostCentresView() {
  const { db, activeRole, applyServerData, notify, openDocumentViewer } = useFico();
  const [tab, setTab] = useState<'overview' | 'expenses'>('overview');
  const [deptFilter, setDeptFilter] = useState('All');
  const [search, setSearch] = useState('');

  // Add Cost Centre Modal
  const [ccModalOpen, setCcModalOpen] = useState(false);
  const [ccCode, setCcCode] = useState('');
  const [ccName, setCcName] = useState('');
  const [ccDept, setCcDept] = useState('Operations');
  const [ccManager, setCcManager] = useState('');
  const [ccBudget, setCcBudget] = useState('');
  const [ccDesc, setCcDesc] = useState('');
  const [ccError, setCcError] = useState<string | null>(null);
  const [ccSubmitting, setCcSubmitting] = useState(false);

  // Edit Budget Modal
  const [editingCC, setEditingCC] = useState<CostCentre | null>(null);
  const [editBudgetVal, setEditBudgetVal] = useState('');
  const [editManagerVal, setEditManagerVal] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Record Cost Centre Expense Modal
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expDate, setExpDate] = useState(getTodayISO());
  const [expCostCentreId, setExpCostCentreId] = useState('');
  const [expCategory, setExpCategory] = useState('');
  const [expAccountCode, setExpAccountCode] = useState('6007');
  const [expCreditAccount, setExpCreditAccount] = useState('1001');
  const [expAmount, setExpAmount] = useState('');
  const [expRef, setExpRef] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expError, setExpError] = useState<string | null>(null);
  const [expSubmitting, setExpSubmitting] = useState(false);

  // AI Variance Analysis
  const [aiAnalysisLoading, setAiAnalysisLoading] = useState(false);
  const [aiAnalysisError, setAiAnalysisError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<ModuleAnalysisData | null>(null);

  const handleAnalyzeCostCentres = async () => {
    setAiAnalysisError(null);
    setAiAnalysisLoading(true);
    try {
      const res = await ficoApi.analyzeAiModule('cost-centres');
      setAiAnalysis(res.analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze Cost Centre variances.';
      setAiAnalysisError(msg);
      notify('error', 'AI Variance Analysis Unavailable', msg);
    } finally {
      setAiAnalysisLoading(false);
    }
  };

  const report = useMemo(() => (db ? computeCostCentreReport(db) : null), [db]);

  const allTaggedExpenses = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    const list: {
      id: string;
      date: string;
      department: string;
      costCentreCode: string;
      costCentreName: string;
      category: string;
      description: string;
      amount: number;
      referenceNumber: string;
      documentNumber: string;
      source: string;
    }[] = [];

    for (const e of db.costCentreExpenses) {
      list.push({
        id: e.id,
        date: e.date,
        department: e.department,
        costCentreCode: e.costCentreCode,
        costCentreName: e.costCentreName,
        category: e.expenseCategory,
        description: e.description,
        amount: e.amount,
        referenceNumber: e.referenceNumber,
        documentNumber: e.documentNumber,
        source: 'Cost Centre Direct',
      });
    }

    for (const inv of db.vendorInvoices) {
      if (!inv.costCentreId) continue;
      const cc = db.costCentres.find((c) => c.id === inv.costCentreId);
      if (!cc) continue;
      list.push({
        id: inv.id,
        date: inv.invoiceDate,
        department: cc.department,
        costCentreCode: cc.code,
        costCentreName: cc.name,
        category: inv.expenseAccountName,
        description: `${inv.vendorName} — ${inv.description}`,
        amount: inv.invoiceAmount,
        referenceNumber: inv.invoiceNumber,
        documentNumber: inv.documentNumber,
        source: 'AP Vendor Invoice',
      });
    }

    return list
      .filter((item) => {
        if (deptFilter !== 'All' && item.department !== deptFilter) return false;
        if (
          q &&
          !item.id.toLowerCase().includes(q) &&
          !item.description.toLowerCase().includes(q) &&
          !item.costCentreCode.toLowerCase().includes(q) &&
          !item.referenceNumber.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [db, deptFilter, search]);

  if (!db || !report) return null;

  const expenseAccounts = db.accounts.filter((a) => a.status === 'Active' && a.type === 'Expense');
  const fundingAccounts = db.accounts.filter(
    (a) =>
      a.status === 'Active' &&
      (a.subType === 'Bank' || a.subType === 'Cash' || a.code === '2200')
  );
  const departments = Array.from(new Set(db.costCentres.map((c) => c.department)));

  const handleCreateCostCentre = async (e: React.FormEvent) => {
    e.preventDefault();
    setCcError(null);
    setCcSubmitting(true);
    try {
      const res = await ficoApi.createCostCentre({
        code: ccCode,
        name: ccName,
        department: ccDept,
        manager: ccManager,
        annualBudget: Number(ccBudget),
        description: ccDesc,
      });
      applyServerData(res.data);
      notify('success', 'Cost Centre Created', `${ccCode.toUpperCase()} – ${ccName} added.`);
      setCcModalOpen(false);
      setCcCode('');
      setCcName('');
      setCcManager('');
      setCcBudget('');
      setCcDesc('');
    } catch (err) {
      setCcError(err instanceof Error ? err.message : 'Unable to create cost centre.');
    } finally {
      setCcSubmitting(false);
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCC) return;
    setEditError(null);
    setEditSubmitting(true);
    try {
      const res = await ficoApi.updateCostCentre(editingCC.id, {
        annualBudget: Number(editBudgetVal),
        manager: editManagerVal,
      });
      applyServerData(res.data);
      notify('success', 'Budget Updated', `${editingCC.code} budget updated to ${formatINR(Number(editBudgetVal))}.`);
      setEditingCC(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update budget.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const openExpenseModal = () => {
    setExpDate(getTodayISO());
    setExpCostCentreId(db.costCentres[0]?.id ?? '');
    setExpCategory('');
    setExpAccountCode('6007');
    setExpCreditAccount('1001');
    setExpAmount('');
    setExpRef('');
    setExpDesc('');
    setExpError(null);
    setExpModalOpen(true);
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError(null);
    setExpSubmitting(true);
    try {
      const res = await ficoApi.recordCostCentreExpense({
        date: expDate,
        costCentreId: expCostCentreId,
        expenseCategory: expCategory,
        expenseAccountCode: expAccountCode,
        creditAccountCode: expCreditAccount,
        description: expDesc,
        amount: Number(expAmount),
        referenceNumber: expRef,
        createdBy: activeRole,
      });
      applyServerData(res.data);
      notify(
        'success',
        'Cost Centre Expense Posted',
        `Expense ${res.expense.id} posted to General Ledger (${res.journalEntry.documentNumber}).`
      );
      setExpModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to record expense.';
      setExpError(msg);
      notify('error', 'Expense Posting Failed', msg);
    } finally {
      setExpSubmitting(false);
    }
  };

  const chartData = report.rows.map((r) => ({
    department: r.department,
    Budget: r.budget,
    Actual: r.actualExpenses,
  }));

  const exportCSV = () => {
    downloadCSV(
      'orane_cost_centre_budget_vs_actual.csv',
      ['Code', 'Cost Centre', 'Department', 'Manager', 'Budget (INR)', 'Actual Expenses (INR)', 'Remaining Budget (INR)', 'Variance (INR)', 'Utilization (%)', 'Status'],
      report.rows.map((r) => [
        r.code,
        r.name,
        r.department,
        r.manager,
        r.budget.toFixed(2),
        r.actualExpenses.toFixed(2),
        r.remainingBudget.toFixed(2),
        r.variance.toFixed(2),
        r.utilizationPct.toFixed(1),
        r.status,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['KS01', 'KSB1']}
        breadcrumb={`Controlling (CO) · Cost Centre Accounting · CoCd ${db.settings.companyCode}`}
        title="Cost Centre Accounting — Budgets & Departmental Actuals"
        subtitle="Real-time plan/actual variance control reconciled directly against posted Ledger 0L expense lines."
        actions={
          <>
            <button
              type="button"
              onClick={handleAnalyzeCostCentres}
              disabled={aiAnalysisLoading}
              className="px-3.5 py-2 text-xs font-medium text-[#006CE0] bg-[#EBF4FF] border border-[#BBD9FB] hover:bg-[#DCEBFF] rounded-md flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              {aiAnalysisLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
              <span>{aiAnalysisLoading ? 'Analyzing...' : 'AI Variance Analysis'}</span>
            </button>
            <button
              type="button"
              onClick={exportCSV}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCcError(null);
                setCcModalOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>KS01 · Create Cost Centre</span>
            </button>
            <button
              type="button"
              onClick={openExpenseModal}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Record Cost Centre Expense</span>
            </button>
          </>
        }
        kpis={[
          {
            label: 'Total Annual Plan Budget',
            value: formatINR(report.totals.budget),
          },
          {
            label: 'Actual GL Expenditure',
            value: formatINR(report.totals.actualExpenses),
          },
          {
            label: 'Net Budget Variance',
            value: `${report.totals.remainingBudget < 0 ? '-' : ''}${formatINR(Math.abs(report.totals.remainingBudget))}`,
            tone: report.totals.remainingBudget >= 0 ? 'positive' : 'negative',
          },
          {
            label: 'Overall Utilization',
            value: `${report.totals.utilizationPct.toFixed(1)}%`,
            tone:
              report.totals.utilizationPct > 100
                ? 'negative'
                : report.totals.utilizationPct >= 85
                ? 'warning'
                : 'positive',
          },
        ]}
      />

      <UnderlineTabs
        tabs={[
          { id: 'overview', label: 'Departmental Budget Control & Master' },
          { id: 'expenses', label: `Cost Centre Expense Ledger (${allTaggedExpenses.length})` },
        ]}
        activeTab={tab}
        onChange={setTab}
      />

      {aiAnalysisError && <ErrorBanner message={aiAnalysisError} />}
      {aiAnalysis && (
        <AiInsightPanel
          badgeLabel="AI Controlling Variance Analysis (KSB1)"
          analysis={aiAnalysis}
          onClose={() => setAiAnalysis(null)}
        />
      )}

      {tab === 'overview' ? (
        <div className="space-y-6">
          {/* Departmental Budget Control Summary Table (Matches Screenshot 2) */}
          <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EDF1F5]">
              <h2 className="text-sm font-bold text-[#152232]">
                Departmental Budget Control Summary
              </h2>
              <p className="text-xs text-[#5A6B7C] mt-0.5">
                Aggregates all posted GL, AP, and CO expense lines tagged with each department&apos;s cost centres
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E7EE] text-[11px] font-semibold text-[#5A6B7C]">
                    <th className="py-3 px-5">Department</th>
                    <th className="py-3 px-4">Cost Centres</th>
                    <th className="py-3 px-4 text-right">Annual Budget (₹)</th>
                    <th className="py-3 px-4 text-right">Actual Spend (₹)</th>
                    <th className="py-3 px-4 text-right">Variance / Remaining (₹)</th>
                    <th className="py-3 px-4 min-w-[170px]">Utilization</th>
                    <th className="py-3 px-5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1F5] text-xs">
                  {report.rows.map((r) => {
                    const barColor =
                      r.utilizationPct > 100
                        ? 'bg-[#C81E1E]'
                        : r.utilizationPct >= 85
                        ? 'bg-[#D97706]'
                        : 'bg-[#006CE0]';
                    return (
                      <tr key={r.costCentreId} className="hover:bg-[#FAFBFD] transition-colors">
                        <td className="py-3.5 px-5 font-semibold text-[#152232] whitespace-nowrap">
                          {r.department}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-[#5A6B7C] whitespace-nowrap">
                          {r.code}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#152232] whitespace-nowrap">
                          {formatINR(r.budget)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-[#152232] whitespace-nowrap">
                          {formatINR(r.actualExpenses)}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            r.variance < 0 ? 'text-[#C81E1E]' : 'text-[#107E3E]'
                          }`}
                        >
                          {r.variance < 0 ? '-' : ''}
                          {formatINR(Math.abs(r.variance))}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-24 h-2 bg-[#E5E9F0] rounded-full overflow-hidden shrink-0">
                              <div
                                className={`h-full rounded-full ${barColor}`}
                                style={{ width: `${Math.min(100, r.utilizationPct)}%` }}
                              />
                            </div>
                            <span className="font-mono tabular-nums text-xs text-[#152232]">
                              {r.utilizationPct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <StatusText status={r.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Cost Centre Master & Budget Allocation Table (Matches Screenshot 2) */}
          <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EDF1F5]">
              <h2 className="text-sm font-bold text-[#152232]">
                Cost Centre Master &amp; Budget Allocation
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E7EE] text-[11px] font-semibold text-[#5A6B7C]">
                    <th className="py-3 px-5">Cost Centre Code</th>
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Responsible Manager</th>
                    <th className="py-3 px-4 text-right">Annual Budget (₹)</th>
                    <th className="py-3 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1F5] text-xs">
                  {db.costCentres.map((ccObj) => (
                    <tr key={ccObj.id} className="hover:bg-[#FAFBFD] transition-colors">
                      <td className="py-3.5 px-5 font-mono font-bold text-[#152232] whitespace-nowrap">
                        {ccObj.code}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#152232]">{ccObj.name}</td>
                      <td className="py-3.5 px-4 text-[#5A6B7C] whitespace-nowrap">
                        {ccObj.department}
                      </td>
                      <td className="py-3.5 px-4 text-[#152232] whitespace-nowrap">
                        {ccObj.manager}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#152232] whitespace-nowrap">
                        {formatINR(ccObj.annualBudget)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCC(ccObj);
                            setEditBudgetVal(String(ccObj.annualBudget));
                            setEditManagerVal(ccObj.manager);
                            setEditError(null);
                          }}
                          className="px-3 py-1 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3 text-[#006CE0]" />
                          <span>Edit Budget</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Comparison Chart */}
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-5">
            <h2 className="text-sm font-bold text-[#152232]">
              Budget vs Actual Expenditure by Department
            </h2>
            <p className="text-xs text-[#5A6B7C] mb-4">
              Live visual comparison across Finance, HR, Marketing, Operations, and Administration (INR)
            </p>
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EDF1F5" vertical={false} />
                  <XAxis dataKey="department" tick={{ fontSize: 11, fill: '#5A6B7C' }} axisLine={{ stroke: '#DDE2E8' }} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#5A6B7C' }}
                    tickFormatter={(v) => formatINRCompact(Number(v))}
                    axisLine={false}
                    tickLine={false}
                    width={68}
                  />
                  <Tooltip
                    formatter={(v: unknown) => formatINR(Number(v ?? 0))}
                    contentStyle={{ borderRadius: '8px', border: '1px solid #DDE2E8', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Budget" fill="#CBD5E1" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Actual" fill="#006CE0" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
        /* Expense Ledger Table */
        <div className="space-y-4">
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#556B82] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search expense ID, cost centre, reference, or description..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-2.5 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="All">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-3 px-4">Expense ID</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Department / Cost Centre</th>
                    <th className="py-3 px-4">Category &amp; Description</th>
                    <th className="py-3 px-4">Reference / GL Doc</th>
                    <th className="py-3 px-4 text-right">Amount (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF] text-xs">
                  {allTaggedExpenses.map((item) => (
                    <tr key={`${item.source}-${item.id}`} className="hover:bg-[#F9FAFB]">
                      <td className="py-3 px-4 font-mono font-semibold text-[#1D2D3E] whitespace-nowrap">
                        {item.id}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#556B82] whitespace-nowrap">
                        {formatDateIN(item.date)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-[#1D2D3E]">{item.department}</div>
                        <div className="text-[11px] font-mono text-[#556B82]">
                          {item.costCentreCode} · {item.source}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#1D2D3E]">{item.category}</div>
                        <div className="text-[11px] text-[#556B82]">{item.description}</div>
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        <div className="text-[#354A5F]">{item.referenceNumber}</div>
                        <button
                          type="button"
                          onClick={() => openDocumentViewer(item.documentNumber)}
                          className="text-[11px] text-[#0064D9] hover:underline cursor-pointer"
                          title="Open in SAP FB03 Document Viewer"
                        >
                          {item.documentNumber}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatINR(item.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CREATE COST CENTRE MODAL */}
      <Modal
        open={ccModalOpen}
        onClose={() => setCcModalOpen(false)}
        title="Create Cost Centre"
        subtitle="Add a new departmental cost centre for budget controlling"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreateCostCentre} className="space-y-4">
          <ErrorBanner message={ccError} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Cost Centre Code *
              </label>
              <input
                type="text"
                required
                value={ccCode}
                onChange={(e) => setCcCode(e.target.value)}
                placeholder="e.g., CC-RND-600"
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Department *</label>
              <input
                type="text"
                required
                value={ccDept}
                onChange={(e) => setCcDept(e.target.value)}
                placeholder="e.g., Research & Development"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Cost Centre Name *
              </label>
              <input
                type="text"
                required
                value={ccName}
                onChange={(e) => setCcName(e.target.value)}
                placeholder="e.g., Product Innovation Lab"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Cost Centre Manager
              </label>
              <input
                type="text"
                value={ccManager}
                onChange={(e) => setCcManager(e.target.value)}
                placeholder="e.g., Kavita Rao"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Annual Budget (INR) *
              </label>
              <input
                type="number"
                required
                min="0"
                step="1000"
                value={ccBudget}
                onChange={(e) => setCcBudget(e.target.value)}
                placeholder="e.g., 500000"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Description</label>
              <input
                type="text"
                value={ccDesc}
                onChange={(e) => setCcDesc(e.target.value)}
                placeholder="Cost centre scope and responsibilities"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setCcModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={ccSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {ccSubmitting ? 'Creating...' : 'Create Cost Centre'}
            </button>
          </div>
        </form>
      </Modal>

      {/* EDIT BUDGET MODAL */}
      <Modal
        open={Boolean(editingCC)}
        onClose={() => setEditingCC(null)}
        title={editingCC ? `Assign Budget — ${editingCC.code} (${editingCC.department})` : ''}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveBudget} className="space-y-4">
          <ErrorBanner message={editError} />
          <div>
            <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
              Annual Budget Allocation (INR) *
            </label>
            <input
              type="number"
              required
              min="0"
              step="1000"
              value={editBudgetVal}
              onChange={(e) => setEditBudgetVal(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
              Responsible Manager
            </label>
            <input
              type="text"
              value={editManagerVal}
              onChange={(e) => setEditManagerVal(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setEditingCC(null)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={editSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {editSubmitting ? 'Saving...' : 'Update Budget'}
            </button>
          </div>
        </form>
      </Modal>

      {/* RECORD COST CENTRE EXPENSE MODAL */}
      <Modal
        open={expModalOpen}
        onClose={() => setExpModalOpen(false)}
        title="Record Cost Centre Expense"
        subtitle="Posts directly to the General Ledger and updates Cost Centre Budget vs Actual"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleRecordExpense} className="space-y-4">
          <ErrorBanner message={expError} />
          <AiSmartFillBar
            formType="cost-centre-expense"
            title="AI Smart-Fill Cost Centre Expense (KSB1)"
            placeholder="e.g., Paid ₹42,000 via HDFC Bank for HR recruitment drive"
            presets={[
              {
                label: 'HR Training ₹35K (HDFC)',
                prompt: 'Employee leadership workshop and HR training ₹35,000 paid via HDFC Bank for Human Resources',
              },
              {
                label: 'Marketing Event ₹60K',
                prompt: 'B2B trade expo booth sponsorship ₹60,000 paid via HDFC Bank for Marketing department',
              },
              {
                label: 'Office Utilities ₹18.5K',
                prompt: 'Mumbai headquarters electricity and office maintenance ₹18,500 paid from HDFC Bank for Administration',
              },
            ]}
            onApplyFields={(fields) => {
              if (fields.costCentreId) setExpCostCentreId(String(fields.costCentreId));
              if (fields.expenseCategory) setExpCategory(String(fields.expenseCategory));
              if (fields.expenseAccountCode) setExpAccountCode(String(fields.expenseAccountCode));
              if (fields.creditAccountCode) setExpCreditAccount(String(fields.creditAccountCode));
              if (fields.amount) setExpAmount(String(fields.amount));
              if (fields.date) setExpDate(String(fields.date));
              if (fields.referenceNumber) setExpRef(String(fields.referenceNumber));
              if (fields.description) setExpDesc(String(fields.description));
              notify(
                'success',
                'AI Auto-Filled Cost Centre Expense',
                'Cost centre, expense GL, funding account, and amount have been populated.'
              );
            }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Cost Centre *
              </label>
              <select
                required
                value={expCostCentreId}
                onChange={(e) => setExpCostCentreId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                {db.costCentres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} – {c.department} ({c.name})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Expense Date *
              </label>
              <input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Expense GL Account *
              </label>
              <select
                required
                value={expAccountCode}
                onChange={(e) => setExpAccountCode(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                {expenseAccounts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} – {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Credit Account (Payment / Accrual) *
              </label>
              <select
                required
                value={expCreditAccount}
                onChange={(e) => setExpCreditAccount(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                {fundingAccounts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} – {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Expense Category
              </label>
              <input
                type="text"
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                placeholder="e.g., Training, Digital Ads, Utilities"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Amount (INR) *
              </label>
              <input
                type="number"
                required
                step="0.01"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="e.g., 45000"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Reference Number
              </label>
              <input
                type="text"
                value={expRef}
                onChange={(e) => setExpRef(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Description *</label>
              <input
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="Brief expense justification"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setExpModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={expSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {expSubmitting ? 'Posting Expense...' : 'Post Expense to GL'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
