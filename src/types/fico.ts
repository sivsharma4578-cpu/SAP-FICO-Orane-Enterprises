export type UserRole =
  | 'Finance Manager'
  | 'Accountant'
  | 'Accounts Payable Executive'
  | 'Accounts Receivable Executive'
  | 'Management Accountant';

export const USER_ROLES: UserRole[] = [
  'Finance Manager',
  'Accountant',
  'Accounts Payable Executive',
  'Accounts Receivable Executive',
  'Management Accountant',
];

export interface UserPersona {
  name: string;
  initials: string;
  role: UserRole;
  department: string;
  summary: string;
}

export const USER_PERSONAS: Record<UserRole, UserPersona> = {
  'Finance Manager': {
    name: 'Ananya Deshmukh',
    initials: 'AD',
    role: 'Finance Manager',
    department: 'Corporate Finance & Treasury',
    summary: 'Full FI/CO posting, FB08 reversal, budget control, and statutory reporting authority',
  },
  Accountant: {
    name: 'Rohan Kulkarni',
    initials: 'RK',
    role: 'Accountant',
    department: 'General Accounting',
    summary: 'General Ledger FB50 journal entries, period accruals, and Trial Balance verification',
  },
  'Accounts Payable Executive': {
    name: 'Meera Nair',
    initials: 'MN',
    role: 'Accounts Payable Executive',
    department: 'Procure-to-Pay (AP)',
    summary: 'Vendor master (XK01), vendor invoice booking (FB60), and bank disbursements (F-53)',
  },
  'Accounts Receivable Executive': {
    name: 'Vikramaditya Joshi',
    initials: 'VJ',
    role: 'Accounts Receivable Executive',
    department: 'Order-to-Cash (AR)',
    summary: 'Customer master (XD01), GST sales billing (FB70), and incoming collections (F-28)',
  },
  'Management Accountant': {
    name: 'Siddharth Menon',
    initials: 'SM',
    role: 'Management Accountant',
    department: 'Controlling (CO)',
    summary: 'Cost centre budgets (KS01), variance control (KSB1), and executive MIS analytics',
  },
};

export function getPersonaForRole(role: UserRole): UserPersona {
  return USER_PERSONAS[role] ?? USER_PERSONAS['Finance Manager'];
}

export type AccountType = 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';

export type AccountSubType =
  | 'Bank'
  | 'Cash'
  | 'Accounts Receivable'
  | 'Other Current Asset'
  | 'Fixed Asset'
  | 'Accounts Payable'
  | 'Tax Payable'
  | 'Other Liability'
  | 'Equity'
  | 'Operating Revenue'
  | 'Other Income'
  | 'Cost of Services'
  | 'Operating Expense'
  | 'Other Expense';

export type NormalBalance = 'Debit' | 'Credit';

export type ActiveStatus = 'Active' | 'Inactive';

export type PaymentTerms = 'Immediate' | 'Net 15' | 'Net 30' | 'Net 45' | 'Net 60';

export type PaymentMode = 'NEFT' | 'RTGS' | 'IMPS' | 'Cheque' | 'UPI';

export type InvoicePaymentStatus = 'Unpaid' | 'Partially Paid' | 'Paid' | 'Overdue';

export type JournalStatus = 'Draft' | 'Posted' | 'Reversed';

export type ModuleCode = 'GL' | 'AP' | 'AR' | 'CO' | 'TAX';

export type NavigationSection =
  | 'dashboard'
  | 'general-ledger'
  | 'accounts-payable'
  | 'accounts-receivable'
  | 'gst-compliance'
  | 'cost-centres'
  | 'financial-reports'
  | 'company-financials'
  | 'chart-of-accounts'
  | 'transaction-history'
  | 'settings';

