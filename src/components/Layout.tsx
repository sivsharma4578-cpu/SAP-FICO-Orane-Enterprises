import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  Globe,
  History,
  LayoutDashboard,
  Loader2,
  Menu,
  Percent,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Terminal,
  Wallet,
  X,
} from 'lucide-react';
import { useFico } from '../context/FicoContext';
import { ficoApi } from '../services/api';
import type { NavigationSection } from '../types/fico';
import { getPersonaForRole, USER_ROLES } from '../types/fico';
import { formatDateIN, formatINR, getTodayISO } from '../utils/format';
import { buildAccountingDocumentPrintJob } from '../utils/printEngine';
import { AiCopilotDrawer } from './ui/AiCopilotDrawer';
import { ErrorBanner, Modal, StatusText, ToastStack } from './ui/FioriPrimitives';
import { PrintPreviewModal } from './ui/PrintPreviewModal';

interface NavItem {
  id: NavigationSection;
  label: string;
  tcode: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'OVERVIEW',
    items: [{ id: 'dashboard', label: 'Dashboard', tcode: 'OVP', icon: LayoutDashboard }],
  },
  {
    heading: 'FINANCIAL ACCOUNTING (FI)',
    items: [
      { id: 'general-ledger', label: 'General Ledger', tcode: 'FB50', icon: BookOpen },
      { id: 'accounts-payable', label: 'Accounts Payable', tcode: 'FB60', icon: Receipt },
      { id: 'accounts-receivable', label: 'Accounts Receivable', tcode: 'FB70', icon: Wallet },
      { id: 'gst-compliance', label: 'GST Management', tcode: 'J1IG', icon: Percent },
      { id: 'chart-of-accounts', label: 'Chart of Accounts', tcode: 'FS00', icon: FileSpreadsheet },
    ],
  },
  {
    heading: 'CONTROLLING (CO)',
    items: [{ id: 'cost-centres', label: 'Cost Centre Accounting', tcode: 'KSB1', icon: Building2 }],
  },
  {
    heading: 'REPORTING & GOVERNANCE',
    items: [
      { id: 'financial-reports', label: 'Financial Reports', tcode: 'F.08', icon: BarChart3 },
      { id: 'company-financials', label: 'Live Financials', tcode: 'MKT1', icon: Globe },
      { id: 'transaction-history', label: 'Transaction History', tcode: 'FB03', icon: History },
      { id: 'settings', label: 'Settings', tcode: 'SPRO', icon: SettingsIcon },
    ],
  },
];

