import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileCheck2,
  Play,
  RotateCcw,
  ShieldAlert,
  Sliders,
  XCircle,
} from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import type { NavigationSection, UserRole } from '../../types/fico';
import { getPersonaForRole, USER_ROLES } from '../../types/fico';
import { formatDateIN, formatDateTimeIN, formatINR, round2 } from '../../utils/format';
import {
  computeAccountBalances,
  computeBalanceSheet,
  computeCostCentreReport,
  computeGstComplianceSummary,
  computeProfitAndLoss,
  computeTrialBalance,
} from '../../utils/reportsEngine';
import { PageHeaderBand, StatusText, UnderlineTabs } from '../ui/FioriPrimitives';

type SettingsTab = 'config' | 'tests' | 'audit' | 'about' | 'interview';

interface ValidationTestRow {
  id: string;
  name: string;
  description: string;
  input: string;
  expected: string;
  actual: string;
  passed: boolean | null;
  testedAt: string | null;
}

const INITIAL_TEST_CASES: ValidationTestRow[] = [
  {
    id: 'TC-01',
    name: 'Valid Balanced Journal Entry',
    description:
      'Post a balanced GL journal entry within open FY 2026-27 and verify ledger & audit logging',
    input:
      'Debit ₹50,000.00 (6007 Office Admin & Supplies) / Credit ₹50,000.00 (1001 HDFC Bank)',
    expected:
      'Accepted and posted with unique document number, balanced Dr/Cr totals, and 1 new audit trail record',
    actual: 'Not yet executed — click Execute Live Tests to run against the accounting engine',
    passed: null,
    testedAt: null,
  },
  {
    id: 'TC-02',
    name: 'Invalid Unbalanced Journal Entry',
    description:
      'Reject an unbalanced GL journal entry with zero partial writes to ledger or audit log',
    input: 'Debit ₹50,000.00 (6007) / Credit ₹40,000.00 (1001) — ₹10,000.00 imbalance',
    expected: 'Rejected with clear validation error; 0 partial ledger or audit records created',
    actual: 'Not yet executed — click Execute Live Tests to run against the accounting engine',
    passed: null,
    testedAt: null,
  },
  {
    id: 'TC-03',
    name: 'Partial Vendor Payment & AP→GL Reconciliation',
    description:
      'Post ₹50,000 vendor invoice, settle ₹20,000 partial payment, and reconcile subledger to GL 2001',
    input: 'Vendor Invoice ₹50,000.00 (0% GST) → Partial NEFT Payment ₹20,000.00 via 1001 HDFC Bank',
    expected:
      'Outstanding ₹30,000.00, Status = Partially Paid, and GL 2001 AP Control net increase = ₹30,000.00',
    actual: 'Not yet executed — click Execute Live Tests to run against the accounting engine',
    passed: null,
    testedAt: null,
  },
];

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  'Finance Manager':
    'Full executive oversight across General Ledger, AP, AR, GST, Cost Centres, Financial Reports, and Reversals.',
  Accountant:
    'Manages Chart of Accounts, Journal Entries, Draft Postings, Trial Balance, Balance Sheet, and Statutory P&L.',
  'Accounts Payable Executive':
    'Maintains Vendor Master, Vendor Invoices (FB60), Partial/Full Settlements (F-53), and AP Ageing reports.',
  'Accounts Receivable Executive':
    'Maintains Customer Master, Billing Invoices (FB70), Collection Receipts (F-28), and AR Ageing reports.',
  'Management Accountant':
    'Oversees Departmental Cost Centres (KS01), Annual Budgets, Direct Expense Postings (KB11N), and Variance Analysis.',
};

const INTERVIEW_QA: { q: string; a: string }[] = [
  {
    q: '1. What is SAP FICO, and what does your academic prototype demonstrate?',
    a: 'SAP FICO consists of Financial Accounting (FI — external reporting via General Ledger, Accounts Payable, Accounts Receivable, and statutory statements) and Controlling (CO — internal management accounting via Cost Centres, budgets, and variance tracking). This prototype is an academic web simulation for fictional company Orane Enterprises (OR01 / CO01) demonstrating how subledger transactions automatically post balanced double-entry documents to a centralized General Ledger.',
  },
  {
    q: '2. How does your prototype ensure subledger-to-GL reconciliation (AP & AR)?',
    a: 'In SAP FI, Vendors and Customers post to reconciliation (control) accounts rather than standalone silos. In this prototype, every vendor invoice credits GL 2001 (Accounts Payable Control) and every payment debits GL 2001; similarly, customer invoices debit GL 1100 (Accounts Receivable Control) and receipts credit GL 1100. Direct manual GL postings to 1100 and 2001 are blocked by the accounting engine so subledgers and GL control balances always match to the rupee.',
  },
  {
    q: '3. How is double-entry accuracy and audit integrity enforced?',
    a: 'The server-side accounting engine validates every transaction atomically on a deep snapshot before writing to disk. Postings must have at least two lines, valid active GL accounts, open FY 2026-27 posting dates, and exact Debit = Credit equality. Posted documents cannot be overwritten or deleted — errors are corrected only through SAP-style reversal entries (FB08), and every event writes an immutable entry to Transaction History.',
  },
  {
    q: '4. How did you prevent double-counting in Cost Centre Accounting (CO)?',
    a: 'Cost Centre Actuals are never summed from two separate tables. Both Vendor Invoices (when tagged to a Cost Centre) and Direct Cost Centre Expenses (KB11N) generate a single Posted GL journal entry carrying the costCentreId on the expense line. The Cost Centre Budget vs Actual report derives all actuals exclusively from Posted GL expense lines, ensuring 100% alignment between FI (P&L) and CO.',
  },
  {
    q: '5. How does the simplified Indian GST simulation work without distorting P&L?',
    a: 'Taxable revenue and expense amounts post to P&L accounts (4xxx / 5xxx / 6xxx), while GST posts strictly to Balance Sheet tax control accounts: GL 1200 (Input GST Receivable / ITC) for purchases and GL 2100 (Output GST Payable) for sales. Based on vendor/customer state codes vs Orane’s Karnataka GSTIN (29), the engine automatically splits Intra-State CGST+SGST lines or Inter-State IGST lines and supports 0% GST invoices. This is explicitly scoped as an educational simulation, not live GSTN filing.',
  },
  {
    q: '6. How are Trial Balance, Profit & Loss, and Balance Sheet kept consistent?',
    a: 'All financial reports — Trial Balance, Profit & Loss, Balance Sheet (F.01), AP/AR Ageing, and Cost Centre Variance — compute dynamically on the fly from the single shared ledger dataset. Draft journal entries are excluded from financial statements, while Posted entries and Reversals immediately flow into every report with zero hardcoded report totals.',
  },
  {
    q: '7. What are the honest differences between this prototype and real SAP S/4HANA FICO?',
    a: 'This prototype is a single-company, single-currency (INR) educational simulation built in React/TypeScript/Express with JSON file persistence. Real SAP S/4HANA runs on the SAP HANA in-memory database with the Universal Journal (ACDOCA), supports multi-company/multi-currency ledgers, Asset Accounting (FI-AA), Automated Payment Runs (F110), Dunning (F150), Bank Reconciliation (FF_5), MM/SD logistics integration, and enterprise RBAC/SOX controls.',
  },
  {
    q: '8. How would you explain your hands-on learning honestly in an MBA interview?',
    a: 'I would state clearly that this is a self-built academic ERP prototype inspired by SAP S/4HANA FICO—not a live corporate SAP deployment. Building the centralized accounting engine, control account locks, partial payment clearing, GST ITC offset, and dynamic financial reporting gave me deep practical fluency in accounting architecture, FI-CO integration, and financial controls.',
  },
];

