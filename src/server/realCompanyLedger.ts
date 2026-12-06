import type { AccountingDatabase, RealCompanyFinancials, UserRole } from '../types/fico.js';
import { round2 } from '../utils/format.js';
import {
  createCostCentre,
  createCustomer,
  createCustomerInvoice,
  createJournalEntry,
  createVendor,
  createVendorInvoice,
  recordCostCentreExpense,
  recordCustomerReceipt,
  recordVendorPayment,
  refreshAllInvoiceStatuses,
} from './accountingEngine.js';
import { buildSeedDatabase } from './seedData.js';

/**
 * Constructs a 100% double-entry balanced SAP FICO AccountingDatabase modeled directly on
 * a real publicly listed company's web-fetched financial statements (values in ₹ Crores).
 * All entries flow through the centralized accounting engine so Trial Balance, Balance Sheet,
 * AP (GL 2001), AR (GL 1100), and Cost Centres remain completely reconciled.
 */
export function buildRealCompanyDatabase(
  profile: RealCompanyFinancials,
  createdBy: UserRole = 'Finance Manager'
): AccountingDatabase {
  // Reuse the standard SAP Chart of Accounts structure from buildSeedDatabase()
  const baseTemplate = buildSeedDatabase();
  const cleanTicker = (profile.ticker || 'REAL').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'REAL';
  const companyCode = `${cleanTicker}-1000`;

  const db: AccountingDatabase = {
    settings: {
      companyCode,
      companyName: `${profile.companyName} (₹ in Crores)`,
      fiscalYear: 'FY 2026-27',
      fiscalYearStart: '2026-04-01',
      fiscalYearEnd: '2027-03-31',
      currency: 'INR',
      currencySymbol: '₹',
      dateFormat: 'DD-MM-YYYY',
      accountingMethod: `Accrual · Real ${profile.fiscalYear} Financials (₹ Crores)`,
      headquarters: profile.headquarters || 'India',
      gstin: `27${cleanTicker.padEnd(5, 'X').slice(0, 5)}1000A1Z5`,
      cin: `${profile.exchange.replace(/\s+/g, '')}:${profile.ticker}`,
    },
    sequences: {
      journal: 0,
      vendor: 0,
      vendorInvoice: 0,
      vendorPayment: 0,
      customer: 0,
      customerInvoice: 0,
      customerReceipt: 0,
      costCentre: 0,
      costCentreExpense: 0,
      gstSettlement: 0,
      audit: 0,
    },
    accounts: baseTemplate.accounts.map((acc) => ({
      ...acc,
      openingDebit: 0,
      openingCredit: 0,
      name:
        acc.code === '3001'
          ? `Shareholders' Equity – ${profile.companyName}`
          : acc.code === '4001'
          ? `Core Operating Revenue (${profile.sector})`
          : acc.name,
    })),
    journalEntries: [],
    vendors: [],
    vendorInvoices: [],
    vendorPayments: [],
    customers: [],
    customerInvoices: [],
    customerReceipts: [],
    costCentres: [],
    costCentreExpenses: [],
    gstSettlements: [],
    auditTrail: [],
  };

  // Safe, strictly positive figures in ₹ Crores
  const rev = round2(Math.max(100, profile.revenueInrCr));
  const cogs = round2(Math.min(rev * 0.85, Math.max(10, profile.costOfRevenueInrCr || rev * 0.55)));
  const netProfitTarget = round2(profile.netProfitInrCr);
  const totalExpensesTarget = round2(Math.max(cogs + 10, rev - netProfitTarget));
  const opexTotal = round2(Math.max(10, totalExpensesTarget - cogs));

  const cashTarget = round2(Math.max(50, profile.cashAndBankInrCr || rev * 0.2));
  const fixedAssetsTarget = round2(Math.max(50, profile.fixedAssetsInrCr || rev * 0.35));
  const debtTarget = round2(Math.max(0, profile.totalDebtInrCr || 0));
  const receivablesTarget = round2(Math.min(rev * 0.45, Math.max(20, profile.receivablesInrCr || rev * 0.16)));
  const payablesTarget = round2(Math.min(cogs * 0.5, Math.max(15, profile.payablesInrCr || cogs * 0.14)));

  // 1. Opening Capital, Fixed Assets, Cash & Long-Term Debt (balanced opening position)
  const openingBank = round2(cashTarget + totalExpensesTarget * 0.35);
  const hdfcShare = round2(openingBank * 0.65);
  const iciciShare = round2(openingBank - hdfcShare);
  const itAssetsShare = round2(fixedAssetsTarget * 0.7);
  const furnitureShare = round2(fixedAssetsTarget - itAssetsShare);
  const totalOpeningAssets = round2(hdfcShare + iciciShare + itAssetsShare + furnitureShare);
  const openingEquity = round2(Math.max(50, totalOpeningAssets - debtTarget));
  const adjustedDebt = round2(totalOpeningAssets - openingEquity);

  const openingLines = [
    {
      accountCode: '1001',
      debit: hdfcShare,
      credit: 0,
      narration: `Opening corporate treasury balance (${profile.fiscalYear} reported Cash & Bank in ₹ Cr)`,
    },
    {
      accountCode: '1002',
      debit: iciciShare,
      credit: 0,
      narration: `Secondary collections bank liquidity (${profile.ticker})`,
    },
    {
      accountCode: '1500',
      debit: itAssetsShare,
      credit: 0,
      narration: `Property, Plant, Equipment & Enterprise Infrastructure (₹ Cr)`,
    },
    {
      accountCode: '1510',
      debit: furnitureShare,
      credit: 0,
      narration: `Facilities & Other Non-Current Operating Assets (₹ Cr)`,
    },
    {
      accountCode: '3001',
      debit: 0,
      credit: openingEquity,
      narration: `Shareholders' Equity & Reserves (${profile.companyName})`,
    },
  ];
  if (adjustedDebt > 0.01) {
    openingLines.push({
      accountCode: '2300',
      debit: 0,
      credit: adjustedDebt,
      narration: `Reported Long-Term & Working Capital Borrowings (₹ Cr)`,
    });
  }

  createJournalEntry(db, {
    postingDate: '2026-04-01',
    documentDate: '2026-04-01',
    referenceNumber: `${cleanTicker}-OPEN`,
    description: `Opening Balance Sheet Position — ${profile.companyName} (${profile.fiscalYear}, ₹ Cr)`,
    lines: openingLines,
    status: 'Posted',
    createdBy,
    module: 'GL',
    transactionType: 'Opening Balance',
  });

  // 2. Departmental Cost Centres scaled to real Operating Expense structure
  const ccOps = createCostCentre(db, {
    code: 'CC-OPS-100',
    name: 'Core Delivery & Operations',
    department: 'Operations',
    manager: 'Vikramaditya Joshi',
    annualBudget: round2(opexTotal * 0.48),
    description: `Primary revenue delivery & operating cost pool for ${profile.companyName}`,
  });
  const ccFin = createCostCentre(db, {
    code: 'CC-FIN-200',
    name: 'Corporate Finance & Governance',
    department: 'Finance',
    manager: 'Ananya Deshmukh',
    annualBudget: round2(opexTotal * 0.18),
    description: 'Treasury, statutory compliance, audit, and investor relations',
  });
  const ccMkt = createCostCentre(db, {
    code: 'CC-MKT-300',
    name: 'Sales, Brand & Go-To-Market',
    department: 'Marketing',
    manager: 'Siddharth Menon',
    annualBudget: round2(opexTotal * 0.16),
    description: 'Enterprise client acquisition, marketing, and channel expansion',
  });
  const ccAdm = createCostCentre(db, {
    code: 'CC-ADM-400',
    name: 'Facilities, HR & Administration',
    department: 'Administration',
    manager: 'Meera Nair',
    annualBudget: round2(opexTotal * 0.18),
    description: 'Corporate campuses, talent programs, and workplace administration',
  });

  // 3. Enterprise Customers (AR Subledger reconciled to GL 1100)
  const cust1 = createCustomer(db, {
    name: `${profile.sector} Enterprise Accounts — Domestic`,
    contactNumber: '+91 22 4001 8800',
    email: 'accounts@domestic-enterprise.in',
    address: 'Mumbai, Maharashtra',
    gstin: '27AAACD4412K1Z3',
    creditLimit: round2(rev * 0.6),
  });
  const cust2 = createCustomer(db, {
    name: `Global & Institutional Clients (${profile.ticker})`,
    contactNumber: '+91 80 4112 9900',
    email: 'billing@global-clients.in',
    address: 'Bengaluru, Karnataka',
    gstin: '29AAACG8821M1Z8',
    creditLimit: round2(rev * 0.6),
  });
  const cust3 = createCustomer(db, {
    name: 'Strategic Key Accounts & Public Sector',
    contactNumber: '+91 11 4509 7700',
    email: 'ap@strategic-accounts.in',
    address: 'New Delhi, Delhi',
    gstin: '07AAACS5510R1Z2',
    creditLimit: round2(rev * 0.4),
  });

  // Split annual revenue across Q1–Q3 enterprise customer invoices (0% export / 18% domestic mix)
  const q1Rev = round2(rev * 0.34);
  const q2Rev = round2(rev * 0.34);
  const q3Rev = round2(rev - q1Rev - q2Rev);

  const arInv1 = createCustomerInvoice(db, {
    invoiceNumber: `${cleanTicker}/Q1/001`,
    customerId: cust1.id,
    invoiceDate: '2026-05-15',
    dueDate: '2026-06-14',
    revenueAccountCode: '4001',
    invoiceAmount: q1Rev,
    taxAmount: round2(q1Rev * 0.18),
    hsnSacCode: '998313',
    description: `Q1 ${profile.fiscalYear} Domestic Operating Revenue (${profile.companyName}, ₹ Cr)`,
    createdBy: 'Accounts Receivable Executive',
  }).invoice;

  const arInv2 = createCustomerInvoice(db, {
    invoiceNumber: `${cleanTicker}/Q2/002`,
    customerId: cust2.id,
    invoiceDate: '2026-08-20',
    dueDate: '2026-09-19',
    revenueAccountCode: '4002',
    invoiceAmount: q2Rev,
    taxAmount: 0,
    hsnSacCode: '998314',
    description: `Q2 ${profile.fiscalYear} Global & Export Revenue (0% LUT, ₹ Cr)`,
    createdBy: 'Accounts Receivable Executive',
  }).invoice;

  const arInv3 = createCustomerInvoice(db, {
    invoiceNumber: `${cleanTicker}/Q3/003`,
    customerId: cust3.id,
    invoiceDate: '2026-11-10',
    dueDate: '2026-12-25',
    revenueAccountCode: '4003',
    invoiceAmount: q3Rev,
    taxAmount: round2(q3Rev * 0.18),
    hsnSacCode: '998313',
    description: `Q3 ${profile.fiscalYear} Enterprise Services & Recurring Contracts (₹ Cr)`,
    createdBy: 'Accounts Receivable Executive',
  }).invoice;

  // Collect cash so remaining open AR matches reported Trade Receivables!
  recordCustomerReceipt(db, {
    invoiceId: arInv1.id,
    receiptDate: '2026-06-10',
    amount: arInv1.totalAmount,
    bankAccountCode: '1002',
    receiptReference: `RTGS-${cleanTicker}-Q1`,
    paymentMode: 'RTGS',
    notes: 'Full Q1 enterprise collections credited',
    createdBy: 'Accounts Receivable Executive',
  });

  const q2Collect = round2(Math.max(1, arInv2.totalAmount - receivablesTarget * 0.35));
  recordCustomerReceipt(db, {
    invoiceId: arInv2.id,
    receiptDate: '2026-09-18',
    amount: Math.min(arInv2.totalAmount, q2Collect),
    bankAccountCode: '1002',
    receiptReference: `RTGS-${cleanTicker}-Q2`,
    paymentMode: 'RTGS',
    notes: 'Q2 global client remittances settled',
    createdBy: 'Accounts Receivable Executive',
  });

  const q3Collect = round2(Math.max(0, arInv3.totalAmount - receivablesTarget * 0.65));
  if (q3Collect > 1 && q3Collect < arInv3.totalAmount) {
    recordCustomerReceipt(db, {
      invoiceId: arInv3.id,
      receiptDate: '2026-11-28',
      amount: q3Collect,
      bankAccountCode: '1002',
      receiptReference: `RTGS-${cleanTicker}-Q3`,
      paymentMode: 'RTGS',
      notes: 'Partial Q3 milestone receipt',
      createdBy: 'Accounts Receivable Executive',
    });
  }

  // 4. Enterprise Vendors & Cost of Revenue (AP Subledger reconciled to GL 2001)
  const vend1 = createVendor(db, {
    name: 'Global Infrastructure & Supply Partners',
    contactNumber: '+91 22 6110 4400',
    email: 'billing@infra-partners.in',
    address: 'Mumbai, Maharashtra',
    gstin: '27AAACI9012B1Z4',
    paymentTerms: 'Net 30',
  });
  const vend2 = createVendor(db, {
    name: 'Enterprise Delivery & Technology Vendors',
    contactNumber: '+91 80 6220 5500',
    email: 'ar@tech-delivery.in',
    address: 'Bengaluru, Karnataka',
    gstin: '29AAACT7741D1Z9',
    paymentTerms: 'Net 30',
  });

  const cogs1 = round2(cogs * 0.55);
  const cogs2 = round2(cogs - cogs1);

  const apInv1 = createVendorInvoice(db, {
    invoiceNumber: `SUP/${cleanTicker}/101`,
    vendorId: vend1.id,
    invoiceDate: '2026-06-05',
    dueDate: '2026-07-05',
    expenseAccountCode: '5001',
    costCentreId: ccOps.id,
    invoiceAmount: cogs1,
    taxAmount: round2(cogs1 * 0.18),
    hsnSacCode: '998315',
    description: `Direct Cost of Revenue & Core Infrastructure (${profile.fiscalYear}, ₹ Cr)`,
    createdBy: 'Accounts Payable Executive',
  }).invoice;

  const apInv2 = createVendorInvoice(db, {
    invoiceNumber: `SUP/${cleanTicker}/102`,
    vendorId: vend2.id,
    invoiceDate: '2026-10-15',
    dueDate: '2026-11-14',
    expenseAccountCode: '5002',
    costCentreId: ccOps.id,
    invoiceAmount: cogs2,
    taxAmount: round2(cogs2 * 0.18),
    hsnSacCode: '998314',
    description: `Direct Delivery, Materials & Subcontractor Costs (${profile.fiscalYear}, ₹ Cr)`,
    createdBy: 'Accounts Payable Executive',
  }).invoice;

  // Settle AP bills so open AP matches reported Trade Payables
  recordVendorPayment(db, {
    invoiceId: apInv1.id,
    paymentDate: '2026-07-02',
    amount: apInv1.totalAmount,
    bankAccountCode: '1001',
    paymentReference: `NEFT-${cleanTicker}-AP1`,
    paymentMode: 'NEFT',
    notes: 'Full settlement of H1 infrastructure payables',
    createdBy: 'Accounts Payable Executive',
  });

  const ap2Pay = round2(Math.max(0, apInv2.totalAmount - payablesTarget));
  if (ap2Pay > 1 && ap2Pay < apInv2.totalAmount) {
    recordVendorPayment(db, {
      invoiceId: apInv2.id,
      paymentDate: '2026-11-20',
      amount: ap2Pay,
      bankAccountCode: '1001',
      paymentReference: `NEFT-${cleanTicker}-AP2`,
      paymentMode: 'NEFT',
      notes: 'Partial vendor disbursement leaving closing trade payables balance',
      createdBy: 'Accounts Payable Executive',
    });
  }

  // 5. Operating Expenses posted through Cost Centre Accounting (no double counting!)
  const opexPayroll = round2(opexTotal * 0.52);
  const opexFinance = round2(opexTotal * 0.14);
  const opexMkt = round2(opexTotal * 0.18);
  const opexAdmin = round2(Math.max(1, opexTotal - opexPayroll - opexFinance - opexMkt));

  recordCostCentreExpense(db, {
    date: '2026-07-31',
    costCentreId: ccOps.id,
    expenseCategory: 'Employee Compensation & Delivery',
    expenseAccountCode: '6001',
    creditAccountCode: '1001',
    description: `Consolidated Salaries & Employee Benefits (${profile.fiscalYear}, ₹ Cr)`,
    amount: opexPayroll,
    referenceNumber: `PAY-${cleanTicker}-01`,
    createdBy: 'Management Accountant',
  });

  recordCostCentreExpense(db, {
    date: '2026-09-25',
    costCentreId: ccFin.id,
    expenseCategory: 'Legal, Audit & Corporate Governance',
    expenseAccountCode: '6005',
    creditAccountCode: '1001',
    description: `Statutory Compliance, Legal & Finance Operations (${profile.fiscalYear}, ₹ Cr)`,
    amount: opexFinance,
    referenceNumber: `FIN-${cleanTicker}-02`,
    createdBy: 'Finance Manager',
  });

  recordCostCentreExpense(db, {
    date: '2026-10-28',
    costCentreId: ccMkt.id,
    expenseCategory: 'Sales & Marketing Campaigns',
    expenseAccountCode: '6003',
    creditAccountCode: '1001',
    description: `Global Sales, Brand & Go-To-Market Spend (${profile.fiscalYear}, ₹ Cr)`,
    amount: opexMkt,
    referenceNumber: `MKT-${cleanTicker}-03`,
    createdBy: 'Management Accountant',
  });

  recordCostCentreExpense(db, {
    date: '2026-11-22',
    costCentreId: ccAdm.id,
    expenseCategory: 'Campus Lease & Administration',
    expenseAccountCode: '6002',
    creditAccountCode: '1001',
    description: `Corporate Offices, Utilities & General Administration (${profile.fiscalYear}, ₹ Cr)`,
    amount: opexAdmin,
    referenceNumber: `ADM-${cleanTicker}-04`,
    createdBy: 'Accountant',
  });

  refreshAllInvoiceStatuses(db);
  return db;
}
