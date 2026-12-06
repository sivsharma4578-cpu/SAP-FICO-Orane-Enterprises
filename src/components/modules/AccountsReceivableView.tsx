import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Bot,
  Check,
  Copy,
  Download,
  Edit3,
  FilePlus2,
  Loader2,
  Mail,
  Search,
  UserPlus,
} from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import type { Customer, CustomerInvoice, PaymentMode } from '../../types/fico';
import {
  addDaysISO,
  computeGstBreakdown,
  downloadCSV,
  formatDateIN,
  formatINR,
  getTodayISO,
  round2,
} from '../../utils/format';
import { AiSmartFillBar } from '../ui/AiAssistWidgets';
import {
  EmptyState,
  ErrorBanner,
  Modal,
  PageHeaderBand,
  StatusText,
  UnderlineTabs,
} from '../ui/FioriPrimitives';

type ARTab = 'invoices' | 'receipts' | 'customers' | 'summary';

const OUTPUT_TAX_CODES: { code: string; rate: number; label: string }[] = [
  { code: 'A0', rate: 0, label: 'A0 — Exempt / 0% Export' },
  { code: 'A1', rate: 5, label: 'A1 — Output GST 5%' },
  { code: 'A2', rate: 12, label: 'A2 — Output GST 12%' },
  { code: 'A3', rate: 18, label: 'A3 — Output GST 18% (Standard)' },
  { code: 'A4', rate: 28, label: 'A4 — Output GST 28%' },
];