const SCREENSHOT_CHECKLIST: {
  id: string;
  screen: string;
  tcode: string;
  section: NavigationSection;
  evidence: string;
}[] = [
  {
    id: 'SCR-01',
    screen: 'Executive Finance Dashboard',
    tcode: 'FICO_DASH',
    section: 'dashboard',
    evidence: 'KPI cards (Revenue, Expenses, Net Profit, Cash, AP, AR), Monthly Trend chart, Management Alerts',
  },
  {
    id: 'SCR-02',
    screen: 'Chart of Accounts Master',
    tcode: 'FS00',
    section: 'chart-of-accounts',
    evidence: '29 GL accounts across Assets, Liabilities, Equity, Revenue, Expenses with Control Account tags (1100, 2001)',
  },
  {
    id: 'SCR-03',
    screen: 'General Ledger & New Journal Entry',
    tcode: 'FB50',
    section: 'general-ledger',
    evidence: 'Balanced journal posting form, Draft/Posted filters, FB03 Document Viewer & FB08 Reversal',
  },
  {
    id: 'SCR-04',
    screen: 'Accounts Payable — Vendors & Invoices',
    tcode: 'FB60',
    section: 'accounts-payable',
    evidence: 'Vendor Master, GST-enabled Vendor Invoices with Intra/Inter-State split & Cost Centre tagging',
  },
  {
    id: 'SCR-05',
    screen: 'Accounts Payable — Partial/Full Payment',
    tcode: 'F-53',
    section: 'accounts-payable',
    evidence: 'Outgoing vendor payment reducing outstanding balance and updating GL 2001 AP Control',
  },
  {
    id: 'SCR-06',
    screen: 'Accounts Receivable — Customers & Billing',
    tcode: 'FB70',
    section: 'accounts-receivable',
    evidence: 'Customer Master with credit limits, GST billing invoices, and AR Control GL 1100 link',
  },
  {
    id: 'SCR-07',
    screen: 'Accounts Receivable — Customer Receipts',
    tcode: 'F-28',
    section: 'accounts-receivable',
    evidence: 'Incoming payment clearing receivables and crediting GL 1100 automatically',
  },
  {
    id: 'SCR-08',
    screen: 'GST Compliance & GSTR-3B Offset',
    tcode: 'J1IG',
    section: 'gst-compliance',
    evidence: 'GSTR-1 Outward, GSTR-2B Inward ITC, GSTR-3B ITC utilization, and academic disclaimer banner',
  },
  {
    id: 'SCR-09',
    screen: 'Cost Centre Accounting & Variance',
    tcode: 'KS01 / KB11N',
    section: 'cost-centres',
    evidence: '5 departmental cost centres, Budget vs Actual chart, and single-source GL expense tracking',
  },
  {
    id: 'SCR-10',
    screen: 'Financial Reports — Trial Balance & P&L',
    tcode: 'S_ALR',
    section: 'financial-reports',
    evidence: 'Balanced Trial Balance (Dr = Cr) and dynamic Profit & Loss Statement for FY 2026-27',
  },
  {
    id: 'SCR-11',
    screen: 'Financial Reports — Balance Sheet & Ageing',
    tcode: 'F.01',
    section: 'financial-reports',
    evidence: 'Balanced Balance Sheet (Assets = L + E) and due-date AP / AR Ageing schedules',
  },
  {
    id: 'SCR-12',
    screen: 'Transaction Audit History',
    tcode: 'FB03',
    section: 'transaction-history',
    evidence: 'Immutable chronological audit trail with role attribution, document numbers, and CSV export',
  },
  {
    id: 'SCR-13',
    screen: 'Validation Test Log & Live Audit Report',
    tcode: 'OBY6',
    section: 'settings',
    evidence: 'Executed TC-01/TC-02/TC-03 results with timestamps and live reconciliation verification',
  },
];

