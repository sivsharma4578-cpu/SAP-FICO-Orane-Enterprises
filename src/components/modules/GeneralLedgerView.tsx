import React, { useMemo, useState } from 'react';
import {
  Bot,
  Download,
  Edit3,
  Eye,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import type { JournalEntry, JournalLineInput } from '../../types/fico';
import { downloadCSV, formatDateIN, formatINR, getTodayISO, round2 } from '../../utils/format';
import { buildAccountingDocumentPrintJob } from '../../utils/printEngine';
import { computeAccountBalances } from '../../utils/reportsEngine';
import {
  EmptyState,
  ErrorBanner,
  Modal,
  PageHeaderBand,
  StatusText,
  UnderlineTabs,
} from '../ui/FioriPrimitives';

interface EditableLine {
  accountCode: string;
  debit: string;
  credit: string;
  costCentreId: string;
  narration: string;
}

const makeBlankLines = (): EditableLine[] => [
  { accountCode: '6005', debit: '', credit: '', costCentreId: '', narration: '' },
  { accountCode: '1001', debit: '', credit: '', costCentreId: '', narration: '' },
];

export function GeneralLedgerView() {
  const { db, activeRole, openPrintPreview, applyServerData, notify } = useFico();

  const [activeTab, setActiveTab] = useState<'entries' | 'balances'>('entries');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  // Create / Edit Journal Entry Modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [postingDate, setPostingDate] = useState(getTodayISO());
  const [documentDate, setDocumentDate] = useState(getTodayISO());
  const [referenceNumber, setReferenceNumber] = useState('');
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<EditableLine[]>(makeBlankLines);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiRationale, setAiRationale] = useState<string | null>(null);

  // Detail & Reversal Modal state
  const [selectedEntry, setSelectedEntry] = useState<JournalEntry | null>(null);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reversalDate, setReversalDate] = useState(getTodayISO());
  const [reversalReason, setReversalReason] = useState('');
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reversing, setReversing] = useState(false);

  const accountBalances = useMemo(() => (db ? computeAccountBalances(db) : {}), [db]);

  const filteredEntries = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.journalEntries.filter((je) => {
      if (statusFilter !== 'All' && je.status !== statusFilter) return false;
      if (fromDate && je.postingDate < fromDate) return false;
      if (toDate && je.postingDate > toDate) return false;
      if (accountFilter && !je.lines.some((l) => l.accountCode === accountFilter)) return false;
      if (q) {
        const matchesHeader =
          je.documentNumber.toLowerCase().includes(q) ||
          je.referenceNumber.toLowerCase().includes(q) ||
          je.description.toLowerCase().includes(q) ||
          je.transactionType.toLowerCase().includes(q);
        const matchesLine = je.lines.some(
          (l) =>
            l.accountCode.toLowerCase().includes(q) ||
            l.accountName.toLowerCase().includes(q) ||
            l.narration.toLowerCase().includes(q)
        );
        if (!matchesHeader && !matchesLine) return false;
      }
      return true;
    });
  }, [db, search, fromDate, toDate, accountFilter, statusFilter]);

  const summary = useMemo(() => {
    if (!db) return { postedCount: 0, draftCount: 0, totalDebit: 0, totalCredit: 0 };
    const posted = db.journalEntries.filter((e) => e.status === 'Posted' || e.status === 'Reversed');
    return {
      postedCount: posted.length,
      draftCount: db.journalEntries.filter((e) => e.status === 'Draft').length,
      totalDebit: round2(posted.reduce((s, e) => s + e.totalDebit, 0)),
      totalCredit: round2(posted.reduce((s, e) => s + e.totalCredit, 0)),
    };
  }, [db]);

  const editorTotals = useMemo(() => {
    const dr = round2(lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
    const cr = round2(lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
    return { dr, cr, diff: round2(dr - cr) };
  }, [lines]);

  if (!db) return null;

  const openNewEntry = () => {
    setEditingEntryId(null);
    setPostingDate(getTodayISO());
    setDocumentDate(getTodayISO());
    setReferenceNumber('');
    setDescription('');
    setLines(makeBlankLines());
    setFormError(null);
    setAiPrompt('');
    setAiRationale(null);
    setEditorOpen(true);
  };

  const handleAiDraftJournal = async (overridePrompt?: string) => {
    const promptToUse = (overridePrompt ?? aiPrompt).trim();
    if (!promptToUse || aiDrafting) return;
    if (overridePrompt) setAiPrompt(overridePrompt);
    setFormError(null);
    setAiRationale(null);
    setAiDrafting(true);
    try {
      const res = await ficoApi.draftAiJournal(promptToUse);
      const d = res.draft;
      setPostingDate(d.postingDate);
      setDocumentDate(d.documentDate);
      setReferenceNumber(d.referenceNumber);
      setDescription(d.description);
      setLines(
        d.lines.map((l) => ({
          accountCode: l.accountCode,
          debit: l.debit > 0 ? String(l.debit) : '',
          credit: l.credit > 0 ? String(l.credit) : '',
          costCentreId: l.costCentreId ?? '',
          narration: l.narration,
        }))
      );
      setAiRationale(d.rationale);
      notify(
        'success',
        'AI Balanced Draft Generated',
        'Review the suggested GL accounts, amounts, and cost centre before posting.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI journal draft.';
      setFormError(msg);
      notify('error', 'AI Draft Failed', msg);
    } finally {
      setAiDrafting(false);
    }
  };

  const openEditDraft = (entry: JournalEntry) => {
    setEditingEntryId(entry.id);
    setPostingDate(entry.postingDate);
    setDocumentDate(entry.documentDate);
    setReferenceNumber(entry.referenceNumber);
    setDescription(entry.description);
    setLines(
      entry.lines.map((l) => ({
        accountCode: l.accountCode,
        debit: l.debit > 0 ? String(l.debit) : '',
        credit: l.credit > 0 ? String(l.credit) : '',
        costCentreId: l.costCentreId ?? '',
        narration: l.narration,
      }))
    );
    setFormError(null);
    setEditorOpen(true);
  };

  const updateLine = (idx: number, field: keyof EditableLine, value: string) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, [field]: value } : l)));
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      { accountCode: '1001', debit: '', credit: '', costCentreId: '', narration: '' },
    ]);
  };

  const removeLine = (idx: number) => {
    if (lines.length <= 2) return;
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const submitJournal = async (targetStatus: 'Draft' | 'Posted') => {
    setFormError(null);
    setSubmitting(true);
    try {
      const payloadLines: JournalLineInput[] = lines.map((l) => ({
        accountCode: l.accountCode,
        debit: l.debit.trim() === '' ? 0 : Number(l.debit),
        credit: l.credit.trim() === '' ? 0 : Number(l.credit),
        costCentreId: l.costCentreId || undefined,
        narration: l.narration.trim() || description.trim(),
      }));

      if (editingEntryId) {
        const res = await ficoApi.updateDraftJournalEntry(editingEntryId, {
          postingDate,
          documentDate,
          referenceNumber,
          description,
          lines: payloadLines,
          status: targetStatus,
          createdBy: activeRole,
        });
        applyServerData(res.data);
        notify(
          'success',
          targetStatus === 'Posted' ? 'Draft Posted to General Ledger' : 'Draft Updated',
          `Document ${res.entry.documentNumber} saved and synchronized with financial reports.`
        );
      } else {
        const res = await ficoApi.createJournalEntry({
          postingDate,
          documentDate,
          referenceNumber,
          description,
          lines: payloadLines,
          status: targetStatus,
          createdBy: activeRole,
        });
        applyServerData(res.data);
        notify(
          'success',
          targetStatus === 'Posted' ? 'Journal Entry Posted' : 'Draft Saved',
          `Document ${res.entry.documentNumber} recorded in the General Ledger.`
        );
      }
      setEditorOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Journal validation failed.';
      setFormError(msg);
      notify('error', 'Journal Entry Rejected', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    setReverseError(null);
    setReversing(true);
    try {
      const res = await ficoApi.reverseJournalEntry(selectedEntry.id, {
        reversalDate,
        reason: reversalReason.trim() || 'Adjustment / Correction Reversal',
        createdBy: activeRole,
      });
      applyServerData(res.data);
      notify(
        'success',
        'Reversal Entry Posted',
        `Document ${selectedEntry.documentNumber} reversed by ${res.reversal.documentNumber}.`
      );
      setReverseOpen(false);
      setSelectedEntry(null);
      setReversalReason('');
    } catch (err) {
      setReverseError(err instanceof Error ? err.message : 'Reversal failed.');
    } finally {
      setReversing(false);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Document Number',
      'Posting Date',
      'Document Date',
      'Reference',
      'Module',
      'Type',
      'Description',
      'Account Code',
      'Account Name',
      'Cost Centre',
      'Debit (INR)',
      'Credit (INR)',
      'Status',
      'Created By',
    ];
    const rows: (string | number)[][] = [];
    for (const je of filteredEntries) {
      for (const ln of je.lines) {
        rows.push([
          je.documentNumber,
          formatDateIN(je.postingDate),
          formatDateIN(je.documentDate),
          je.referenceNumber,
          je.module,
          je.transactionType,
          je.description,
          ln.accountCode,
          ln.accountName,
          ln.costCentreName ?? '',
          ln.debit.toFixed(2),
          ln.credit.toFixed(2),
          je.status,
          je.createdBy,
        ]);
      }
    }
    downloadCSV('orane_general_ledger.csv', headers, rows);
  };

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['FB50', 'FBL3N']}
        breadcrumb={`Financial Accounting · General Ledger (Ledger 0L) · CoCd ${db.settings.companyCode}`}
        title="General Ledger — Journal Entries & Account Balances"
        subtitle="Central double-entry accounting book governing all financial postings, FB08 reversals, and live G/L balances."
        actions={
          <>
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={openNewEntry}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>FB50 · Create Journal Entry</span>
            </button>
          </>
        }
        kpis={[
          {
            label: 'Posted Documents',
            value: String(summary.postedCount),
            subtext: `${summary.draftCount} draft entr${summary.draftCount === 1 ? 'y' : 'ies'} pending`,
          },
          {
            label: 'Cumulative Ledger Debits',
            value: formatINR(summary.totalDebit),
            subtext: 'All posted & reversal documents',
          },
          {
            label: 'Cumulative Ledger Credits',
            value: formatINR(summary.totalCredit),
            subtext: 'All posted & reversal documents',
          },
          {
            label: 'Double-Entry Equilibrium',
            value: Math.abs(summary.totalDebit - summary.totalCredit) < 0.01 ? 'Balanced' : 'Variance',
            subtext: `Difference: ${formatINR(Math.abs(summary.totalDebit - summary.totalCredit))}`,
            tone: Math.abs(summary.totalDebit - summary.totalCredit) < 0.01 ? 'positive' : 'negative',
          },
        ]}
      />

      <UnderlineTabs
        tabs={[
          { id: 'entries', label: `Journal Entries (${db.journalEntries.length})` },
          { id: 'balances', label: 'Account Debit / Credit Balances' },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'entries' ? (
        <>
          {/* Filter Bar */}
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-[#556B82] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search document #, reference, description, or account..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
              />
            </div>
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              aria-label="Filter by GL account"
              className="px-2.5 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="">All GL Accounts</option>
              {db.accounts.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.code} – {a.name}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From posting date"
                className="w-full px-2 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
              <span className="text-xs text-[#556B82]">–</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To posting date"
                className="w-full px-2 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="px-2.5 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="All">All Statuses</option>
              <option value="Posted">Posted</option>
              <option value="Draft">Draft</option>
              <option value="Reversed">Reversed</option>
            </select>
          </div>

          {/* Journal Entries Table */}
          {filteredEntries.length === 0 ? (
            <EmptyState
              title="No matching journal entries"
              description="Adjust your search or date filters, or post a new journal entry to the General Ledger."
              actionLabel="Create Journal Entry"
              onAction={openNewEntry}
            />
          ) : (
            <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                      <th className="py-3 px-4">Document #</th>
                      <th className="py-3 px-4">Posting Date</th>
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Module / Type</th>
                      <th className="py-3 px-4">Description</th>
                      <th className="py-3 px-4 text-right">Debit (INR)</th>
                      <th className="py-3 px-4 text-right">Credit (INR)</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAECEF] text-xs">
                    {filteredEntries.map((je) => (
                      <tr key={je.id} className="hover:bg-[#F9FAFB]">
                        <td className="py-3 px-4 font-mono font-semibold text-[#0064D9] whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedEntry(je)}
                            className="hover:underline cursor-pointer"
                          >
                            {je.documentNumber}
                          </button>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#556B82] whitespace-nowrap">
                          {formatDateIN(je.postingDate)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#354A5F] whitespace-nowrap">
                          {je.referenceNumber}
                        </td>
                        <td className="py-3 px-4 text-[#556B82] whitespace-nowrap">
                          <span className="font-mono font-medium text-[#1D2D3E]">{je.module}</span>
                          <span className="mx-1 text-[#CBD5E1]">·</span>
                          <span>{je.transactionType}</span>
                        </td>
                        <td className="py-3 px-4 text-[#1D2D3E] max-w-xs truncate">
                          {je.description}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#1D2D3E] whitespace-nowrap">
                          {formatINR(je.totalDebit)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#1D2D3E] whitespace-nowrap">
                          {formatINR(je.totalCredit)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusText status={je.status} />
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedEntry(je)}
                              className="text-[#0064D9] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            {je.status === 'Draft' && (
                              <button
                                type="button"
                                onClick={() => openEditDraft(je)}
                                className="text-[#B45309] hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit Draft</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        /* Live GL Account Debit & Credit Balances Table */
        <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                  <th className="py-3 px-4">Account Code</th>
                  <th className="py-3 px-4">Account Name</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Total Debit</th>
                  <th className="py-3 px-4 text-right">Total Credit</th>
                  <th className="py-3 px-4 text-right">Closing Debit</th>
                  <th className="py-3 px-4 text-right">Closing Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECEF] text-xs">
                {db.accounts
                  .filter((a) => {
                    const b = accountBalances[a.code];
                    return b && (b.totalDebit > 0 || b.totalCredit > 0);
                  })
                  .map((a) => {
                    const b = accountBalances[a.code];
                    return (
                      <tr key={a.code} className="hover:bg-[#F9FAFB]">
                        <td className="py-3 px-4 font-mono font-semibold text-[#1D2D3E]">
                          {a.code}
                        </td>
                        <td className="py-3 px-4 font-medium text-[#1D2D3E]">{a.name}</td>
                        <td className="py-3 px-4 text-[#556B82]">{a.type}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatINR(b.totalDebit)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatINR(b.totalCredit)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                          {b.netDebit > 0 ? formatINR(b.netDebit) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                          {b.netCredit > 0 ? formatINR(b.netCredit) : '—'}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Journal Entry Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingEntryId ? 'Edit Draft Journal Entry' : 'Post General Ledger Journal Entry'}
        subtitle="Double-entry validation enforced: Total Debit must equal Total Credit before posting"
        maxWidth="max-w-4xl"
      >
        <div className="space-y-5">
          <ErrorBanner message={formError} />

          {/* AI Natural-Language Journal Composer */}
          {!editingEntryId && (
            <div className="bg-[#F5F9FF] border border-[#C6DDFB] rounded-md p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1D2D3E]">
                <Bot className="w-4 h-4 text-[#0064D9]" />
                <span>AI Journal Entry Assistant</span>
                <span className="text-[11px] font-normal text-[#556B82]">
                  — Describe a business event in plain English to draft balanced GL lines
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAiDraftJournal();
                    }
                  }}
                  placeholder='e.g., Paid ₹45,000 from HDFC Bank for Q3 marketing campaign under Sales & Marketing'
                  className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#C6DDFB] rounded-md focus:outline-none focus:border-[#0064D9]"
                />
                <button
                  type="button"
                  disabled={aiDrafting || !aiPrompt.trim()}
                  onClick={() => void handleAiDraftJournal()}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                >
                  {aiDrafting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Bot className="w-3.5 h-3.5" />
                  )}
                  <span>{aiDrafting ? 'Drafting...' : 'Draft with AI'}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5A6B7C] mr-0.5">
                  Try:
                </span>
                {[
                  {
                    label: 'Marketing Campaign ₹45K',
                    prompt:
                      'Paid ₹45,000 from HDFC Bank for Q3 digital marketing campaign under Marketing cost centre',
                  },
                  {
                    label: 'Office Rent ₹1.2L',
                    prompt:
                      'Paid monthly Mumbai office rent ₹1,20,000 from HDFC Bank charged to Administration cost centre',
                  },
                  {
                    label: 'Bank Transfer ₹2.5L',
                    prompt:
                      'Inter-bank treasury transfer of ₹2,50,000 from ICICI Bank to HDFC Bank current account',
                  },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    disabled={aiDrafting}
                    onClick={() => void handleAiDraftJournal(chip.prompt)}
                    className="px-2.5 py-1 text-[11px] text-[#0052B4] bg-white border border-[#C6DDFB] hover:bg-[#EBF4FF] rounded transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              {aiRationale && (
                <div className="text-[11px] text-[#107E3E] bg-white border border-[#B7E4C7] rounded px-3 py-2">
                  <strong className="text-[#152232]">Accounting Rationale:</strong> {aiRationale}
                </div>
              )}
            </div>
          )}

          {/* Header Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Posting Date *
              </label>
              <input
                type="date"
                value={postingDate}
                onChange={(e) => setPostingDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Document Date *
              </label>
              <input
                type="date"
                value={documentDate}
                onChange={(e) => setDocumentDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Reference Number
              </label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
              Document Description *
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Accrued audit advisory fees for Q3 FY 2026-27"
              className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
            />
          </div>

          {/* Journal Lines Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#1D2D3E]">Journal Lines</span>
              <button
                type="button"
                onClick={addLine}
                className="text-xs font-medium text-[#0064D9] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Line</span>
              </button>
            </div>

            <div className="border border-[#D9DDE3] rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-2 px-3 min-w-[210px]">GL Account *</th>
                    <th className="py-2 px-2 min-w-[140px]">Cost Centre</th>
                    <th className="py-2 px-2 w-32 text-right">Debit (₹)</th>
                    <th className="py-2 px-2 w-32 text-right">Credit (₹)</th>
                    <th className="py-2 px-2 min-w-[160px]">Narration</th>
                    <th className="py-2 px-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  {lines.map((line, idx) => (
                    <tr key={idx}>
                      <td className="p-2">
                        <select
                          value={line.accountCode}
                          onChange={(e) => updateLine(idx, 'accountCode', e.target.value)}
                          className="w-full px-2 py-1.5 text-xs border border-[#D9DDE3] rounded bg-white"
                        >
                          {db.accounts.map((a) => (
                            <option key={a.code} value={a.code}>
                              {a.code} – {a.name}
                              {a.status === 'Inactive' ? ' [INACTIVE]' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <select
                          value={line.costCentreId}
                          onChange={(e) => updateLine(idx, 'costCentreId', e.target.value)}
                          className="w-full px-2 py-1.5 text-xs border border-[#D9DDE3] rounded bg-white"
                        >
                          <option value="">None</option>
                          {db.costCentres.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code} ({c.department})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={line.debit}
                          onChange={(e) => updateLine(idx, 'debit', e.target.value)}
                          placeholder="0.00"
                          className="w-full px-2 py-1.5 text-xs font-mono tabular-nums text-right border border-[#D9DDE3] rounded"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={line.credit}
                          onChange={(e) => updateLine(idx, 'credit', e.target.value)}
                          placeholder="0.00"
                          className="w-full px-2 py-1.5 text-xs font-mono tabular-nums text-right border border-[#D9DDE3] rounded"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={line.narration}
                          onChange={(e) => updateLine(idx, 'narration', e.target.value)}
                          placeholder="Line narration"
                          className="w-full px-2 py-1.5 text-xs border border-[#D9DDE3] rounded"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeLine(idx)}
                          disabled={lines.length <= 2}
                          aria-label="Remove line"
                          className="p-1 text-[#556B82] hover:text-[#BB0000] disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#FAFBFD] border-t border-[#D9DDE3] text-xs font-semibold">
                    <td colSpan={2} className="py-2.5 px-3 text-[#556B82]">
                      Double-Entry Balance Check:{' '}
                      <span
                        className={
                          Math.abs(editorTotals.diff) < 0.005 && editorTotals.dr > 0
                            ? 'text-[#107E3E]'
                            : 'text-[#BB0000]'
                        }
                      >
                        {Math.abs(editorTotals.diff) < 0.005 && editorTotals.dr > 0
                          ? 'Balanced'
                          : `Out of balance by ${formatINR(Math.abs(editorTotals.diff))}`}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#1D2D3E]">
                      {formatINR(editorTotals.dr)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#1D2D3E]">
                      {formatINR(editorTotals.cr)}
                    </td>
                    <td colSpan={2}></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[#EDF1F5]">
            <button
              type="button"
              onClick={() => {
                setReferenceNumber('');
                setDescription('');
                setLines(makeBlankLines());
                setAiPrompt('');
                setAiRationale(null);
                setFormError(null);
              }}
              className="text-xs font-medium text-[#5A6B7C] hover:text-[#152232] underline cursor-pointer"
            >
              Clear Form
            </button>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#2D3E50] bg-white border border-[#DDE2E8] rounded-md hover:bg-[#F4F6F9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitJournal('Draft')}
                className="px-4 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md disabled:opacity-50 cursor-pointer"
              >
                Save as Draft
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitJournal('Posted')}
                className="px-4 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Validating & Posting...' : 'Validate & Post Journal Entry'}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* View Document Details Modal */}
      <Modal
        open={Boolean(selectedEntry)}
        onClose={() => {
          setSelectedEntry(null);
          setReverseOpen(false);
        }}
        title={selectedEntry ? `Accounting Document ${selectedEntry.documentNumber}` : ''}
        subtitle={
          selectedEntry
            ? `${selectedEntry.transactionType} · Module ${selectedEntry.module} · Created by ${selectedEntry.createdBy}`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {selectedEntry && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-[#EAECEF] text-xs">
              <div>
                <div className="text-[#556B82]">Posting Date</div>
                <div className="font-mono font-medium text-[#1D2D3E] mt-0.5">
                  {formatDateIN(selectedEntry.postingDate)}
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Document Date</div>
                <div className="font-mono font-medium text-[#1D2D3E] mt-0.5">
                  {formatDateIN(selectedEntry.documentDate)}
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Reference</div>
                <div className="font-mono font-medium text-[#1D2D3E] mt-0.5">
                  {selectedEntry.referenceNumber}
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Status</div>
                <div className="mt-0.5">
                  <StatusText status={selectedEntry.status} />
                </div>
              </div>
            </div>

            <div className="text-xs">
              <span className="text-[#556B82]">Description: </span>
              <span className="text-[#1D2D3E] font-medium">{selectedEntry.description}</span>
              {selectedEntry.reversedByDocumentNumber && (
                <div className="mt-1 text-[#BB0000]">
                  Reversed by accounting document{' '}
                  <span className="font-mono font-semibold">
                    {selectedEntry.reversedByDocumentNumber}
                  </span>
                </div>
              )}
              {selectedEntry.reversalOfDocumentNumber && (
                <div className="mt-1 text-[#0064D9]">
                  Offsetting reversal of original document{' '}
                  <span className="font-mono font-semibold">
                    {selectedEntry.reversalOfDocumentNumber}
                  </span>
                </div>
              )}
            </div>

            <div className="border border-[#D9DDE3] rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-2.5 px-3">Account</th>
                    <th className="py-2.5 px-3">Cost Centre</th>
                    <th className="py-2.5 px-3">Narration</th>
                    <th className="py-2.5 px-3 text-right">Debit (INR)</th>
                    <th className="py-2.5 px-3 text-right">Credit (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  {selectedEntry.lines.map((ln) => (
                    <tr key={ln.id}>
                      <td className="py-2.5 px-3">
                        <span className="font-mono font-semibold text-[#1D2D3E]">
                          {ln.accountCode}
                        </span>{' '}
                        <span className="text-[#354A5F]">{ln.accountName}</span>
                      </td>
                      <td className="py-2.5 px-3 text-[#556B82]">
                        {ln.costCentreName ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#556B82]">{ln.narration}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1D2D3E]">
                        {ln.debit > 0 ? formatINR(ln.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1D2D3E]">
                        {ln.credit > 0 ? formatINR(ln.credit) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#FAFBFD] border-t border-[#D9DDE3] font-semibold">
                    <td colSpan={3} className="py-2.5 px-3 text-[#556B82]">
                      Document Totals
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(selectedEntry.totalDebit)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatINR(selectedEntry.totalCredit)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Print Voucher & Reversal Controls */}
            {!reverseOpen && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAECEF]">
                <span className="text-[11px] text-[#556B82]">
                  {selectedEntry.status === 'Posted'
                    ? 'Posted entries are immutable for audit integrity. Post a reversal entry to correct.'
                    : `Document Status: ${selectedEntry.status}`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openPrintPreview(buildAccountingDocumentPrintJob(db, selectedEntry))
                    }
                    className="px-3.5 py-2 text-xs font-medium text-[#1D2D3E] bg-white border border-[#D9DDE3] hover:bg-[#F5F6F7] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#0064D9]" />
                    <span>Print Voucher</span>
                  </button>
                  {selectedEntry.status === 'Posted' && (
                    <button
                      type="button"
                      onClick={() => {
                        setReverseError(null);
                        setReversalDate(getTodayISO());
                        setReverseOpen(true);
                      }}
                      className="px-3.5 py-2 text-xs font-medium text-[#BB0000] bg-white border border-[#F5C2C7] hover:bg-[#FDF2F2] rounded-md flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Post Reversal Entry</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {reverseOpen && (
              <form
                onSubmit={handleReverse}
                className="p-4 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md space-y-3"
              >
                <div className="text-xs font-semibold text-[#1D2D3E]">
                  Confirm Accounting Reversal for {selectedEntry.documentNumber}
                </div>
                <ErrorBanner message={reverseError} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                      Reversal Posting Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={reversalDate}
                      onChange={(e) => setReversalDate(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-[#D9DDE3] rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                      Reversal Reason *
                    </label>
                    <input
                      type="text"
                      required
                      value={reversalReason}
                      onChange={(e) => setReversalReason(e.target.value)}
                      placeholder="e.g., Incorrect GL account or amount adjustment"
                      className="w-full px-3 py-1.5 text-xs border border-[#D9DDE3] rounded bg-white"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReverseOpen(false)}
                    className="px-3 py-1.5 text-xs text-[#354A5F] bg-white border border-[#D9DDE3] rounded cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={reversing}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#BB0000] hover:bg-[#990000] rounded disabled:opacity-50 cursor-pointer"
                  >
                    {reversing ? 'Posting Reversal...' : 'Confirm & Post Reversal'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
