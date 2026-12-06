import React, { useMemo, useState } from 'react';
import { Download, Eye, Search } from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { getPersonaForRole } from '../../types/fico';
import { downloadCSV, formatDateIN, formatDateTimeIN, formatINR } from '../../utils/format';
import { EmptyState, PageHeaderBand, StatusText } from '../ui/FioriPrimitives';

export function TransactionHistoryView() {
  const { db, openDocumentViewer } = useFico();
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const filtered = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.auditTrail.filter((rec) => {
      if (moduleFilter !== 'All' && rec.module !== moduleFilter) return false;
      if (statusFilter !== 'All' && rec.postingStatus !== statusFilter) return false;
      if (q) {
        const persona = getPersonaForRole(rec.createdBy);
        const matches =
          rec.transactionId.toLowerCase().includes(q) ||
          rec.documentNumber.toLowerCase().includes(q) ||
          rec.referenceNumber.toLowerCase().includes(q) ||
          rec.transactionType.toLowerCase().includes(q) ||
          rec.description.toLowerCase().includes(q) ||
          rec.createdBy.toLowerCase().includes(q) ||
          persona.name.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [db, search, moduleFilter, statusFilter]);

  if (!db) return null;

  const postedCount = db.auditTrail.filter((r) => r.postingStatus === 'Posted').length;
  const reversedCount = db.auditTrail.filter((r) => r.postingStatus === 'Reversed').length;
  const draftCount = db.auditTrail.filter((r) => r.postingStatus === 'Draft').length;

  const exportCSV = () => {
    downloadCSV(
      'orane_transaction_audit_history.csv',
      [
        'Transaction ID',
        'Document Number',
        'Module',
        'Transaction Type',
        'Posting Date',
        'Amount (INR)',
        'Created By',
        'Posting Status',
        'Reference Number',
        'Description',
        'Timestamp',
      ],
      filtered.map((r) => {
        const persona = getPersonaForRole(r.createdBy);
        return [
          r.transactionId,
          r.documentNumber,
          r.module,
          r.transactionType,
          formatDateIN(r.date),
          r.amount.toFixed(2),
          `${persona.name} (${r.createdBy})`,
          r.postingStatus,
          r.referenceNumber,
          r.description,
          formatDateTimeIN(r.timestamp),
        ];
      })
    );
  };

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['FB03', 'AUDIT']}
        breadcrumb={`Financial Accounting · Document Journal & Audit Trail · CoCd ${db.settings.companyCode}`}
        title="Transaction History & Audit Trail"
        subtitle="Immutable chronological audit log tracking every GL, AP, AR, GST, and Cost Centre document with persona attribution and FB08 reversal access."
        actions={
          <button
            type="button"
            onClick={exportCSV}
            className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Audit CSV</span>
          </button>
        }
        kpis={[
          {
            label: 'Total Audit Records',
            value: String(db.auditTrail.length),
            subtext: 'Across FI, CO & GST modules',
          },
          {
            label: 'Posted Documents',
            value: String(postedCount),
            subtext: 'Immutable active ledger postings',
            tone: 'positive',
          },
          {
            label: 'Contra Reversals (FB08)',
            value: String(reversedCount),
            subtext: 'Audit-compliant offset reversals',
            tone: reversedCount > 0 ? 'warning' : 'default',
          },
          {
            label: 'Unposted Drafts',
            value: String(draftCount),
            subtext: 'Excluded from financial reports',
            tone: 'accent',
          },
        ]}
      />

      <div className="bg-white border border-[#DDE2E8] rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#6B7C8E] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search transaction ID, document #, reference, persona, or description..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[#DDE2E8] rounded-lg focus:outline-none focus:border-[#006CE0]"
          />
        </div>
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-[#DDE2E8] rounded-lg bg-white text-[#152232]"
        >
          <option value="All">All Modules</option>
          <option value="GL">General Ledger (GL)</option>
          <option value="AP">Accounts Payable (AP)</option>
          <option value="AR">Accounts Receivable (AR)</option>
          <option value="TAX">GST &amp; Tax Compliance (TAX)</option>
          <option value="CO">Cost Centres (CO)</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-[#DDE2E8] rounded-lg bg-white text-[#152232]"
        >
          <option value="All">All Posting Statuses</option>
          <option value="Posted">Posted</option>
          <option value="Draft">Draft</option>
          <option value="Reversed">Reversed</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching audit records"
          description="Clear your filters to view all recorded accounting transactions."
        />
      ) : (
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E7EE] text-[11px] font-semibold text-[#5A6B7C]">
                  <th className="py-3 px-4">Transaction ID</th>
                  <th className="py-3 px-4">Document #</th>
                  <th className="py-3 px-4">Transaction Type</th>
                  <th className="py-3 px-4">Posting Date</th>
                  <th className="py-3 px-4">Reference #</th>
                  <th className="py-3 px-4 text-right">Amount (₹)</th>
                  <th className="py-3 px-4">Posted By</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1F5] text-xs">
                {filtered.map((rec) => {
                  const persona = getPersonaForRole(rec.createdBy);
                  return (
                    <tr key={rec.transactionId} className="hover:bg-[#FAFBFD] transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-[#152232] whitespace-nowrap">
                        {rec.transactionId}
                      </td>
                      <td className="py-3.5 px-4 font-mono whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDocumentViewer(rec.documentNumber)}
                          className="text-[#006CE0] hover:underline font-semibold cursor-pointer"
                          title="Open in SAP FB03 Document Viewer"
                        >
                          {rec.documentNumber}
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#152232]">
                          <span className="font-mono text-[#5A6B7C] mr-1.5">[{rec.module}]</span>
                          {rec.transactionType}
                        </div>
                        <div className="text-[11px] text-[#6B7C8E] max-w-xs truncate">
                          {rec.description}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-[#5A6B7C] whitespace-nowrap">
                        {formatDateIN(rec.date)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#2D3E50] whitespace-nowrap">
                        {rec.referenceNumber}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#152232] whitespace-nowrap">
                        {formatINR(rec.amount)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-[#152232]">{persona.name}</div>
                        <div className="text-[11px] text-[#6B7C8E]">{rec.createdBy}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusText status={rec.postingStatus} />
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDocumentViewer(rec.documentNumber)}
                          className="px-2.5 py-1 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3 h-3 text-[#006CE0]" />
                          <span>View / Reverse</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