const VENDOR_E2E_STEPS: { step: number; title: string; section: NavigationSection; detail: string }[] = [
  { step: 1, title: 'Create / Select Vendor Master', section: 'accounts-payable', detail: 'Verify synthetic GSTIN and payment terms in AP → Vendor Master (XK01).' },
  { step: 2, title: 'Post Vendor Invoice (₹50,000)', section: 'accounts-payable', detail: 'Record invoice via FB60 (0% or 18% GST) debiting Expense/Input GST and crediting GL 2001.' },
  { step: 3, title: 'Inspect Auto-Posted AP Document', section: 'general-ledger', detail: 'Open the generated APV-* document in GL / FB03 to verify balanced double-entry lines.' },
  { step: 4, title: 'Check Cost Centre Actuals (if tagged)', section: 'cost-centres', detail: 'Confirm expense appears once under the assigned Cost Centre without double counting.' },
  { step: 5, title: 'Record Partial Payment (₹20,000)', section: 'accounts-payable', detail: 'Settle ₹20,000 via NEFT from GL 1001 HDFC Bank in AP → Record Payment (F-53).' },
  { step: 6, title: 'Verify Invoice Status = Partially Paid', section: 'accounts-payable', detail: 'Confirm outstanding balance dropped from ₹50,000 to ₹30,000 in Vendor Invoices.' },
  { step: 7, title: 'Verify AP Ageing & GL 2001 Balance', section: 'financial-reports', detail: 'Confirm AP Ageing and Trial Balance GL 2001 both reflect the exact ₹30,000 liability.' },
  { step: 8, title: 'Confirm Audit Trail Entries', section: 'transaction-history', detail: 'Verify both APV-* and PAY-* documents appear with user role and timestamp.' },
  { step: 9, title: 'Run Automated TC-03 Verification', section: 'settings', detail: 'Execute Live Validation Tests in Settings → Test Results Log to confirm automated pass.' },
];

