import type { AccountingDatabase, JournalEntry } from '../types/fico';
import { formatDateIN, formatDateTimeIN, formatINR } from './format';
import {
  computeAPAgeing,
  computeARAgeing,
  computeBalanceSheet,
  computeCostCentreReport,
  computeGstComplianceSummary,
  computeProfitAndLoss,
  computeTrialBalance,
} from './reportsEngine';

export interface PrintJob {
  id: string;
  title: string;
  subtitle: string;
  tcode: string;
  filename: string;
  orientation: 'portrait' | 'landscape';
  bodyHtml: string;
  summaryBadges?: { label: string; value: string }[];
}

function escapeHtml(val: string | number | undefined | null): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Wraps a formatted SAP report body in a complete, self-contained A4 HTML document
 * suitable for both hidden-iframe native printing AND instant local HTML/PDF download.
 */
export function buildStandalonePrintDocument(
  db: AccountingDatabase,
  job: PrintJob,
  options: { orientation?: 'portrait' | 'landscape'; includeSignatory?: boolean; includeToolbar?: boolean } = {}
): string {
  const orientation = options.orientation ?? job.orientation;
  const includeSignatory = options.includeSignatory ?? true;
  const includeToolbar = options.includeToolbar ?? false;
  const generatedAt = formatDateTimeIN(new Date().toISOString());

  const summaryHtml =
    job.summaryBadges && job.summaryBadges.length > 0
      ? `<div class="kpi-strip">${job.summaryBadges
          .map(
            (b) =>
              `<div class="kpi-box"><div class="kpi-label">${escapeHtml(b.label)}</div><div class="kpi-value">${escapeHtml(b.value)}</div></div>`
          )
          .join('')}</div>`
      : '';

  const signatoryHtml = includeSignatory
    ? `<div class="signatory-grid">
        <div class="sig-block">
          <div class="sig-line"></div>
          <div class="sig-title">Prepared By (Accountant / Subledger Exec)</div>
          <div class="sig-sub">Company Code ${escapeHtml(db.settings.companyCode)} · ${escapeHtml(db.settings.fiscalYear)}</div>
        </div>
        <div class="sig-block">
          <div class="sig-line"></div>
          <div class="sig-title">Reviewed By (Finance Manager)</div>
          <div class="sig-sub">Double-Entry &amp; Subledger Control Verified</div>
        </div>
        <div class="sig-block">
          <div class="sig-line"></div>
          <div class="sig-title">Authorized Signatory</div>
          <div class="sig-sub">${escapeHtml(db.settings.companyName)}</div>
        </div>
      </div>`
    : '';

  const toolbarHtml = includeToolbar
    ? `<div class="local-toolbar no-print">
        <div><strong>SAP FICO Output Spool (${escapeHtml(job.tcode)})</strong> — ${escapeHtml(job.title)}</div>
        <button onclick="window.print()">Print / Save as PDF</button>
      </div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(job.title)} — ${escapeHtml(db.settings.companyName)}</title>
  <style>
    @page { size: A4 ${orientation}; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: ${includeToolbar ? '0 24px 32px' : '24px'};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #1D2D3E;
      background: #FFFFFF;
      font-size: 11.5px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .local-toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      background: #283848;
      color: #FFFFFF;
      padding: 10px 20px;
      margin: 0 -24px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
    }
    .local-toolbar button {
      background: #0070F2;
      color: #FFFFFF;
      border: none;
      padding: 7px 14px;
      border-radius: 4px;
      font-weight: 600;
      cursor: pointer;
      font-size: 12px;
    }
    .letterhead {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      padding-bottom: 12px;
      border-bottom: 2px solid #1D2D3E;
      margin-bottom: 16px;
      gap: 16px;
    }
    .company-name {
      font-size: 17px;
      font-weight: 700;
      color: #1D2D3E;
      margin: 0 0 3px;
    }
    .company-meta {
      font-size: 10.5px;
      color: #556B82;
    }
    .doc-badge {
      text-align: right;
      font-size: 10.5px;
      color: #556B82;
    }
    .doc-tcode {
      display: inline-block;
      background: #283848;
      color: #FFFFFF;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 3px;
      font-size: 10px;
      margin-bottom: 4px;
    }
    .report-title {
      font-size: 15px;
      font-weight: 700;
      color: #1D2D3E;
      margin: 0 0 2px;
    }
    .report-subtitle {
      font-size: 11px;
      color: #556B82;
      margin: 0 0 14px;
    }
    .kpi-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 10px;
      margin-bottom: 16px;
    }
    .kpi-box {
      border: 1px solid #D9DDE3;
      background: #FAFBFD;
      border-radius: 4px;
      padding: 8px 10px;
    }
    .kpi-label {
      font-size: 10px;
      color: #556B82;
      margin-bottom: 3px;
    }
    .kpi-value {
      font-size: 13px;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #1D2D3E;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 14px;
      font-size: 11px;
    }
    th {
      background: #F4F6F8;
      color: #354A5F;
      font-weight: 600;
      text-align: left;
      padding: 7px 8px;
      border-top: 1px solid #C8CFD8;
      border-bottom: 1px solid #C8CFD8;
      font-size: 10px;
    }
    td {
      padding: 6px 8px;
      border-bottom: 1px solid #EAECEF;
      vertical-align: top;
    }
    .num {
      text-align: right;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .section-row td {
      background: #FAFBFD;
      font-weight: 700;
      color: #1D2D3E;
      padding-top: 8px;
      padding-bottom: 8px;
    }
    .subtotal-row td {
      font-weight: 700;
      background: #F5F9FF;
      border-top: 1px solid #C8CFD8;
      border-bottom: 1px solid #C8CFD8;
    }
    .total-row td {
      font-weight: 700;
      background: #FAFBFD;
      border-top: 2px solid #1D2D3E;
      border-bottom: 2px solid #1D2D3E;
      color: #1D2D3E;
    }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
    }
    .pos { color: #107E3E; }
    .neg { color: #BB0000; }
    .accent { color: #0064D9; }
    .muted { color: #556B82; font-size: 10px; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      border: 1px solid #D9DDE3;
      background: #FAFBFD;
      padding: 10px 12px;
      border-radius: 4px;
      margin-bottom: 14px;
    }
    .signatory-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 24px;
      margin-top: 28px;
      page-break-inside: avoid;
    }
    .sig-line {
      border-top: 1px solid #556B82;
      margin-bottom: 6px;
      height: 24px;
    }
    .sig-title {
      font-weight: 600;
      font-size: 10.5px;
      color: #1D2D3E;
    }
    .sig-sub {
      font-size: 9.5px;
      color: #556B82;
    }
    .footer-note {
      margin-top: 20px;
      padding-top: 8px;
      border-top: 1px solid #D9DDE3;
      display: flex;
      justify-content: space-between;
      font-size: 9.5px;
      color: #6B7E91;
    }
    @media print {
      .no-print { display: none !important; }
      body { padding: 0; }
      tr { page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  ${toolbarHtml}
  <div class="letterhead">
    <div>
      <div class="company-name">${escapeHtml(db.settings.companyName)}</div>
      <div class="company-meta">
        CoCd: ${escapeHtml(db.settings.companyCode)} · Controlling Area: CO01 · ${escapeHtml(db.settings.headquarters)}<br/>
        GSTIN: ${escapeHtml(db.settings.gstin)} · CIN: ${escapeHtml(db.settings.cin)}
      </div>
    </div>
    <div class="doc-badge">
      <div class="doc-tcode">SAP FICO · ${escapeHtml(job.tcode)}</div><br/>
      Fiscal Year: ${escapeHtml(db.settings.fiscalYear)}<br/>
      Printed: ${escapeHtml(generatedAt)}
    </div>
  </div>

  <div class="report-title">${escapeHtml(job.title)}</div>
  <div class="report-subtitle">${escapeHtml(job.subtitle)}</div>

  ${summaryHtml}
  ${job.bodyHtml}
  ${signatoryHtml}

  <div class="footer-note">
    <span>Academic SAP S/4HANA FICO Simulation · Synthetic Demonstration Records Only</span>
    <span>Currency: INR (₹) · Accrual Double-Entry Ledger</span>
  </div>
</body>
</html>`;
}

