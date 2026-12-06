import React, { useMemo, useState } from 'react';
import {
  CreditCard,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  Plus,
  Search,
  UserPlus,
} from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import type { PaymentMode, PaymentTerms, Vendor, VendorInvoice } from '../../types/fico';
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

type APTab = 'invoices' | 'payments' | 'vendors' | 'summary';

const INPUT_TAX_CODES: { code: string; rate: number; label: string }[] = [
  { code: 'V0', rate: 0, label: 'V0 — Exempt / 0% GST' },
  { code: 'V1', rate: 5, label: 'V1 — Input GST 5%' },
  { code: 'V2', rate: 12, label: 'V2 — Input GST 12%' },
  { code: 'V3', rate: 18, label: 'V3 — Input GST 18% (Standard)' },
  { code: 'V4', rate: 28, label: 'V4 — Input GST 28%' },
];

function paymentTermsDays(terms?: PaymentTerms): number {
  switch (terms) {
    case 'Immediate':
      return 0;
    case 'Net 15':
      return 15;
    case 'Net 45':
      return 45;
    case 'Net 60':
      return 60;
    default:
      return 30;
  }
}

export function AccountsPayableView() {
  const { db, activeRole, applyServerData, notify, openDocumentViewer } = useFico();
  const [tab, setTab] = useState<APTab>('invoices');

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [vendorFilter, setVendorFilter] = useState('');

  // Vendor Master Modal (Add / Edit)
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [vName, setVName] = useState('');
  const [vContact, setVContact] = useState('');
  const [vEmail, setVEmail] = useState('');
  const [vAddress, setVAddress] = useState('');
  const [vGstin, setVGstin] = useState('');
  const [vOpening, setVOpening] = useState('0');
  const [vTerms, setVTerms] = useState<PaymentTerms>('Net 30');
  const [vendorFormError, setVendorFormError] = useState<string | null>(null);
  const [vendorSubmitting, setVendorSubmitting] = useState(false);

  // View Vendor Detail Modal
  const [viewingVendor, setViewingVendor] = useState<Vendor | null>(null);

  // Vendor Invoice Modal
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [invNumber, setInvNumber] = useState('');
  const [invVendorId, setInvVendorId] = useState('');
  const [invDate, setInvDate] = useState(getTodayISO());
  const [invDueDate, setInvDueDate] = useState(getTodayISO());
  const [invAccount, setInvAccount] = useState('6005');
  const [invCostCentre, setInvCostCentre] = useState('');
  const [invBaseAmount, setInvBaseAmount] = useState('');
  const [invTaxCode, setInvTaxCode] = useState('V3');
  const [invTaxAmount, setInvTaxAmount] = useState('0');
  const [invHsnSac, setInvHsnSac] = useState('998314');
  const [invDesc, setInvDesc] = useState('');
  const [invError, setInvError] = useState<string | null>(null);
  const [invSubmitting, setInvSubmitting] = useState(false);

  // View Invoice Modal
  const [viewingInvoice, setViewingInvoice] = useState<VendorInvoice | null>(null);

  // Vendor Payment Modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [payDate, setPayDate] = useState(getTodayISO());
  const [payAmount, setPayAmount] = useState('');
  const [payBankCode, setPayBankCode] = useState('1001');
  const [payMode, setPayMode] = useState<PaymentMode>('NEFT');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [paySubmitting, setPaySubmitting] = useState(false);

  const today = getTodayISO();

  const metrics = useMemo(() => {
    if (!db) return null;
    const totalBilled = round2(db.vendorInvoices.reduce((s, i) => s + i.totalAmount, 0));
    const totalPaid = round2(db.vendorInvoices.reduce((s, i) => s + i.paidAmount, 0));
    const outstanding = round2(db.vendorInvoices.reduce((s, i) => s + i.outstandingAmount, 0));
    const overdueInvoices = db.vendorInvoices.filter(
      (i) => i.outstandingAmount > 0.005 && i.dueDate < today
    );
    const overdueAmount = round2(overdueInvoices.reduce((s, i) => s + i.outstandingAmount, 0));
    return {
      totalBilled,
      totalPaid,
      outstanding,
      overdueCount: overdueInvoices.length,
      overdueAmount,
    };
  }, [db, today]);

  const vendorBalances = useMemo(() => {
    if (!db) return [];
    return db.vendors.map((v) => {
      const invs = db.vendorInvoices.filter((i) => i.vendorId === v.id);
      const totalBilled = round2(invs.reduce((s, i) => s + i.totalAmount, 0));
      const totalPaid = round2(invs.reduce((s, i) => s + i.paidAmount, 0));
      const outstanding = round2(invs.reduce((s, i) => s + i.outstandingAmount, 0));
      const overdue = round2(
        invs
          .filter((i) => i.outstandingAmount > 0.005 && i.dueDate < today)
          .reduce((s, i) => s + i.outstandingAmount, 0)
      );
      return {
        vendor: v,
        invoiceCount: invs.length,
        totalBilled,
        totalPaid,
        outstanding,
        overdue,
      };
    });
  }, [db, today]);

  const filteredInvoices = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.vendorInvoices.filter((inv) => {
      if (vendorFilter && inv.vendorId !== vendorFilter) return false;
      if (statusFilter === 'Overdue') {
        if (!(inv.outstandingAmount > 0.005 && inv.dueDate < today)) return false;
      } else if (statusFilter !== 'All' && inv.status !== statusFilter) {
        return false;
      }
      if (
        q &&
        !inv.invoiceNumber.toLowerCase().includes(q) &&
        !inv.vendorName.toLowerCase().includes(q) &&
        !inv.description.toLowerCase().includes(q) &&
        !inv.documentNumber.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db, search, statusFilter, vendorFilter, today]);

  const filteredVendors = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.vendors.filter((v) => {
      if (statusFilter !== 'All' && (statusFilter === 'Active' || statusFilter === 'Inactive')) {
        if (v.status !== statusFilter) return false;
      }
      if (
        q &&
        !v.id.toLowerCase().includes(q) &&
        !v.name.toLowerCase().includes(q) &&
        !v.gstin.toLowerCase().includes(q) &&
        !v.email.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db, search, statusFilter]);

  if (!db || !metrics) return null;

  const expenseAndAssetAccounts = db.accounts.filter(
    (a) => a.status === 'Active' && (a.type === 'Expense' || a.type === 'Asset') && !a.isControlAccount
  );
  const bankAccounts = db.accounts.filter(
    (a) => a.status === 'Active' && (a.subType === 'Bank' || a.subType === 'Cash')
  );
  const openInvoices = db.vendorInvoices.filter((i) => i.outstandingAmount > 0.005);

  const openAddVendor = () => {
    setEditingVendor(null);
    setVName('');
    setVContact('');
    setVEmail('');
    setVAddress('');
    setVGstin('');
    setVOpening('0');
    setVTerms('Net 30');
    setVendorFormError(null);
    setVendorModalOpen(true);
  };

  const openEditVendor = (v: Vendor) => {
    setEditingVendor(v);
    setVName(v.name);
    setVContact(v.contactNumber);
    setVEmail(v.email);
    setVAddress(v.address);
    setVGstin(v.gstin);
    setVOpening(String(v.openingBalance));
    setVTerms(v.paymentTerms);
    setVendorFormError(null);
    setVendorModalOpen(true);
  };

  const handleSaveVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setVendorFormError(null);
    setVendorSubmitting(true);
    try {
      if (editingVendor) {
        const res = await ficoApi.updateVendor(editingVendor.id, {
          name: vName,
          contactNumber: vContact,
          email: vEmail,
          address: vAddress,
          gstin: vGstin,
          openingBalance: Number(vOpening) || 0,
          paymentTerms: vTerms,
        });
        applyServerData(res.data);
        notify('success', 'Vendor Updated', `${vName} master record saved.`);
      } else {
        const res = await ficoApi.createVendor({
          name: vName,
          contactNumber: vContact,
          email: vEmail,
          address: vAddress,
          gstin: vGstin,
          openingBalance: Number(vOpening) || 0,
          paymentTerms: vTerms,
        });
        applyServerData(res.data);
        notify('success', 'Vendor Created', `${res.vendor.id} – ${res.vendor.name} added to Vendor Master.`);
      }
      setVendorModalOpen(false);
    } catch (err) {
      setVendorFormError(err instanceof Error ? err.message : 'Unable to save vendor.');
    } finally {
      setVendorSubmitting(false);
    }
  };

  const handleToggleVendorStatus = async (v: Vendor) => {
    const next = v.status === 'Active' ? 'Inactive' : 'Active';
    try {
      const res = await ficoApi.updateVendor(v.id, { status: next });
      applyServerData(res.data);
      notify('info', `Vendor ${next}`, `${v.name} is now ${next}.`);
    } catch (err) {
      notify('error', 'Update Failed', err instanceof Error ? err.message : 'Could not update status.');
    }
  };

  const openCreateInvoice = () => {
    const firstActive = db.vendors.find((v) => v.status === 'Active');
    const todayStr = getTodayISO();
    setInvVendorId(firstActive?.id ?? '');
    setInvNumber('');
    setInvDate(todayStr);
    setInvDueDate(addDaysISO(todayStr, paymentTermsDays(firstActive?.paymentTerms)));
    setInvAccount('6005');
    setInvCostCentre('');
    setInvBaseAmount('');
    setInvTaxCode('V3');
    setInvTaxAmount('0');
    setInvHsnSac('998314');
    setInvDesc('');
    setInvError(null);
    setInvModalOpen(true);
  };

  const handleVendorChangeInInvoice = (vendorId: string) => {
    setInvVendorId(vendorId);
    const v = db.vendors.find((x) => x.id === vendorId);
    if (v && invDate) {
      setInvDueDate(addDaysISO(invDate, paymentTermsDays(v.paymentTerms)));
    }
  };

  const handleInvBaseChange = (val: string) => {
    setInvBaseAmount(val);
    const rate = INPUT_TAX_CODES.find((t) => t.code === invTaxCode)?.rate ?? 0;
    const baseNum = Number(val) || 0;
    setInvTaxAmount(baseNum > 0 ? String(round2((baseNum * rate) / 100)) : '0');
  };

  const handleInvTaxCodeChange = (code: string) => {
    setInvTaxCode(code);
    const rate = INPUT_TAX_CODES.find((t) => t.code === code)?.rate ?? 0;
    const baseNum = Number(invBaseAmount) || 0;
    setInvTaxAmount(baseNum > 0 ? String(round2((baseNum * rate) / 100)) : '0');
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setInvError(null);
    setInvSubmitting(true);
    try {
      const res = await ficoApi.createVendorInvoice({
        invoiceNumber: invNumber,
        vendorId: invVendorId,
        invoiceDate: invDate,
        dueDate: invDueDate,
        expenseAccountCode: invAccount,
        costCentreId: invCostCentre || undefined,
        invoiceAmount: Number(invBaseAmount),
        taxAmount: Number(invTaxAmount) || 0,
        hsnSacCode: invHsnSac.trim() || '998314',
        description: invDesc,
        createdBy: activeRole,
      });
      applyServerData(res.data);
      notify(
        'success',
        'Vendor Invoice Posted to GL',
        `Invoice ${res.invoice.invoiceNumber} posted via ${res.journalEntry.documentNumber}.`
      );
      setInvModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invoice posting failed.';
      setInvError(msg);
      notify('error', 'Vendor Invoice Rejected', msg);
    } finally {
      setInvSubmitting(false);
    }
  };

  const openPaymentModal = (invoice?: VendorInvoice) => {
    const target = invoice ?? openInvoices[0];
    setPayInvoiceId(target?.id ?? '');
    setPayAmount(target ? String(target.outstandingAmount) : '');
    setPayDate(getTodayISO());
    setPayBankCode(bankAccounts[0]?.code ?? '1001');
    setPayMode('NEFT');
    setPayRef('');
    setPayNotes('');
    setPayError(null);
    setPayModalOpen(true);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayError(null);
    setPaySubmitting(true);
    try {
      const res = await ficoApi.recordVendorPayment({
        invoiceId: payInvoiceId,
        paymentDate: payDate,
        amount: Number(payAmount),
        bankAccountCode: payBankCode,
        paymentMode: payMode,
        paymentReference: payRef,
        notes: payNotes,
        createdBy: activeRole,
      });
      applyServerData(res.data);
      notify(
        'success',
        'Vendor Payment Posted',
        `Payment ${res.payment.paymentReference} posted via ${res.journalEntry.documentNumber}.`
      );
      setPayModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Payment failed.';
      setPayError(msg);
      notify('error', 'Payment Rejected', msg);
    } finally {
      setPaySubmitting(false);
    }
  };

  const selectedPayInvoice = db.vendorInvoices.find((i) => i.id === payInvoiceId);
  const selectedInvVendor = db.vendors.find((v) => v.id === invVendorId);
  const invBaseNum = Number(invBaseAmount) || 0;
  const invTaxNum = Number(invTaxAmount) || 0;
  const invTotalPreview = round2(invBaseNum + invTaxNum);
  const invGstPreview = computeGstBreakdown(
    invBaseNum,
    invTaxNum,
    selectedInvVendor?.gstin,
    db.settings.gstin
  );

  const exportVendorReportCSV = () => {
    downloadCSV(
      'orane_ap_vendor_balances.csv',
      ['Vendor ID', 'Vendor Name', 'GSTIN', 'Payment Terms', 'Invoices', 'Total Billed (INR)', 'Total Paid (INR)', 'Outstanding (INR)', 'Overdue (INR)', 'Status'],
      vendorBalances.map((vb) => [
        vb.vendor.id,
        vb.vendor.name,
        vb.vendor.gstin,
        vb.vendor.paymentTerms,
        vb.invoiceCount,
        vb.totalBilled.toFixed(2),
        vb.totalPaid.toFixed(2),
        vb.outstanding.toFixed(2),
        vb.overdue.toFixed(2),
        vb.vendor.status,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['FB60', 'F-53', 'FBL1N']}
        breadcrumb={`Financial Accounting · Accounts Payable (Control GL 2001) · CoCd ${db.settings.companyCode}`}
        title="Accounts Payable — Vendors, Invoices & Disbursements"
        subtitle="Manage supplier master data, post vendor invoices, and execute full or partial bank settlements linked to Ledger 0L."
        actions={
          <>
            <button
              type="button"
              onClick={openAddVendor}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Vendor (XK01)</span>
            </button>
            <button
              type="button"
              onClick={openCreateInvoice}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>FB60 · Post Vendor Invoice</span>
            </button>
            <button
              type="button"
              onClick={() => openPaymentModal()}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5 text-[#5A6B7C]" />
              <span>F-53 · Record Payment</span>
            </button>
          </>
        }
        kpis={[
          {
            label: 'Total Vendor Liabilities (Billed)',
            value: formatINR(metrics.totalBilled),
          },
          {
            label: 'Total Paid Disbursements',
            value: formatINR(metrics.totalPaid),
            tone: 'positive',
          },
          {
            label: 'Open AP Balance (GL 2001)',
            value: formatINR(metrics.outstanding),
          },
          {
            label: 'Overdue Vendor Payables',
            value: formatINR(metrics.overdueAmount),
            subtext: `${metrics.overdueCount} past-due open invoice(s)`,
            tone: metrics.overdueCount > 0 ? 'negative' : 'positive',
          },
        ]}
      />

      {/* Underline Sub-Tabs matching Screenshot 4 */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <UnderlineTabs<APTab>
            tabs={[
              { id: 'invoices', label: `Vendor Invoices (${db.vendorInvoices.length})` },
              { id: 'vendors', label: `Vendor Master (${db.vendors.length})` },
              { id: 'payments', label: `Payment History (${db.vendorPayments.length})` },
              { id: 'summary', label: 'Vendor-Wise Balances' },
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
            onClick={exportVendorReportCSV}
            className="px-3 py-1.5 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {/* TAB 1: VENDOR INVOICES */}
      {tab === 'invoices' && (
        <>
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#556B82] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice #, vendor name, description, or GL document..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
              />
            </div>
            <select
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              className="px-2.5 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="">All Vendors</option>
              {db.vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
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
              title="No vendor invoices found"
              description="Try clearing your filter criteria or post a new vendor invoice."
              actionLabel="Post Vendor Invoice"
              onAction={openCreateInvoice}
            />
          ) : (
            <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                      <th className="py-3 px-4">Invoice #</th>
                      <th className="py-3 px-4">Vendor</th>
                      <th className="py-3 px-4">Invoice / Due Date</th>
                      <th className="py-3 px-4 text-right">Total (INR)</th>
                      <th className="py-3 px-4 text-right">Paid (INR)</th>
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
                            {inv.invoiceNumber}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-[#152232]">{inv.vendorName}</div>
                            <div className="text-[11px] text-[#6B7C8E] truncate max-w-[260px]">
                              {inv.expenseAccountCode} {inv.expenseAccountName} · {inv.description}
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
                            {formatINR(inv.paidAmount)}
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
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setViewingInvoice(inv)}
                                className="px-2.5 py-1 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md cursor-pointer"
                              >
                                View
                              </button>
                              {inv.outstandingAmount > 0.005 ? (
                                <button
                                  type="button"
                                  onClick={() => openPaymentModal(inv)}
                                  className="px-3 py-1 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md cursor-pointer"
                                >
                                  Pay
                                </button>
                              ) : (
                                <span className="text-xs text-[#6B7C8E] px-1">Settled</span>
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

      {/* TAB 2: VENDOR PAYMENTS HISTORY */}
      {tab === 'payments' && (
        <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                  <th className="py-3 px-4">Payment Ref</th>
                  <th className="py-3 px-4">Payment Date</th>
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4">Invoice #</th>
                  <th className="py-3 px-4">Bank Account &amp; Mode</th>
                  <th className="py-3 px-4 text-right">Amount Paid (INR)</th>
                  <th className="py-3 px-4">GL Document</th>
                  <th className="py-3 px-4">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECEF] text-xs">
                {db.vendorPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4 font-mono font-semibold text-[#1D2D3E] whitespace-nowrap">
                      {p.paymentReference}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#556B82] whitespace-nowrap">
                      {formatDateIN(p.paymentDate)}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#1D2D3E]">{p.vendorName}</td>
                    <td className="py-3 px-4 font-mono text-[#354A5F] whitespace-nowrap">
                      {p.invoiceNumber}
                    </td>
                    <td className="py-3 px-4 text-[#556B82]">
                      <span>{p.bankAccountCode} – {p.bankAccountName}</span>
                      <span className="mx-1.5 text-[#CBD5E1]">·</span>
                      <span>{p.paymentMode}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#107E3E] whitespace-nowrap">
                      {formatINR(p.amount)}
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDocumentViewer(p.documentNumber)}
                        className="text-[#0064D9] hover:underline font-medium cursor-pointer"
                        title="Display Accounting Document (SAP FB03)"
                      >
                        {p.documentNumber}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-[#556B82] whitespace-nowrap">{p.createdBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: VENDOR MASTER */}
      {tab === 'vendors' && (
        <>
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#556B82] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search vendor ID, name, GSTIN, or email..."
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
                    <th className="py-3 px-4">Vendor ID</th>
                    <th className="py-3 px-4">Vendor Name &amp; Contact</th>
                    <th className="py-3 px-4">GSTIN (Synthetic)</th>
                    <th className="py-3 px-4">Payment Terms</th>
                    <th className="py-3 px-4 text-right">Opening Bal.</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF] text-xs">
                  {filteredVendors.map((v) => (
                    <tr key={v.id} className="hover:bg-[#F9FAFB]">
                      <td className="py-3 px-4 font-mono font-semibold text-[#1D2D3E] whitespace-nowrap">
                        {v.id}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#1D2D3E]">{v.name}</div>
                        <div className="text-[11px] text-[#556B82]">
                          {v.email} · {v.contactNumber}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#354A5F] whitespace-nowrap">
                        {v.gstin}
                      </td>
                      <td className="py-3 px-4 text-[#556B82] whitespace-nowrap">
                        {v.paymentTerms}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatINR(v.openingBalance)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText status={v.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setViewingVendor(v)}
                            className="text-[#556B82] hover:text-[#1D2D3E] cursor-pointer"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditVendor(v)}
                            className="text-[#0064D9] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleVendorStatus(v)}
                            className="text-[#556B82] hover:text-[#1D2D3E] cursor-pointer"
                          >
                            {v.status === 'Active' ? 'Deactivate' : 'Activate'}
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

      {/* TAB 4: VENDOR-WISE OUTSTANDING BALANCES */}
      {tab === 'summary' && (
        <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                  <th className="py-3 px-4">Vendor ID</th>
                  <th className="py-3 px-4">Vendor Name</th>
                  <th className="py-3 px-4 text-right">Invoices</th>
                  <th className="py-3 px-4 text-right">Total Billed</th>
                  <th className="py-3 px-4 text-right">Total Paid</th>
                  <th className="py-3 px-4 text-right">Outstanding Balance</th>
                  <th className="py-3 px-4 text-right">Overdue Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECEF] text-xs">
                {vendorBalances.map((vb) => (
                  <tr key={vb.vendor.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4 font-mono text-[#556B82]">{vb.vendor.id}</td>
                    <td className="py-3 px-4 font-medium text-[#1D2D3E]">{vb.vendor.name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {vb.invoiceCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(vb.totalBilled)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#107E3E]">
                      {formatINR(vb.totalPaid)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatINR(vb.outstanding)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                        vb.overdue > 0 ? 'text-[#BB0000]' : 'text-[#556B82]'
                      }`}
                    >
                      {formatINR(vb.overdue)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#FAFBFD] border-t border-[#D9DDE3] text-xs font-semibold">
                  <td colSpan={3} className="py-3 px-4 text-[#1D2D3E]">
                    Total Accounts Payable
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatINR(metrics.totalBilled)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#107E3E]">
                    {formatINR(metrics.totalPaid)}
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

      {/* ADD / EDIT VENDOR MODAL */}
      <Modal
        open={vendorModalOpen}
        onClose={() => setVendorModalOpen(false)}
        title={editingVendor ? `Edit Vendor ${editingVendor.id}` : 'Add New Vendor'}
        subtitle="Vendor Master record linked to Accounts Payable Control Account (2001)"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveVendor} className="space-y-4">
          <ErrorBanner message={vendorFormError} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Vendor Name *</label>
              <input
                type="text"
                required
                value={vName}
                onChange={(e) => setVName(e.target.value)}
                placeholder="e.g., Sahyadri Enterprise Consultants Pvt. Ltd."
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
                value={vContact}
                onChange={(e) => setVContact(e.target.value)}
                placeholder="+91 80 4000 1234"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Email *</label>
              <input
                type="email"
                required
                value={vEmail}
                onChange={(e) => setVEmail(e.target.value)}
                placeholder="billing@vendor.in"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                GSTIN (Synthetic)
              </label>
              <input
                type="text"
                value={vGstin}
                onChange={(e) => setVGstin(e.target.value)}
                placeholder="29AABCS1429B1Z5"
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Payment Terms</label>
              <select
                value={vTerms}
                onChange={(e) => setVTerms(e.target.value as PaymentTerms)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                <option value="Immediate">Immediate</option>
                <option value="Net 15">Net 15</option>
                <option value="Net 30">Net 30</option>
                <option value="Net 45">Net 45</option>
                <option value="Net 60">Net 60</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Opening Balance (INR)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={vOpening}
                onChange={(e) => setVOpening(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Address</label>
              <input
                type="text"
                value={vAddress}
                onChange={(e) => setVAddress(e.target.value)}
                placeholder="City, State, PIN Code"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setVendorModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={vendorSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {vendorSubmitting ? 'Saving...' : editingVendor ? 'Save Changes' : 'Create Vendor'}
            </button>
          </div>
        </form>
      </Modal>

      {/* VIEW VENDOR DETAILS MODAL */}
      <Modal
        open={Boolean(viewingVendor)}
        onClose={() => setViewingVendor(null)}
        title={viewingVendor ? `${viewingVendor.id} – ${viewingVendor.name}` : ''}
        subtitle="Vendor Master Profile & Transaction Summary"
        maxWidth="max-w-xl"
      >
        {viewingVendor && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 pb-4 border-b border-[#EAECEF]">
              <div>
                <div className="text-[#556B82]">GSTIN</div>
                <div className="font-mono font-medium mt-0.5">{viewingVendor.gstin}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Status</div>
                <div className="mt-0.5">
                  <StatusText status={viewingVendor.status} />
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Email</div>
                <div className="mt-0.5">{viewingVendor.email}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Contact Number</div>
                <div className="mt-0.5">{viewingVendor.contactNumber}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Payment Terms</div>
                <div className="mt-0.5">{viewingVendor.paymentTerms}</div>
              </div>
              <div>
                <div className="text-[#556B82]">Opening Balance</div>
                <div className="font-mono mt-0.5">{formatINR(viewingVendor.openingBalance)}</div>
              </div>
              <div className="col-span-2">
                <div className="text-[#556B82]">Address</div>
                <div className="mt-0.5">{viewingVendor.address}</div>
              </div>
            </div>
            <div>
              <div className="font-semibold text-[#1D2D3E] mb-2">
                Recent Invoices ({db.vendorInvoices.filter((i) => i.vendorId === viewingVendor.id).length})
              </div>
              {db.vendorInvoices.filter((i) => i.vendorId === viewingVendor.id).length === 0 ? (
                <div className="text-[#556B82]">No invoices posted for this vendor yet.</div>
              ) : (
                <div className="divide-y divide-[#EAECEF] border border-[#D9DDE3] rounded-md">
                  {db.vendorInvoices
                    .filter((i) => i.vendorId === viewingVendor.id)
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

      {/* POST VENDOR INVOICE MODAL */}
      <Modal
        open={invModalOpen}
        onClose={() => setInvModalOpen(false)}
        title="Post Vendor Invoice"
        subtitle="Automatically debits Expense/Asset GL Account and credits Accounts Payable (2001)"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <ErrorBanner message={invError} />
          <AiSmartFillBar
            formType="vendor-invoice"
            title="AI Smart-Fill Vendor Invoice (FB60)"
            placeholder="e.g., Cloud server hosting ₹1,20,000 + 18% GST from Vayu Cloud for IT Operations"
            presets={[
              {
                label: 'Cloud Hosting ₹1.2L + 18% GST',
                prompt:
                  'Monthly cloud infrastructure hosting invoice for ₹1,20,000 plus 18% GST from Vayu Cloud Infrastructure for Operations cost centre',
              },
              {
                label: 'Legal Advisory ₹75K + 18% GST',
                prompt:
                  'Quarterly statutory compliance and legal advisory fee ₹75,000 plus 18% GST from Surya Legal for Finance cost centre',
              },
              {
                label: 'Digital Ads ₹90K + 18% GST',
                prompt:
                  'Q3 brand campaign digital marketing bill ₹90,000 plus 18% GST from Pragati Digital Media for Marketing cost centre',
              },
            ]}
            onApplyFields={(fields) => {
              if (fields.vendorId) setInvVendorId(String(fields.vendorId));
              if (fields.invoiceNumber) setInvNumber(String(fields.invoiceNumber));
              if (fields.invoiceDate) setInvDate(String(fields.invoiceDate));
              if (fields.dueDate) setInvDueDate(String(fields.dueDate));
              if (fields.expenseAccountCode) setInvAccount(String(fields.expenseAccountCode));
              if (fields.costCentreId !== undefined) setInvCostCentre(String(fields.costCentreId));
              if (fields.description) setInvDesc(String(fields.description));
              const baseVal = Number(fields.invoiceAmount) || 0;
              const code = String(fields.taxCode || 'V3');
              setInvTaxCode(code);
              setInvBaseAmount(baseVal > 0 ? String(baseVal) : '');
              const rate = INPUT_TAX_CODES.find((t) => t.code === code)?.rate ?? 18;
              setInvTaxAmount(String(round2((baseVal * rate) / 100)));
              notify(
                'success',
                'AI Auto-Filled Vendor Invoice',
                'Vendor, GL account, GST code, cost centre, and amounts have been pre-filled.'
              );
            }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Vendor *</label>
              <select
                required
                value={invVendorId}
                onChange={(e) => handleVendorChangeInInvoice(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                <option value="">Select vendor...</option>
                {db.vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id} – {v.name} {v.status === 'Inactive' ? '[INACTIVE]' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Vendor Invoice Number *
              </label>
              <input
                type="text"
                required
                value={invNumber}
                onChange={(e) => setInvNumber(e.target.value)}
                placeholder="e.g., INV/26-27/501"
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
                  if (next) {
                    setInvDueDate(addDaysISO(next, paymentTermsDays(selectedInvVendor?.paymentTerms)));
                  }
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
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Expense / Asset GL Account *
              </label>
              <select
                required
                value={invAccount}
                onChange={(e) => setInvAccount(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                {expenseAndAssetAccounts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} – {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Cost Centre (Optional)
              </label>
              <select
                value={invCostCentre}
                onChange={(e) => setInvCostCentre(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                <option value="">None</option>
                {db.costCentres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} – {c.department}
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
                placeholder="e.g., 50000"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                SAP Input GST Tax Code (TAXINN)
              </label>
              <select
                value={invTaxCode}
                onChange={(e) => handleInvTaxCodeChange(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                {INPUT_TAX_CODES.map((tc) => (
                  <option key={tc.code} value={tc.code}>
                    {tc.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Input GST Amount (INR)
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
                placeholder="e.g., 998314"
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
                placeholder="e.g., Consulting services for Q3 financial controls review"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          {/* Automatic GL & GST Posting Preview */}
          <div className="p-3.5 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#1D2D3E]">
                SAP FB60 Posting &amp; GST Determination Preview (Total: {formatINR(invTotalPreview)})
              </span>
              <span className="font-mono text-[11px] text-[#0064D9]">
                {invGstPreview.supplyType} · {invGstPreview.placeOfSupply}
              </span>
            </div>
            <div className="flex justify-between text-[#354A5F]">
              <span>PK 40 · Debit: {invAccount} (Selected Expense/Asset Account)</span>
              <span className="font-mono tabular-nums">{formatINR(invBaseNum)}</span>
            </div>
            {invTaxNum > 0 && (
              <div className="flex justify-between text-[#354A5F]">
                <span>
                  PK 40 · Debit: 1200 – Input GST Receivable (
                  {invGstPreview.supplyType === 'Intra-State (CGST + SGST)'
                    ? `CGST ${formatINR(invGstPreview.cgstAmount)} + SGST ${formatINR(invGstPreview.sgstAmount)}`
                    : `IGST ${formatINR(invGstPreview.igstAmount)}`}
                  )
                </span>
                <span className="font-mono tabular-nums">{formatINR(invTaxNum)}</span>
              </div>
            )}
            <div className="flex justify-between text-[#354A5F]">
              <span>PK 31 · Credit: 2001 – Accounts Payable – Trade Creditors</span>
              <span className="font-mono tabular-nums">{formatINR(invTotalPreview)}</span>
            </div>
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
              {invSubmitting ? 'Posting Invoice...' : 'Validate & Post Invoice'}
            </button>
          </div>
        </form>
      </Modal>

      {/* VIEW VENDOR INVOICE MODAL */}
      <Modal
        open={Boolean(viewingInvoice)}
        onClose={() => setViewingInvoice(null)}
        title={viewingInvoice ? `Vendor Invoice ${viewingInvoice.invoiceNumber}` : ''}
        subtitle={viewingInvoice ? `${viewingInvoice.vendorName} · GL Document ${viewingInvoice.documentNumber}` : ''}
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
                <div className="text-[#556B82]">Expense / Asset Account</div>
                <div className="mt-0.5">
                  {viewingInvoice.expenseAccountCode} – {viewingInvoice.expenseAccountName}
                </div>
              </div>
              <div>
                <div className="text-[#556B82]">Payment Status</div>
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
                const v = db.vendors.find((x) => x.id === viewingInvoice.vendorId);
                const bd = computeGstBreakdown(
                  viewingInvoice.invoiceAmount,
                  viewingInvoice.taxAmount,
                  viewingInvoice.vendorGstin || v?.gstin,
                  db.settings.gstin
                );
                return viewingInvoice.taxAmount > 0 ? (
                  <>
                    <div className="flex justify-between text-[#556B82]">
                      <span className="font-sans">
                        GST ({bd.supplyType} · HSN/SAC {viewingInvoice.hsnSacCode || '998314'})
                      </span>
                      <span>
                        {bd.supplyType === 'Intra-State (CGST + SGST)'
                          ? `CGST ${formatINR(bd.cgstAmount)} + SGST ${formatINR(bd.sgstAmount)}`
                          : `IGST ${formatINR(bd.igstAmount)}`}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="font-sans text-[#556B82]">Tax / GST Amount</span>
                    <span>{formatINR(0)}</span>
                  </div>
                );
              })()}
              <div className="flex justify-between font-semibold pt-1.5 border-t border-[#EAECEF]">
                <span className="font-sans text-[#1D2D3E]">Total Invoice Amount</span>
                <span>{formatINR(viewingInvoice.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-[#107E3E]">
                <span className="font-sans">Paid to Date</span>
                <span>{formatINR(viewingInvoice.paidAmount)}</span>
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
                    openPaymentModal(inv);
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md cursor-pointer"
                >
                  Record Payment
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* RECORD VENDOR PAYMENT MODAL */}
      <Modal
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Record Vendor Payment"
        subtitle="Supports full or partial settlement · Automatically debits AP (2001) and credits Bank"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <ErrorBanner message={payError} />

          <div>
            <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
              Select Outstanding Vendor Invoice *
            </label>
            <select
              required
              value={payInvoiceId}
              onChange={(e) => {
                setPayInvoiceId(e.target.value);
                const found = db.vendorInvoices.find((i) => i.id === e.target.value);
                if (found) setPayAmount(String(found.outstandingAmount));
              }}
              className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
            >
              <option value="">Select invoice...</option>
              {openInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNumber} · {inv.vendorName} — Outstanding:{' '}
                  {formatINR(inv.outstandingAmount)}
                </option>
              ))}
            </select>
          </div>

          {selectedPayInvoice && (
            <div className="px-3.5 py-2.5 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md text-xs flex flex-wrap justify-between gap-2">
              <span>
                Invoice Total:{' '}
                <strong className="font-mono">{formatINR(selectedPayInvoice.totalAmount)}</strong>
              </span>
              <span>
                Paid:{' '}
                <strong className="font-mono text-[#107E3E]">
                  {formatINR(selectedPayInvoice.paidAmount)}
                </strong>
              </span>
              <span>
                Outstanding:{' '}
                <strong className="font-mono text-[#0064D9]">
                  {formatINR(selectedPayInvoice.outstandingAmount)}
                </strong>
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#1D2D3E]">Payment Amount (INR) *</label>
                {selectedPayInvoice && (
                  <button
                    type="button"
                    onClick={() => setPayAmount(String(selectedPayInvoice.outstandingAmount))}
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
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="Enter full or partial amount"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Payment Date *
              </label>
              <input
                type="date"
                required
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Bank Account *
              </label>
              <select
                required
                value={payBankCode}
                onChange={(e) => setPayBankCode(e.target.value)}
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
                value={payMode}
                onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white"
              >
                <option value="NEFT">NEFT</option>
                <option value="RTGS">RTGS</option>
                <option value="IMPS">IMPS</option>
                <option value="Cheque">Cheque</option>
                <option value="UPI">UPI</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Payment Reference
              </label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Notes</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Optional settlement remark"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="p-3 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md text-xs space-y-1">
            <div className="font-semibold text-[#1D2D3E]">Automatic GL Posting Preview</div>
            <div className="flex justify-between text-[#354A5F]">
              <span>Debit: 2001 – Accounts Payable – Trade Creditors</span>
              <span className="font-mono">{formatINR(Number(payAmount) || 0)}</span>
            </div>
            <div className="flex justify-between text-[#354A5F]">
              <span>Credit: {payBankCode} (Selected Bank Account)</span>
              <span className="font-mono">{formatINR(Number(payAmount) || 0)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setPayModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={paySubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {paySubmitting ? 'Posting Payment...' : 'Post Payment'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
