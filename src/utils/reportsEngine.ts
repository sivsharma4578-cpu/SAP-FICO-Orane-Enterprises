import type {
  AccountingDatabase,
  AgeingBucketSummary,
  CostCentreReportRow,
  ManagementObservation,
  ProfitAndLossLine,
  ProfitAndLossReport,
  TrialBalanceRow,
} from '../types/fico.js';
import { formatINR, getTodayISO, round2 } from './format.js';

/**
 * Helper to compute net debit/credit split from raw debit and credit sums.
 */
function splitNet(debit: number, credit: number): { debit: number; credit: number } {
  const diff = round2(debit - credit);
  if (diff >= 0) {
    return { debit: diff, credit: 0 };
  }
  return { debit: 0, credit: Math.abs(diff) };
}

/**
 * Returns all Posted (and Reversed — since their offsetting reversal entry is also Posted)
 * journal entries that impact the General Ledger.
 * Draft entries NEVER affect financial reports.
 */
export function getEffectiveJournalEntries(db: AccountingDatabase) {
  return db.journalEntries.filter((je) => je.status === 'Posted' || je.status === 'Reversed');
}

/**
 * Computes current debit/credit totals and net balance for every GL Account.
 */
export function computeAccountBalances(
  db: AccountingDatabase,
  asOfDate?: string
): Record<
  string,
  {
    totalDebit: number;
    totalCredit: number;
    netDebit: number;
    netCredit: number;
    balance: number; // positive in account's normal balance direction
  }
> {
  const map: Record<
    string,
    { totalDebit: number; totalCredit: number; netDebit: number; netCredit: number; balance: number }
  > = {};

  for (const acc of db.accounts) {
    map[acc.code] = {
      totalDebit: round2(acc.openingDebit || 0),
      totalCredit: round2(acc.openingCredit || 0),
      netDebit: 0,
      netCredit: 0,
      balance: 0,
    };
  }

  const entries = getEffectiveJournalEntries(db);
  for (const je of entries) {
    if (asOfDate && je.postingDate > asOfDate) continue;
    for (const line of je.lines) {
      if (!map[line.accountCode]) continue;
      map[line.accountCode].totalDebit = round2(map[line.accountCode].totalDebit + line.debit);
      map[line.accountCode].totalCredit = round2(map[line.accountCode].totalCredit + line.credit);
    }
  }

  for (const acc of db.accounts) {
    const rec = map[acc.code];
    const net = splitNet(rec.totalDebit, rec.totalCredit);
    rec.netDebit = net.debit;
    rec.netCredit = net.credit;
    rec.balance =
      acc.normalBalance === 'Debit'
        ? round2(rec.totalDebit - rec.totalCredit)
        : round2(rec.totalCredit - rec.totalDebit);
  }

  return map;
}

/**
 * REPORT 1: DYNAMIC TRIAL BALANCE
 * Rolls transactions prior to fromDate into Opening Balance,
 * transactions in [fromDate, toDate] into Period activity,
 * and computes Closing Debit/Credit balances.
 */