export function AccountsReceivableView() {
  const { db, activeRole, applyServerData, notify, openDocumentViewer } = useFico();
  const [tab, setTab] = useState<ARTab>('invoices');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [customerFilter, setCustomerFilter] = useState('');

  // Customer Master Modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [cName, setCName] = useState('');
  const [cContact, setCContact] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cGstin, setCGstin] = useState('');
  const [cOpening, setCOpening] = useState('0');
  const [cCreditLimit, setCCreditLimit] = useState('1000000');
  const [custError, setCustError] = useState<string | null>(null);
  const [custSubmitting, setCustSubmitting] = useState(false);

  const [viewingCustomer, setViewingCustomer] = useState<Customer | null>(null);

  // Customer Invoice Modal
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [invNumber, setInvNumber] = useState('');
  const [invCustomerId, setInvCustomerId] = useState('');
  const [invDate, setInvDate] = useState(getTodayISO());
  const [invDueDate, setInvDueDate] = useState(getTodayISO());
  const [invRevAccount, setInvRevAccount] = useState('4001');
  const [invBaseAmount, setInvBaseAmount] = useState('');
  const [invTaxCode, setInvTaxCode] = useState('A3');
  const [invTaxAmount, setInvTaxAmount] = useState('0');
  const [invHsnSac, setInvHsnSac] = useState('998313');
  const [invDesc, setInvDesc] = useState('');
  const [invError, setInvError] = useState<string | null>(null);
  const [invSubmitting, setInvSubmitting] = useState(false);

  const [viewingInvoice, setViewingInvoice] = useState<CustomerInvoice | null>(null);

  // Customer Receipt Modal
  const [rctModalOpen, setRctModalOpen] = useState(false);
  const [rctInvoiceId, setRctInvoiceId] = useState('');
  const [rctDate, setRctDate] = useState(getTodayISO());
  const [rctAmount, setRctAmount] = useState('');
  const [rctBankCode, setRctBankCode] = useState('1002');
  const [rctMode, setRctMode] = useState<PaymentMode>('RTGS');
  const [rctRef, setRctRef] = useState('');
  const [rctNotes, setRctNotes] = useState('');
  const [rctError, setRctError] = useState<string | null>(null);
  const [rctSubmitting, setRctSubmitting] = useState(false);

  // AI Payment Collection Reminder Modal
  const [reminderInvoice, setReminderInvoice] = useState<CustomerInvoice | null>(null);
  const [reminderLoading, setReminderLoading] = useState(false);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [reminderDraft, setReminderDraft] = useState<{
    subject: string;
    emailBody: string;
    shortMessage: string;
    toneNote: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'email' | 'sms' | null>(null);

  const handleOpenAiReminder = async (inv: CustomerInvoice) => {
    setReminderInvoice(inv);
    setReminderDraft(null);
    setReminderError(null);
    setCopiedField(null);
    setReminderLoading(true);
    try {
      const res = await ficoApi.draftAiCollectionReminder(inv.id);
      setReminderDraft(res.reminder);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to draft payment reminder.';
      setReminderError(msg);
      notify('error', 'AI Reminder Unavailable', msg);
    } finally {
      setReminderLoading(false);
    }
  };

  const handleCopyText = async (text: string, field: 'email' | 'sms') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      notify('success', 'Copied to Clipboard', 'Payment follow-up message is ready to send.');
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      notify('error', 'Copy Failed', 'Please select and copy the text manually.');
    }
  };

  const today = getTodayISO();

  const metrics = useMemo(() => {
    if (!db) return null;
    const totalBilled = round2(db.customerInvoices.reduce((s, i) => s + i.totalAmount, 0));
    const totalCollected = round2(db.customerInvoices.reduce((s, i) => s + i.receivedAmount, 0));
    const outstanding = round2(db.customerInvoices.reduce((s, i) => s + i.outstandingAmount, 0));
    const overdueInvoices = db.customerInvoices.filter(
      (i) => i.outstandingAmount > 0.005 && i.dueDate < today
    );
    const overdueAmount = round2(overdueInvoices.reduce((s, i) => s + i.outstandingAmount, 0));
    return {
      totalBilled,
      totalCollected,
      outstanding,
      overdueCount: overdueInvoices.length,
      overdueAmount,
    };
  }, [db, today]);

  const customerBalances = useMemo(() => {
    if (!db) return [];
    return db.customers.map((c) => {
      const invs = db.customerInvoices.filter((i) => i.customerId === c.id);
      const totalBilled = round2(invs.reduce((s, i) => s + i.totalAmount, 0));
      const totalCollected = round2(invs.reduce((s, i) => s + i.receivedAmount, 0));
      const outstanding = round2(invs.reduce((s, i) => s + i.outstandingAmount, 0));
      const overdue = round2(
        invs
          .filter((i) => i.outstandingAmount > 0.005 && i.dueDate < today)
          .reduce((s, i) => s + i.outstandingAmount, 0)
      );
      return {
        customer: c,
        invoiceCount: invs.length,
        totalBilled,
        totalCollected,
        outstanding,
        overdue,
      };
    });
  }, [db, today]);

  const filteredInvoices = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.customerInvoices.filter((inv) => {
      if (customerFilter && inv.customerId !== customerFilter) return false;
      if (statusFilter === 'Overdue') {
        if (!(inv.outstandingAmount > 0.005 && inv.dueDate < today)) return false;
      } else if (statusFilter !== 'All' && inv.status !== statusFilter) {
        return false;
      }
      if (
        q &&
        !inv.invoiceNumber.toLowerCase().includes(q) &&
        !inv.customerName.toLowerCase().includes(q) &&
        !inv.description.toLowerCase().includes(q) &&
        !inv.documentNumber.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db, search, statusFilter, customerFilter, today]);

  const filteredCustomers = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.customers.filter((c) => {
      if (statusFilter === 'Active' || statusFilter === 'Inactive') {
        if (c.status !== statusFilter) return false;
      }
      if (
        q &&
        !c.id.toLowerCase().includes(q) &&
        !c.name.toLowerCase().includes(q) &&
        !c.gstin.toLowerCase().includes(q) &&
        !c.email.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db, search, statusFilter]);

  if (!db || !metrics) return null;

  const revenueAccounts = db.accounts.filter((a) => a.status === 'Active' && a.type === 'Revenue');
  const bankAccounts = db.accounts.filter(
    (a) => a.status === 'Active' && (a.subType === 'Bank' || a.subType === 'Cash')
  );
  const openInvoices = db.customerInvoices.filter((i) => i.outstandingAmount > 0.005);

  const openAddCustomer = () => {
    setEditingCustomer(null);
    setCName('');
    setCContact('');
    setCEmail('');
    setCAddress('');
    setCGstin('');
    setCOpening('0');
    setCCreditLimit('1000000');
    setCustError(null);
    setCustModalOpen(true);
  };

  const openEditCustomer = (c: Customer) => {
    setEditingCustomer(c);
    setCName(c.name);
    setCContact(c.contactNumber);
    setCEmail(c.email);
    setCAddress(c.address);
    setCGstin(c.gstin);
    setCOpening(String(c.openingBalance));
    setCCreditLimit(String(c.creditLimit));
    setCustError(null);
    setCustModalOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustError(null);
    setCustSubmitting(true);
    try {
      if (editingCustomer) {
        const res = await ficoApi.updateCustomer(editingCustomer.id, {
          name: cName,
          contactNumber: cContact,
          email: cEmail,
          address: cAddress,
          gstin: cGstin,
          openingBalance: Number(cOpening) || 0,
          creditLimit: Number(cCreditLimit) || 0,
        });
        applyServerData(res.data);
        notify('success', 'Customer Updated', `${cName} master record saved.`);
      } else {
        const res = await ficoApi.createCustomer({
          name: cName,
          contactNumber: cContact,
          email: cEmail,
          address: cAddress,
          gstin: cGstin,
          openingBalance: Number(cOpening) || 0,
          creditLimit: Number(cCreditLimit) || 500000,
        });
        applyServerData(res.data);
        notify('success', 'Customer Created', `${res.customer.id} – ${res.customer.name} added.`);
      }
      setCustModalOpen(false);
    } catch (err) {
      setCustError(err instanceof Error ? err.message : 'Unable to save customer.');
    } finally {
      setCustSubmitting(false);
    }
  };

  const handleToggleCustomerStatus = async (c: Customer) => {
    const next = c.status === 'Active' ? 'Inactive' : 'Active';
    try {
      const res = await ficoApi.updateCustomer(c.id, { status: next });
      applyServerData(res.data);
      notify('info', `Customer ${next}`, `${c.name} is now ${next}.`);
    } catch (err) {
      notify('error', 'Update Failed', err instanceof Error ? err.message : 'Failed.');
    }
  };

  const openCreateInvoice = () => {
    const firstActive = db.customers.find((c) => c.status === 'Active');
    const todayStr = getTodayISO();
    setInvCustomerId(firstActive?.id ?? '');
    setInvNumber('');
    setInvDate(todayStr);
    setInvDueDate(addDaysISO(todayStr, 30));
    setInvRevAccount('4001');
    setInvBaseAmount('');
    setInvTaxCode('A3');
    setInvTaxAmount('0');
    setInvHsnSac('998313');
    setInvDesc('');
    setInvError(null);
    setInvModalOpen(true);
  };

  const handleInvBaseChange = (val: string) => {
    setInvBaseAmount(val);
    const rate = OUTPUT_TAX_CODES.find((t) => t.code === invTaxCode)?.rate ?? 0;
    const baseNum = Number(val) || 0;
    setInvTaxAmount(baseNum > 0 ? String(round2((baseNum * rate) / 100)) : '0');
  };

  const handleInvTaxCodeChange = (code: string) => {
    setInvTaxCode(code);
    const rate = OUTPUT_TAX_CODES.find((t) => t.code === code)?.rate ?? 0;
    const baseNum = Number(invBaseAmount) || 0;
    setInvTaxAmount(baseNum > 0 ? String(round2((baseNum * rate) / 100)) : '0');
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setInvError(null);
    setInvSubmitting(true);
    try {
      const res = await ficoApi.createCustomerInvoice({
        invoiceNumber: invNumber,
        customerId: invCustomerId,
        invoiceDate: invDate,
        dueDate: invDueDate,
        description: invDesc,
        revenueAccountCode: invRevAccount,
        invoiceAmount: Number(invBaseAmount),
        taxAmount: Number(invTaxAmount) || 0,
        hsnSacCode: invHsnSac.trim() || '998313',
        createdBy: activeRole,
      });
      applyServerData(res.data);
      notify(
        'success',
        'Customer Invoice Posted to GL',
        `Invoice ${res.invoice.invoiceNumber} posted via ${res.journalEntry.documentNumber}.`
      );
      setInvModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invoice posting failed.';
      setInvError(msg);
      notify('error', 'Customer Invoice Rejected', msg);
    } finally {
      setInvSubmitting(false);
    }
  };

  const openReceiptModal = (inv?: CustomerInvoice) => {
    const target = inv ?? openInvoices[0];
    setRctInvoiceId(target?.id ?? '');
    setRctAmount(target ? String(target.outstandingAmount) : '');
    setRctDate(getTodayISO());
    setRctBankCode(bankAccounts[1]?.code ?? bankAccounts[0]?.code ?? '1002');
    setRctMode('RTGS');
    setRctRef('');
    setRctNotes('');
    setRctError(null);
    setRctModalOpen(true);
  };

  const handleRecordReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setRctError(null);
    setRctSubmitting(true);
    try {
      const res = await ficoApi.recordCustomerReceipt({
        invoiceId: rctInvoiceId,
        receiptDate: rctDate,
        amount: Number(rctAmount),
        bankAccountCode: rctBankCode,
        paymentMode: rctMode,
        receiptReference: rctRef,
        notes: rctNotes,
        createdBy: activeRole,
      });
      applyServerData(res.data);
      notify(
        'success',
        'Customer Receipt Posted',
        `Receipt ${res.receipt.receiptReference} posted via ${res.journalEntry.documentNumber}.`
      );
      setRctModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Receipt failed.';
      setRctError(msg);
      notify('error', 'Customer Receipt Rejected', msg);
    } finally {
      setRctSubmitting(false);
    }
  };

  const selectedRctInvoice = db.customerInvoices.find((i) => i.id === rctInvoiceId);
  const selectedInvCustomer = db.customers.find((c) => c.id === invCustomerId);
  const invBaseNum = Number(invBaseAmount) || 0;
  const invTaxNum = Number(invTaxAmount) || 0;
  const invTotalPreview = round2(invBaseNum + invTaxNum);
  const invGstPreview = computeGstBreakdown(
    invBaseNum,
    invTaxNum,
    selectedInvCustomer?.gstin,
    db.settings.gstin
  );

  const exportCustomerReportCSV = () => {
    downloadCSV(
      'orane_ar_customer_balances.csv',
      ['Customer ID', 'Customer Name', 'GSTIN', 'Credit Limit (INR)', 'Invoices', 'Total Billed (INR)', 'Collected (INR)', 'Outstanding (INR)', 'Overdue (INR)'],
      customerBalances.map((cb) => [
        cb.customer.id,
        cb.customer.name,
        cb.customer.gstin,
        cb.customer.creditLimit.toFixed(2),
        cb.invoiceCount,
        cb.totalBilled.toFixed(2),
        cb.totalCollected.toFixed(2),
        cb.outstanding.toFixed(2),
        cb.overdue.toFixed(2),
      ])
    );
  };

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['FB70', 'F-28', 'FBL5N']}
        breadcrumb={`Financial Accounting · Accounts Receivable (Control GL 1100) · CoCd ${db.settings.companyCode}`}
        title="Accounts Receivable — Customers, Billing & Collections"
        subtitle="Manage customer master records, issue GST-compliant revenue invoices, and record incoming bank collections linked to Ledger 0L."
        actions={
          <>
            <button
              type="button"
              onClick={openAddCustomer}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-[#5A6B7C]" />
              <span>Add Customer (XD01)</span>
            </button>
            <button
              type="button"
              onClick={openCreateInvoice}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>FB70 · Create Invoice</span>
            </button>
            <button
              type="button"
              onClick={() => openReceiptModal()}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <Banknote className="w-3.5 h-3.5 text-[#5A6B7C]" />
              <span>F-28 · Record Receipt</span>
            </button>
          </>
        }
        kpis={[
          {
            label: 'Total Receivables Billed',
            value: formatINR(metrics.totalBilled),
          },
          {
            label: 'Total Collections Received',
            value: formatINR(metrics.totalCollected),
            tone: 'positive',
          },
          {
            label: 'Open AR Balance (GL 1100)',
            value: formatINR(metrics.outstanding),
          },
          {
            label: 'Overdue Customer Receivables',
            value: formatINR(metrics.overdueAmount),
            subtext: `${metrics.overdueCount} past-due open invoice(s)`,
            tone: metrics.overdueCount > 0 ? 'negative' : 'positive',
          },
        ]}
      />

      {/* Underline Sub-Tabs matching Screenshots 3 & 5 */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <UnderlineTabs<ARTab>
            tabs={[
              { id: 'invoices', label: `Customer Invoices (${db.customerInvoices.length})` },
              { id: 'customers', label: `Customer Master (${db.customers.length})` },
              { id: 'receipts', label: `Receipt History (${db.customerReceipts.length})` },
              { id: 'summary', label: 'Customer-Wise Balances' },
            ]}
            activeTab={tab}
            onChange={(next) => {
              setTab(next);
              setStatusFilter('All');
            }}
          />
        </div>

        {tab === 'summary' && (
          <button
            type="button"
            onClick={exportCustomerReportCSV}
            className="px-3 py-1.5 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {/* TAB 1: CUSTOMER INVOICES */}
      {tab === 'invoices' && (
        <>
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#556B82] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice #, customer name, description, or GL document..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
              />
            </div>
            <select
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              className="px-2.5 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="">All Customers</option>
              {db.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="All">All Statuses</option>
              <option value="Unpaid">Unpaid</option>
              <option value="Partially Paid">Partially Paid</option>
              <option value="Paid">Paid</option>
              <option value="Overdue">Overdue (Past Due)</option>
            </select>
          </div>

          {filteredInvoices.length === 0 ? (
            <EmptyState
              title="No customer invoices found"
              description="Adjust your filters or issue a new customer billing invoice."
              actionLabel="Create Customer Invoice"
              onAction={openCreateInvoice}
            />
          ) : (
            <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                      <th className="py-3 px-4">Invoice #</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Invoice / Due Date</th>
                      <th className="py-3 px-4 text-right">Total (INR)</th>
                      <th className="py-3 px-4 text-right">Received</th>
                      <th className="py-3 px-4 text-right">Outstanding</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">GL Doc #</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1F5] text-xs">
                    {filteredInvoices.map((inv) => {
                      const isPastDue = inv.outstandingAmount > 0.005 && inv.dueDate < today;
                      const daysOverdue = isPastDue
                        ? Math.max(
                            1,
                            Math.floor((Date.parse(today) - Date.parse(inv.dueDate)) / 86400000)
                          )
                        : 0;
                      return (
                        <tr key={inv.id} className="hover:bg-[#FAFBFD] transition-colors">
                          <td className="py-3.5 px-4 font-mono font-bold text-[#152232] whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setViewingInvoice(inv)}
                              className="hover:text-[#006CE0] hover:underline cursor-pointer"
                            >
                              {inv.invoiceNumber}
                            </button>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-[#152232]">{inv.customerName}</div>
                            <div className="text-[11px] text-[#6B7C8E] truncate max-w-[260px]">
                              {inv.revenueAccountCode} {inv.revenueAccountName} · {inv.description}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums whitespace-nowrap">
                            <div className="text-[#152232]">{formatDateIN(inv.invoiceDate)}</div>
                            <div className={`text-[11px] ${isPastDue ? 'text-[#C81E1E] font-medium' : 'text-[#6B7C8E]'}`}>
                              Due {formatDateIN(inv.dueDate)}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#152232] whitespace-nowrap">
                            {formatINR(inv.totalAmount)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#107E3E] whitespace-nowrap">
                            {formatINR(inv.receivedAmount)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#152232] whitespace-nowrap">
                            {formatINR(inv.outstandingAmount)}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <StatusText
                              status={inv.status}
                              detail={
                                isPastDue && inv.status === 'Partially Paid'
                                  ? `${daysOverdue}d overdue`
                                  : undefined
                              }
                            />
                          </td>
                          <td className="py-3.5 px-4 font-mono whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openDocumentViewer(inv.documentNumber)}
                              className="text-[#006CE0] hover:underline font-semibold cursor-pointer"
                              title="Display Accounting Document (SAP FB03)"
                            >
                              {inv.documentNumber}
                            </button>
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {inv.outstandingAmount > 0.005 ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenAiReminder(inv)}
                                    title="Draft AI Payment Follow-up Email & WhatsApp Reminder"
                                    className="px-2.5 py-1 text-xs font-medium text-[#006CE0] bg-[#EBF4FF] border border-[#BBD9FB] hover:bg-[#DCEBFF] rounded-md inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Mail className="w-3 h-3" />
                                    <span>AI Follow-up</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openReceiptModal(inv)}
                                    className="px-3 py-1 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md cursor-pointer"
                                  >
                                    Receive
                                  </button>
                                </>
                              ) : (
                                <span className="text-xs text-[#6B7C8E]">Settled</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 2: RECEIPT HISTORY */}
      {tab === 'receipts' && (
        <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                  <th className="py-3 px-4">Receipt Ref</th>
                  <th className="py-3 px-4">Receipt Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Invoice #</th>
                  <th className="py-3 px-4">Bank Account &amp; Mode</th>
                  <th className="py-3 px-4 text-right">Amount Received (INR)</th>
                  <th className="py-3 px-4">GL Document</th>
                  <th className="py-3 px-4">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECEF] text-xs">
                {db.customerReceipts.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4 font-mono font-semibold text-[#1D2D3E] whitespace-nowrap">
                      {r.receiptReference}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#556B82] whitespace-nowrap">
                      {formatDateIN(r.receiptDate)}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#1D2D3E]">{r.customerName}</td>
                    <td className="py-3 px-4 font-mono text-[#354A5F] whitespace-nowrap">
                      {r.invoiceNumber}
                    </td>
                    <td className="py-3 px-4 text-[#556B82]">
                      <span>{r.bankAccountCode} – {r.bankAccountName}</span>
                      <span className="mx-1.5 text-[#CBD5E1]">·</span>
                      <span>{r.paymentMode}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#107E3E] whitespace-nowrap">
                      {formatINR(r.amount)}
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDocumentViewer(r.documentNumber)}
                        className="text-[#0064D9] hover:underline font-medium cursor-pointer"
                        title="Display Accounting Document (SAP FB03)"
                      >
                        {r.documentNumber}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-[#556B82] whitespace-nowrap">{r.createdBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CUSTOMER MASTER */}
      {tab === 'customers' && (
        <>
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#556B82] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer ID, name, GSTIN, or email..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>

          <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-3 px-4">Customer ID</th>
                    <th className="py-3 px-4">Customer Name &amp; Contact</th>
                    <th className="py-3 px-4">GSTIN (Synthetic)</th>
                    <th className="py-3 px-4 text-right">Credit Limit</th>
                    <th className="py-3 px-4 text-right">Opening Bal.</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF] text-xs">
                  {filteredCustomers.map((c) => (
                    <tr key={c.id} className="hover:bg-[#F9FAFB]">
                      <td className="py-3 px-4 font-mono font-semibold text-[#1D2D3E] whitespace-nowrap">
                        {c.id}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#1D2D3E]">{c.name}</div>
                        <div className="text-[11px] text-[#556B82]">
                          {c.email} · {c.contactNumber}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#354A5F] whitespace-nowrap">
                        {c.gstin}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatINR(c.creditLimit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatINR(c.openingBalance)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText status={c.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setViewingCustomer(c)}
                            className="text-[#556B82] hover:text-[#1D2D3E] cursor-pointer"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCustomer(c)}
                            className="text-[#0064D9] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCustomerStatus(c)}
                            className="text-[#556B82] hover:text-[#1D2D3E] cursor-pointer"
                          >
                            {c.status === 'Active' ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* TAB 4: CUSTOMER-WISE BALANCES */}
      {tab === 'summary' && (
        <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                  <th className="py-3 px-4">Customer ID</th>
                  <th className="py-3 px-4">Customer Name</th>
                  <th className="py-3 px-4 text-right">Credit Limit</th>
                  <th className="py-3 px-4 text-right">Total Billed</th>
                  <th className="py-3 px-4 text-right">Collected</th>
                  <th className="py-3 px-4 text-right">Outstanding</th>
                  <th className="py-3 px-4 text-right">Overdue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECEF] text-xs">
                {customerBalances.map((cb) => (
                  <tr key={cb.customer.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4 font-mono text-[#556B82]">{cb.customer.id}</td>
                    <td className="py-3 px-4 font-medium text-[#1D2D3E]">{cb.customer.name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#556B82]">
                      {formatINR(cb.customer.creditLimit)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(cb.totalBilled)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#107E3E]">
                      {formatINR(cb.totalCollected)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatINR(cb.outstanding)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                        cb.overdue > 0 ? 'text-[#BB0000]' : 'text-[#556B82]'
                      }`}
                    >
                      {formatINR(cb.overdue)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#FAFBFD] border-t border-[#D9DDE3] text-xs font-semibold">
                  <td colSpan={3} className="py-3 px-4 text-[#1D2D3E]">
                    Total Accounts Receivable
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatINR(metrics.totalBilled)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#107E3E]">
                    {formatINR(metrics.totalCollected)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatINR(metrics.outstanding)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#BB0000]">
                    {formatINR(metrics.overdueAmount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* ADD / EDIT CUSTOMER MODAL */}
      <Modal
        open={custModalOpen}
        onClose={() => setCustModalOpen(false)}
        title={editingCustomer ? `Edit Customer ${editingCustomer.id}` : 'Add New Customer'}
        subtitle="Customer Master linked to Accounts Receivable Control Account (1100)"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
          <ErrorBanner message={custError} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Customer Name *
              </label>
              <input
                type="text"
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder="e.g., Malwa Manufacturing Systems Ltd."
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Contact Number *
              </label>
              <input
                type="text"
                required
                value={cContact}
                onChange={(e) => setCContact(e.target.value)}
                placeholder="+91 22 4000 5678"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Email *</label>
              <input
                type="email"
                required
                value={cEmail}
                onChange={(e) => setCEmail(e.target.value)}
                placeholder="finance@customer.in"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                GSTIN (Synthetic)
              </label>
              <input
                type="text"
                value={cGstin}
                onChange={(e) => setCGstin(e.target.value)}
                placeholder="27AABCM1234F1Z5"
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Credit Limit (INR) *
              </label>
              <input
                type="number"
                required
                min="0"
                step="1000"
                value={cCreditLimit}
                onChange={(e) => setCCreditLimit(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Opening Balance (INR)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={cOpening}
                onChange={(e) => setCOpening(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Address</label>
              <input
                type="text"
                value={cAddress}
                onChange={(e) => setCAddress(e.target.value)}
                placeholder="City, State, PIN Code"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setCustModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={custSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {custSubmitting ? 'Saving...' : editingCustomer ? 'Save Changes' : 'Create Customer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* VIEW CUSTOMER DETAILS MODAL */}
      <Modal
        open={Boolean(viewingCustomer)}
        onClose={() => setViewingCustomer(null)}
        title={viewingCustomer ? `${viewingCustomer.id} – ${viewingCustomer.name}` : ''}
        subtitle="Customer Master Profile & Billing Summary"
        maxWidth="max-w-xl"
      >
        {viewingCustomer && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 pb-4 border-b border-[#EAECEF]">
              <div>
                <div className="text-[#556B82]">GSTIN</div>
                <div className="font-mono font-medium mt-0.5">{viewingCustomer.gstin}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Status</div>
                <div className="mt-0.5">
                  <StatusText status={viewingCustomer.status} />
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Email</div>
                <div className="mt-0.5">{viewingCustomer.email}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Credit Limit</div>
                <div className="font-mono mt-0.5">{formatINR(viewingCustomer.creditLimit)}</div>
              </div>
              <div className="col-span-2">
                <div className="text-[#556B82]">Address</div>
                <div className="mt-0.5">{viewingCustomer.address}</div>
              </div>
            </div>
            <div>
              <div className="font-semibold text-[#1D2D3E] mb-2">
                Customer Invoices (
                {db.customerInvoices.filter((i) => i.customerId === viewingCustomer.id).length})
              </div>
              {db.customerInvoices.filter((i) => i.customerId === viewingCustomer.id).length === 0 ? (
                <div className="text-[#556B82]">No invoices issued for this customer yet.</div>
              ) : (
                <div className="divide-y divide-[#EAECEF] border border-[#D9DDE3] rounded-md">
                  {db.customerInvoices
                    .filter((i) => i.customerId === viewingCustomer.id)
                    .map((inv) => (
                      <div key={inv.id} className="px-3 py-2 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-semibold">{inv.invoiceNumber}</span>
                          <span className="text-[#556B82] ml-2">
                            {formatDateIN(inv.invoiceDate)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono">{formatINR(inv.outstandingAmount)} due</span>
                          <StatusText status={inv.status} />
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* CREATE CUSTOMER INVOICE MODAL */}
      <Modal
        open={invModalOpen}
        onClose={() => setInvModalOpen(false)}
        title="Create Customer Invoice"
        subtitle="Automatically debits Accounts Receivable (1100) and credits Revenue Account"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <ErrorBanner message={invError} />
          <AiSmartFillBar
            formType="customer-invoice"
            title="AI Smart-Fill Customer Invoice (FB70)"
            placeholder="e.g., SAP S/4HANA consulting billing ₹3,50,000 + 18% GST to Bharat Precision"
            presets={[
              {
                label: 'ERP Consulting ₹3.5L + 18%',
                prompt:
                  'SAP FICO implementation milestone billing ₹3,50,000 plus 18% GST to Bharat Precision Manufacturing',
              },
              {
                label: 'Managed IT ₹2.4L + 18%',
                prompt:
                  'Quarterly managed cloud and ERP support billing ₹2,40,000 plus 18% GST to Vindhya Renewable Energy',
              },
              {
                label: 'Training ₹1.5L + 18%',
                prompt:
                  'Corporate finance user training workshop ₹1,50,000 plus 18% GST to Chola FinTech Solutions',
              },
            ]}
            onApplyFields={(fields) => {
              if (fields.customerId) setInvCustomerId(String(fields.customerId));
              if (fields.invoiceNumber) setInvNumber(String(fields.invoiceNumber));
              if (fields.invoiceDate) setInvDate(String(fields.invoiceDate));
              if (fields.dueDate) setInvDueDate(String(fields.dueDate));
              if (fields.revenueAccountCode) setInvRevAccount(String(fields.revenueAccountCode));
              if (fields.description) setInvDesc(String(fields.description));
              const baseVal = Number(fields.invoiceAmount) || 0;
              const code = String(fields.taxCode || 'A3');
              setInvTaxCode(code);
              setInvBaseAmount(baseVal > 0 ? String(baseVal) : '');
              const rate = OUTPUT_TAX_CODES.find((t) => t.code === code)?.rate ?? 18;
              setInvTaxAmount(String(round2((baseVal * rate) / 100)));
              notify(
                'success',
                'AI Auto-Filled Customer Invoice',
                'Customer, revenue GL account, Output GST code, and invoice amounts have been pre-filled.'
              );
            }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Customer *</label>
              <select
                required
                value={invCustomerId}
                onChange={(e) => setInvCustomerId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                <option value="">Select customer...</option>
                {db.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} – {c.name} {c.status === 'Inactive' ? '[INACTIVE]' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Invoice Number *
              </label>
              <input
                type="text"
                required
                value={invNumber}
                onChange={(e) => setInvNumber(e.target.value)}
                placeholder="e.g., ORANE/26-27/008"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Invoice Date *
              </label>
              <input
                type="date"
                required
                value={invDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setInvDate(next);
                  if (next) setInvDueDate(addDaysISO(next, 30));
                }}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Due Date *</label>
              <input
                type="date"
                required
                value={invDueDate}
                onChange={(e) => setInvDueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Revenue GL Account *
              </label>
              <select
                required
                value={invRevAccount}
                onChange={(e) => setInvRevAccount(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                {revenueAccounts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} – {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Taxable Base Amount (INR) *
              </label>
              <input
                type="number"
                required
                step="0.01"
                value={invBaseAmount}
                onChange={(e) => handleInvBaseChange(e.target.value)}
                placeholder="e.g., 250000"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                SAP Output GST Tax Code (TAXINN)
              </label>
              <select
                value={invTaxCode}
                onChange={(e) => handleInvTaxCodeChange(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                {OUTPUT_TAX_CODES.map((tc) => (
                  <option key={tc.code} value={tc.code}>
                    {tc.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Output GST Amount (INR)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={invTaxAmount}
                onChange={(e) => setInvTaxAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                HSN / SAC Code
              </label>
              <input
                type="text"
                value={invHsnSac}
                onChange={(e) => setInvHsnSac(e.target.value)}
                placeholder="e.g., 998313"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Description *</label>
              <input
                type="text"
                required
                value={invDesc}
                onChange={(e) => setInvDesc(e.target.value)}
                placeholder="e.g., Enterprise ERP implementation milestone billing"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="p-3.5 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#1D2D3E]">
                SAP FB70 Posting &amp; GST Determination Preview (Total: {formatINR(invTotalPreview)})
              </span>
              <span className="font-mono text-[11px] text-[#0064D9]">
                {invGstPreview.supplyType} · {invGstPreview.placeOfSupply}
              </span>
            </div>
            <div className="flex justify-between text-[#354A5F]">
              <span>PK 01 · Debit: 1100 – Accounts Receivable – Trade Debtors</span>
              <span className="font-mono tabular-nums">{formatINR(invTotalPreview)}</span>
            </div>
            <div className="flex justify-between text-[#354A5F]">
              <span>PK 50 · Credit: {invRevAccount} (Selected Revenue Account)</span>
              <span className="font-mono tabular-nums">{formatINR(invBaseNum)}</span>
            </div>
            {invTaxNum > 0 && (
              <div className="flex justify-between text-[#354A5F]">
                <span>
                  PK 50 · Credit: 2100 – Output GST Payable (
                  {invGstPreview.supplyType === 'Intra-State (CGST + SGST)'
                    ? `CGST ${formatINR(invGstPreview.cgstAmount)} + SGST ${formatINR(invGstPreview.sgstAmount)}`
                    : `IGST ${formatINR(invGstPreview.igstAmount)}`}
                  )
                </span>
                <span className="font-mono tabular-nums">{formatINR(invTaxNum)}</span>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setInvModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={invSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {invSubmitting ? 'Posting Invoice...' : 'Post Customer Invoice'}
            </button>
          </div>
        </form>
      </Modal>

      {/* VIEW CUSTOMER INVOICE MODAL */}
      <Modal
        open={Boolean(viewingInvoice)}
        onClose={() => setViewingInvoice(null)}
        title={viewingInvoice ? `Customer Invoice ${viewingInvoice.invoiceNumber}` : ''}
        subtitle={viewingInvoice ? `${viewingInvoice.customerName} · GL Document ${viewingInvoice.documentNumber}` : ''}
        maxWidth="max-w-lg"
      >
        {viewingInvoice && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 pb-4 border-b border-[#EAECEF]">
              <div>
                <div className="text-[#556B82]">Invoice Date</div>
                <div className="font-mono mt-0.5">{formatDateIN(viewingInvoice.invoiceDate)}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Due Date</div>
                <div className="font-mono mt-0.5">{formatDateIN(viewingInvoice.dueDate)}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Revenue Account</div>
                <div className="mt-0.5">
                  {viewingInvoice.revenueAccountCode} – {viewingInvoice.revenueAccountName}
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Status</div>
                <div className="mt-0.5">
                  <StatusText status={viewingInvoice.status} />
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-[#556B82]">Description</div>
                <div className="mt-0.5 text-[#1D2D3E]">{viewingInvoice.description}</div>
              </div>
            </div>
            <div className="space-y-1.5 font-mono">
              <div className="flex justify-between">
                <span className="font-sans text-[#556B82]">Taxable Base Amount</span>
                <span>{formatINR(viewingInvoice.invoiceAmount)}</span>
              </div>
              {(() => {
                const c = db.customers.find((x) => x.id === viewingInvoice.customerId);
                const bd = computeGstBreakdown(
                  viewingInvoice.invoiceAmount,
                  viewingInvoice.taxAmount,
                  viewingInvoice.customerGstin || c?.gstin,
                  db.settings.gstin
                );
                return viewingInvoice.taxAmount > 0 ? (
                  <div className="flex justify-between text-[#556B82]">
                    <span className="font-sans">
                      GST ({bd.supplyType} · HSN/SAC {viewingInvoice.hsnSacCode || '998313'})
                    </span>
                    <span>
                      {bd.supplyType === 'Intra-State (CGST + SGST)'
                        ? `CGST ${formatINR(bd.cgstAmount)} + SGST ${formatINR(bd.sgstAmount)}`
                        : `IGST ${formatINR(bd.igstAmount)}`}
                    </span>
                  </div>
                ) : (
                  <div className="flex justify-between">
                    <span className="font-sans text-[#556B82]">Tax / GST</span>
                    <span>{formatINR(0)}</span>
                  </div>
                );
              })()}
              <div className="flex justify-between font-semibold pt-1.5 border-t border-[#EAECEF]">
                <span className="font-sans text-[#1D2D3E]">Total Billed</span>
                <span>{formatINR(viewingInvoice.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-[#107E3E]">
                <span className="font-sans">Received to Date</span>
                <span>{formatINR(viewingInvoice.receivedAmount)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#1D2D3E]">
                <span className="font-sans">Outstanding Balance</span>
                <span>{formatINR(viewingInvoice.outstandingAmount)}</span>
              </div>
            </div>
            <div className="pt-2 flex justify-between items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const docNo = viewingInvoice.documentNumber;
                  setViewingInvoice(null);
                  openDocumentViewer(docNo);
                }}
                className="px-3.5 py-2 text-xs font-medium text-[#1D2D3E] bg-white border border-[#D9DDE3] hover:bg-[#F5F6F7] rounded-md cursor-pointer"
              >
                Inspect GL Doc ({viewingInvoice.documentNumber})
              </button>
              {viewingInvoice.outstandingAmount > 0.005 && (
                <button
                  type="button"
                  onClick={() => {
                    const inv = viewingInvoice;
                    setViewingInvoice(null);
                    openReceiptModal(inv);
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md cursor-pointer"
                >
                  Record Customer Receipt
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* RECORD CUSTOMER RECEIPT MODAL */}
      <Modal
        open={rctModalOpen}
        onClose={() => setRctModalOpen(false)}
        title="Record Customer Receipt"
        subtitle="Supports full or partial collections · Debits Bank Account and credits AR (1100)"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleRecordReceipt} className="space-y-4">
          <ErrorBanner message={rctError} />

          <div>
            <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
              Select Outstanding Customer Invoice *
            </label>
            <select
              required
              value={rctInvoiceId}
              onChange={(e) => {
                setRctInvoiceId(e.target.value);
                const found = db.customerInvoices.find((i) => i.id === e.target.value);
                if (found) setRctAmount(String(found.outstandingAmount));
              }}
              className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="">Select invoice...</option>
              {openInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNumber} · {inv.customerName} — Outstanding:{' '}
                  {formatINR(inv.outstandingAmount)}
                </option>
              ))}
            </select>
          </div>

          {selectedRctInvoice && (
            <div className="px-3.5 py-2.5 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md text-xs flex flex-wrap justify-between gap-2">
              <span>
                Billed:{' '}
                <strong className="font-mono">{formatINR(selectedRctInvoice.totalAmount)}</strong>
              </span>
              <span>
                Collected:{' '}
                <strong className="font-mono text-[#107E3E]">
                  {formatINR(selectedRctInvoice.receivedAmount)}
                </strong>
              </span>
              <span>
                Outstanding:{' '}
                <strong className="font-mono text-[#0064D9]">
                  {formatINR(selectedRctInvoice.outstandingAmount)}
                </strong>
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#1D2D3E]">Receipt Amount (INR) *</label>
                {selectedRctInvoice && (
                  <button
                    type="button"
                    onClick={() => setRctAmount(String(selectedRctInvoice.outstandingAmount))}
                    className="text-[11px] text-[#0064D9] hover:underline cursor-pointer"
                  >
                    Full Balance
                  </button>
                )}
              </div>
              <input
                type="number"
                required
                step="0.01"
                value={rctAmount}
                onChange={(e) => setRctAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Receipt Date *
              </label>
              <input
                type="date"
                required
                value={rctDate}
                onChange={(e) => setRctDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Deposit Bank Account *
              </label>
              <select
                required
                value={rctBankCode}
                onChange={(e) => setRctBankCode(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                {bankAccounts.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.code} – {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Payment Mode</label>
              <select
                value={rctMode}
                onChange={(e) => setRctMode(e.target.value as PaymentMode)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                <option value="RTGS">RTGS</option>
                <option value="NEFT">NEFT</option>
                <option value="IMPS">IMPS</option>
                <option value="Cheque">Cheque</option>
                <option value="UPI">UPI</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Receipt Reference
              </label>
              <input
                type="text"
                value={rctRef}
                onChange={(e) => setRctRef(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Notes</label>
              <input
                type="text"
                value={rctNotes}
                onChange={(e) => setRctNotes(e.target.value)}
                placeholder="Optional remittance note"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="p-3 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md text-xs space-y-1">
            <div className="font-semibold text-[#1D2D3E]">Automatic GL Posting Preview</div>
            <div className="flex justify-between text-[#354A5F]">
              <span>Debit: {rctBankCode} (Selected Bank Account)</span>
              <span className="font-mono">{formatINR(Number(rctAmount) || 0)}</span>
            </div>
            <div className="flex justify-between text-[#354A5F]">
              <span>Credit: 1100 – Accounts Receivable – Trade Debtors</span>
              <span className="font-mono">{formatINR(Number(rctAmount) || 0)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setRctModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rctSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {rctSubmitting ? 'Posting Receipt...' : 'Post Customer Receipt'}
            </button>
          </div>
        </form>
      </Modal>

      {/* AI PAYMENT COLLECTION REMINDER MODAL */}
      <Modal
        open={Boolean(reminderInvoice)}
        onClose={() => setReminderInvoice(null)}
        title={
          reminderInvoice
            ? `AI Payment Collection Follow-up — ${reminderInvoice.invoiceNumber}`
            : 'AI Payment Collection Follow-up'
        }
        subtitle={
          reminderInvoice
            ? `${reminderInvoice.customerName} · Outstanding ${formatINR(reminderInvoice.outstandingAmount)} · Due ${formatDateIN(reminderInvoice.dueDate)}`
            : undefined
        }
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <ErrorBanner message={reminderError} />
          {reminderLoading && (
            <div className="py-10 text-center space-y-2">
              <Loader2 className="w-5 h-5 animate-spin text-[#006CE0] mx-auto" />
              <div className="text-xs text-[#5A6B7C]">
                Drafting GST-compliant B2B payment reminder grounded in live AR subledger...
              </div>
            </div>
          )}

          {reminderDraft && (
            <div className="space-y-4">
              {reminderDraft.toneNote && (
                <div className="text-xs text-[#0052B4] bg-[#F2F7FE] border border-[#C6DDFB] rounded-md px-3 py-2 flex items-center gap-2">
                  <Bot className="w-4 h-4 shrink-0" />
                  <span>{reminderDraft.toneNote}</span>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#152232]">Formal B2B Email Draft</span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        `Subject: ${reminderDraft.subject}\n\n${reminderDraft.emailBody}`,
                        'email'
                      )
                    }
                    className="px-2.5 py-1 text-[11px] font-medium text-[#006CE0] bg-[#EBF4FF] border border-[#BBD9FB] hover:bg-[#DCEBFF] rounded inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'email' ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedField === 'email' ? 'Copied Email' : 'Copy Email'}</span>
                  </button>
                </div>
                <div className="bg-[#F8FAFC] border border-[#DDE2E8] rounded-md p-3 space-y-2 text-xs">
                  <div className="font-semibold text-[#152232] border-b border-[#E2E7EE] pb-1.5">
                    Subject: {reminderDraft.subject}
                  </div>
                  <div className="whitespace-pre-line text-[#2D3E50] leading-relaxed">
                    {reminderDraft.emailBody}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#152232]">
                    Quick WhatsApp / SMS Follow-up
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(reminderDraft.shortMessage, 'sms')}
                    className="px-2.5 py-1 text-[11px] font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'sms' ? (
                      <Check className="w-3 h-3 text-[#107E3E]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedField === 'sms' ? 'Copied' : 'Copy Short Text'}</span>
                  </button>
                </div>
                <div className="bg-[#F8FAFC] border border-[#DDE2E8] rounded-md p-3 text-xs text-[#2D3E50] leading-relaxed">
                  {reminderDraft.shortMessage}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#EDF1F5]">
                {reminderInvoice && (
                  <button
                    type="button"
                    onClick={() => {
                      const inv = reminderInvoice;
                      setReminderInvoice(null);
                      openReceiptModal(inv);
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md cursor-pointer"
                  >
                    Record Receipt (F-28)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setReminderInvoice(null)}
                  className="px-4 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] rounded-md cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