export interface RealCompanyFinancials {
  companyName: string;
  ticker: string;
  exchange: string;
  sector: string;
  headquarters: string;
  fiscalYear: string;
  currencyNote: string;
  marketCapInrCr: number;
  revenueInrCr: number;
  costOfRevenueInrCr: number;
  grossProfitInrCr: number;
  operatingProfitInrCr: number;
  netProfitInrCr: number;
  totalAssetsInrCr: number;
  cashAndBankInrCr: number;
  receivablesInrCr: number;
  fixedAssetsInrCr: number;
  totalLiabilitiesInrCr: number;
  payablesInrCr: number;
  totalDebtInrCr: number;
  shareholdersEquityInrCr: number;
  grossMarginPct: number;
  operatingMarginPct: number;
  netMarginPct: number;
  roePct: number;
  debtToEquity: number;
  yearlyTrend: {
    year: string;
    revenueInrCr: number;
    netProfitInrCr: number;
  }[];
  executiveSummary: string;
  keyHighlights: string[];
  sources: { title: string; uri: string }[];
  fetchedAt: string;
}

export type GstSupplyType = 'Intra-State (CGST + SGST)' | 'Inter-State (IGST)';

export interface GLAccount {
  code: string;
  name: string;
  type: AccountType;
  subType: AccountSubType;
  normalBalance: NormalBalance;
  openingDebit: number;
  openingCredit: number;
  status: ActiveStatus;
  description: string;
  isControlAccount?: boolean;
}

export interface JournalLineInput {
  accountCode: string;
  debit: number;
  credit: number;
  costCentreId?: string;
  narration: string;
}

export interface JournalLine {
  id: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  costCentreId?: string;
  costCentreName?: string;
  narration: string;
}

export interface JournalEntry {
  id: string;
  documentNumber: string;
  postingDate: string; // YYYY-MM-DD
  documentDate: string; // YYYY-MM-DD
  referenceNumber: string;
  description: string;
  module: ModuleCode;
  transactionType: string;
  status: JournalStatus;
  lines: JournalLine[];
  totalDebit: number;
  totalCredit: number;
  createdBy: UserRole;
  createdAt: string;
  postedAt?: string;
  linkedEntityId?: string;
  reversedByDocumentNumber?: string;
  reversalOfDocumentNumber?: string;
}

export interface Vendor {
  id: string;
  name: string;
  contactNumber: string;
  email: string;
  address: string;
  gstin: string;
  openingBalance: number;
  paymentTerms: PaymentTerms;
  status: ActiveStatus;
  createdAt: string;
}

export interface VendorInvoice {
  id: string;
  invoiceNumber: string;
  vendorId: string;
  vendorName: string;
  vendorGstin?: string;
  invoiceDate: string;
  dueDate: string;
  expenseAccountCode: string;
  expenseAccountName: string;
  costCentreId?: string;
  costCentreName?: string;
  hsnSacCode?: string;
  gstRate?: number;
  supplyType?: GstSupplyType;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  invoiceAmount: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  description: string;
  status: InvoicePaymentStatus;
  documentNumber: string;
  createdBy: UserRole;
  createdAt: string;
}

export interface VendorPayment {
  id: string;
  paymentReference: string;
  invoiceId: string;
  invoiceNumber: string;
  vendorId: string;
  vendorName: string;
  paymentDate: string;
  amount: number;
  bankAccountCode: string;
  bankAccountName: string;
  paymentMode: PaymentMode;
  notes: string;
  documentNumber: string;
  createdBy: UserRole;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  contactNumber: string;
  email: string;
  address: string;
  gstin: string;
  openingBalance: number;
  creditLimit: number;
  status: ActiveStatus;
  createdAt: string;
}

export interface CustomerInvoice {
  id: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  customerGstin?: string;
  invoiceDate: string;
  dueDate: string;
  description: string;
  revenueAccountCode: string;
  revenueAccountName: string;
  hsnSacCode?: string;
  gstRate?: number;
  supplyType?: GstSupplyType;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  invoiceAmount: number;
  taxAmount: number;
  totalAmount: number;
  receivedAmount: number;
  outstandingAmount: number;
  status: InvoicePaymentStatus;
  documentNumber: string;
  createdBy: UserRole;
  createdAt: string;
}

export interface CustomerReceipt {
  id: string;
  receiptReference: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  receiptDate: string;
  amount: number;
  bankAccountCode: string;
  bankAccountName: string;
  paymentMode: PaymentMode;
  notes: string;
  documentNumber: string;
  createdBy: UserRole;
  createdAt: string;
}