export function buildFinancialReportPrintJob(
  db: AccountingDatabase,
  reportTab: 'trial-balance' | 'profit-loss' | 'balance-sheet' | 'ap-ageing' | 'ar-ageing' | 'cost-centres',
  params: { tbFromDate: string; tbToDate: string; pnlFrom: string; pnlTo: string; asOfDate: string }
): PrintJob {
  if (reportTab === 'trial-balance') {
    const tb = computeTrialBalance(db, params.tbFromDate, params.tbToDate);
    const rowsHtml = tb.rows
      .map(
        (r) => `<tr>
          <td class="mono">${escapeHtml(r.accountCode)}</td>
          <td><strong>${escapeHtml(r.accountName)}</strong> <span class="muted">${escapeHtml(r.accountType)}</span></td>
          <td class="num">${r.openingDebit > 0 ? escapeHtml(formatINR(r.openingDebit)) : '—'}</td>
          <td class="num">${r.openingCredit > 0 ? escapeHtml(formatINR(r.openingCredit)) : '—'}</td>
          <td class="num">${r.periodDebit > 0 ? escapeHtml(formatINR(r.periodDebit)) : '—'}</td>
          <td class="num">${r.periodCredit > 0 ? escapeHtml(formatINR(r.periodCredit)) : '—'}</td>
          <td class="num">${r.closingDebit > 0 ? escapeHtml(formatINR(r.closingDebit)) : '—'}</td>
          <td class="num">${r.closingCredit > 0 ? escapeHtml(formatINR(r.closingCredit)) : '—'}</td>
        </tr>`
      )
      .join('');

    return {
      id: `tb-${Date.now()}`,
      title: 'Trial Balance Statement',
      subtitle: `Period: ${formatDateIN(params.tbFromDate)} to ${formatDateIN(params.tbToDate)} · Double-Entry Verification: ${tb.isBalanced ? 'Balanced (₹0.00 Variance)' : 'Imbalanced'}`,
      tcode: 'FAGLB03',
      filename: `orane_trial_balance_${params.tbFromDate}_to_${params.tbToDate}.html`,
      orientation: 'landscape',
      summaryBadges: [
        { label: 'Total Closing Debit', value: formatINR(tb.totals.closingDebit) },
        { label: 'Total Closing Credit', value: formatINR(tb.totals.closingCredit) },
        { label: 'Difference', value: formatINR(Math.abs(tb.difference)) },
        { label: 'Status', value: tb.isBalanced ? 'Balanced' : 'Imbalanced' },
      ],
      bodyHtml: `<table>
        <thead>
          <tr>
            <th>Code</th><th>Account Name</th>
            <th class="num">Opening Dr</th><th class="num">Opening Cr</th>
            <th class="num">Period Dr</th><th class="num">Period Cr</th>
            <th class="num">Closing Dr</th><th class="num">Closing Cr</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr class="total-row">
            <td colspan="2">Grand Totals (Full General Ledger)</td>
            <td class="num">${escapeHtml(formatINR(tb.totals.openingDebit))}</td>
            <td class="num">${escapeHtml(formatINR(tb.totals.openingCredit))}</td>
            <td class="num">${escapeHtml(formatINR(tb.totals.periodDebit))}</td>
            <td class="num">${escapeHtml(formatINR(tb.totals.periodCredit))}</td>
            <td class="num accent">${escapeHtml(formatINR(tb.totals.closingDebit))}</td>
            <td class="num accent">${escapeHtml(formatINR(tb.totals.closingCredit))}</td>
          </tr>
        </tfoot>
      </table>`,
    };
  }

  if (reportTab === 'profit-loss') {
    const pnl = computeProfitAndLoss(db, params.pnlFrom, params.pnlTo);
    const lineRows = (items: { accountCode: string; accountName: string; amount: number }[], prefix = '') =>
      items.length === 0
        ? `<tr><td colspan="3" class="muted">No activity recorded in selected period.</td></tr>`
        : items
            .map(
              (l) => `<tr>
                <td class="mono">${escapeHtml(l.accountCode)}</td>
                <td>${escapeHtml(prefix + l.accountName)}</td>
                <td class="num">${escapeHtml(formatINR(l.amount))}</td>
              </tr>`
            )
            .join('');

    return {
      id: `pnl-${Date.now()}`,
      title: 'Statement of Profit and Loss',
      subtitle: `For the period ${formatDateIN(params.pnlFrom)} to ${formatDateIN(params.pnlTo)} · Accrual Basis · Indian Rupees (INR)`,
      tcode: 'F.01',
      filename: `orane_profit_and_loss_${params.pnlFrom}_to_${params.pnlTo}.html`,
      orientation: 'portrait',
      summaryBadges: [
        { label: 'Operating Revenue', value: formatINR(pnl.totalRevenue) },
        { label: 'Gross Profit', value: `${formatINR(pnl.grossProfit)} (${pnl.grossMarginPct.toFixed(1)}%)` },
        { label: 'Operating Profit (EBIT)', value: formatINR(pnl.operatingProfit) },
        { label: 'Net Profit Before Tax', value: `${formatINR(pnl.netProfitBeforeTax)} (${pnl.netProfitMarginPct.toFixed(1)}%)` },
      ],
      bodyHtml: `<table>
        <thead><tr><th>GL Code</th><th>Particulars</th><th class="num">Amount (INR)</th></tr></thead>
        <tbody>
          <tr class="section-row"><td colspan="3">Operating Revenue</td></tr>
          ${lineRows(pnl.revenueLines)}
          <tr class="subtotal-row"><td colspan="2">Total Operating Revenue</td><td class="num">${escapeHtml(formatINR(pnl.totalRevenue))}</td></tr>
          <tr class="section-row"><td colspan="3">Less: Cost of Services / Direct Delivery Costs</td></tr>
          ${lineRows(pnl.cogsLines)}
          <tr class="subtotal-row"><td colspan="2">Gross Profit (Margin: ${pnl.grossMarginPct.toFixed(1)}%)</td><td class="num accent">${escapeHtml(formatINR(pnl.grossProfit))}</td></tr>
          <tr class="section-row"><td colspan="3">Less: Operating Expenses</td></tr>
          ${lineRows(pnl.operatingExpenseLines)}
          <tr class="subtotal-row"><td colspan="2">Total Operating Expenses</td><td class="num">${escapeHtml(formatINR(pnl.totalOperatingExpenses))}</td></tr>
          <tr class="subtotal-row"><td colspan="2">Operating Profit / EBIT (Margin: ${pnl.operatingMarginPct.toFixed(1)}%)</td><td class="num">${escapeHtml(formatINR(pnl.operatingProfit))}</td></tr>
          <tr class="section-row"><td colspan="3">Other Income &amp; Finance Costs</td></tr>
          ${lineRows(pnl.otherIncomeLines, 'Add: ')}
          ${lineRows(pnl.otherExpenseLines, 'Less: ')}
          <tr class="total-row">
            <td colspan="2">Net Profit Before Tax (Net Margin: ${pnl.netProfitMarginPct.toFixed(1)}%)</td>
            <td class="num ${pnl.netProfitBeforeTax >= 0 ? 'pos' : 'neg'}">${escapeHtml(formatINR(pnl.netProfitBeforeTax))}</td>
          </tr>
        </tbody>
      </table>`,
    };
  }

  if (reportTab === 'balance-sheet') {
    const bs = computeBalanceSheet(db, params.asOfDate);
    const makeRows = (items: { code: string; name: string; subType: string; amount: number }[]) =>
      items
        .map(
          (x) => `<tr>
            <td class="mono">${escapeHtml(x.code)}</td>
            <td><strong>${escapeHtml(x.name)}</strong><br/><span class="muted">${escapeHtml(x.subType)}</span></td>
            <td class="num">${escapeHtml(formatINR(x.amount))}</td>
          </tr>`
        )
        .join('');

    return {
      id: `bs-${Date.now()}`,
      title: 'Balance Sheet (Statement of Financial Position)',
      subtitle: `As of ${formatDateIN(params.asOfDate)} · Equation Verification: ${bs.isBalanced ? 'Balanced (Assets = L + E)' : 'Imbalanced'}`,
      tcode: 'F.01',
      filename: `orane_balance_sheet_${params.asOfDate}.html`,
      orientation: 'landscape',
      summaryBadges: [
        { label: 'Total Assets', value: formatINR(bs.totalAssets) },
        { label: 'Total Liabilities', value: formatINR(bs.totalLiabilities) },
        { label: 'Total Equity (incl. Earnings)', value: formatINR(bs.totalEquity) },
        { label: 'Variance', value: formatINR(Math.abs(bs.difference)) },
      ],
      bodyHtml: `<div class="two-col">
        <div>
          <table>
            <thead><tr><th colspan="3">ASSETS</th></tr><tr><th>Code</th><th>Account</th><th class="num">Amount (INR)</th></tr></thead>
            <tbody>${makeRows(bs.assets)}</tbody>
            <tfoot><tr class="total-row"><td colspan="2">Total Assets</td><td class="num accent">${escapeHtml(formatINR(bs.totalAssets))}</td></tr></tfoot>
          </table>
        </div>
        <div>
          <table>
            <thead><tr><th colspan="3">LIABILITIES &amp; SHAREHOLDERS' EQUITY</th></tr><tr><th>Code</th><th>Account</th><th class="num">Amount (INR)</th></tr></thead>
            <tbody>
              <tr class="section-row"><td colspan="3">Liabilities</td></tr>
              ${makeRows(bs.liabilities)}
              <tr class="subtotal-row"><td colspan="2">Total Liabilities</td><td class="num">${escapeHtml(formatINR(bs.totalLiabilities))}</td></tr>
              <tr class="section-row"><td colspan="3">Shareholders' Equity &amp; Retained Earnings</td></tr>
              ${makeRows(bs.equity)}
              <tr>
                <td class="mono accent">P&amp;L</td>
                <td><strong>Current Period Net Profit / (Loss)</strong><br/><span class="muted">Through ${escapeHtml(formatDateIN(params.asOfDate))}</span></td>
                <td class="num ${bs.currentEarnings >= 0 ? 'pos' : 'neg'}">${escapeHtml(formatINR(bs.currentEarnings))}</td>
              </tr>
              <tr class="subtotal-row"><td colspan="2">Total Equity</td><td class="num">${escapeHtml(formatINR(bs.totalEquity))}</td></tr>
            </tbody>
            <tfoot><tr class="total-row"><td colspan="2">Total Liabilities &amp; Equity</td><td class="num accent">${escapeHtml(formatINR(bs.totalLiabilitiesAndEquity))}</td></tr></tfoot>
          </table>
        </div>
      </div>`,
    };
  }

  if (reportTab === 'ap-ageing' || reportTab === 'ar-ageing') {
    const isAP = reportTab === 'ap-ageing';
    const data = isAP ? computeAPAgeing(db, params.asOfDate) : computeARAgeing(db, params.asOfDate);
    const rowsHtml =
      data.rows.length === 0
        ? `<tr><td colspan="7" class="muted">No open outstanding balances as of ${escapeHtml(formatDateIN(params.asOfDate))}.</td></tr>`
        : data.rows
            .map(
              (r) => `<tr>
                <td><strong>${escapeHtml(r.entityName)}</strong><br/><span class="muted">${escapeHtml(r.entityId)} · ${r.invoiceCount} open invoice(s)</span></td>
                <td class="num">${r.bucket0to30 > 0 ? escapeHtml(formatINR(r.bucket0to30)) : '—'}</td>
                <td class="num">${r.bucket31to60 > 0 ? escapeHtml(formatINR(r.bucket31to60)) : '—'}</td>
                <td class="num">${r.bucket61to90 > 0 ? escapeHtml(formatINR(r.bucket61to90)) : '—'}</td>
                <td class="num neg">${r.bucketAbove90 > 0 ? escapeHtml(formatINR(r.bucketAbove90)) : '—'}</td>
                <td class="num"><strong>${escapeHtml(formatINR(r.totalOutstanding))}</strong></td>
                <td class="num ${r.overdueAmount > 0 ? 'neg' : ''}">${r.overdueAmount > 0 ? escapeHtml(formatINR(r.overdueAmount)) : '—'}</td>
              </tr>`
            )
            .join('');

    return {
      id: `${reportTab}-${Date.now()}`,
      title: isAP ? 'Accounts Payable Ageing Schedule' : 'Accounts Receivable Ageing Schedule',
      subtitle: `As of ${formatDateIN(params.asOfDate)} · Calculated from Invoice Due Date (Days Past Due) · Reconciles to GL ${isAP ? '2001' : '1100'}`,
      tcode: isAP ? 'FBL1N' : 'FBL5N',
      filename: `orane_${reportTab}_${params.asOfDate}.html`,
      orientation: 'landscape',
      summaryBadges: [
        { label: 'Total Outstanding', value: formatINR(data.totals.totalOutstanding) },
        { label: 'Total Past Due', value: formatINR(data.totals.overdueAmount) },
        { label: 'Current / 0–30d', value: formatINR(data.totals.bucket0to30) },
        { label: 'Open Invoices', value: String(data.totals.invoiceCount) },
      ],
      bodyHtml: `<table>
        <thead>
          <tr>
            <th>${isAP ? 'Vendor' : 'Customer'}</th>
            <th class="num">Current / 0–30d</th>
            <th class="num">31–60d Overdue</th>
            <th class="num">61–90d Overdue</th>
            <th class="num">&gt;90d Overdue</th>
            <th class="num">Total Outstanding</th>
            <th class="num">Total Past Due</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr class="total-row">
            <td>Total (${data.totals.invoiceCount} Open Invoices)</td>
            <td class="num">${escapeHtml(formatINR(data.totals.bucket0to30))}</td>
            <td class="num">${escapeHtml(formatINR(data.totals.bucket31to60))}</td>
            <td class="num">${escapeHtml(formatINR(data.totals.bucket61to90))}</td>
            <td class="num neg">${escapeHtml(formatINR(data.totals.bucketAbove90))}</td>
            <td class="num accent">${escapeHtml(formatINR(data.totals.totalOutstanding))}</td>
            <td class="num neg">${escapeHtml(formatINR(data.totals.overdueAmount))}</td>
          </tr>
        </tfoot>
      </table>`,
    };
  }

  // Cost Centre Budget vs Actual
  const cc = computeCostCentreReport(db);
  const ccRows = cc.rows
    .map(
      (r) => `<tr>
        <td class="mono">${escapeHtml(r.code)}</td>
        <td><strong>${escapeHtml(r.name)}</strong><br/><span class="muted">${escapeHtml(r.department)} · Mgr: ${escapeHtml(r.manager)}</span></td>
        <td class="num">${escapeHtml(formatINR(r.budget))}</td>
        <td class="num">${escapeHtml(formatINR(r.actualExpenses))}</td>
        <td class="num ${r.variance < 0 ? 'neg' : 'pos'}">${escapeHtml(formatINR(r.variance))}</td>
        <td class="num">${r.utilizationPct.toFixed(1)}%</td>
        <td>${escapeHtml(r.status)}</td>
      </tr>`
    )
    .join('');

  return {
    id: `cc-${Date.now()}`,
    title: 'Cost Centre Budget vs Actual Variance Report',
    subtitle: `${db.settings.fiscalYear} · Controlling Area CO01 · Sourced exclusively from Posted GL Expense Lines (Zero Double-Counting)`,
    tcode: 'KSB1',
    filename: `orane_cost_centre_report_${db.settings.fiscalYear.replace(/\s+/g, '_')}.html`,
    orientation: 'landscape',
    summaryBadges: [
      { label: 'Total Annual Budget', value: formatINR(cc.totals.budget) },
      { label: 'Actual GL Spend', value: formatINR(cc.totals.actualExpenses) },
      { label: 'Remaining Budget', value: formatINR(cc.totals.remainingBudget) },
      { label: 'Overall Utilization', value: `${cc.totals.utilizationPct.toFixed(1)}%` },
    ],
    bodyHtml: `<table>
      <thead>
        <tr>
          <th>Code</th><th>Cost Centre &amp; Department</th>
          <th class="num">Annual Budget</th><th class="num">Actual Spend</th>
          <th class="num">Variance</th><th class="num">Utilization</th><th>Status</th>
        </tr>
      </thead>
      <tbody>${ccRows}</tbody>
      <tfoot>
        <tr class="total-row">
          <td colspan="2">Total Controlling Area CO01</td>
          <td class="num">${escapeHtml(formatINR(cc.totals.budget))}</td>
          <td class="num accent">${escapeHtml(formatINR(cc.totals.actualExpenses))}</td>
          <td class="num ${cc.totals.variance < 0 ? 'neg' : 'pos'}">${escapeHtml(formatINR(cc.totals.variance))}</td>
          <td class="num">${cc.totals.utilizationPct.toFixed(1)}%</td>
          <td></td>
        </tr>
      </tfoot>
    </table>`,
  };
}