const TCODE_DIRECTORY: Record<string, { section: NavigationSection; label: string }> = {
  OVP: { section: 'dashboard', label: 'SAP Fiori Overview Page' },
  HOME: { section: 'dashboard', label: 'SAP Fiori Overview Page' },
  FB50: { section: 'general-ledger', label: 'Enter G/L Account Document' },
  FBL3N: { section: 'general-ledger', label: 'G/L Account Line Items' },
  FAGLL03: { section: 'general-ledger', label: 'G/L Account Line Items' },
  FB60: { section: 'accounts-payable', label: 'Enter Vendor Invoice' },
  XK01: { section: 'accounts-payable', label: 'Create Vendor Master' },
  FBL1N: { section: 'accounts-payable', label: 'Vendor Line Items' },
  'F-53': { section: 'accounts-payable', label: 'Post Outgoing Vendor Payment' },
  FB70: { section: 'accounts-receivable', label: 'Enter Customer Invoice' },
  XD01: { section: 'accounts-receivable', label: 'Create Customer Master' },
  FBL5N: { section: 'accounts-receivable', label: 'Customer Line Items' },
  'F-28': { section: 'accounts-receivable', label: 'Post Incoming Customer Receipt' },
  J1IG: { section: 'gst-compliance', label: 'India GST Management (GSTR-1/2B/3B)' },
  GST: { section: 'gst-compliance', label: 'India GST Management (GSTR-1/2B/3B)' },
  GSTR3B: { section: 'gst-compliance', label: 'GSTR-3B Tax Settlement' },
  GSTR1: { section: 'gst-compliance', label: 'GSTR-1 Outward Supplies' },
  KS01: { section: 'cost-centres', label: 'Cost Centre Master & Budgets' },
  KSB1: { section: 'cost-centres', label: 'Cost Centre Actual Line Items' },
  'F.08': { section: 'financial-reports', label: 'Trial Balance & Financial Statements' },
  'F.01': { section: 'financial-reports', label: 'Financial Statement (TB, P&L, BS)' },
  MKT1: { section: 'company-financials', label: 'Live Real-World Company Financials' },
  REAL: { section: 'company-financials', label: 'Live Real-World Company Financials' },
  BENCH: { section: 'company-financials', label: 'Company Financial Benchmark' },
  S_ALR: { section: 'financial-reports', label: 'Controlling & Ageing Reports' },
  FAGLB03: { section: 'financial-reports', label: 'Display Trial Balance' },
  FS00: { section: 'chart-of-accounts', label: 'G/L Account Master Data' },
  OB13: { section: 'chart-of-accounts', label: 'Chart of Accounts' },
  FB03: { section: 'transaction-history', label: 'Display Accounting Document / Audit' },
  SPRO: { section: 'settings', label: 'System Governance & Company Configuration' },
  OBY6: { section: 'settings', label: 'Company Code Global Parameters' },
};

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    db,
    activeSection,
    setActiveSection,
    activeRole,
    setActiveRole,
    inspectedDocNumber,
    openDocumentViewer,
    closeDocumentViewer,
    openPrintPreview,
    setAiDrawerOpen,
    applyServerData,
    notify,
    toasts,
    dismissToast,
  } = useFico();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [personaMenuOpen, setPersonaMenuOpen] = useState(false);
  const [tcodeInput, setTcodeInput] = useState('');
  const personaRef = useRef<HTMLDivElement>(null);

  // FB03 inline reversal state
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reversalDate, setReversalDate] = useState(getTodayISO());
  const [reversalReason, setReversalReason] = useState('');
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reversing, setReversing] = useState(false);

  // FB03 AI Document Explainer state
  const [docExplainLoading, setDocExplainLoading] = useState(false);
  const [docExplainError, setDocExplainError] = useState<string | null>(null);
  const [docExplanation, setDocExplanation] = useState<{
    plainEnglishSummary: string;
    pnlImpact: string;
    balanceSheetImpact: string;
    taxAndCostCentreNote: string;
    auditChecklist: string[];
  } | null>(null);

  useEffect(() => {
    setDocExplanation(null);
    setDocExplainError(null);
    setDocExplainLoading(false);
  }, [inspectedDocNumber]);

  const handleExplainDocument = async () => {
    if (!inspectedEntry || docExplainLoading) return;
    setDocExplainError(null);
    setDocExplainLoading(true);
    try {
      const res = await ficoApi.explainAiDocument(inspectedEntry.documentNumber);
      setDocExplanation(res.explanation);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to explain this accounting document.';
      setDocExplainError(msg);
      notify('error', 'AI Explanation Unavailable', msg);
    } finally {
      setDocExplainLoading(false);
    }
  };

  const activePersona = getPersonaForRole(activeRole);
  const companyCode = db?.settings.companyCode ?? 'ORAN-1000';

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (personaRef.current && !personaRef.current.contains(e.target as Node)) {
        setPersonaMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const inspectedEntry = useMemo(() => {
    if (!db || !inspectedDocNumber) return null;
    return (
      db.journalEntries.find(
        (je) =>
          je.documentNumber.toLowerCase() === inspectedDocNumber.toLowerCase() ||
          je.id === inspectedDocNumber
      ) ?? null
    );
  }, [db, inspectedDocNumber]);

  const handleSelectNav = (section: NavigationSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  const handleTcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = tcodeInput.trim().toUpperCase().replace(/^\/N/, '');
    if (!raw) return;

    if (raw === 'AI' || raw === 'JOULE' || raw === 'COPILOT') {
      setAiDrawerOpen(true);
      setTcodeInput('');
      notify('info', 'Opened FICO AI Financial Copilot', 'Live ledger intelligence assistant ready.');
      return;
    }

    const match = TCODE_DIRECTORY[raw];
    if (match) {
      setActiveSection(match.section);
      setTcodeInput('');
      notify('info', `Executed ${raw}`, match.label);
      return;
    }

    const docMatch = db?.journalEntries.find(
      (je) => je.documentNumber.toUpperCase() === raw || je.referenceNumber.toUpperCase() === raw
    );
    if (docMatch) {
      openDocumentViewer(docMatch.documentNumber);
      setTcodeInput('');
      return;
    }

    notify(
      'error',
      `Transaction "${raw}" not found`,
      'Try SAP T-Codes: OVP, FB50, FB60, F-53, FB70, F-28, J1IG, FS00, KSB1, F.08, FB03, SPRO or a Doc #.'
    );
  };

  const handleReverseFromInspector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectedEntry) return;
    setReverseError(null);
    setReversing(true);
    try {
      const res = await ficoApi.reverseJournalEntry(inspectedEntry.id, {
        reversalDate,
        reason: reversalReason.trim() || 'Adjustment / Correction Reversal',
        createdBy: activeRole,
      });
      applyServerData(res.data);
      notify(
        'success',
        'Reversal Document Posted (FB08)',
        `Document ${inspectedEntry.documentNumber} reversed by ${res.reversal.documentNumber}.`
      );
      setReverseOpen(false);
      setReversalReason('');
      closeDocumentViewer();
    } catch (err) {
      setReverseError(err instanceof Error ? err.message : 'Reversal failed.');
    } finally {
      setReversing(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#152232]">
      {/* Authentic SAP Horizon Shell Bar */}
      <header className="h-12 bg-[#283848] text-white px-4 flex items-center justify-between gap-4 sticky top-0 z-40 border-b border-[#1C2833] no-print">
        {/* Left Brand Zone */}
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden p-1.5 rounded text-[#D1DCE5] hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Open navigation menu"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleSelectNav('dashboard')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap cursor-pointer"
          >
            <span className="px-2 py-0.5 rounded-[3px] bg-[#0070F2] text-white font-display font-bold text-[11px] tracking-wider">
              FI
            </span>
            <span className="text-sm font-bold tracking-tight text-white">SAP FICO</span>
            <span className="h-3.5 w-px bg-[#4A6075] hidden sm:inline-block" aria-hidden="true" />
            <span className="text-xs font-medium text-[#D1DCE5] hidden sm:inline max-w-[200px] truncate">
              {db?.settings.companyName ?? 'Orane Enterprises'}
            </span>
          </button>
        </div>

        {/* Center SAP Command / T-Code Bar */}
        <form
          onSubmit={handleTcodeSubmit}
          className="hidden md:flex items-center max-w-md w-full bg-[#1E2B37] border border-[#3E5366] focus-within:border-[#4DA3FF] rounded-md px-3 py-1.5 transition-colors"
        >
          <Terminal className="w-3.5 h-3.5 text-[#8CA3B8] shrink-0 mr-2" />
          <input
            type="text"
            value={tcodeInput}
            onChange={(e) => setTcodeInput(e.target.value)}
            placeholder="Enter T-Code (FB50, FB60, F-53, FB70, F.08) or Doc #..."
            aria-label="SAP Transaction Code or Document Search"
            className="w-full bg-transparent text-xs text-white placeholder-[#8CA3B8] focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Execute T-Code or search document"
            className="text-[#8CA3B8] hover:text-white ml-2 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </form>

        {/* Right Metadata, AI Copilot & Persona Switcher */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden xl:flex items-center gap-1.5 font-mono text-[11px] text-[#B8C9D9] whitespace-nowrap">
            <span>{companyCode}</span>
            <span aria-hidden="true">·</span>
            <span>{db?.settings.fiscalYear ?? 'FY 2026–27'}</span>
            <span aria-hidden="true">·</span>
            <span>INR (₹)</span>
          </div>

          <button
            type="button"
            onClick={() => setAiDrawerOpen(true)}
            className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#1E2B37] hover:bg-[#324658] border border-[#435B71] rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
            title="Open AI Financial Copilot (T-Code: AI)"
          >
            <Bot className="w-3.5 h-3.5 text-[#4DA3FF]" />
            <span className="hidden sm:inline">AI Copilot</span>
          </button>

          {/* Named SAP Persona Avatar Dropdown */}
          <div className="relative" ref={personaRef}>
            <button
              type="button"
              onClick={() => setPersonaMenuOpen((prev) => !prev)}
              className="flex items-center gap-2 pl-1 pr-1.5 py-1 rounded-md hover:bg-white/10 transition-colors cursor-pointer"
              aria-haspopup="menu"
              aria-expanded={personaMenuOpen}
            >
              <span className="w-7 h-7 rounded-full bg-[#0070F2] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {activePersona.initials}
              </span>
              <div className="hidden sm:block text-left leading-tight">
                <div className="text-xs font-semibold text-white">{activePersona.name}</div>
                <div className="text-[10px] text-[#B8C9D9]">{activePersona.role}</div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-[#B8C9D9] hidden sm:block" />
            </button>

            {personaMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-72 bg-white border border-[#DDE2E8] rounded-lg shadow-xl py-1.5 z-50 text-[#152232]"
              >
                <div className="px-3.5 py-2 border-b border-[#EDF1F5]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6A7B8E]">
                    Switch Active SAP Role Persona
                  </div>
                </div>
                {USER_ROLES.map((role) => {
                  const persona = getPersonaForRole(role);
                  const selected = role === activeRole;
                  return (
                    <button
                      key={role}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setActiveRole(role);
                        setPersonaMenuOpen(false);
                        notify(
                          'info',
                          `Switched Role to ${persona.name}`,
                          `Active SAP persona is now ${persona.role}.`
                        );
                      }}
                      className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                        selected ? 'bg-[#EBF4FF]' : 'hover:bg-[#F4F6F9]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                            selected
                              ? 'bg-[#006CE0] text-white'
                              : 'bg-[#EBF4FF] text-[#006CE0]'
                          }`}
                        >
                          {persona.initials}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#152232] truncate">
                            {persona.name}
                          </div>
                          <div className="text-[11px] text-[#5A6B7C] truncate">{persona.role}</div>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#006CE0] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Mobile Sidebar Overlay */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 bg-[#152232]/45 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Left-Side SAP Horizon Grouped Navigation Rail */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 w-60 bg-white border-r border-[#E2E7EE] flex flex-col transition-transform duration-150 ease-out lg:translate-x-0 lg:static lg:shrink-0 no-print ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="lg:hidden h-12 px-4 flex items-center justify-between border-b border-[#EDF1F5] bg-[#283848] text-white">
            <span className="text-xs font-semibold">SAP FICO Navigation</span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-1 text-[#D1DCE5] hover:text-white cursor-pointer"
              aria-label="Close navigation menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Grouped Navigation Menu */}
          <nav className="flex-1 overflow-y-auto py-2 px-2.5" aria-label="Main navigation">
            {NAV_GROUPS.map((group, groupIdx) => (
              <div key={group.heading} className={groupIdx > 0 ? 'mt-4' : 'mt-1'}>
                <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#6A7B8E]">
                  {group.heading}
                </div>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectNav(item.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-xs transition-colors whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-[#EBF4FF] text-[#006CE0] font-semibold'
                            : 'text-[#2D3E50] font-medium hover:bg-[#F4F6F9] hover:text-[#152232]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? 'text-[#006CE0]' : 'text-[#5A6B7C]'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span
                          className={`font-mono text-[10px] shrink-0 ${
                            isActive ? 'text-[#006CE0]' : 'text-[#8C9CAE]'
                          }`}
                        >
                          {item.tcode}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Clean Academic Footer matching Reference Screenshots */}
          <div className="px-4 py-3.5 border-t border-[#EDF1F5] bg-white">
            <div className="font-mono text-[10px] font-semibold text-[#152232]">
              {companyCode} · Ledger 0L · INR
            </div>
            <p className="text-[10px] text-[#6B7C8E] leading-relaxed mt-1">
              Academic simulation inspired by SAP S/4HANA FICO for Orane Enterprises. Not an
              official SAP product.
            </p>
          </div>
        </aside>

        {/* Main Content Canvas */}
        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto min-w-0">
          {children}
        </main>
      </div>

      {/* Global SAP FB03 Accounting Document Viewer Modal */}
      <Modal
        open={Boolean(inspectedEntry)}
        onClose={() => {
          setReverseOpen(false);
          closeDocumentViewer();
        }}
        title={
          inspectedEntry ? `Display Accounting Document — ${inspectedEntry.documentNumber}` : ''
        }
        subtitle={
          inspectedEntry
            ? `FB03 · ${inspectedEntry.transactionType} · Module ${inspectedEntry.module} · CoCd ${companyCode} · Posted by ${getPersonaForRole(inspectedEntry.createdBy).name} (${inspectedEntry.createdBy})`
            : ''
        }
        maxWidth="max-w-4xl"
      >
        {inspectedEntry && (
          <div className="space-y-5">
            {/* 5-Column Metadata Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 px-4 py-3 bg-[#F8FAFC] border border-[#E2E7EE] rounded-lg text-xs">
              <div>
                <div className="text-[11px] text-[#5A6B7C]">Posting Date</div>
                <div className="font-mono font-semibold text-[#152232] mt-0.5">
                  {formatDateIN(inspectedEntry.postingDate)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#5A6B7C]">Document Date</div>
                <div className="font-mono font-semibold text-[#152232] mt-0.5">
                  {formatDateIN(inspectedEntry.documentDate)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#5A6B7C]">Ledger / Currency</div>
                <div className="font-mono font-semibold text-[#152232] mt-0.5">0L · INR (₹)</div>
              </div>
              <div>
                <div className="text-[11px] text-[#5A6B7C]">Posting Status</div>
                <div className="mt-0.5">
                  <StatusText status={inspectedEntry.status} />
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#5A6B7C]">Document Total</div>
                <div className="font-mono font-bold tabular-nums text-[#152232] mt-0.5">
                  {formatINR(inspectedEntry.totalDebit)}
                </div>
              </div>
            </div>

            {/* Header Text & Reference */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs px-1">
              <div>
                <span className="text-[#5A6B7C]">Document Header Text: </span>
                <span className="text-[#152232] font-medium">{inspectedEntry.description}</span>
              </div>
              <div className="font-mono text-[11px] text-[#5A6B7C] shrink-0">
                Ref: <span className="text-[#152232] font-semibold">{inspectedEntry.referenceNumber}</span>
              </div>
            </div>

            {(inspectedEntry.reversedByDocumentNumber || inspectedEntry.reversalOfDocumentNumber) && (
              <div className="text-xs px-3 py-2 rounded-md bg-[#FAFBFD] border border-[#E2E7EE]">
                {inspectedEntry.reversedByDocumentNumber && (
                  <div className="text-[#C81E1E]">
                    Reversed by document{' '}
                    <button
                      type="button"
                      onClick={() => openDocumentViewer(inspectedEntry.reversedByDocumentNumber!)}
                      className="font-mono font-semibold underline cursor-pointer"
                    >
                      {inspectedEntry.reversedByDocumentNumber}
                    </button>
                  </div>
                )}
                {inspectedEntry.reversalOfDocumentNumber && (
                  <div className="text-[#006CE0]">
                    Contra reversal of original document{' '}
                    <button
                      type="button"
                      onClick={() => openDocumentViewer(inspectedEntry.reversalOfDocumentNumber!)}
                      className="font-mono font-semibold underline cursor-pointer"
                    >
                      {inspectedEntry.reversalOfDocumentNumber}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Line Item Table */}
            <div className="border border-[#DDE2E8] rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#DDE2E8] text-[11px] font-semibold text-[#5A6B7C]">
                    <th className="py-2.5 px-3">Item</th>
                    <th className="py-2.5 px-3">PK</th>
                    <th className="py-2.5 px-3">G/L Account</th>
                    <th className="py-2.5 px-3">Account Description</th>
                    <th className="py-2.5 px-3">Cost Ctr</th>
                    <th className="py-2.5 px-3">Item Text</th>
                    <th className="py-2.5 px-3 text-right">Debit (₹)</th>
                    <th className="py-2.5 px-3 text-right">Credit (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1F5]">
                  {inspectedEntry.lines.map((ln, index) => (
                    <tr key={ln.id} className="hover:bg-[#FAFBFD]">
                      <td className="py-2.5 px-3 font-mono text-[#6B7C8E]">
                        {String(index + 1).padStart(3, '0')}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#5A6B7C]">
                        {ln.debit > 0 ? '40' : '50'}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#006CE0]">
                        {ln.accountCode}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#152232]">{ln.accountName}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#5A6B7C]">
                        {ln.costCentreName ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#5A6B7C] max-w-[200px] truncate">
                        {ln.narration}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#152232]">
                        {ln.debit > 0 ? formatINR(ln.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#152232]">
                        {ln.credit > 0 ? formatINR(ln.credit) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#F8FAFC] border-t border-[#DDE2E8] font-semibold">
                    <td colSpan={6} className="py-2.5 px-3">
                      <span className="inline-flex items-center gap-1.5 text-[#107E3E] text-xs">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Document Balance Verified (PK 40 Debit = PK 50 Credit)</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#152232]">
                      {formatINR(inspectedEntry.totalDebit)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#152232]">
                      {formatINR(inspectedEntry.totalCredit)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* AI Document Explanation Panel */}
            {docExplainError && <ErrorBanner message={docExplainError} />}
            {docExplanation && (
              <div className="bg-[#F2F7FE] border border-[#C6DDFB] rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0052B4]">
                    <Sparkles className="w-3.5 h-3.5 text-[#006CE0]" />
                    <span>AI Accounting Explanation ({inspectedEntry.documentNumber})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDocExplanation(null)}
                    className="p-0.5 text-[#5A6B7C] hover:text-[#152232] cursor-pointer"
                    aria-label="Close AI explanation"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-[#152232] leading-relaxed">
                  {docExplanation.plainEnglishSummary}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px]">
                  <div className="bg-white border border-[#D8E8FC] rounded p-2.5">
                    <div className="font-semibold text-[#0052B4] mb-0.5">P&amp;L Impact</div>
                    <div className="text-[#2D3E50] leading-relaxed">{docExplanation.pnlImpact}</div>
                  </div>
                  <div className="bg-white border border-[#D8E8FC] rounded p-2.5">
                    <div className="font-semibold text-[#0052B4] mb-0.5">Balance Sheet Impact</div>
                    <div className="text-[#2D3E50] leading-relaxed">
                      {docExplanation.balanceSheetImpact}
                    </div>
                  </div>
                  <div className="bg-white border border-[#D8E8FC] rounded p-2.5">
                    <div className="font-semibold text-[#0052B4] mb-0.5">GST / Control / CO Note</div>
                    <div className="text-[#2D3E50] leading-relaxed">
                      {docExplanation.taxAndCostCentreNote}
                    </div>
                  </div>
                </div>
                {docExplanation.auditChecklist.length > 0 && (
                  <div className="pt-2 border-t border-[#D8E8FC]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#5A6B7C] mb-1">
                      Audit Verification Points
                    </div>
                    <ul className="text-[11px] text-[#152232] space-y-0.5 list-disc pl-4">
                      {docExplanation.auditChecklist.map((pt, i) => (
                        <li key={i}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {!reverseOpen && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EDF1F5]">
                <div className="flex items-center gap-2">
                  {inspectedEntry.status === 'Posted' && (
                    <button
                      type="button"
                      onClick={() => {
                        setReverseError(null);
                        setReversalDate(getTodayISO());
                        setReverseOpen(true);
                      }}
                      className="px-3.5 py-2 text-xs font-medium text-[#C81E1E] bg-white border border-[#F5C2C7] hover:bg-[#FDF2F2] rounded-md flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reverse Document (FB08)</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void handleExplainDocument()}
                    disabled={docExplainLoading}
                    className="px-3.5 py-2 text-xs font-medium text-[#006CE0] bg-[#EBF4FF] border border-[#BBD9FB] hover:bg-[#DCEBFF] rounded-md inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {docExplainLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{docExplainLoading ? 'Explaining...' : 'AI Explain Entry'}</span>
                  </button>
                  {db && (
                    <button
                      type="button"
                      onClick={() =>
                        openPrintPreview(buildAccountingDocumentPrintJob(db, inspectedEntry))
                      }
                      className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 text-[#006CE0]" />
                      <span>Print Voucher</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReverseOpen(false);
                      closeDocumentViewer();
                    }}
                    className="px-4 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {reverseOpen && (
              <form
                onSubmit={handleReverseFromInspector}
                className="p-4 bg-[#F8FAFC] border border-[#DDE2E8] rounded-lg space-y-3"
              >
                <div className="text-xs font-semibold text-[#152232]">
                  Reverse Accounting Document {inspectedEntry.documentNumber} (FB08)
                </div>
                <ErrorBanner message={reverseError} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#152232] mb-1">
                      Reversal Posting Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={reversalDate}
                      onChange={(e) => setReversalDate(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-[#DDE2E8] rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#152232] mb-1">
                      Reversal Reason *
                    </label>
                    <input
                      type="text"
                      required
                      value={reversalReason}
                      onChange={(e) => setReversalReason(e.target.value)}
                      placeholder="e.g., 01 Reversal in current period"
                      className="w-full px-3 py-1.5 text-xs border border-[#DDE2E8] rounded-md bg-white"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReverseOpen(false)}
                    className="px-3 py-1.5 text-xs text-[#2D3E50] bg-white border border-[#DDE2E8] rounded-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={reversing}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#C81E1E] hover:bg-[#A61717] rounded-md disabled:opacity-50 cursor-pointer"
                  >
                    {reversing ? 'Posting Reversal...' : 'Post Reversal (FB08)'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      <PrintPreviewModal />
      <AiCopilotDrawer />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