export interface CostCentre {
  id: string;
  code: string;
  name: string;
  department: string;
  manager: string;
  annualBudget: number;
  status: ActiveStatus;
  description: string;
}

export interface CostCentreExpense {
  id: string;
  date: string;
  department: string;
  costCentreId: string;
  costCentreCode: string;
  costCentreName: string;
  expenseCategory: string;
  expenseAccountCode: string;
  expenseAccountName: string;
  creditAccountCode: string;
  creditAccountName: string;
  description: string;
  amount: number;
  referenceNumber: string;
  documentNumber: string;
  createdBy: UserRole;
  createdAt: string;
}

export interface GstSettlement {
  id: string;
  challanNumber: string;
  returnPeriod: string; // e.g., "Q1 FY 2026-27" or "Nov 2026"
  settlementDate: string;
  outputGstSettled: number;
  itcUtilized: number;
  cashPaid: number;
  bankAccountCode: string;
  bankAccountName: string;
  documentNumber: string;
  notes: string;
  createdBy: UserRole;
  createdAt: string;
}

export interface TransactionAuditRecord {
  transactionId: string;
  documentNumber: string;
  transactionType: string;
  module: ModuleCode;
  date: string;
  amount: number;
  createdBy: UserRole;
  postingStatus: JournalStatus;
  referenceNumber: string;
  description: string;
  timestamp: string;
}

export interface CompanySettings {
  companyCode: string;
  companyName: string;
  fiscalYear: string;
  fiscalYearStart: string;
  fiscalYearEnd: string;
  currency: string;
  currencySymbol: string;
  dateFormat: string;
  accountingMethod: string;
  headquarters: string;
  gstin: string;
  cin: string;
}

export interface AccountingDatabase {
  settings: CompanySettings;
  sequences: {
    journal: number;
    vendor: number;
    vendorInvoice: number;
    vendorPayment: number;
    customer: number;
    customerInvoice: number;
    customerReceipt: number;
    costCentre: number;
    costCentreExpense: number;
    gstSettlement: number;
    audit: number;
  };
  accounts: GLAccount[];
  journalEntries: JournalEntry[];
  vendors: Vendor[];
  vendorInvoices: VendorInvoice[];
  vendorPayments: VendorPayment[];
  customers: Customer[];
  customerInvoices: CustomerInvoice[];
  customerReceipts: CustomerReceipt[];
  costCentres: CostCentre[];
  costCentreExpenses: CostCentreExpense[];
  gstSettlements: GstSettlement[];
  auditTrail: TransactionAuditRecord[];
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
}

export interface ProfitAndLossLine {
  accountCode: string;
  accountName: string;
  amount: number;
}

export interface ProfitAndLossReport {
  fromDate: string;
  toDate: string;
  revenueLines: ProfitAndLossLine[];
  totalRevenue: number;
  cogsLines: ProfitAndLossLine[];
  totalCogs: number;
  grossProfit: number;
  grossMarginPct: number;
  operatingExpenseLines: ProfitAndLossLine[];
  totalOperatingExpenses: number;
  operatingProfit: number;
  operatingMarginPct: number;
  otherIncomeLines: ProfitAndLossLine[];
  totalOtherIncome: number;
  otherExpenseLines: ProfitAndLossLine[];
  totalOtherExpenses: number;
  netProfitBeforeTax: number;
  netProfitMarginPct: number;
}

export interface AgeingBucketSummary {
  entityId: string;
  entityName: string;
  bucket0to30: number;
  bucket31to60: number;
  bucket61to90: number;
  bucketAbove90: number;
  totalOutstanding: number;
  overdueAmount: number;
  invoiceCount: number;
}

export interface CostCentreReportRow {
  costCentreId: string;
  code: string;
  name: string;
  department: string;
  manager: string;
  budget: number;
  actualExpenses: number;
  remainingBudget: number;
  variance: number;
  utilizationPct: number;
  status: 'Within Budget' | 'Nearing Limit' | 'Over Budget';
}

export interface ManagementObservation {
  id: string;
  severity: 'critical' | 'warning' | 'positive' | 'info';
  category: 'Budget' | 'Payables' | 'Receivables' | 'Profitability' | 'Expenses';
  title: string;
  detail: string;
  metric: string;
}