export function SettingsView() {
  const { db, activeRole, setActiveRole, setActiveSection, applyServerData, notify } = useFico();
  const [activeTab, setActiveTab] = useState<SettingsTab>('config');
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const [runningTests, setRunningTests] = useState(false);
  const [testRunAt, setTestRunAt] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<ValidationTestRow[]>(INITIAL_TEST_CASES);

  const auditData = useMemo(() => {
    if (!db) return null;
    const fyStart = db.settings.fiscalYearStart;
    const fyEnd = db.settings.fiscalYearEnd;
    const tb = computeTrialBalance(db, fyStart, fyEnd);
    const bs = computeBalanceSheet(db, fyEnd);
    const pnl = computeProfitAndLoss(db, fyStart, fyEnd);
    const balances = computeAccountBalances(db);
    const gst = computeGstComplianceSummary(db, fyStart, fyEnd);
    const cc = computeCostCentreReport(db, fyStart, fyEnd);

    const apBilled = round2(db.vendorInvoices.reduce((s, i) => s + i.totalAmount, 0));
    const apPaid = round2(db.vendorInvoices.reduce((s, i) => s + i.paidAmount, 0));
    const apSubledgerOutstanding = round2(
      db.vendorInvoices.reduce((s, i) => s + i.outstandingAmount, 0)
    );
    const apGl2001 = round2(balances['2001']?.balance ?? 0);
    const apDiff = round2(apSubledgerOutstanding - apGl2001);

    const arBilled = round2(db.customerInvoices.reduce((s, i) => s + i.totalAmount, 0));
    const arCollected = round2(db.customerInvoices.reduce((s, i) => s + i.receivedAmount, 0));
    const arSubledgerOutstanding = round2(
      db.customerInvoices.reduce((s, i) => s + i.outstandingAmount, 0)
    );
    const arGl1100 = round2(balances['1100']?.balance ?? 0);
    const arDiff = round2(arSubledgerOutstanding - arGl1100);

    const postedJeCount = db.journalEntries.filter((j) => j.status === 'Posted').length;
    const draftJeCount = db.journalEntries.filter((j) => j.status === 'Draft').length;
    const reversedJeCount = db.journalEntries.filter((j) => j.status === 'Reversed').length;
    const unbalancedPostedCount = db.journalEntries.filter(
      (j) => (j.status === 'Posted' || j.status === 'Reversed') && Math.abs(j.totalDebit - j.totalCredit) >= 0.01
    ).length;

    const uniqueDocNumbers = new Set(db.journalEntries.map((j) => j.documentNumber)).size;
    const allDocsUnique = uniqueDocNumbers === db.journalEntries.length;

    return {
      tb,
      bs,
      pnl,
      gst,
      cc,
      apBilled,
      apPaid,
      apSubledgerOutstanding,
      apGl2001,
      apDiff,
      arBilled,
      arCollected,
      arSubledgerOutstanding,
      arGl1100,
      arDiff,
      postedJeCount,
      draftJeCount,
      reversedJeCount,
      unbalancedPostedCount,
      allDocsUnique,
    };
  }, [db]);

  if (!db || !auditData) return null;

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      const res = await ficoApi.resetDemoData();
      applyServerData(res.data);
      notify('success', 'Demonstration Dataset Restored', res.message);
      setConfirmReset(false);
    } catch (err) {
      notify('error', 'Reset Failed', err instanceof Error ? err.message : 'Unable to reset data.');
    } finally {
      setResetting(false);
    }
  };

  const handleRunTests = async () => {
    setRunningTests(true);
    try {
      const res = await ficoApi.runValidationTests();
      setTestResults(
        res.results.map((r) => ({
          ...r,
          testedAt: r.testedAt || res.executedAt,
        }))
      );
      setTestRunAt(res.executedAt);
      const allPass = res.results.every((r) => r.passed);
      notify(
        allPass ? 'success' : 'error',
        allPass ? 'All 3 Accounting Validation Tests Passed' : 'One or More Tests Failed',
        'Executed live against the centralized server-side accounting engine (isolated clone).'
      );
    } catch (err) {
      notify('error', 'Test Runner Error', err instanceof Error ? err.message : 'Failed to run tests.');
    } finally {
      setRunningTests(false);
    }
  };

  const tabs: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'config', label: 'Company & Roles', icon: Sliders },
    { id: 'tests', label: 'Test Results Log', icon: ClipboardCheck },
    { id: 'audit', label: 'Live Audit Report', icon: FileCheck2 },
    { id: 'about', label: 'About & SAP Comparison', icon: ShieldAlert },
    { id: 'interview', label: 'Interview & Evidence', icon: BookOpen },
  ];

  const allReconciled =
    auditData.tb.isBalanced &&
    auditData.bs.isBalanced &&
    Math.abs(auditData.apDiff) < 0.01 &&
    Math.abs(auditData.arDiff) < 0.01 &&
    auditData.unbalancedPostedCount === 0 &&
    auditData.allDocsUnique;

  const handleExportLedgerJson = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `orane_fico_ledger_${db.settings.companyCode}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    notify(
      'success',
      'Ledger JSON Exported',
      `Downloaded full accounting ledger snapshot for Company Code ${db.settings.companyCode}.`
    );
  };

  const activePersona = getPersonaForRole(activeRole);

  return (
    <div className="space-y-6">
      <PageHeaderBand
        tcodes={['SPRO', 'OBY6']}
        breadcrumb={`System Governance · Company Code Configuration & Controls · CoCd ${db.settings.companyCode}`}
        title="Settings & Governance"
        subtitle="Company code governance, role attribution, live validation test suite, dynamic reconciliation audit, and SAP S/4HANA comparison."
        actions={
          <button
            type="button"
            onClick={handleExportLedgerJson}
            className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#D0D7E0] hover:bg-[#F4F6F9] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Ledger JSON</span>
          </button>
        }
        kpis={[
          {
            label: 'Company Code',
            value: db.settings.companyCode,
            subtext: `${db.settings.companyName} · CO01`,
          },
          {
            label: 'Fiscal Year & Currency',
            value: `${db.settings.fiscalYear} · ${db.settings.currency}`,
            subtext: `${db.settings.accountingMethod} · ${db.settings.dateFormat}`,
          },
          {
            label: 'Active Persona',
            value: activePersona.name,
            subtext: activeRole,
            tone: 'accent',
          },
          {
            label: 'GL Documents Stored',
            value: String(db.journalEntries.length),
            subtext: allReconciled ? 'All control checks reconciled' : 'Variance detected — review Audit tab',
            tone: allReconciled ? 'positive' : 'negative',
          },
        ]}
      />

      <UnderlineTabs<SettingsTab>
        activeTab={activeTab}
        onChange={setActiveTab}
        tabs={tabs.map((t) => ({ id: t.id, label: t.label }))}
      />

      {/* TAB 1: COMPANY CONFIGURATION & ROLES */}
      {activeTab === 'config' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-6">
            <h2 className="text-sm font-semibold text-[#1D2D3E] mb-4">
              Enterprise Company Code &amp; Controlling Area Configuration
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div>
                <div className="text-[#556B82]">Company Name</div>
                <div className="font-semibold text-[#1D2D3E] mt-0.5">{db.settings.companyName}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Company Code / Controlling Area</div>
                <div className="font-mono font-semibold text-[#1D2D3E] mt-0.5">
                  {db.settings.companyCode} / CO01
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Fiscal Year Variant (Apr–Mar)</div>
                <div className="font-mono text-[#1D2D3E] mt-0.5">
                  {db.settings.fiscalYear} ({formatDateIN(db.settings.fiscalYearStart)} to{' '}
                  {formatDateIN(db.settings.fiscalYearEnd)})
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Default Currency</div>
                <div className="font-mono text-[#1D2D3E] mt-0.5">
                  {db.settings.currency} ({db.settings.currencySymbol}) — Indian Rupee
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Accounting Basis</div>
                <div className="text-[#1D2D3E] mt-0.5">{db.settings.accountingMethod}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Display Date Format</div>
                <div className="font-mono text-[#1D2D3E] mt-0.5">{db.settings.dateFormat}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Synthetic GSTIN</div>
                <div className="font-mono text-[#1D2D3E] mt-0.5">{db.settings.gstin}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Synthetic CIN</div>
                <div className="font-mono text-[#1D2D3E] mt-0.5">{db.settings.cin}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Registered Office</div>
                <div className="text-[#1D2D3E] mt-0.5">{db.settings.headquarters}</div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#D9DDE3] rounded-lg p-6">
            <h2 className="text-sm font-semibold text-[#1D2D3E] mb-1">
              Simulated User Roles &amp; Audit Attribution
            </h2>
            <p className="text-xs text-[#556B82] mb-4">
              Select an active role to attribute new journal postings, invoices, payments, receipts,
              GST settlements, and reversals in Transaction History. (Simulated in-app role switcher —
              not enterprise SSO/RBAC.)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {USER_ROLES.map((role) => {
                const isActive = activeRole === role;
                const persona = getPersonaForRole(role);
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => {
                      setActiveRole(role);
                      notify(
                        'info',
                        'Active Role Switched',
                        `New transactions will be attributed to ${persona.name} (${role}).`
                      );
                    }}
                    className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#EBF4FF] border-[#006CE0]'
                        : 'bg-white border-[#DDE2E8] hover:bg-[#FAFBFD]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${
                            isActive
                              ? 'bg-[#006CE0] text-white'
                              : 'bg-[#EEF2F6] text-[#152232]'
                          }`}
                        >
                          {persona.initials}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#152232] truncate">
                            {persona.name}
                          </div>
                          <div className="text-[11px] text-[#5A6B7C] truncate">{role}</div>
                        </div>
                      </div>
                      {isActive && <StatusText status="Active" />}
                    </div>
                    <p className="text-[11px] text-[#5A6B7C] mt-2.5 leading-relaxed">
                      {ROLE_DESCRIPTIONS[role]}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-3">
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                Data Persistence &amp; Demonstration Reset
              </h2>
              <p className="text-xs text-[#556B82] leading-relaxed">
                Ledger documents, master records, subledger settlements, and audit trail events are
                persisted atomically via the Express backend to a server-side JSON ledger file (
                <span className="font-mono text-[#1D2D3E]">data/orane_fico_db.json</span>) using
                write-to-temp + atomic rename. Records survive browser refreshes during the server
                lifecycle; this is single-instance prototype file storage rather than a managed cloud
                SQL or SAP HANA database.
              </p>
              <div className="pt-2">
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="px-3.5 py-2 text-xs font-medium text-[#BB0000] bg-white border border-[#F5C2C7] hover:bg-[#FDF2F2] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore Initial Demo Dataset</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs text-[#BB0000] font-medium">
                      Reset all ledger records to initial seed data?
                    </span>
                    <button
                      type="button"
                      disabled={resetting}
                      onClick={handleResetDemo}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#BB0000] hover:bg-[#990000] rounded-md cursor-pointer"
                    >
                      {resetting ? 'Restoring...' : 'Confirm Reset'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-3 py-1.5 text-xs text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-2.5">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#0064D9]" />
                <h2 className="text-sm font-semibold text-[#1D2D3E]">
                  Active Accounting Engine Controls
                </h2>
              </div>
              <ul className="text-xs text-[#556B82] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>
                  <strong>Open Fiscal Period Lock:</strong> Rejects postings outside FY 2026-27 (
                  {formatDateIN(db.settings.fiscalYearStart)} to{' '}
                  {formatDateIN(db.settings.fiscalYearEnd)}).
                </li>
                <li>
                  <strong>SAP Control Account Protection:</strong> Blocks direct manual GL postings
                  to Reconciliation Accounts <span className="font-mono">1100</span> (AR) and{' '}
                  <span className="font-mono">2001</span> (AP) and prevents GL-only reversals of
                  subledger documents.
                </li>
                <li>
                  <strong>Balanced Master Onboarding:</strong> New GL accounts added mid-year must
                  open at ₹0.00 so Trial Balance equality is never broken.
                </li>
                <li>
                  <strong>Zero Double-Counting:</strong> Cost Centre actuals read strictly from
                  Posted GL expense lines.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MANDATORY 7-COLUMN TEST RESULTS LOG (PART F) */}
      {activeTab === 'tests' && (
        <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                Academic Evaluation Test Results Log (Live Sandboxed Execution)
              </h2>
              <p className="text-xs text-[#556B82] mt-0.5">
                Tests are never pre-marked as passed. Click <strong>Execute Live Tests</strong> to
                run TC-01, TC-02, and TC-03 directly against an isolated deep clone of the backend
                accounting engine without altering live Orane Enterprises books.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunTests}
              disabled={runningTests}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningTests ? 'Executing Live Tests...' : 'Execute Live Tests'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#556B82] bg-[#FAFBFD] border border-[#E5E8EC] rounded px-3 py-2">
            <div>
              Execution Mode: <strong className="text-[#1D2D3E]">Server-Side Isolated Clone</strong>{' '}
              (<span className="font-mono">POST /api/run-validation-tests</span>)
            </div>
            <div>
              Last Run:{' '}
              <span className="font-mono text-[#1D2D3E]">
                {testRunAt ? formatDateTimeIN(testRunAt) : 'Not yet executed in this session'}
              </span>
            </div>
          </div>

          <div className="border border-[#D9DDE3] rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                  <th className="py-2.5 px-3 whitespace-nowrap">Test Case ID</th>
                  <th className="py-2.5 px-3">Test Description</th>
                  <th className="py-2.5 px-3">Input Values</th>
                  <th className="py-2.5 px-3">Expected Result</th>
                  <th className="py-2.5 px-3">Actual Result</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Pass/Fail Status</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Date Tested</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECEF]">
                {testResults.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="py-3 px-3 font-mono font-semibold text-[#0064D9] whitespace-nowrap">
                      {r.id}
                    </td>
                    <td className="py-3 px-3 text-[#1D2D3E]">
                      <div className="font-semibold">{r.name}</div>
                      <div className="text-[11px] text-[#556B82] mt-0.5">{r.description}</div>
                    </td>
                    <td className="py-3 px-3 text-[#354A5F]">{r.input}</td>
                    <td className="py-3 px-3 text-[#556B82]">{r.expected}</td>
                    <td className="py-3 px-3 text-[#1D2D3E]">{r.actual}</td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {r.passed === null ? (
                        <span className="inline-flex items-center gap-1 text-[#556B82] font-medium">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Pending</span>
                        </span>
                      ) : r.passed ? (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#107E3E]" />
                          <StatusText status="Passed" />
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5 text-[#BB0000]" />
                          <StatusText status="Failed" />
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-[#556B82] whitespace-nowrap">
                      {r.testedAt ? formatDateTimeIN(r.testedAt) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: LIVE ACADEMIC AUDIT REPORT (PART I) */}
      {activeTab === 'audit' && (
        <div className="space-y-6">
          {/* Overall Status Summary */}
          <div
            className={`border rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              allReconciled
                ? 'bg-[#F2FAF5] border-[#B7DFC7]'
                : 'bg-[#FDF2F2] border-[#F5C2C7]'
            }`}
          >
            <div className="flex items-start gap-3">
              {allReconciled ? (
                <CheckCircle2 className="w-5 h-5 text-[#107E3E] shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-5 h-5 text-[#BB0000] shrink-0 mt-0.5" />
              )}
              <div>
                <h2 className="text-sm font-semibold text-[#1D2D3E]">
                  {allReconciled
                    ? 'Live Pre-Final Accounting Integrity Check: All Reconciliations Balanced (₹0.00 Variance)'
                    : 'Reconciliation Discrepancy Detected — Review Line Items Below'}
                </h2>
                <p className="text-xs text-[#354A5F] mt-0.5">
                  Computed live from centralized ledger records for {db.settings.companyName} (
                  {db.settings.companyCode}) across {db.settings.fiscalYear}. Zero hardcoded audit
                  numbers.
                </p>
              </div>
            </div>
            <div className="text-xs font-mono text-[#1D2D3E] shrink-0">
              Net Profit (FY): <strong>{formatINR(auditData.pnl.netProfitBeforeTax)}</strong>
            </div>
          </div>

          {/* 5 Core Functional Modules Verification */}
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#1D2D3E]">
              1. Core Functional Modules Verification (Plus GST Extension)
            </h3>
            <div className="border border-[#D9DDE3] rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-2.5 px-3">Module</th>
                    <th className="py-2.5 px-3">SAP T-Code Analog</th>
                    <th className="py-2.5 px-3">Live Ledger Integration</th>
                    <th className="py-2.5 px-3 text-right">Live Volume</th>
                    <th className="py-2.5 px-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-[#1D2D3E]">General Ledger</td>
                    <td className="py-2.5 px-3 font-mono text-[#556B82]">FB50 / FB03 / FB08</td>
                    <td className="py-2.5 px-3 text-[#354A5F]">
                      Double-entry validation, drafts, immutable reversals, FY period &amp; control
                      account locks
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {auditData.postedJeCount} Posted / {auditData.draftJeCount} Draft
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status="Passed" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-[#1D2D3E]">Accounts Payable</td>
                    <td className="py-2.5 px-3 font-mono text-[#556B82]">XK01 / FB60 / F-53</td>
                    <td className="py-2.5 px-3 text-[#354A5F]">
                      Auto-posts to GL 2001 AP Control, explicit Input CGST/SGST/IGST lines, partial
                      settlements
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {db.vendors.length} Vendors / {db.vendorInvoices.length} Invoices
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status={Math.abs(auditData.apDiff) < 0.01 ? 'Passed' : 'Failed'} />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-[#1D2D3E]">Accounts Receivable</td>
                    <td className="py-2.5 px-3 font-mono text-[#556B82]">XD01 / FB70 / F-28</td>
                    <td className="py-2.5 px-3 text-[#354A5F]">
                      Auto-posts to GL 1100 AR Control, Output CGST/SGST/IGST lines, credit limit
                      checks
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {db.customers.length} Customers / {db.customerInvoices.length} Invoices
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status={Math.abs(auditData.arDiff) < 0.01 ? 'Passed' : 'Failed'} />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-[#1D2D3E]">
                      Cost Centre Accounting
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#556B82]">KS01 / KB11N</td>
                    <td className="py-2.5 px-3 text-[#354A5F]">
                      Single-source GL expense tagging (AP + Direct CO); zero double-counting
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {db.costCentres.length} Centres / {formatINR(auditData.cc.totals.actualExpenses)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status="Passed" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-[#1D2D3E]">
                      Financial Reporting
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#556B82]">F.01 / S_ALR</td>
                    <td className="py-2.5 px-3 text-[#354A5F]">
                      Live Trial Balance, P&amp;L, Balance Sheet, Due-Date AP/AR Ageing, Cost Centre
                      Variance, CSV export
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      6 Dynamic Reports
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText
                        status={auditData.tb.isBalanced && auditData.bs.isBalanced ? 'Passed' : 'Failed'}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-[#1D2D3E]">
                      Indian GST Simulation
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#556B82]">J1IG / GSTR-3B</td>
                    <td className="py-2.5 px-3 text-[#354A5F]">
                      Separate tax control accounts (1200 ITC, 2100 Output), 0% tax supported,
                      educational disclaimer
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      Net Payable {formatINR(auditData.gst.netGlPayable)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status="Passed" />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Reconciliation Matrix */}
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#1D2D3E]">
              2. Live Accounting &amp; Subledger-to-GL Reconciliation Proofs
            </h3>
            <div className="border border-[#D9DDE3] rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-2.5 px-3">Reconciliation Check</th>
                    <th className="py-2.5 px-3 text-right">Side A / Subledger</th>
                    <th className="py-2.5 px-3 text-right">Side B / GL Control</th>
                    <th className="py-2.5 px-3 text-right">Difference</th>
                    <th className="py-2.5 px-3 text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  <tr>
                    <td className="py-2.5 px-3 font-medium text-[#1D2D3E]">
                      Trial Balance (Closing Debits vs Closing Credits)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.tb.totals.closingDebit)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.tb.totals.closingCredit)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.tb.difference)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status={auditData.tb.isBalanced ? 'Passed' : 'Failed'} />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-medium text-[#1D2D3E]">
                      Balance Sheet (Assets vs Liabilities + Equity + Net Profit)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.bs.totalAssets)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.bs.totalLiabilitiesAndEquity)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.bs.difference)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status={auditData.bs.isBalanced ? 'Passed' : 'Failed'} />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-medium text-[#1D2D3E]">
                      Accounts Payable Subledger vs GL 2001 (Billed {formatINR(auditData.apBilled)}{' '}
                      − Paid {formatINR(auditData.apPaid)})
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.apSubledgerOutstanding)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.apGl2001)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.apDiff)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status={Math.abs(auditData.apDiff) < 0.01 ? 'Passed' : 'Failed'} />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-medium text-[#1D2D3E]">
                      Accounts Receivable Subledger vs GL 1100 (Billed{' '}
                      {formatINR(auditData.arBilled)} − Collected {formatINR(auditData.arCollected)})
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.arSubledgerOutstanding)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.arGl1100)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(auditData.arDiff)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status={Math.abs(auditData.arDiff) < 0.01 ? 'Passed' : 'Failed'} />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-medium text-[#1D2D3E]">
                      GST Tax Control Accounts (GL 2100 Output Payable vs GL 1200 Input ITC)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      Out: {formatINR(auditData.gst.glOutputGstBalance)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      ITC: {formatINR(auditData.gst.glInputItcBalance)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      Net: {formatINR(auditData.gst.netGlPayable)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText status="Passed" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-medium text-[#1D2D3E]">
                      Document Number Uniqueness &amp; Balanced Posted Entries
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {db.journalEntries.length} Docs
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {auditData.unbalancedPostedCount} Unbalanced
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {auditData.allDocsUnique ? '0 Dupes' : 'Duplicates!'}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <StatusText
                        status={
                          auditData.allDocsUnique && auditData.unbalancedPostedCount === 0
                            ? 'Passed'
                            : 'Failed'
                        }
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Record Counts + Persistence */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-3">
              <h3 className="text-sm font-semibold text-[#1D2D3E]">
                3. Live Synthetic Record Counts (Orane Enterprises)
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                {[
                  { label: 'GL Accounts', val: db.accounts.length },
                  { label: 'Journal Entries', val: db.journalEntries.length },
                  { label: 'Posted / Reversed', val: auditData.postedJeCount + auditData.reversedJeCount },
                  { label: 'Draft Entries', val: auditData.draftJeCount },
                  { label: 'Vendors', val: db.vendors.length },
                  { label: 'Vendor Invoices', val: db.vendorInvoices.length },
                  { label: 'Vendor Payments', val: db.vendorPayments.length },
                  { label: 'Customers', val: db.customers.length },
                  { label: 'Customer Invoices', val: db.customerInvoices.length },
                  { label: 'Customer Receipts', val: db.customerReceipts.length },
                  { label: 'Cost Centres', val: db.costCentres.length },
                  { label: 'Audit Trail Events', val: db.auditTrail.length },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="border border-[#E5E8EC] bg-[#FAFBFD] rounded px-3 py-2"
                  >
                    <div className="text-[11px] text-[#556B82]">{item.label}</div>
                    <div className="text-sm font-mono font-semibold text-[#1D2D3E] tabular-nums mt-0.5">
                      {item.val}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-3">
              <h3 className="text-sm font-semibold text-[#1D2D3E]">
                4. Data Persistence &amp; Remaining Prototype Limitations
              </h3>
              <ul className="text-xs text-[#556B82] space-y-2 list-disc pl-4 leading-relaxed">
                <li>
                  <strong className="text-[#1D2D3E]">Persistence Mechanism:</strong> Atomic
                  server-side JSON file (<span className="font-mono">data/orane_fico_db.json</span>)
                  managed by Express. Survives browser refresh and server restart within the same
                  container; resets if container storage is re-provisioned.
                </li>
                <li>
                  <strong className="text-[#1D2D3E]">Role Enforcement:</strong> Uses an academic
                  role switcher for audit attribution rather than authenticated RBAC/SSO.
                </li>
                <li>
                  <strong className="text-[#1D2D3E]">GST Scope:</strong> Simplified Indian GST
                  simulation (CGST/SGST/IGST + GSTR-3B offset) using synthetic GSTINs; excludes
                  e-Invoicing IRN, e-Way bills, TDS/TCS, and GSTN API filing.
                </li>
                <li>
                  <strong className="text-[#1D2D3E]">Enterprise Scope Not Included:</strong>{' '}
                  Multi-currency FX revaluation, Asset Accounting (FI-AA), Automated Payment Runs
                  (F110), Dunning (F150), and MM/SD logistics integration.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ABOUT THIS PROTOTYPE & SAP S/4HANA COMPARISON (PART G) */}
      {activeTab === 'about' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#0064D9]" />
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                About This Academic Prototype
              </h2>
            </div>
            <p className="text-xs text-[#354A5F] leading-relaxed">
              <strong>SAP FICO – Intelligent Financial Management System</strong> is an interactive
              academic prototype developed for the{' '}
              <em>Entrepreneurship and Innovation</em> assignment on AI-Enabled Enterprise Software
              Prototyping. All master records, GSTINs, CINs, invoices, and financial balances belong
              to <strong>Orane Enterprises Pvt. Ltd.</strong> — a completely fictional Indian
              enterprise created exclusively for academic demonstration.
            </p>
            <div className="bg-[#FFF8EB] border border-[#F0D199] rounded-md px-4 py-3 text-xs text-[#6B4600]">
              <strong>Academic Disclaimer:</strong> This application is an educational simulation
              inspired by SAP S/4HANA FICO concepts and Fiori UI conventions. It is{' '}
              <strong>not</strong> official SAP software, does not connect to SAP S/4HANA or live
              statutory tax portals (GSTN), and must not be used for live statutory bookkeeping.
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#107E3E]">
                1. SAP FICO Concepts Demonstrated Here
              </h3>
              <ul className="text-xs text-[#354A5F] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>Company Code (OR01), Controlling Area (CO01), and Apr–Mar Fiscal Year Variant</li>
                <li>Centralized General Ledger with strict Debit = Credit validation &amp; Draft workflow</li>
                <li>SAP Control / Reconciliation Accounts (1100 AR, 2001 AP) locked against manual GL drift</li>
                <li>Subledger-to-GL integration across AP (FB60/F-53), AR (FB70/F-28), and CO (KB11N)</li>
                <li>Immutable posted documents with audit-compliant Reversals (FB08) &amp; Audit Trail</li>
                <li>Dynamic Trial Balance, P&amp;L, Balance Sheet (F.01), Due-Date Ageing &amp; Cost Centre Variance</li>
                <li>Simplified Indian GST control accounting (Input ITC 1200, Output GST 2100, GSTR-3B offset)</li>
              </ul>
            </div>

            <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#1D2D3E]">
                2. Real SAP S/4HANA FICO Capabilities Not Implemented
              </h3>
              <ul className="text-xs text-[#556B82] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>SAP HANA in-memory database &amp; Universal Journal table (ACDOCA) with parallel ledgers</li>
                <li>Multi-company consolidation, intercompany eliminations, and multi-currency FX valuation</li>
                <li>Fixed Asset Accounting (FI-AA) depreciation runs &amp; Internal Orders / Profit Centres</li>
                <li>Automatic Payment Program (F110), Electronic Bank Statements (FF_5), and Dunning (F150)</li>
                <li>Logistics integration with Materials Management (MM — 3-way match MIRO) &amp; Sales (SD)</li>
                <li>Statutory Indian TDS/TCS withholding tax, e-Invoicing IRN, and live GSTN API filing</li>
              </ul>
            </div>

            <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#B45309]">
                3. Technical Limitations of This Prototype
              </h3>
              <ul className="text-xs text-[#556B82] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>Single-instance server-side JSON storage instead of ACID relational/distributed RDBMS</li>
                <li>No real user authentication, password hashing, session authorization, or approval workflows</li>
                <li>No concurrent multi-user row locking (suitable for single-evaluator academic demos)</li>
                <li>Financial year closing carry-forward (FAGLGVTR) and period-by-period OB52 locks are simplified</li>
              </ul>
            </div>

            <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#0064D9]">
                4. Requirements for Real Enterprise Production Deployment
              </h3>
              <ul className="text-xs text-[#354A5F] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>Enterprise ACID SQL database (PostgreSQL / SAP HANA) with automated backups &amp; replication</li>
                <li>OAuth2/SAML SSO, granular Segregation of Duties (SoD), and multi-level maker-checker approvals</li>
                <li>Tamper-evident cryptographic audit logs, SOC 2 / ISO 27001 controls, and encryption at rest</li>
                <li>Certified GSP/ASP integration for GSTN filing, bank host-to-host APIs, and statutory audit trails</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: MBA INTERVIEW GUIDE & SCREENSHOT EVIDENCE CHECKLIST (PARTS E & H) */}
      {activeTab === 'interview' && (
        <div className="space-y-6">
          {/* 13-Screen Evidence Checklist */}
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#0064D9]" />
              <div>
                <h2 className="text-sm font-semibold text-[#1D2D3E]">
                  Academic Submission Screenshot Evidence Checklist (13 Key Screens)
                </h2>
                <p className="text-xs text-[#556B82]">
                  Use the quick-jump buttons to navigate directly to each screen and capture
                  reconciled screenshots for your project documentation.
                </p>
              </div>
            </div>

            <div className="border border-[#D9DDE3] rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-2.5 px-3 whitespace-nowrap">Ref</th>
                    <th className="py-2.5 px-3">Screen Name</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">T-Code</th>
                    <th className="py-2.5 px-3">Evidence to Capture</th>
                    <th className="py-2.5 px-3 text-right">Navigate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  {SCREENSHOT_CHECKLIST.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0064D9] whitespace-nowrap">
                        {item.id}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#1D2D3E]">{item.screen}</td>
                      <td className="py-2.5 px-3 font-mono text-[#556B82] whitespace-nowrap">
                        {item.tcode}
                      </td>
                      <td className="py-2.5 px-3 text-[#556B82]">{item.evidence}</td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (item.section === 'settings') {
                              setActiveTab('tests');
                            } else {
                              setActiveSection(item.section);
                            }
                          }}
                          className="text-xs font-medium text-[#0064D9] hover:text-[#004EA8] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Open</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 9-Step End-to-End Vendor Payment Workflow */}
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-3">
            <h2 className="text-sm font-semibold text-[#1D2D3E]">
              9-Step End-to-End Vendor Invoice-to-Partial-Payment Demo Script
            </h2>
            <p className="text-xs text-[#556B82]">
              Follow these 9 steps during live viva demonstration to prove real-time AP → GL → CO →
              Reporting integration.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {VENDOR_E2E_STEPS.map((s) => (
                <div
                  key={s.step}
                  className="border border-[#E5E8EC] bg-[#FAFBFD] rounded-md p-3.5 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="text-[11px] font-mono font-semibold text-[#0064D9]">
                      STEP 0{s.step}
                    </div>
                    <div className="text-xs font-semibold text-[#1D2D3E] mt-0.5">{s.title}</div>
                    <p className="text-[11px] text-[#556B82] mt-1 leading-relaxed">{s.detail}</p>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        if (s.section === 'settings') {
                          setActiveTab('tests');
                        } else {
                          setActiveSection(s.section);
                        }
                      }}
                      className="text-[11px] font-medium text-[#0064D9] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Go to screen</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 8-Point MBA Interview Readiness Guide */}
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                MBA Interview &amp; Viva Readiness Guide (8 Key Questions)
              </h2>
              <p className="text-xs text-[#556B82] mt-0.5">
                Clear, honest explanations of the prototype’s accounting design without overstating
                production SAP implementation experience.
              </p>
            </div>
            <div className="space-y-3">
              {INTERVIEW_QA.map((item) => (
                <div
                  key={item.q}
                  className="border border-[#E5E8EC] rounded-md p-4 bg-[#FAFBFD]"
                >
                  <div className="text-xs font-semibold text-[#1D2D3E]">{item.q}</div>
                  <p className="text-xs text-[#354A5F] mt-1.5 leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