export function buildGstPrintJob(
  db: AccountingDatabase,
  tab: 'gstr3b' | 'gstr1' | 'gstr2b' | 'challans',
  fromDate: string,
  toDate: string
): PrintJob {
  const gst = computeGstComplianceSummary(db, fromDate, toDate);

  if (tab === 'gstr1') {
    const rows = gst.gstr1Rows
      .map(
        (r) => `<tr>
          <td class="mono">${escapeHtml(r.invoiceNumber)}</td>
          <td class="mono">${escapeHtml(formatDateIN(r.invoiceDate))}</td>
          <td><strong>${escapeHtml(r.customerName)}</strong><br/><span class="muted">${escapeHtml(r.gstin)} · ${escapeHtml(r.supplyType)}</span></td>
          <td class="mono">${escapeHtml(r.hsnSacCode)} (${r.gstRate}%)</td>
          <td class="num">${escapeHtml(formatINR(r.taxableValue))}</td>
          <td class="num">${r.cgst > 0 ? escapeHtml(formatINR(r.cgst)) : '—'}</td>
          <td class="num">${r.sgst > 0 ? escapeHtml(formatINR(r.sgst)) : '—'}</td>
          <td class="num">${r.igst > 0 ? escapeHtml(formatINR(r.igst)) : '—'}</td>
          <td class="num"><strong>${escapeHtml(formatINR(r.invoiceValue))}</strong></td>
        </tr>`
      )
      .join('');
    return {
      id: `gstr1-${Date.now()}`,
      title: 'GSTR-1 Outward Supplies Register (Academic Simulation)',
      subtitle: `Period: ${formatDateIN(fromDate)} to ${formatDateIN(toDate)} · Registered GSTIN: ${db.settings.gstin}`,
      tcode: 'J1IG / GSTR-1',
      filename: `orane_gstr1_${fromDate}_to_${toDate}.html`,
      orientation: 'landscape',
      summaryBadges: [
        { label: 'Taxable Outward Value', value: formatINR(gst.outward.taxableValue) },
        { label: 'Output CGST + SGST', value: formatINR(gst.outward.cgst + gst.outward.sgst) },
        { label: 'Output IGST', value: formatINR(gst.outward.igst) },
        { label: 'Total Output GST', value: formatINR(gst.outward.totalTax) },
      ],
      bodyHtml: `<table>
        <thead><tr><th>Invoice #</th><th>Date</th><th>Customer &amp; GSTIN</th><th>HSN/SAC</th><th class="num">Taxable</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">Invoice Total</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr class="total-row"><td colspan="4">Total Outward Supplies (${gst.gstr1Rows.length} Invoices)</td><td class="num">${escapeHtml(formatINR(gst.outward.taxableValue))}</td><td class="num">${escapeHtml(formatINR(gst.outward.cgst))}</td><td class="num">${escapeHtml(formatINR(gst.outward.sgst))}</td><td class="num">${escapeHtml(formatINR(gst.outward.igst))}</td><td class="num accent">${escapeHtml(formatINR(gst.outward.taxableValue + gst.outward.totalTax))}</td></tr></tfoot>
      </table>`,
    };
  }

  if (tab === 'gstr2b') {
    const rows = gst.gstr2bRows
      .map(
        (r) => `<tr>
          <td class="mono">${escapeHtml(r.invoiceNumber)}</td>
          <td class="mono">${escapeHtml(formatDateIN(r.invoiceDate))}</td>
          <td><strong>${escapeHtml(r.vendorName)}</strong><br/><span class="muted">${escapeHtml(r.gstin)} · ${escapeHtml(r.supplyType)}</span></td>
          <td class="mono">${escapeHtml(r.hsnSacCode)} (${r.gstRate}%)</td>
          <td class="num">${escapeHtml(formatINR(r.taxableValue))}</td>
          <td class="num">${r.cgst > 0 ? escapeHtml(formatINR(r.cgst)) : '—'}</td>
          <td class="num">${r.sgst > 0 ? escapeHtml(formatINR(r.sgst)) : '—'}</td>
          <td class="num">${r.igst > 0 ? escapeHtml(formatINR(r.igst)) : '—'}</td>
          <td class="num pos"><strong>${escapeHtml(formatINR(r.totalTax))}</strong></td>
        </tr>`
      )
      .join('');
    return {
      id: `gstr2b-${Date.now()}`,
      title: 'GSTR-2B Inward Input Tax Credit (ITC) Register',
      subtitle: `Period: ${formatDateIN(fromDate)} to ${formatDateIN(toDate)} · Posted to GL 1200 Input GST Receivable`,
      tcode: 'J1IG / GSTR-2B',
      filename: `orane_gstr2b_${fromDate}_to_${toDate}.html`,
      orientation: 'landscape',
      summaryBadges: [
        { label: 'Taxable Inward Purchases', value: formatINR(gst.inward.taxableValue) },
        { label: 'Input CGST + SGST', value: formatINR(gst.inward.cgst + gst.inward.sgst) },
        { label: 'Input IGST', value: formatINR(gst.inward.igst) },
        { label: 'Total Eligible ITC', value: formatINR(gst.inward.totalTax) },
      ],
      bodyHtml: `<table>
        <thead><tr><th>Invoice #</th><th>Date</th><th>Vendor &amp; GSTIN</th><th>HSN/SAC</th><th class="num">Taxable</th><th class="num">Input CGST</th><th class="num">Input SGST</th><th class="num">Input IGST</th><th class="num">Total ITC</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr class="total-row"><td colspan="4">Total Inward ITC (${gst.gstr2bRows.length} Invoices)</td><td class="num">${escapeHtml(formatINR(gst.inward.taxableValue))}</td><td class="num">${escapeHtml(formatINR(gst.inward.cgst))}</td><td class="num">${escapeHtml(formatINR(gst.inward.sgst))}</td><td class="num">${escapeHtml(formatINR(gst.inward.igst))}</td><td class="num pos">${escapeHtml(formatINR(gst.inward.totalTax))}</td></tr></tfoot>
      </table>`,
    };
  }

  // GSTR-3B Summary & Challans
  const challanRows =
    gst.settlements.length === 0
      ? `<tr><td colspan="6" class="muted">No PMT-06 settlements posted yet.</td></tr>`
      : gst.settlements
          .map(
            (s) => `<tr>
              <td class="mono">${escapeHtml(s.challanNumber)}</td>
              <td>${escapeHtml(s.returnPeriod)}</td>
              <td class="mono">${escapeHtml(formatDateIN(s.settlementDate))}</td>
              <td class="num">${escapeHtml(formatINR(s.outputGstSettled))}</td>
              <td class="num pos">${escapeHtml(formatINR(s.itcUtilized))}</td>
              <td class="num accent"><strong>${escapeHtml(formatINR(s.cashPaid))}</strong></td>
            </tr>`
          )
          .join('');

  return {
    id: `gstr3b-${Date.now()}`,
    title: 'GSTR-3B Tax Liability, ITC Offset & PMT-06 Summary',
    subtitle: `Period: ${formatDateIN(fromDate)} to ${formatDateIN(toDate)} · Simplified Academic GST Simulation (Not Connected to GSTN)`,
    tcode: 'J1IG / GSTR-3B',
    filename: `orane_gstr3b_summary_${fromDate}_to_${toDate}.html`,
    orientation: 'portrait',
    summaryBadges: [
      { label: 'Open Output GST (GL 2100)', value: formatINR(gst.glOutputGstBalance) },
      { label: 'Available Input ITC (GL 1200)', value: formatINR(gst.glInputItcBalance) },
      { label: 'Net Cash GST Payable', value: formatINR(gst.netGlPayable) },
      { label: 'Total Cash Paid (PMT-06)', value: formatINR(gst.totalCashPaid) },
    ],
    bodyHtml: `<table>
      <thead><tr><th>GSTR-3B Section</th><th class="num">Taxable Value</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">Total Tax (INR)</th></tr></thead>
      <tbody>
        <tr><td><strong>3.1 Outward Taxable Supplies (Output GST)</strong></td><td class="num">${escapeHtml(formatINR(gst.outward.taxableValue))}</td><td class="num">${escapeHtml(formatINR(gst.outward.cgst))}</td><td class="num">${escapeHtml(formatINR(gst.outward.sgst))}</td><td class="num">${escapeHtml(formatINR(gst.outward.igst))}</td><td class="num">${escapeHtml(formatINR(gst.outward.totalTax))}</td></tr>
        <tr><td><strong>4. Eligible Input Tax Credit (Inward ITC)</strong></td><td class="num">${escapeHtml(formatINR(gst.inward.taxableValue))}</td><td class="num">${escapeHtml(formatINR(gst.inward.cgst))}</td><td class="num">${escapeHtml(formatINR(gst.inward.sgst))}</td><td class="num">${escapeHtml(formatINR(gst.inward.igst))}</td><td class="num pos">${escapeHtml(formatINR(gst.inward.totalTax))}</td></tr>
        <tr class="total-row"><td colspan="5">6.1 Open Net GST Cash Payable (GL 2100 − GL 1200)</td><td class="num accent">${escapeHtml(formatINR(gst.netGlPayable))}</td></tr>
      </tbody>
    </table>
    <table>
      <thead><tr><th colspan="6">Posted GSTR-3B / PMT-06 Settlements</th></tr><tr><th>Challan #</th><th>Return Period</th><th>Date</th><th class="num">Output Settled</th><th class="num">ITC Utilized</th><th class="num">Cash Paid</th></tr></thead>
      <tbody>${challanRows}</tbody>
    </table>`,
  };
}

