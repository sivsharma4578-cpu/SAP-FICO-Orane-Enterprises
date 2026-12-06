import React, { useMemo, useState } from 'react';
import { Download, Plus, Search } from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import type { AccountSubType, AccountType } from '../../types/fico';
import { downloadCSV, formatINR } from '../../utils/format';
import { computeAccountBalances } from '../../utils/reportsEngine';
import { AiSmartFillBar } from '../ui/AiAssistWidgets';
import { ErrorBanner, Modal, PageHeaderBand, StatusText } from '../ui/FioriPrimitives';

const ACCOUNT_TYPES: AccountType[] = ['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'];

const SUBTYPE_BY_TYPE: Record<AccountType, AccountSubType[]> = {
  Asset: ['Bank', 'Cash', 'Accounts Receivable', 'Other Current Asset', 'Fixed Asset'],
  Liability: ['Accounts Payable', 'Tax Payable', 'Other Liability'],
  Equity: ['Equity'],
  Revenue: ['Operating Revenue', 'Other Income'],
  Expense: ['Cost of Services', 'Operating Expense', 'Other Expense'],
};

export function ChartOfAccountsView() {
  const { db, applyServerData, notify } = useFico();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState<AccountType>('Expense');
  const [formSubType, setFormSubType] = useState<AccountSubType>('Operating Expense');
  const [formDesc, setFormDesc] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const balances = useMemo(() => (db ? computeAccountBalances(db) : {}), [db]);

  const filteredAccounts = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.accounts.filter((a) => {
      if (typeFilter !== 'All' && a.type !== typeFilter) return false;
      if (statusFilter !== 'All' && a.status !== statusFilter) return false;
      if (
        q &&
        !a.code.toLowerCase().includes(q) &&
        !a.name.toLowerCase().includes(q) &&
        !a.subType.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db, search, typeFilter, statusFilter]);

  if (!db) return null;

  const activeCount = db.accounts.filter((a) => a.status === 'Active').length;
  const inactiveCount = db.accounts.filter((a) => a.status !== 'Active').length;
  const controlCount = db.accounts.filter((a) => a.isControlAccount).length;

  const handleTypeChange = (nextType: AccountType) => {
    setFormType(nextType);
    setFormSubType(SUBTYPE_BY_TYPE[nextType][0]);
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await ficoApi.addAccount({
        code: formCode,
        name: formName,
        type: formType,
        subType: formSubType,
        description: formDesc,
      });
      applyServerData(res.data);
      notify('success', 'GL Account Created', `Account ${formCode} – ${formName} added to Chart of Accounts.`);
      setAddModalOpen(false);
      setFormCode('');
      setFormName('');
      setFormDesc('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add GL account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (code: string, current: 'Active' | 'Inactive') => {
    const nextStatus = current === 'Active' ? 'Inactive' : 'Active';
    try {
      const res = await ficoApi.updateAccountStatus(code, nextStatus);
      applyServerData(res.data);
      notify(
        'info',
        `Account ${code} ${nextStatus === 'Active' ? 'Activated' : 'Deactivated'}`,
        nextStatus === 'Inactive'
          ? 'Postings to this account will now be rejected by the accounting engine.'
          : 'Account is now open for postings.'
      );
    } catch (err) {
      notify('error', 'Status Update Blocked', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Account Code',
      'Account Name',
      'Type',
      'Sub-Type',
      'Normal Balance',
      'Total Debit (INR)',
      'Total Credit (INR)',
      'Closing Balance (INR)',
      'Status',
    ];
    const rows = filteredAccounts.map((acc) => {
      const b = balances[acc.code] ?? { totalDebit: 0, totalCredit: 0, balance: 0 };
      return [
        acc.code,
        acc.name,
        acc.type,
        acc.subType,
        acc.normalBalance,
        b.totalDebit.toFixed(2),
        b.totalCredit.toFixed(2),
        b.balance.toFixed(2),
        acc.status,
      ];
    });
    downloadCSV('orane_chart_of_accounts.csv', headers, rows);
  };

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['FS00']}
        breadcrumb={`Financial Accounting · G/L Account Master Data · CoCd ${db.settings.companyCode}`}
        title="Chart of Accounts"
        subtitle="Central operating Chart of Accounts (INT-ORAN) governing all Financial Accounting and Controlling postings for Orane Enterprises."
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
              onClick={() => {
                setFormError(null);
                setAddModalOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add GL Account</span>
            </button>
          </>
        }
        kpis={[
          {
            label: 'Total G/L Accounts',
            value: String(db.accounts.length),
            subtext: 'Chart of Accounts INT-ORAN',
          },
          {
            label: 'Active for Posting',
            value: String(activeCount),
            subtext: 'Open across FI & CO modules',
            tone: 'positive',
          },
          {
            label: 'Blocked / Inactive',
            value: String(inactiveCount),
            subtext: 'Rejected by validation rules',
            tone: inactiveCount > 0 ? 'warning' : 'default',
          },
          {
            label: 'Reconciliation Accounts',
            value: String(controlCount),
            subtext: 'AP (2001) & AR (1100) Control',
            tone: 'accent',
          },
        ]}
      />

      {/* Filter Toolbar */}
      <div className="bg-white border border-[#DDE2E8] rounded-xl px-4 py-3.5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#6B7C8E] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by code, name, or category..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[#DDE2E8] rounded-lg focus:outline-none focus:border-[#006CE0]"
          />
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-0.5 p-1 bg-[#F4F6F9] border border-[#E5E9F0] rounded-lg">
            {['All', ...ACCOUNT_TYPES].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  typeFilter === t
                    ? 'bg-white text-[#006CE0] shadow-xs font-semibold'
                    : 'text-[#5A6B7C] hover:text-[#152232]'
                }`}
              >
                {t === 'All' ? 'All Types' : t}
              </button>
            ))}
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by account status"
            className="text-xs border border-[#DDE2E8] rounded-lg px-3 py-2 bg-white text-[#152232] focus:outline-none focus:border-[#006CE0]"
          >
            <option value="All">All Statuses</option>
            <option value="Active">Active Only</option>
            <option value="Inactive">Inactive Only</option>
          </select>
        </div>
      </div>

      {/* Accounts Table */}
      <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E7EE] text-[11px] font-semibold text-[#5A6B7C]">
                <th className="py-3 px-5">Code</th>
                <th className="py-3 px-4">Account Name</th>
                <th className="py-3 px-4">Type &amp; Category</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Total Debit (₹)</th>
                <th className="py-3 px-4 text-right">Total Credit (₹)</th>
                <th className="py-3 px-4 text-right">Closing Balance (₹)</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1F5] text-xs">
              {filteredAccounts.map((acc) => {
                const b = balances[acc.code] ?? { totalDebit: 0, totalCredit: 0, balance: 0 };
                return (
                  <tr key={acc.code} className="hover:bg-[#FAFBFD] transition-colors">
                    <td className="py-3.5 px-5 font-mono font-bold text-[#152232] whitespace-nowrap">
                      {acc.code}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[#152232] flex items-center flex-wrap gap-1.5">
                        <span>{acc.name}</span>
                        {acc.isControlAccount && (
                          <span className="text-[11px] font-medium text-[#006CE0]">
                            · Reconciliation Control
                          </span>
                        )}
                      </div>
                      {acc.description && (
                        <div className="text-[11px] text-[#6B7C8E] mt-0.5">{acc.description}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="font-semibold text-[#152232]">{acc.type}</span>
                      <span className="mx-1.5 text-[#CBD5E1]">·</span>
                      <span className="text-[#5A6B7C]">{acc.subType}</span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusText status={acc.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#152232] whitespace-nowrap">
                      {b.totalDebit > 0 ? formatINR(b.totalDebit) : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#152232] whitespace-nowrap">
                      {b.totalCredit > 0 ? formatINR(b.totalCredit) : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#152232] whitespace-nowrap">
                      {formatINR(b.balance)}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      {acc.isControlAccount ? (
                        <span className="text-[11px] text-[#8C9CAE]">Protected</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(acc.code, acc.status)}
                          className="px-2.5 py-1 text-[11px] font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md cursor-pointer"
                        >
                          {acc.status === 'Active' ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add GL Account Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Create General Ledger Account"
        subtitle="Add a new account to Orane Enterprises Chart of Accounts (ORIN)"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleAddAccount} className="space-y-4">
          <ErrorBanner message={formError} />
          <AiSmartFillBar
            formType="gl-account"
            title="AI Suggest SAP GL Account (FS00)"
            placeholder="e.g., Create an expense account for AI & SaaS Software Subscriptions"
            presets={[
              {
                label: 'SaaS Subscriptions (Expense)',
                prompt: 'Create a new operating expense account for Enterprise SaaS & AI Software Subscriptions',
              },
              {
                label: 'Security Deposit (Asset)',
                prompt: 'Create a current asset account for Office Lease Security Deposits',
              },
              {
                label: 'TDS Payable (Liability)',
                prompt: 'Create a tax liability account for TDS Payable under Income Tax Act',
              },
            ]}
            onApplyFields={(fields) => {
              if (fields.code) setFormCode(String(fields.code));
              if (fields.name) setFormName(String(fields.name));
              if (fields.type && ACCOUNT_TYPES.includes(fields.type as AccountType)) {
                const nextType = fields.type as AccountType;
                setFormType(nextType);
                const allowedSubs = SUBTYPE_BY_TYPE[nextType];
                const candidateSub = String(fields.subType || '') as AccountSubType;
                setFormSubType(
                  allowedSubs.includes(candidateSub) ? candidateSub : allowedSubs[0]
                );
              }
              if (fields.description) setFormDesc(String(fields.description));
              notify(
                'success',
                'AI Suggested GL Account Master',
                `Suggested unused GL Code ${fields.code} — review and click Create GL Account.`
              );
            }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Account Code *
              </label>
              <input
                type="text"
                required
                value={formCode}
                onChange={(e) => setFormCode(e.target.value)}
                placeholder="e.g., 6012"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Account Type *
              </label>
              <select
                value={formType}
                onChange={(e) => handleTypeChange(e.target.value as AccountType)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white focus:outline-none focus:border-[#0064D9]"
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Account Name *</label>
            <input
              type="text"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="e.g., Software Research & Development Expense"
              className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
              Financial Statement Classification *
            </label>
            <select
              value={formSubType}
              onChange={(e) => setFormSubType(e.target.value as AccountSubType)}
              className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md bg-white focus:outline-none focus:border-[#0064D9]"
            >
              {SUBTYPE_BY_TYPE[formType].map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Description</label>
            <textarea
              rows={2}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Usage guidance and accounting scope for this GL account..."
              className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md focus:outline-none focus:border-[#0064D9]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md hover:bg-[#F5F6F7] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Creating...' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
