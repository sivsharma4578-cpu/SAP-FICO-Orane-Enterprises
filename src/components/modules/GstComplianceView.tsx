import React, { useMemo, useState } from 'react';
import { Bot, Download, Landmark, Loader2, Printer, Search } from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import {
  downloadCSV,
  formatDateIN,
  formatINR,
  getTodayISO,
  round2,
} from '../../utils/format';
import { buildGstPrintJob } from '../../utils/printEngine';
import { computeGstComplianceSummary } from '../../utils/reportsEngine';
import { AiInsightPanel } from '../ui/AiAssistWidgets';
import type { ModuleAnalysisData } from '../ui/AiAssistWidgets';
import {
  EmptyState,
  ErrorBanner,
  Modal,
  PageHeaderBand,
  StatusText,
  UnderlineTabs,
} from '../ui/FioriPrimitives';

type GstTab = 'gstr3b' | 'gstr1' | 'gstr2b' | 'challans';

export function GstComplianceView() {
  const { db, activeRole, openDocumentViewer, openPrintPreview, applyServerData, notify } = useFico();
  const [tab, setTab] = useState<GstTab>('gstr3b');
  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2027-03-31');
  const [search, setSearch] = useState('');

  // GSTR-3B Settlement Modal
  const [settleOpen, setSettleOpen] = useState(false);
  const [returnPeriod, setReturnPeriod] = useState('Q2–Q3 FY 2026-27');
  const [settlementDate, setSettlementDate] = useState(getTodayISO());
  const [outputToSettle, setOutputToSettle] = useState('');
  const [itcToUtilize, setItcToUtilize] = useState('');
  const [bankAccountCode, setBankAccountCode] = useState('1001');
  const [challanNumber, setChallanNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [settleError, setSettleError] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);

  // AI GST Advisor
  const [aiGstLoading, setAiGstLoading] = useState(false);
  const [aiGstError, setAiGstError] = useState<string | null>(null);
  const [aiGstAnalysis, setAiGstAnalysis] = useState<ModuleAnalysisData | null>(null);

  const handleAnalyzeGst = async () => {
    setAiGstError(null);
    setAiGstLoading(true);
    try {
      const res = await ficoApi.analyzeAiModule('gst');
      setAiGstAnalysis(res.analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI GST Analysis.';
      setAiGstError(msg);
      notify('error', 'AI GST Advisor Unavailable', msg);
    } finally {
      setAiGstLoading(false);
    }
  };

  const gst = useMemo(
    () => (db ? computeGstComplianceSummary(db, fromDate, toDate) : null),
    [db, fromDate, toDate]
  );

  const filteredGstr1 = useMemo(() => {
    if (!gst) return [];
    const q = search.trim().toLowerCase();
    if (!q) return gst.gstr1Rows;
    return gst.gstr1Rows.filter(
      (r) =>
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.gstin.toLowerCase().includes(q) ||
        r.hsnSacCode.toLowerCase().includes(q)
    );
  }, [gst, search]);

  const filteredGstr2b = useMemo(() => {
    if (!gst) return [];
    const q = search.trim().toLowerCase();
    if (!q) return gst.gstr2bRows;
    return gst.gstr2bRows.filter(
      (r) =>
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.vendorName.toLowerCase().includes(q) ||
        r.gstin.toLowerCase().includes(q) ||
        r.hsnSacCode.toLowerCase().includes(q)
    );
  }, [gst, search]);

  if (!db || !gst) return null;

  const bankAccounts = db.accounts.filter(
    (a) => a.status === 'Active' && (a.subType === 'Bank' || a.subType === 'Cash')
  );

  const openSettlementModal = () => {
    const availOutput = gst.glOutputGstBalance;
    const availItc = gst.glInputItcBalance;
    const suggestedItc = round2(Math.min(availOutput, availItc));
    setReturnPeriod('Q2–Q3 FY 2026-27 (Jul–Dec 2026)');
    setSettlementDate(getTodayISO());
    setOutputToSettle(availOutput > 0 ? String(availOutput) : '');
    setItcToUtilize(suggestedItc > 0 ? String(suggestedItc) : '0');
    setBankAccountCode(bankAccounts[0]?.code ?? '1001');
    setChallanNumber('');
    setNotes('GSTR-3B return filing with ITC set-off and PMT-06 treasury remittance');
    setSettleError(null);
    setSettleOpen(true);
  };

  const handlePostSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettleError(null);
    setSettling(true);
    try {
      const res = await ficoApi.recordGstSettlement({
        returnPeriod,
        settlementDate,
        outputGstSettled: Number(outputToSettle),
        itcUtilized: Number(itcToUtilize) || 0,
        bankAccountCode,
        challanNumber,
        notes,
        createdBy: activeRole,
      });
      applyServerData(res.data);
      notify(
        'success',
        'GSTR-3B Settlement Posted to GL',
        `Challan ${res.settlement.challanNumber} posted via ${res.journalEntry.documentNumber}.`
      );
      setSettleOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to post GST settlement.';
      setSettleError(msg);
      notify('error', 'GST Settlement Rejected', msg);
    } finally {
      setSettling(false);
    }
  };

  const previewCashPayable = round2(
    Math.max(0, (Number(outputToSettle) || 0) - (Number(itcToUtilize) || 0))
  );

  const handleExportCSV = () => {
    if (tab === 'gstr1') {
      downloadCSV(
        `orane_gstr1_outward_${fromDate}_to_${toDate}.csv`,
        ['Invoice #', 'Date', 'Customer Name', 'Customer GSTIN', 'State', 'Supply Type', 'HSN/SAC', 'Rate %', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total GST', 'Invoice Value', 'GL Doc'],
        filteredGstr1.map((r) => [
          r.invoiceNumber,
          formatDateIN(r.invoiceDate),
          r.customerName,
          r.gstin,
          r.stateCode,
          r.supplyType,
          r.hsnSacCode,
          r.gstRate,
          r.taxableValue.toFixed(2),
          r.cgst.toFixed(2),
          r.sgst.toFixed(2),
          r.igst.toFixed(2),
          r.totalTax.toFixed(2),
          r.invoiceValue.toFixed(2),
          r.documentNumber,
        ])
      );
    } else if (tab === 'gstr2b') {
      downloadCSV(
        `orane_gstr2b_inward_itc_${fromDate}_to_${toDate}.csv`,
        ['Invoice #', 'Date', 'Vendor Name', 'Vendor GSTIN', 'State', 'Supply Type', 'HSN/SAC', 'Rate %', 'Taxable Value', 'Input CGST', 'Input SGST', 'Input IGST', 'Total ITC', 'Invoice Value', 'GL Doc'],
        filteredGstr2b.map((r) => [
          r.invoiceNumber,
          formatDateIN(r.invoiceDate),
          r.vendorName,
          r.gstin,
          r.stateCode,
          r.supplyType,
          r.hsnSacCode,
          r.gstRate,
          r.taxableValue.toFixed(2),
          r.cgst.toFixed(2),
          r.sgst.toFixed(2),
          r.igst.toFixed(2),
          r.totalTax.toFixed(2),
          r.invoiceValue.toFixed(2),
          r.documentNumber,
        ])
      );
    } else if (tab === 'challans') {
      downloadCSV(
        'orane_gst_pmt06_settlements.csv',
        ['Settlement ID', 'Challan Number', 'Return Period', 'Filing Date', 'Output GST Settled', 'ITC Utilized', 'Net Cash Paid', 'Bank Account', 'GL Doc'],
        gst.settlements.map((s) => [
          s.id,
          s.challanNumber,
          s.returnPeriod,
          formatDateIN(s.settlementDate),
          s.outputGstSettled.toFixed(2),
          s.itcUtilized.toFixed(2),
          s.cashPaid.toFixed(2),
          `${s.bankAccountCode} - ${s.bankAccountName}`,
          s.documentNumber,
        ])
      );
    } else {
      downloadCSV(
        `orane_gstr3b_summary_${fromDate}_to_${toDate}.csv`,
        ['Section', 'Taxable Value (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total Tax (INR)'],
        [
          ['3.1 Outward Taxable Supplies (Output GST)', gst.outward.taxableValue.toFixed(2), gst.outward.cgst.toFixed(2), gst.outward.sgst.toFixed(2), gst.outward.igst.toFixed(2), gst.outward.totalTax.toFixed(2)],
          ['4. Eligible Input Tax Credit (Inward ITC)', gst.inward.taxableValue.toFixed(2), gst.inward.cgst.toFixed(2), gst.inward.sgst.toFixed(2), gst.inward.igst.toFixed(2), gst.inward.totalTax.toFixed(2)],
          ['6.1 Open GL Output GST Payable (GL 2100)', '', '', '', '', gst.glOutputGstBalance.toFixed(2)],
          ['6.1 Available GL Input GST Credit (GL 1200)', '', '', '', '', gst.glInputItcBalance.toFixed(2)],
          ['6.1 Net GST Payable in Cash (PMT-06)', '', '', '', '', gst.netGlPayable.toFixed(2)],
        ]
      );
    }
  };

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['J1IG', 'GSTR-3B']}
        breadcrumb={`Financial Accounting · India GST Management · CoCd ${db.settings.companyCode}`}
        title="GST Management — GSTR-1, GSTR-2B & GSTR-3B Compliance"
        subtitle={`Registered GSTIN: ${db.settings.gstin} (State 29 – Karnataka) · Automated CGST/SGST vs IGST classification & GSTR-3B GL settlement.`}
        actions={
          <div className="flex items-center gap-2 flex-wrap no-print">
            <button
              type="button"
              onClick={handleAnalyzeGst}
              disabled={aiGstLoading}
              className="px-3.5 py-2 text-xs font-medium text-[#006CE0] bg-[#EBF4FF] border border-[#BBD9FB] hover:bg-[#DCEBFF] rounded-md flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              {aiGstLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
              <span>{aiGstLoading ? 'Analyzing GST...' : 'AI GST Advisor'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => openPrintPreview(buildGstPrintJob(db, tab, fromDate, toDate))}
              className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#006CE0]" />
              <span>Print Return</span>
            </button>
            <button
              type="button"
              onClick={openSettlementModal}
              disabled={gst.glOutputGstBalance <= 0.005}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <Landmark className="w-3.5 h-3.5" />
              <span>Post GSTR-3B Settlement</span>
            </button>
          </div>
        }
        kpis={[
          {
            label: 'Open Output GST Liability (GL 2100)',
            value: formatINR(gst.glOutputGstBalance),
            subtext: `Period billed: ${formatINR(gst.outward.totalTax)}`,
            tone: gst.glOutputGstBalance > 0 ? 'warning' : 'positive',
          },
          {
            label: 'Available Input Tax Credit (GL 1200)',
            value: formatINR(gst.glInputItcBalance),
            subtext: `Period inward ITC: ${formatINR(gst.inward.totalTax)}`,
            tone: 'accent',
          },
          {
            label: gst.netGlPayable > 0 ? 'Net Cash GST Payable (PMT-06)' : 'Excess ITC Carryforward',
            value: formatINR(gst.netGlPayable > 0 ? gst.netGlPayable : gst.excessItcCarryforward),
            subtext:
              gst.netGlPayable > 0
                ? 'After offsetting available Input Tax Credit'
                : 'Available to offset future Output GST',
            tone: gst.netGlPayable > 0 ? 'negative' : 'positive',
          },
          {
            label: 'Total GST Settled (GSTR-3B)',
            value: formatINR(gst.totalSettledOutput),
            subtext: `ITC ${formatINR(gst.totalItcUtilized, false)} · Cash ${formatINR(gst.totalCashPaid, false)}`,
            tone: 'positive',
          },
        ]}
      />

      {aiGstError && <ErrorBanner message={aiGstError} />}
      {aiGstAnalysis && (
        <AiInsightPanel
          badgeLabel="AI GST & ITC Optimization Advisor (J1IG / GSTR-3B)"
          analysis={aiGstAnalysis}
          onClose={() => setAiGstAnalysis(null)}
          footerAction={
            gst.glOutputGstBalance > 0.005 ? (
              <button
                type="button"
                onClick={openSettlementModal}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Landmark className="w-3.5 h-3.5" />
                <span>Open Pre-Filled GSTR-3B Settlement</span>
              </button>
            ) : undefined
          }
        />
      )}

      {/* Explicit Academic GST Simulation Notice */}
      <div className="bg-white border border-[#DDE2E8] rounded-lg px-4 py-3 text-xs text-[#2D3E50] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <strong className="text-[#152232]">Simplified Academic GST Simulation:</strong> Uses
          synthetic GSTINs and demonstration Indian GST rates (0% / 5% / 12% / 18% / 28%) posted to
          dedicated tax control accounts (GL <span className="font-mono font-semibold">1200</span> Input GST
          Receivable &amp; GL <span className="font-mono font-semibold">2100</span> Output GST Payable) so GST is
          never misclassified as revenue or expense. Not connected to the live GSTN portal or
          statutory e-Invoicing/e-Way Bill filing.
        </div>
      </div>

      {/* Period Filter & Underline Sub-Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 no-print">
        <div className="flex-1 min-w-0">
          <UnderlineTabs<GstTab>
            tabs={[
              { id: 'gstr3b', label: 'GSTR-3B Summary & Offset' },
              { id: 'gstr1', label: `GSTR-1 Outward Sales (${gst.gstr1Rows.length})` },
              { id: 'gstr2b', label: `GSTR-2B Inward ITC (${gst.gstr2bRows.length})` },
              { id: 'challans', label: `PMT-06 Settlements (${gst.settlements.length})` },
            ]}
            activeTab={tab}
            onChange={setTab}
          />
        </div>

        <div className="flex items-center gap-2 text-xs pb-1">
          <span className="text-[#5A6B7C]">Tax Period:</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2 py-1.5 border border-[#DDE2E8] rounded-md bg-white"
          />
          <span className="text-[#5A6B7C]">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2 py-1.5 border border-[#DDE2E8] rounded-md bg-white"
          />
        </div>
      </div>

      {/* TAB 1: GSTR-3B SUMMARY */}
      {tab === 'gstr3b' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EAECEF] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#1D2D3E]">
                  Form GSTR-3B — Consolidated GST Return Summary
                </h2>
                <p className="text-xs text-[#556B82]">
                  {db.settings.companyName} · GSTIN {db.settings.gstin} · Period{' '}
                  {formatDateIN(fromDate)} to {formatDateIN(toDate)}
                </p>
              </div>
              <StatusText status={gst.glOutputGstBalance > 0 ? 'Liability Open' : 'Settled'} />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-3 px-4">GSTR-3B Table / Particulars</th>
                    <th className="py-3 px-4 text-right">Taxable Value</th>
                    <th className="py-3 px-4 text-right">CGST (29)</th>
                    <th className="py-3 px-4 text-right">SGST (29)</th>
                    <th className="py-3 px-4 text-right">IGST (Inter-State)</th>
                    <th className="py-3 px-4 text-right">Total GST (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  <tr className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#1D2D3E]">
                        3.1 (a) Outward Taxable Supplies (B2B Sales)
                      </div>
                      <div className="text-[11px] text-[#556B82]">
                        Derived from {gst.gstr1Rows.length} posted Customer Invoices (GL 2100)
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(gst.outward.taxableValue)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(gst.outward.cgst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(gst.outward.sgst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(gst.outward.igst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#1D2D3E]">
                      {formatINR(gst.outward.totalTax)}
                    </td>
                  </tr>

                  <tr className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#1D2D3E]">
                        4 (A) Eligible Input Tax Credit (Inward Supplies)
                      </div>
                      <div className="text-[11px] text-[#556B82]">
                        Derived from {gst.gstr2bRows.length} posted Vendor Invoices (GL 1200)
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(gst.inward.taxableValue)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#107E3E]">
                      {formatINR(gst.inward.cgst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#107E3E]">
                      {formatINR(gst.inward.sgst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#107E3E]">
                      {formatINR(gst.inward.igst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#107E3E]">
                      {formatINR(gst.inward.totalTax)}
                    </td>
                  </tr>

                  <tr className="bg-[#FAFBFD]">
                    <td className="py-3 px-4 font-medium text-[#354A5F]" colSpan={5}>
                      Less: GST Already Discharged via Previous GSTR-3B / PMT-06 Settlements (
                      {gst.settlements.length} filing{gst.settlements.length === 1 ? '' : 's'})
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#556B82]">
                      -{formatINR(gst.totalSettledOutput)}
                    </td>
                  </tr>

                  <tr className="bg-[#F5F9FF] border-t-2 border-[#D9DDE3] font-semibold">
                    <td className="py-3.5 px-4 text-[#1D2D3E]" colSpan={5}>
                      6.1 Current Net GST Cash Payable via PMT-06 (GL 2100 Open{' '}
                      {formatINR(gst.glOutputGstBalance)} − GL 1200 ITC{' '}
                      {formatINR(gst.glInputItcBalance)})
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-sm text-[#0064D9]">
                      {formatINR(gst.netGlPayable)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* SAP Tax Code Reference Matrix */}
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-5">
            <h3 className="text-sm font-semibold text-[#1D2D3E] mb-1">
              Configured SAP India GST Tax Codes (FTXP / TAXINN)
            </h3>
            <p className="text-xs text-[#556B82] mb-4">
              Place of Supply automatically compares Party GSTIN State Code against Orane
              Enterprises Registration (29 – Karnataka): matching state splits 50/50 into CGST +
              SGST; other states post IGST.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-2 pr-4">Input Code (AP)</th>
                    <th className="py-2 px-4">Output Code (AR)</th>
                    <th className="py-2 px-4">GST Rate Slab</th>
                    <th className="py-2 px-4">Intra-State Split</th>
                    <th className="py-2 px-4">Inter-State</th>
                    <th className="py-2 pl-4">Typical HSN / SAC Services</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  {[
                    ['V0', 'A0', '0% (Exempt / Nil)', '0% + 0%', '0%', 'Exempt financial / non-GST supplies'],
                    ['V1', 'A1', '5% GST', '2.5% CGST + 2.5% SGST', '5% IGST', '9965 Logistics / essential transport'],
                    ['V2', 'A2', '12% GST', '6% CGST + 6% SGST', '12% IGST', '9983 Specialized technical services'],
                    ['V3', 'A3', '18% GST (Standard)', '9% CGST + 9% SGST', '18% IGST', '998313 IT Consulting, 998314 Cloud, 997212 Lease'],
                    ['V4', 'A4', '28% GST', '14% CGST + 14% SGST', '28% IGST', '8517 / High-end hardware & luxury items'],
                  ].map(([inCode, outCode, slab, intra, inter, desc]) => (
                    <tr key={inCode}>
                      <td className="py-2 pr-4 font-mono font-semibold text-[#0064D9]">{inCode}</td>
                      <td className="py-2 px-4 font-mono font-semibold text-[#0064D9]">{outCode}</td>
                      <td className="py-2 px-4 font-medium text-[#1D2D3E]">{slab}</td>
                      <td className="py-2 px-4 font-mono text-[#556B82]">{intra}</td>
                      <td className="py-2 px-4 font-mono text-[#556B82]">{inter}</td>
                      <td className="py-2 pl-4 text-[#556B82]">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GSTR-1 OUTWARD SUPPLIES */}
      {tab === 'gstr1' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-3.5 no-print">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-[#556B82] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice #, customer, GSTIN, or HSN/SAC..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-3 px-4">Invoice # / Date</th>
                    <th className="py-3 px-4">Customer &amp; GSTIN</th>
                    <th className="py-3 px-3">Supply / SAC</th>
                    <th className="py-3 px-3 text-right">Taxable Value</th>
                    <th className="py-3 px-3 text-right">CGST</th>
                    <th className="py-3 px-3 text-right">SGST</th>
                    <th className="py-3 px-3 text-right">IGST</th>
                    <th className="py-3 px-3 text-right">Total Tax</th>
                    <th className="py-3 px-4">GL Doc</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  {filteredGstr1.map((r) => (
                    <tr key={r.invoiceId} className="hover:bg-[#F9FAFB]">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#1D2D3E]">
                          {r.invoiceNumber}
                        </div>
                        <div className="text-[11px] font-mono text-[#556B82]">
                          {formatDateIN(r.invoiceDate)}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[#1D2D3E]">{r.customerName}</div>
                        <div className="text-[11px] font-mono text-[#556B82]">{r.gstin}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="text-[#354A5F]">{r.supplyType}</div>
                        <div className="text-[11px] font-mono text-[#556B82]">
                          SAC {r.hsnSacCode} · {r.gstRate}%
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatINR(r.taxableValue)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.cgst > 0 ? formatINR(r.cgst) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.sgst > 0 ? formatINR(r.sgst) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.igst > 0 ? formatINR(r.igst) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#1D2D3E]">
                        {formatINR(r.totalTax)}
                      </td>
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDocumentViewer(r.documentNumber)}
                          className="text-[#0064D9] hover:underline cursor-pointer"
                        >
                          {r.documentNumber}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#FAFBFD] border-t border-[#D9DDE3] font-semibold">
                    <td colSpan={3} className="py-3 px-4 text-[#1D2D3E]">
                      Total Outward Supplies (GSTR-1)
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(gst.outward.taxableValue)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(gst.outward.cgst)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(gst.outward.sgst)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(gst.outward.igst)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0064D9]">
                      {formatINR(gst.outward.totalTax)}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: GSTR-2B INWARD ITC */}
      {tab === 'gstr2b' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#D9DDE3] rounded-lg p-3.5 no-print">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-[#556B82] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search vendor invoice #, vendor, GSTIN, or HSN/SAC..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                    <th className="py-3 px-4">Invoice # / Date</th>
                    <th className="py-3 px-4">Vendor &amp; GSTIN</th>
                    <th className="py-3 px-3">Supply / SAC</th>
                    <th className="py-3 px-3 text-right">Taxable Value</th>
                    <th className="py-3 px-3 text-right">Input CGST</th>
                    <th className="py-3 px-3 text-right">Input SGST</th>
                    <th className="py-3 px-3 text-right">Input IGST</th>
                    <th className="py-3 px-3 text-right">Total ITC</th>
                    <th className="py-3 px-4">GL Doc</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECEF]">
                  {filteredGstr2b.map((r) => (
                    <tr key={r.invoiceId} className="hover:bg-[#F9FAFB]">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#1D2D3E]">
                          {r.invoiceNumber}
                        </div>
                        <div className="text-[11px] font-mono text-[#556B82]">
                          {formatDateIN(r.invoiceDate)}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[#1D2D3E]">{r.vendorName}</div>
                        <div className="text-[11px] font-mono text-[#556B82]">{r.gstin}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="text-[#354A5F]">{r.supplyType}</div>
                        <div className="text-[11px] font-mono text-[#556B82]">
                          SAC {r.hsnSacCode} · {r.gstRate}%
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatINR(r.taxableValue)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.cgst > 0 ? formatINR(r.cgst) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.sgst > 0 ? formatINR(r.sgst) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.igst > 0 ? formatINR(r.igst) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#107E3E]">
                        {formatINR(r.totalTax)}
                      </td>
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDocumentViewer(r.documentNumber)}
                          className="text-[#0064D9] hover:underline cursor-pointer"
                        >
                          {r.documentNumber}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#FAFBFD] border-t border-[#D9DDE3] font-semibold">
                    <td colSpan={3} className="py-3 px-4 text-[#1D2D3E]">
                      Total Eligible Input Tax Credit (GSTR-2B)
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(gst.inward.taxableValue)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(gst.inward.cgst)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(gst.inward.sgst)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(gst.inward.igst)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#107E3E]">
                      {formatINR(gst.inward.totalTax)}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PMT-06 SETTLEMENTS */}
      {tab === 'challans' && (
        <>
          {gst.settlements.length === 0 ? (
            <EmptyState
              title="No GST Settlements Posted Yet"
              description="Post a GSTR-3B return settlement to offset Input Tax Credit against Output GST and remit the balance via PMT-06 challan."
              actionLabel="Post GSTR-3B Settlement"
              onAction={openSettlementModal}
            />
          ) : (
            <div className="bg-white border border-[#D9DDE3] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FAFBFD] border-b border-[#D9DDE3] text-[11px] font-semibold text-[#556B82]">
                      <th className="py-3 px-4">Challan / CIN</th>
                      <th className="py-3 px-4">Return Period</th>
                      <th className="py-3 px-4">Filing Date</th>
                      <th className="py-3 px-4 text-right">Output Discharged</th>
                      <th className="py-3 px-4 text-right">ITC Set-Off</th>
                      <th className="py-3 px-4 text-right">Net Cash Paid</th>
                      <th className="py-3 px-4">Bank Account</th>
                      <th className="py-3 px-4">GL Doc</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAECEF]">
                    {gst.settlements.map((s) => (
                      <tr key={s.id} className="hover:bg-[#F9FAFB]">
                        <td className="py-3 px-4 font-mono font-semibold text-[#1D2D3E] whitespace-nowrap">
                          {s.challanNumber}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#1D2D3E]">{s.returnPeriod}</div>
                          {s.notes && <div className="text-[11px] text-[#556B82]">{s.notes}</div>}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#556B82] whitespace-nowrap">
                          {formatDateIN(s.settlementDate)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                          {formatINR(s.outputGstSettled)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#107E3E]">
                          {formatINR(s.itcUtilized)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#1D2D3E]">
                          {formatINR(s.cashPaid)}
                        </td>
                        <td className="py-3 px-4 text-[#556B82] whitespace-nowrap">
                          {s.bankAccountCode} – {s.bankAccountName}
                        </td>
                        <td className="py-3 px-4 font-mono whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openDocumentViewer(s.documentNumber)}
                            className="text-[#0064D9] hover:underline cursor-pointer"
                          >
                            {s.documentNumber}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* POST GSTR-3B SETTLEMENT MODAL */}
      <Modal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        title="Post GSTR-3B Tax Settlement & PMT-06 Challan"
        subtitle="Offsets Output GST Payable (2100) using Input Tax Credit (1200) and remits net cash from Bank"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handlePostSettlement} className="space-y-4">
          <ErrorBanner message={settleError} />

          <div className="px-3.5 py-2.5 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md text-xs flex flex-wrap justify-between gap-2">
            <span>
              Open Output GST (2100):{' '}
              <strong className="font-mono text-[#1D2D3E]">
                {formatINR(gst.glOutputGstBalance)}
              </strong>
            </span>
            <span>
              Available ITC (1200):{' '}
              <strong className="font-mono text-[#107E3E]">
                {formatINR(gst.glInputItcBalance)}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                GST Return Period *
              </label>
              <input
                type="text"
                required
                value={returnPeriod}
                onChange={(e) => setReturnPeriod(e.target.value)}
                placeholder="e.g., Q3 FY 2026-27"
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Filing / Settlement Date *
              </label>
              <input
                type="date"
                required
                value={settlementDate}
                onChange={(e) => setSettlementDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Output GST to Discharge (INR) *
              </label>
              <input
                type="number"
                required
                step="0.01"
                value={outputToSettle}
                onChange={(e) => setOutputToSettle(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Input Tax Credit (ITC) Set-Off (INR)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={itcToUtilize}
                onChange={(e) => setItcToUtilize(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Bank Account for Net Cash Challan
              </label>
              <select
                value={bankAccountCode}
                onChange={(e) => setBankAccountCode(e.target.value)}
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
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">
                Challan / CIN Reference
              </label>
              <input
                type="text"
                value={challanNumber}
                onChange={(e) => setChallanNumber(e.target.value)}
                placeholder="Auto-generated PMT06 if blank"
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9DDE3] rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#1D2D3E] mb-1">Filing Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D9DDE3] rounded-md"
              />
            </div>
          </div>

          <div className="p-3.5 bg-[#FAFBFD] border border-[#D9DDE3] rounded-md text-xs space-y-1">
            <div className="font-semibold text-[#1D2D3E]">Automatic Double-Entry GL Preview</div>
            <div className="flex justify-between text-[#354A5F]">
              <span>Debit: 2100 – Output GST Payable</span>
              <span className="font-mono">{formatINR(Number(outputToSettle) || 0)}</span>
            </div>
            {Number(itcToUtilize) > 0 && (
              <div className="flex justify-between text-[#107E3E]">
                <span>Credit: 1200 – Input GST Receivable (ITC Set-Off)</span>
                <span className="font-mono">{formatINR(Number(itcToUtilize) || 0)}</span>
              </div>
            )}
            {previewCashPayable > 0 && (
              <div className="flex justify-between text-[#354A5F]">
                <span>Credit: {bankAccountCode} (PMT-06 Net Cash Remittance)</span>
                <span className="font-mono">{formatINR(previewCashPayable)}</span>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAECEF]">
            <button
              type="button"
              onClick={() => setSettleOpen(false)}
              className="px-4 py-2 text-xs font-medium text-[#354A5F] bg-white border border-[#D9DDE3] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={settling}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {settling ? 'Posting Settlement...' : 'Post GSTR-3B Settlement'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