export function buildAccountingDocumentPrintJob(
  db: AccountingDatabase,
  entry: JournalEntry
): PrintJob {
  const linesHtml = entry.lines
    .map(
      (ln, idx) => `<tr>
        <td class="mono">${idx + 1}</td>
        <td class="mono">${ln.debit > 0 ? '40 (Dr)' : '50 (Cr)'}</td>
        <td><span class="mono"><strong>${escapeHtml(ln.accountCode)}</strong></span> — ${escapeHtml(ln.accountName)}</td>
        <td>${escapeHtml(ln.costCentreName ?? '—')}</td>
        <td>${escapeHtml(ln.narration)}</td>
        <td class="num">${ln.debit > 0 ? escapeHtml(formatINR(ln.debit)) : '—'}</td>
        <td class="num">${ln.credit > 0 ? escapeHtml(formatINR(ln.credit)) : '—'}</td>
      </tr>`
    )
    .join('');

  return {
    id: `doc-${entry.documentNumber}-${Date.now()}`,
    title: `Accounting Document Voucher: ${entry.documentNumber}`,
    subtitle: `${entry.transactionType} · Module ${entry.module} · Created By: ${entry.createdBy}`,
    tcode: 'FB03',
    filename: `orane_voucher_${entry.documentNumber}.html`,
    orientation: 'portrait',
    bodyHtml: `<div class="meta-grid">
      <div><div class="muted">Posting Date</div><div class="mono"><strong>${escapeHtml(formatDateIN(entry.postingDate))}</strong></div></div>
      <div><div class="muted">Document Date</div><div class="mono"><strong>${escapeHtml(formatDateIN(entry.documentDate))}</strong></div></div>
      <div><div class="muted">Reference</div><div class="mono"><strong>${escapeHtml(entry.referenceNumber)}</strong></div></div>
      <div><div class="muted">Status</div><div><strong>${escapeHtml(entry.status)}</strong></div></div>
    </div>
    <p style="margin: 0 0 12px;"><strong>Document Header Text:</strong> ${escapeHtml(entry.description)}</p>
    <table>
      <thead><tr><th>Item</th><th>PK</th><th>G/L Account</th><th>Cost Centre</th><th>Line Narration</th><th class="num">Debit (INR)</th><th class="num">Credit (INR)</th></tr></thead>
      <tbody>${linesHtml}</tbody>
      <tfoot>
        <tr class="total-row">
          <td colspan="5">Voucher Totals (Balanced Double-Entry Document)</td>
          <td class="num accent">${escapeHtml(formatINR(entry.totalDebit))}</td>
          <td class="num accent">${escapeHtml(formatINR(entry.totalCredit))}</td>
        </tr>
      </tfoot>
    </table>`,
  };
}