export function computeTrialBalance(
  db: AccountingDatabase,
  fromDate?: string,
  toDate?: string
): {
  rows: TrialBalanceRow[];
  totals: {
    openingDebit: number;
    openingCredit: number;
    periodDebit: number;
    periodCredit: number;
    closingDebit: number;
    closingCredit: number;
  };
  isBalanced: boolean;
  difference: number;
} {
  const accMap: Record<
    string,
    { openDr: number; openCr: number; periodDr: number; periodCr: number }
  > = {};

  for (const acc of db.accounts) {
    accMap[acc.code] = {
      openDr: round2(acc.openingDebit || 0),
      openCr: round2(acc.openingCredit || 0),
      periodDr: 0,
      periodCr: 0,
    };
  }

  const entries = getEffectiveJournalEntries(db);
  for (const je of entries) {
    if (toDate && je.postingDate > toDate) continue;
    const isBeforePeriod = Boolean(fromDate && je.postingDate < fromDate);
    for (const line of je.lines) {
      const bucket = accMap[line.accountCode];
      if (!bucket) continue;
      if (isBeforePeriod) {
        bucket.openDr = round2(bucket.openDr + line.debit);
        bucket.openCr = round2(bucket.openCr + line.credit);
      } else {
        bucket.periodDr = round2(bucket.periodDr + line.debit);
        bucket.periodCr = round2(bucket.periodCr + line.credit);
      }
    }
  }

  const rows: TrialBalanceRow[] = [];
  const totals = {
    openingDebit: 0,
    openingCredit: 0,
    periodDebit: 0,
    periodCredit: 0,
    closingDebit: 0,
    closingCredit: 0,
  };

  for (const acc of db.accounts) {
    const b = accMap[acc.code];
    const openNet = splitNet(b.openDr, b.openCr);
    const closeNet = splitNet(b.openDr + b.periodDr, b.openCr + b.periodCr);

    const hasActivity =
      openNet.debit > 0 ||
      openNet.credit > 0 ||
      b.periodDr > 0 ||
      b.periodCr > 0 ||
      closeNet.debit > 0 ||
      closeNet.credit > 0;

    if (!hasActivity) continue;

    rows.push({
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      openingDebit: openNet.debit,
      openingCredit: openNet.credit,
      periodDebit: round2(b.periodDr),
      periodCredit: round2(b.periodCr),
      closingDebit: closeNet.debit,
      closingCredit: closeNet.credit,
    });

    totals.openingDebit = round2(totals.openingDebit + openNet.debit);
    totals.openingCredit = round2(totals.openingCredit + openNet.credit);
    totals.periodDebit = round2(totals.periodDebit + b.periodDr);
    totals.periodCredit = round2(totals.periodCredit + b.periodCr);
    totals.closingDebit = round2(totals.closingDebit + closeNet.debit);
    totals.closingCredit = round2(totals.closingCredit + closeNet.credit);
  }

  const difference = round2(totals.closingDebit - totals.closingCredit);
  return {
    rows,
    totals,
    isBalanced: Math.abs(difference) < 0.01,
    difference,
  };
}

/**
 * REPORT 2: DYNAMIC PROFIT AND LOSS STATEMENT
 */
export function computeProfitAndLoss(
  db: AccountingDatabase,
  fromDate: string,
  toDate: string
): ProfitAndLossReport {
  const accountTotals: Record<string, { debit: number; credit: number }> = {};
  const entries = getEffectiveJournalEntries(db);

  for (const je of entries) {
    if (fromDate && je.postingDate < fromDate) continue;
    if (toDate && je.postingDate > toDate) continue;
    for (const line of je.lines) {
      if (!accountTotals[line.accountCode]) {
        accountTotals[line.accountCode] = { debit: 0, credit: 0 };
      }
      accountTotals[line.accountCode].debit = round2(
        accountTotals[line.accountCode].debit + line.debit
      );
      accountTotals[line.accountCode].credit = round2(
        accountTotals[line.accountCode].credit + line.credit
      );
    }
  }

  const revenueLines: ProfitAndLossLine[] = [];
  const cogsLines: ProfitAndLossLine[] = [];
  const operatingExpenseLines: ProfitAndLossLine[] = [];
  const otherIncomeLines: ProfitAndLossLine[] = [];
  const otherExpenseLines: ProfitAndLossLine[] = [];

  for (const acc of db.accounts) {
    const totals = accountTotals[acc.code];
    if (!totals) continue;

    if (acc.type === 'Revenue') {
      const amount = round2(totals.credit - totals.debit);
      if (Math.abs(amount) < 0.005) continue;
      if (acc.subType === 'Other Income') {
        otherIncomeLines.push({ accountCode: acc.code, accountName: acc.name, amount });
      } else {
        revenueLines.push({ accountCode: acc.code, accountName: acc.name, amount });
      }
    } else if (acc.type === 'Expense') {
      const amount = round2(totals.debit - totals.credit);
      if (Math.abs(amount) < 0.005) continue;
      if (acc.subType === 'Cost of Services') {
        cogsLines.push({ accountCode: acc.code, accountName: acc.name, amount });
      } else if (acc.subType === 'Other Expense') {
        otherExpenseLines.push({ accountCode: acc.code, accountName: acc.name, amount });
      } else {
        operatingExpenseLines.push({ accountCode: acc.code, accountName: acc.name, amount });
      }
    }
  }

  const totalRevenue = round2(revenueLines.reduce((s, l) => s + l.amount, 0));
  const totalCogs = round2(cogsLines.reduce((s, l) => s + l.amount, 0));
  const grossProfit = round2(totalRevenue - totalCogs);
  const grossMarginPct = totalRevenue > 0 ? round2((grossProfit / totalRevenue) * 100) : 0;

  const totalOperatingExpenses = round2(
    operatingExpenseLines.reduce((s, l) => s + l.amount, 0)
  );
  const operatingProfit = round2(grossProfit - totalOperatingExpenses);
  const operatingMarginPct =
    totalRevenue > 0 ? round2((operatingProfit / totalRevenue) * 100) : 0;

  const totalOtherIncome = round2(otherIncomeLines.reduce((s, l) => s + l.amount, 0));
  const totalOtherExpenses = round2(otherExpenseLines.reduce((s, l) => s + l.amount, 0));
  const netProfitBeforeTax = round2(operatingProfit + totalOtherIncome - totalOtherExpenses);
  const netProfitMarginPct =
    totalRevenue > 0 ? round2((netProfitBeforeTax / totalRevenue) * 100) : 0;

  return {
    fromDate,
    toDate,
    revenueLines,
    totalRevenue,
    cogsLines,
    totalCogs,
    grossProfit,
    grossMarginPct,
    operatingExpenseLines,
    totalOperatingExpenses,
    operatingProfit,
    operatingMarginPct,
    otherIncomeLines,
    totalOtherIncome,
    otherExpenseLines,
    totalOtherExpenses,
    netProfitBeforeTax,
    netProfitMarginPct,
  };
}

/**
 * Days elapsed between two YYYY-MM-DD dates.
 */
function daysBetween(fromIso: string, toIso: string): number {
  const start = new Date(`${fromIso}T00:00:00Z`).getTime();
  const end = new Date(`${toIso}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, Math.floor((end - start) / (1000 * 60 * 60 * 24)));
}

/**
 * REPORT 3: ACCOUNTS PAYABLE AGEING
 */
export function computeAPAgeing(
  db: AccountingDatabase,
  asOfDate: string = getTodayISO()
): {
  rows: AgeingBucketSummary[];
  totals: {
    bucket0to30: number;
    bucket31to60: number;
    bucket61to90: number;
    bucketAbove90: number;
    totalOutstanding: number;
    overdueAmount: number;
    invoiceCount: number;
  };
} {
  const byVendor: Record<string, AgeingBucketSummary> = {};

  for (const inv of db.vendorInvoices) {
    if (inv.outstandingAmount <= 0.005) continue;
    if (inv.invoiceDate > asOfDate) continue;

    if (!byVendor[inv.vendorId]) {
      byVendor[inv.vendorId] = {
        entityId: inv.vendorId,
        entityName: inv.vendorName,
        bucket0to30: 0,
        bucket31to60: 0,
        bucket61to90: 0,
        bucketAbove90: 0,
        totalOutstanding: 0,
        overdueAmount: 0,
        invoiceCount: 0,
      };
    }

    const row = byVendor[inv.vendorId];
    const ageDays = daysBetween(inv.dueDate, asOfDate);
    if (ageDays <= 30) {
      row.bucket0to30 = round2(row.bucket0to30 + inv.outstandingAmount);
    } else if (ageDays <= 60) {
      row.bucket31to60 = round2(row.bucket31to60 + inv.outstandingAmount);
    } else if (ageDays <= 90) {
      row.bucket61to90 = round2(row.bucket61to90 + inv.outstandingAmount);
    } else {
      row.bucketAbove90 = round2(row.bucketAbove90 + inv.outstandingAmount);
    }

    row.totalOutstanding = round2(row.totalOutstanding + inv.outstandingAmount);
    if (inv.dueDate < asOfDate) {
      row.overdueAmount = round2(row.overdueAmount + inv.outstandingAmount);
    }
    row.invoiceCount += 1;
  }

  const rows = Object.values(byVendor).sort((a, b) => b.totalOutstanding - a.totalOutstanding);
  const totals = rows.reduce(
    (acc, r) => ({
      bucket0to30: round2(acc.bucket0to30 + r.bucket0to30),
      bucket31to60: round2(acc.bucket31to60 + r.bucket31to60),
      bucket61to90: round2(acc.bucket61to90 + r.bucket61to90),
      bucketAbove90: round2(acc.bucketAbove90 + r.bucketAbove90),
      totalOutstanding: round2(acc.totalOutstanding + r.totalOutstanding),
      overdueAmount: round2(acc.overdueAmount + r.overdueAmount),
      invoiceCount: acc.invoiceCount + r.invoiceCount,
    }),
    {
      bucket0to30: 0,
      bucket31to60: 0,
      bucket61to90: 0,
      bucketAbove90: 0,
      totalOutstanding: 0,
      overdueAmount: 0,
      invoiceCount: 0,
    }
  );

  return { rows, totals };
}

/**
 * REPORT 4: ACCOUNTS RECEIVABLE AGEING
 */
export function computeARAgeing(
  db: AccountingDatabase,
  asOfDate: string = getTodayISO()
): {
  rows: AgeingBucketSummary[];
  totals: {
    bucket0to30: number;
    bucket31to60: number;
    bucket61to90: number;
    bucketAbove90: number;
    totalOutstanding: number;
    overdueAmount: number;
    invoiceCount: number;
  };
} {
  const byCustomer: Record<string, AgeingBucketSummary> = {};

  for (const inv of db.customerInvoices) {
    if (inv.outstandingAmount <= 0.005) continue;
    if (inv.invoiceDate > asOfDate) continue;

    if (!byCustomer[inv.customerId]) {
      byCustomer[inv.customerId] = {
        entityId: inv.customerId,
        entityName: inv.customerName,
        bucket0to30: 0,
        bucket31to60: 0,
        bucket61to90: 0,
        bucketAbove90: 0,
        totalOutstanding: 0,
        overdueAmount: 0,
        invoiceCount: 0,
      };
    }

    const row = byCustomer[inv.customerId];
    const ageDays = daysBetween(inv.dueDate, asOfDate);
    if (ageDays <= 30) {
      row.bucket0to30 = round2(row.bucket0to30 + inv.outstandingAmount);
    } else if (ageDays <= 60) {
      row.bucket31to60 = round2(row.bucket31to60 + inv.outstandingAmount);
    } else if (ageDays <= 90) {
      row.bucket61to90 = round2(row.bucket61to90 + inv.outstandingAmount);
    } else {
      row.bucketAbove90 = round2(row.bucketAbove90 + inv.outstandingAmount);
    }

    row.totalOutstanding = round2(row.totalOutstanding + inv.outstandingAmount);
    if (inv.dueDate < asOfDate) {
      row.overdueAmount = round2(row.overdueAmount + inv.outstandingAmount);
    }
    row.invoiceCount += 1;
  }

  const rows = Object.values(byCustomer).sort((a, b) => b.totalOutstanding - a.totalOutstanding);
  const totals = rows.reduce(
    (acc, r) => ({
      bucket0to30: round2(acc.bucket0to30 + r.bucket0to30),
      bucket31to60: round2(acc.bucket31to60 + r.bucket31to60),
      bucket61to90: round2(acc.bucket61to90 + r.bucket61to90),
      bucketAbove90: round2(acc.bucketAbove90 + r.bucketAbove90),
      totalOutstanding: round2(acc.totalOutstanding + r.totalOutstanding),
      overdueAmount: round2(acc.overdueAmount + r.overdueAmount),
      invoiceCount: acc.invoiceCount + r.invoiceCount,
    }),
    {
      bucket0to30: 0,
      bucket31to60: 0,
      bucket61to90: 0,
      bucketAbove90: 0,
      totalOutstanding: 0,
      overdueAmount: 0,
      invoiceCount: 0,
    }
  );

  return { rows, totals };
}

/**
 * REPORT 5: COST CENTRE BUDGET VS ACTUAL
 * Derives actual expenditure directly from Posted GL Expense lines tagged with costCentreId
 * so General Ledger and Cost Centre Accounting are always 100% reconciled without double counting.
 */
export function computeCostCentreReport(
  db: AccountingDatabase,
  fromDate?: string,
  toDate?: string
): {
  rows: CostCentreReportRow[];
  totals: {
    budget: number;
    actualExpenses: number;
    remainingBudget: number;
    variance: number;
    utilizationPct: number;
  };
} {
  const expenseAccountCodes = new Set(
    db.accounts.filter((a) => a.type === 'Expense').map((a) => a.code)
  );
  const actualByCC: Record<string, number> = {};

  for (const je of getEffectiveJournalEntries(db)) {
    if (fromDate && je.postingDate < fromDate) continue;
    if (toDate && je.postingDate > toDate) continue;
    for (const line of je.lines) {
      if (!line.costCentreId) continue;
      if (!expenseAccountCodes.has(line.accountCode)) continue;
      actualByCC[line.costCentreId] = round2(
        (actualByCC[line.costCentreId] || 0) + line.debit - line.credit
      );
    }
  }

  const rows: CostCentreReportRow[] = db.costCentres.map((cc) => {
    const actualExpenses = round2(Math.max(0, actualByCC[cc.id] || 0));
    const remainingBudget = round2(cc.annualBudget - actualExpenses);
    const variance = remainingBudget; // positive = favourable (under budget), negative = adverse (over budget)
    const utilizationPct =
      cc.annualBudget > 0 ? round2((actualExpenses / cc.annualBudget) * 100) : 0;

    let status: CostCentreReportRow['status'] = 'Within Budget';
    if (utilizationPct > 100) status = 'Over Budget';
    else if (utilizationPct >= 85) status = 'Nearing Limit';

    return {
      costCentreId: cc.id,
      code: cc.code,
      name: cc.name,
      department: cc.department,
      manager: cc.manager,
      budget: cc.annualBudget,
      actualExpenses,
      remainingBudget,
      variance,
      utilizationPct,
      status,
    };
  });

  const budget = round2(rows.reduce((s, r) => s + r.budget, 0));
  const actualExpenses = round2(rows.reduce((s, r) => s + r.actualExpenses, 0));
  const remainingBudget = round2(budget - actualExpenses);
  const utilizationPct = budget > 0 ? round2((actualExpenses / budget) * 100) : 0;

  return {
    rows,
    totals: {
      budget,
      actualExpenses,
      remainingBudget,
      variance: remainingBudget,
      utilizationPct,
    },
  };
}

/**
 * MONTHLY REVENUE VS EXPENSE SERIES (for Dashboard Trend Chart)
 */
export function computeMonthlyTrend(db: AccountingDatabase): {
  month: string;
  monthKey: string;
  revenue: number;
  expenses: number;
  netProfit: number;
}[] {
  const monthLabels = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const accountTypeMap = new Map(db.accounts.map((a) => [a.code, a.type]));
  const buckets: Record<string, { revenue: number; expenses: number }> = {};

  for (const je of getEffectiveJournalEntries(db)) {
    const key = je.postingDate.slice(0, 7); // YYYY-MM
    if (!buckets[key]) {
      buckets[key] = { revenue: 0, expenses: 0 };
    }
    for (const line of je.lines) {
      const t = accountTypeMap.get(line.accountCode);
      if (t === 'Revenue') {
        buckets[key].revenue = round2(buckets[key].revenue + line.credit - line.debit);
      } else if (t === 'Expense') {
        buckets[key].expenses = round2(buckets[key].expenses + line.debit - line.credit);
      }
    }
  }

  return Object.entries(buckets)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, vals]) => {
      const [yr, mStr] = monthKey.split('-');
      const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
      return {
        monthKey,
        month: `${monthLabels[mIdx]} ${yr.slice(2)}`,
        revenue: Math.max(0, round2(vals.revenue)),
        expenses: Math.max(0, round2(vals.expenses)),
        netProfit: round2(vals.revenue - vals.expenses),
      };
    });
}

/**
 * MANAGEMENT DECISION SUPPORT — Automated Observations derived strictly from live accounting data.
 */
export function computeManagementObservations(
  db: AccountingDatabase,
  asOfDate: string = getTodayISO()
): ManagementObservation[] {
  const observations: ManagementObservation[] = [];

  const ccReport = computeCostCentreReport(db);
  for (const cc of ccReport.rows) {
    if (cc.utilizationPct > 100) {
      observations.push({
        id: `cc-over-${cc.costCentreId}`,
        severity: 'critical',
        category: 'Budget',
        title: `${cc.department} cost centre exceeded annual budget`,
        detail: `${cc.name} (${cc.code}) spent ${formatINR(cc.actualExpenses)} against a budget of ${formatINR(cc.budget)}, creating an adverse variance of ${formatINR(Math.abs(cc.variance))}.`,
        metric: `${cc.utilizationPct.toFixed(1)}% utilized`,
      });
    } else if (cc.utilizationPct >= 85) {
      observations.push({
        id: `cc-warn-${cc.costCentreId}`,
        severity: 'warning',
        category: 'Budget',
        title: `${cc.department} approaching budget ceiling`,
        detail: `${cc.name} has utilized ${cc.utilizationPct.toFixed(1)}% of its allocated budget with ${formatINR(cc.remainingBudget)} remaining.`,
        metric: `${cc.utilizationPct.toFixed(1)}% utilized`,
      });
    }
  }

  // Overdue vendor payables
  const overdueVendorInvoices = db.vendorInvoices.filter(
    (i) => i.outstandingAmount > 0.005 && i.dueDate < asOfDate
  );
  if (overdueVendorInvoices.length > 0) {
    const overdueTotal = round2(
      overdueVendorInvoices.reduce((s, i) => s + i.outstandingAmount, 0)
    );
    const oldest = [...overdueVendorInvoices].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    observations.push({
      id: 'ap-overdue',
      severity: 'warning',
      category: 'Payables',
      title: `${overdueVendorInvoices.length} overdue vendor invoice${overdueVendorInvoices.length > 1 ? 's' : ''} requiring settlement`,
      detail: `Outstanding overdue liabilities total ${formatINR(overdueTotal)}. Prioritize settlement for ${oldest.vendorName} (Invoice ${oldest.invoiceNumber}) to preserve supplier terms.`,
      metric: formatINR(overdueTotal),
    });
  }

  // Overdue customer receivables
  const overdueCustomerInvoices = db.customerInvoices.filter(
    (i) => i.outstandingAmount > 0.005 && i.dueDate < asOfDate
  );
  if (overdueCustomerInvoices.length > 0) {
    const overdueAR = round2(
      overdueCustomerInvoices.reduce((s, i) => s + i.outstandingAmount, 0)
    );
    const largest = [...overdueCustomerInvoices].sort(
      (a, b) => b.outstandingAmount - a.outstandingAmount
    )[0];
    observations.push({
      id: 'ar-overdue',
      severity: 'critical',
      category: 'Receivables',
      title: `${overdueCustomerInvoices.length} overdue customer receivable${overdueCustomerInvoices.length > 1 ? 's' : ''} impacting cash flow`,
      detail: `Total overdue receivables stand at ${formatINR(overdueAR)}. Highest overdue exposure is ${largest.customerName} (${formatINR(largest.outstandingAmount)} on ${largest.invoiceNumber}).`,
      metric: formatINR(overdueAR),
    });
  }

  // Profitability & Expense trend
  const pnl = computeProfitAndLoss(
    db,
    db.settings.fiscalYearStart,
    db.settings.fiscalYearEnd
  );
  if (pnl.totalRevenue > 0) {
    if (pnl.netProfitBeforeTax < 0) {
      observations.push({
        id: 'pnl-loss',
        severity: 'critical',
        category: 'Profitability',
        title: 'Operating period showing net loss before tax',
        detail: `Total expenses exceed revenue by ${formatINR(Math.abs(pnl.netProfitBeforeTax))}. Review top operating cost centres and billing realizations.`,
        metric: `${pnl.netProfitMarginPct.toFixed(1)}% margin`,
      });
    } else if (pnl.netProfitMarginPct < 15) {
      observations.push({
        id: 'pnl-thin',
        severity: 'warning',
        category: 'Profitability',
        title: 'Net profit margin below 15% enterprise benchmark',
        detail: `Net profit before tax is ${formatINR(pnl.netProfitBeforeTax)} on ${formatINR(pnl.totalRevenue)} revenue. Monitor operating expenses to protect margins.`,
        metric: `${pnl.netProfitMarginPct.toFixed(1)}% margin`,
      });
    } else {
      observations.push({
        id: 'pnl-healthy',
        severity: 'positive',
        category: 'Profitability',
        title: 'Healthy operating and net profit margins maintained',
        detail: `Gross margin stands at ${pnl.grossMarginPct.toFixed(1)}% and Net Profit Before Tax is ${formatINR(pnl.netProfitBeforeTax)} across ${db.settings.fiscalYear}.`,
        metric: `${pnl.netProfitMarginPct.toFixed(1)}% net margin`,
      });
    }
  }

  // Expense surge detection across last two active months
  const monthly = computeMonthlyTrend(db);
  if (monthly.length >= 2) {
    const prev = monthly[monthly.length - 2];
    const curr = monthly[monthly.length - 1];
    if (prev.expenses > 0) {
      const pctChange = round2(((curr.expenses - prev.expenses) / prev.expenses) * 100);
      if (pctChange >= 20) {
        observations.push({
          id: 'exp-surge',
          severity: 'warning',
          category: 'Expenses',
          title: `Significant expense increase in ${curr.month}`,
          detail: `Monthly expenses rose from ${formatINR(prev.expenses)} in ${prev.month} to ${formatINR(curr.expenses)} in ${curr.month}.`,
          metric: `+${pctChange.toFixed(1)}% MoM`,
        });
      }
    }
  }

  // Largest expense category
  if (pnl.operatingExpenseLines.length > 0) {
    const topExp = [...pnl.operatingExpenseLines].sort((a, b) => b.amount - a.amount)[0];
    const share =
      pnl.totalOperatingExpenses > 0
        ? round2((topExp.amount / pnl.totalOperatingExpenses) * 100)
        : 0;
    observations.push({
      id: 'exp-top-driver',
      severity: 'info',
      category: 'Expenses',
      title: `Primary operating expense driver: ${topExp.accountName}`,
      detail: `${topExp.accountName} (${topExp.accountCode}) accounts for ${share.toFixed(1)}% of total operating expenditure (${formatINR(topExp.amount)}).`,
      metric: `${share.toFixed(1)}% of OpEx`,
    });
  }

  return observations;
}

/**
 * REPORT 6: DYNAMIC BALANCE SHEET (SAP F.01)
 * Verifies Assets === Liabilities + Equity + Current Period Net Profit
 */
export function computeBalanceSheet(
  db: AccountingDatabase,
  asOfDate: string = getTodayISO()
) {
  const balances = computeAccountBalances(db, asOfDate);
  const assets: { code: string; name: string; subType: string; amount: number }[] = [];
  const liabilities: { code: string; name: string; subType: string; amount: number }[] = [];
  const equity: { code: string; name: string; subType: string; amount: number }[] = [];

  for (const acc of db.accounts) {
    const bal = balances[acc.code]?.balance ?? 0;
    if (Math.abs(bal) < 0.005) continue;
    if (acc.type === 'Asset') {
      assets.push({ code: acc.code, name: acc.name, subType: acc.subType, amount: bal });
    } else if (acc.type === 'Liability') {
      liabilities.push({ code: acc.code, name: acc.name, subType: acc.subType, amount: bal });
    } else if (acc.type === 'Equity') {
      equity.push({ code: acc.code, name: acc.name, subType: acc.subType, amount: bal });
    }
  }

  // Current period net earnings (all Revenue - Expense through asOfDate)
  const pnlThroughDate = computeProfitAndLoss(db, '2000-01-01', asOfDate);
  const currentEarnings = pnlThroughDate.netProfitBeforeTax;

  const totalAssets = round2(assets.reduce((s, a) => s + a.amount, 0));
  const totalLiabilities = round2(liabilities.reduce((s, l) => s + l.amount, 0));
  const totalEquity = round2(equity.reduce((s, e) => s + e.amount, 0) + currentEarnings);
  const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
  const difference = round2(totalAssets - totalLiabilitiesAndEquity);

  return {
    asOfDate,
    assets,
    liabilities,
    equity,
    currentEarnings,
    totalAssets,
    totalLiabilities,
    totalEquity,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(difference) < 0.01,
    difference,
  };
}

/**
 * INDIAN GST COMPLIANCE ENGINE (GSTR-1, GSTR-2B, GSTR-3B)
 * Dynamically reconciles Outward GST (Customer Invoices), Inward ITC (Vendor Invoices),
 * and GL Ledger Balances (1200 Input GST Receivable & 2100 Output GST Payable).
 */
export function computeGstComplianceSummary(
  db: AccountingDatabase,
  fromDate?: string,
  toDate?: string
) {
  const companyStateCode = (db.settings.gstin || '29').slice(0, 2);
  const vendorGstinMap = new Map(db.vendors.map((v) => [v.id, v.gstin]));
  const customerGstinMap = new Map(db.customers.map((c) => [c.id, c.gstin]));

  const gstr1Rows = db.customerInvoices
    .filter((inv) => {
      if (fromDate && inv.invoiceDate < fromDate) return false;
      if (toDate && inv.invoiceDate > toDate) return false;
      return true;
    })
    .map((inv) => {
      const gstin = inv.customerGstin || customerGstinMap.get(inv.customerId) || '27AABCC0000B1Z2';
      const stateCode = gstin.slice(0, 2);
      const isIntra = stateCode === companyStateCode;
      const cgst = inv.cgstAmount ?? (isIntra ? round2(inv.taxAmount / 2) : 0);
      const sgst = inv.sgstAmount ?? (isIntra ? round2(inv.taxAmount - cgst) : 0);
      const igst = inv.igstAmount ?? (!isIntra ? round2(inv.taxAmount) : 0);
      const rate =
        inv.gstRate ?? (inv.invoiceAmount > 0 ? round2((inv.taxAmount / inv.invoiceAmount) * 100) : 0);
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        customerName: inv.customerName,
        gstin,
        stateCode,
        supplyType: isIntra ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)',
        hsnSacCode: inv.hsnSacCode || '998313',
        gstRate: rate,
        taxableValue: inv.invoiceAmount,
        cgst,
        sgst,
        igst,
        totalTax: inv.taxAmount,
        invoiceValue: inv.totalAmount,
        documentNumber: inv.documentNumber,
      };
    });

  const gstr2bRows = db.vendorInvoices
    .filter((inv) => {
      if (fromDate && inv.invoiceDate < fromDate) return false;
      if (toDate && inv.invoiceDate > toDate) return false;
      return true;
    })
    .map((inv) => {
      const gstin = inv.vendorGstin || vendorGstinMap.get(inv.vendorId) || '29AABCO0000A1Z5';
      const stateCode = gstin.slice(0, 2);
      const isIntra = stateCode === companyStateCode;
      const cgst = inv.cgstAmount ?? (isIntra ? round2(inv.taxAmount / 2) : 0);
      const sgst = inv.sgstAmount ?? (isIntra ? round2(inv.taxAmount - cgst) : 0);
      const igst = inv.igstAmount ?? (!isIntra ? round2(inv.taxAmount) : 0);
      const rate =
        inv.gstRate ?? (inv.invoiceAmount > 0 ? round2((inv.taxAmount / inv.invoiceAmount) * 100) : 0);
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        vendorName: inv.vendorName,
        gstin,
        stateCode,
        supplyType: isIntra ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)',
        hsnSacCode: inv.hsnSacCode || '998314',
        gstRate: rate,
        taxableValue: inv.invoiceAmount,
        cgst,
        sgst,
        igst,
        totalTax: inv.taxAmount,
        invoiceValue: inv.totalAmount,
        documentNumber: inv.documentNumber,
      };
    });

  const outward = {
    taxableValue: round2(gstr1Rows.reduce((s, r) => s + r.taxableValue, 0)),
    cgst: round2(gstr1Rows.reduce((s, r) => s + r.cgst, 0)),
    sgst: round2(gstr1Rows.reduce((s, r) => s + r.sgst, 0)),
    igst: round2(gstr1Rows.reduce((s, r) => s + r.igst, 0)),
    totalTax: round2(gstr1Rows.reduce((s, r) => s + r.totalTax, 0)),
  };

  const inward = {
    taxableValue: round2(gstr2bRows.reduce((s, r) => s + r.taxableValue, 0)),
    cgst: round2(gstr2bRows.reduce((s, r) => s + r.cgst, 0)),
    sgst: round2(gstr2bRows.reduce((s, r) => s + r.sgst, 0)),
    igst: round2(gstr2bRows.reduce((s, r) => s + r.igst, 0)),
    totalTax: round2(gstr2bRows.reduce((s, r) => s + r.totalTax, 0)),
  };

  // Live GL control balances (reflecting any GSTR-3B settlements already posted!)
  const glBalances = computeAccountBalances(db, toDate || undefined);
  const glOutputGstBalance = round2(Math.max(0, glBalances['2100']?.balance ?? 0));
  const glInputItcBalance = round2(Math.max(0, glBalances['1200']?.balance ?? 0));
  const netGlPayable = round2(Math.max(0, glOutputGstBalance - glInputItcBalance));
  const excessItcCarryforward = round2(Math.max(0, glInputItcBalance - glOutputGstBalance));

  const settlements = db.gstSettlements ?? [];
  const totalSettledOutput = round2(settlements.reduce((s, x) => s + x.outputGstSettled, 0));
  const totalItcUtilized = round2(settlements.reduce((s, x) => s + x.itcUtilized, 0));
  const totalCashPaid = round2(settlements.reduce((s, x) => s + x.cashPaid, 0));

  return {
    gstr1Rows,
    gstr2bRows,
    outward,
    inward,
    glOutputGstBalance,
    glInputItcBalance,
    netGlPayable,
    excessItcCarryforward,
    settlements,
    totalSettledOutput,
    totalItcUtilized,
    totalCashPaid,
  };
}
