import type {
  AccountingDatabase,
  AccountSubType,
  AccountType,
  ActiveStatus,
  CostCentre,
  CostCentreExpense,
  Customer,
  CustomerInvoice,
  CustomerReceipt,
  GLAccount,
  GstSettlement,
  InvoicePaymentStatus,
  JournalEntry,
  JournalLine,
  JournalLineInput,
  ModuleCode,
  PaymentMode,
  PaymentTerms,
  UserRole,
  Vendor,
  VendorInvoice,
  VendorPayment,
} from '../types/fico.js';
import { computeGstBreakdown, formatINR, getTodayISO, round2 } from '../utils/format.js';
import { computeAccountBalances } from '../utils/reportsEngine.js';

export class AccountingValidationError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'AccountingValidationError';
    this.statusCode = statusCode;
  }
}

export function isValidISODate(dateStr: unknown): dateStr is string {
  if (typeof dateStr !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function assertOpenFiscalPeriod(
  db: AccountingDatabase,
  postingDate: string,
  label = 'Posting Date'
): void {
  const start = db.settings?.fiscalYearStart || '2026-04-01';
  const end = db.settings?.fiscalYearEnd || '2027-03-31';
  if (postingDate < start || postingDate > end) {
    throw new AccountingValidationError(
      `Posting period closed: ${label} (${postingDate}) is outside open fiscal year ${db.settings?.fiscalYear || 'FY 2026-27'} (${start} to ${end}).`
    );
  }
}

function pad(n: number, len = 4): string {
  return String(n).padStart(len, '0');
}

function nextDocNumber(db: AccountingDatabase, prefix: string): string {
  db.sequences.journal += 1;
  return `${prefix}-2026-${pad(db.sequences.journal)}`;
}

function nextAuditId(db: AccountingDatabase): string {
  db.sequences.audit += 1;
  return `TXN-2026-${pad(db.sequences.audit)}`;
}

export function computeInvoiceStatus(
  totalAmount: number,
  settledAmount: number,
  dueDate: string,
  asOfDate: string = getTodayISO()
): InvoicePaymentStatus {
  const outstanding = round2(totalAmount - settledAmount);
  if (outstanding <= 0.005) return 'Paid';
  if (settledAmount > 0.005) return 'Partially Paid';
  if (dueDate < asOfDate) return 'Overdue';
  return 'Unpaid';
}

export function refreshAllInvoiceStatuses(db: AccountingDatabase, asOfDate: string = getTodayISO()) {
  for (const inv of db.vendorInvoices) {
    inv.outstandingAmount = round2(Math.max(0, inv.totalAmount - inv.paidAmount));
    inv.status = computeInvoiceStatus(inv.totalAmount, inv.paidAmount, inv.dueDate, asOfDate);
  }
  for (const inv of db.customerInvoices) {
    inv.outstandingAmount = round2(Math.max(0, inv.totalAmount - inv.receivedAmount));
    inv.status = computeInvoiceStatus(inv.totalAmount, inv.receivedAmount, inv.dueDate, asOfDate);
  }
}

export interface CreateJournalEntryInput {
  postingDate: string;
  documentDate: string;
  referenceNumber?: string;
  description: string;
  lines: JournalLineInput[];
  createdBy: UserRole;
  status?: 'Draft' | 'Posted';
  module?: ModuleCode;
  transactionType?: string;
  docPrefix?: string;
  linkedEntityId?: string;
  reversalOfDocumentNumber?: string;
}

/**
 * CENTRALIZED ACCOUNTING ENGINE — Validates and posts (or saves draft) a Journal Entry.
 * Enforces double-entry bookkeeping, account status, non-negative amounts, single-side lines,
 * valid calendar dates, unique document numbers, and atomic audit trail logging.
 */
export function createJournalEntry(
  db: AccountingDatabase,
  input: CreateJournalEntryInput
): JournalEntry {
  const status = input.status ?? 'Posted';
  const module: ModuleCode = input.module ?? 'GL';
  const transactionType = input.transactionType ?? 'Journal Entry';

  if (!isValidISODate(input.postingDate)) {
    throw new AccountingValidationError('Invalid Posting Date. Use a valid calendar date.');
  }
  assertOpenFiscalPeriod(db, input.postingDate, 'Posting Date');
  if (!isValidISODate(input.documentDate)) {
    throw new AccountingValidationError('Invalid Document Date. Use a valid calendar date.');
  }
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (!description) {
    throw new AccountingValidationError('Transaction description is mandatory.');
  }
  if (!Array.isArray(input.lines) || input.lines.length < 2) {
    throw new AccountingValidationError(
      'Every journal entry must contain at least two valid journal lines.'
    );
  }

  const referenceNumber = (input.referenceNumber ?? '').trim();

  // Prevent duplicate manual posting with identical non-empty reference + description + posting date + amounts
  const validatedLines: JournalLine[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < input.lines.length; i++) {
    const raw = input.lines[i];
    const lineNo = i + 1;
    const code = typeof raw.accountCode === 'string' ? raw.accountCode.trim() : '';
    if (!code) {
      throw new AccountingValidationError(`Line ${lineNo}: GL Account is mandatory.`);
    }

    const account = db.accounts.find((a) => a.code === code);
    if (!account) {
      throw new AccountingValidationError(`Line ${lineNo}: GL Account "${code}" does not exist.`);
    }
    if (account.status !== 'Active') {
      throw new AccountingValidationError(
        `Line ${lineNo}: GL Account "${account.code} – ${account.name}" is Inactive and cannot be posted.`
      );
    }
    if (
      account.isControlAccount &&
      module === 'GL' &&
      !input.reversalOfDocumentNumber &&
      transactionType !== 'Opening Entry'
    ) {
      throw new AccountingValidationError(
        `Line ${lineNo}: GL Account "${account.code} – ${account.name}" is a Subledger Control Account and cannot be posted directly via manual GL. Post through Accounts Payable or Accounts Receivable to preserve subledger reconciliation.`
      );
    }

    const debit = Number(raw.debit ?? 0);
    const credit = Number(raw.credit ?? 0);
    if (!Number.isFinite(debit) || !Number.isFinite(credit)) {
      throw new AccountingValidationError(`Line ${lineNo}: Debit and Credit must be valid numbers.`);
    }
    if (debit < 0 || credit < 0) {
      throw new AccountingValidationError(
        `Line ${lineNo}: Negative transaction amounts are not permitted.`
      );
    }
    if (debit > 0 && credit > 0) {
      throw new AccountingValidationError(
        `Line ${lineNo}: A single journal line cannot contain both Debit and Credit amounts.`
      );
    }
    if (debit === 0 && credit === 0) {
      throw new AccountingValidationError(
        `Line ${lineNo}: Each journal line must have either a Debit or Credit amount greater than ₹0.00.`
      );
    }

    let costCentreName: string | undefined;
    const costCentreId = raw.costCentreId ? raw.costCentreId.trim() : undefined;
    if (costCentreId) {
      const cc = db.costCentres.find((c) => c.id === costCentreId);
      if (!cc) {
        throw new AccountingValidationError(`Line ${lineNo}: Selected Cost Centre does not exist.`);
      }
      if (cc.status !== 'Active') {
        throw new AccountingValidationError(
          `Line ${lineNo}: Cost Centre "${cc.code} – ${cc.name}" is Inactive.`
        );
      }
      costCentreName = `${cc.code} – ${cc.department}`;
    }

    const roundedDr = round2(debit);
    const roundedCr = round2(credit);
    totalDebit = round2(totalDebit + roundedDr);
    totalCredit = round2(totalCredit + roundedCr);

    validatedLines.push({
      id: `LN-${i + 1}-${Date.now().toString(36)}`,
      accountCode: account.code,
      accountName: account.name,
      debit: roundedDr,
      credit: roundedCr,
      costCentreId,
      costCentreName,
      narration: (raw.narration ?? description).trim(),
    });
  }

  if (status === 'Posted') {
    const diff = round2(Math.abs(totalDebit - totalCredit));
    if (diff >= 0.005) {
      throw new AccountingValidationError(
        `Unbalanced journal entry rejected: Total Debit (${formatINR(totalDebit)}) does not equal Total Credit (${formatINR(totalCredit)}). Difference: ${formatINR(diff)}.`
      );
    }
    if (totalDebit <= 0) {
      throw new AccountingValidationError('Total transaction amount must be greater than ₹0.00.');
    }
  }

  // Prevent duplicate reference number within manual GL postings
  if (module === 'GL' && referenceNumber && status === 'Posted' && !input.reversalOfDocumentNumber) {
    const duplicate = db.journalEntries.find(
      (je) =>
        je.module === 'GL' &&
        je.status === 'Posted' &&
        je.referenceNumber.toLowerCase() === referenceNumber.toLowerCase()
    );
    if (duplicate) {
      throw new AccountingValidationError(
        `Duplicate document posting prevented: Reference "${referenceNumber}" already exists on posted document ${duplicate.documentNumber}.`
      );
    }
  }

  const documentNumber = nextDocNumber(db, input.docPrefix ?? 'DOC');
  const nowIso = new Date().toISOString();

  const entry: JournalEntry = {
    id: `JE-${documentNumber}`,
    documentNumber,
    postingDate: input.postingDate,
    documentDate: input.documentDate,
    referenceNumber: referenceNumber || documentNumber,
    description,
    module,
    transactionType,
    status,
    lines: validatedLines,
    totalDebit,
    totalCredit,
    createdBy: input.createdBy,
    createdAt: nowIso,
    postedAt: status === 'Posted' ? nowIso : undefined,
    linkedEntityId: input.linkedEntityId,
    reversalOfDocumentNumber: input.reversalOfDocumentNumber,
  };

  db.journalEntries.unshift(entry);

  db.auditTrail.unshift({
    transactionId: nextAuditId(db),
    documentNumber: entry.documentNumber,
    transactionType: entry.transactionType,
    module: entry.module,
    date: entry.postingDate,
    amount: Math.max(entry.totalDebit, entry.totalCredit),
    createdBy: entry.createdBy,
    postingStatus: entry.status,
    referenceNumber: entry.referenceNumber,
    description: entry.description,
    timestamp: nowIso,
  });

  return entry;
}

/**
 * Edit an existing Draft journal entry (and optionally post it).
 */
export function updateDraftJournalEntry(
  db: AccountingDatabase,
  entryId: string,
  input: Omit<CreateJournalEntryInput, 'docPrefix' | 'module' | 'transactionType'>
): JournalEntry {
  const existing = db.journalEntries.find((je) => je.id === entryId || je.documentNumber === entryId);
  if (!existing) {
    throw new AccountingValidationError('Journal entry not found.', 404);
  }
  if (existing.status !== 'Draft') {
    throw new AccountingValidationError(
      `Posted document ${existing.documentNumber} is immutable. Use Reversal Entry to correct a posted transaction.`
    );
  }

  const targetStatus = input.status ?? 'Draft';
  if (!isValidISODate(input.postingDate)) {
    throw new AccountingValidationError('Invalid Posting Date.');
  }
  assertOpenFiscalPeriod(db, input.postingDate, 'Posting Date');
  if (!isValidISODate(input.documentDate)) {
    throw new AccountingValidationError('Invalid Document Date.');
  }
  const description = (input.description ?? '').trim();
  if (!description) {
    throw new AccountingValidationError('Description is mandatory.');
  }
  if (!Array.isArray(input.lines) || input.lines.length < 2) {
    throw new AccountingValidationError('At least two valid journal lines are required.');
  }

  const validatedLines: JournalLine[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < input.lines.length; i++) {
    const raw = input.lines[i];
    const lineNo = i + 1;
    const account = db.accounts.find((a) => a.code === raw.accountCode);
    if (!account) {
      throw new AccountingValidationError(`Line ${lineNo}: GL Account "${raw.accountCode}" not found.`);
    }
    if (account.status !== 'Active') {
      throw new AccountingValidationError(
        `Line ${lineNo}: GL Account "${account.code} – ${account.name}" is Inactive.`
      );
    }
    if (account.isControlAccount && existing.module === 'GL') {
      throw new AccountingValidationError(
        `Line ${lineNo}: Control Account "${account.code} – ${account.name}" cannot be posted directly in manual GL.`
      );
    }
    const debit = Number(raw.debit ?? 0);
    const credit = Number(raw.credit ?? 0);
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) {
      throw new AccountingValidationError(`Line ${lineNo}: Negative or invalid amounts are rejected.`);
    }
    if (debit > 0 && credit > 0) {
      throw new AccountingValidationError(`Line ${lineNo}: Cannot enter both Debit and Credit on one line.`);
    }
    if (debit === 0 && credit === 0) {
      throw new AccountingValidationError(`Line ${lineNo}: Amount must be greater than ₹0.00.`);
    }
    let costCentreName: string | undefined;
    if (raw.costCentreId) {
      const cc = db.costCentres.find((c) => c.id === raw.costCentreId);
      if (!cc || cc.status !== 'Active') {
        throw new AccountingValidationError(`Line ${lineNo}: Selected Cost Centre is invalid or inactive.`);
      }
      costCentreName = `${cc.code} – ${cc.department}`;
    }
    const rDr = round2(debit);
    const rCr = round2(credit);
    totalDebit = round2(totalDebit + rDr);
    totalCredit = round2(totalCredit + rCr);

    validatedLines.push({
      id: `LN-${i + 1}-${Date.now().toString(36)}`,
      accountCode: account.code,
      accountName: account.name,
      debit: rDr,
      credit: rCr,
      costCentreId: raw.costCentreId || undefined,
      costCentreName,
      narration: (raw.narration ?? description).trim(),
    });
  }

  if (targetStatus === 'Posted') {
    const diff = round2(Math.abs(totalDebit - totalCredit));
    if (diff >= 0.005) {
      throw new AccountingValidationError(
        `Unbalanced journal entry rejected: Total Debit (${formatINR(totalDebit)}) ≠ Total Credit (${formatINR(totalCredit)}). Difference: ${formatINR(diff)}.`
      );
    }
  }

  const nowIso = new Date().toISOString();
  existing.postingDate = input.postingDate;
  existing.documentDate = input.documentDate;
  existing.referenceNumber = (input.referenceNumber ?? '').trim() || existing.documentNumber;
  existing.description = description;
  existing.lines = validatedLines;
  existing.totalDebit = totalDebit;
  existing.totalCredit = totalCredit;
  existing.status = targetStatus;
  if (targetStatus === 'Posted') {
    existing.postedAt = nowIso;
  }

  db.auditTrail.unshift({
    transactionId: nextAuditId(db),
    documentNumber: existing.documentNumber,
    transactionType: targetStatus === 'Posted' ? 'Draft Posted to GL' : 'Draft Updated',
    module: existing.module,
    date: existing.postingDate,
    amount: Math.max(totalDebit, totalCredit),
    createdBy: input.createdBy,
    postingStatus: existing.status,
    referenceNumber: existing.referenceNumber,
    description: existing.description,
    timestamp: nowIso,
  });

  return existing;
}

/**
 * Reverse a Posted Journal Entry by creating a balanced offsetting Reversal Entry.
 */
export function reverseJournalEntry(
  db: AccountingDatabase,
  entryId: string,
  reversalDate: string,
  reason: string,
  createdBy: UserRole
): { original: JournalEntry; reversal: JournalEntry } {
  const original = db.journalEntries.find(
    (je) => je.id === entryId || je.documentNumber === entryId
  );
  if (!original) {
    throw new AccountingValidationError('Journal entry not found.', 404);
  }
  if (original.status !== 'Posted') {
    throw new AccountingValidationError(
      `Only Posted entries can be reversed. Document ${original.documentNumber} is currently "${original.status}".`
    );
  }
  if (original.reversedByDocumentNumber) {
    throw new AccountingValidationError(
      `Document ${original.documentNumber} was already reversed by ${original.reversedByDocumentNumber}.`
    );
  }
  if (!isValidISODate(reversalDate)) {
    throw new AccountingValidationError('Invalid reversal posting date.');
  }
  assertOpenFiscalPeriod(db, reversalDate, 'Reversal Date');
  if (original.module === 'AP' || original.module === 'AR') {
    throw new AccountingValidationError(
      `Control Account Protection: Document ${original.documentNumber} originates from the ${original.module} subledger and cannot be reversed directly in GL without desynchronizing Control Account ${original.module === 'AP' ? '2001 (Accounts Payable)' : '1100 (Accounts Receivable)'}.`
    );
  }

  const reversalLines: JournalLineInput[] = original.lines.map((ln) => ({
    accountCode: ln.accountCode,
    debit: ln.credit,
    credit: ln.debit,
    costCentreId: ln.costCentreId,
    narration: `Reversal of ${original.documentNumber}: ${reason || ln.narration}`,
  }));

  const reversal = createJournalEntry(db, {
    postingDate: reversalDate,
    documentDate: reversalDate,
    referenceNumber: `REV-${original.documentNumber}`,
    description: `Reversal of ${original.documentNumber}${reason ? ` — ${reason}` : ''}`,
    lines: reversalLines,
    createdBy,
    status: 'Posted',
    module: original.module,
    transactionType: 'Reversal Entry',
    docPrefix: 'REV',
    reversalOfDocumentNumber: original.documentNumber,
  });

  original.status = 'Reversed';
  original.reversedByDocumentNumber = reversal.documentNumber;

  return { original, reversal };
}

/**
 * CHART OF ACCOUNTS OPERATIONS
 */
export function addGLAccount(
  db: AccountingDatabase,
  input: {
    code: string;
    name: string;
    type: AccountType;
    subType: AccountSubType;
    openingDebit?: number;
    openingCredit?: number;
    description?: string;
  }
): GLAccount {
  const code = (input.code ?? '').trim();
  const name = (input.name ?? '').trim();
  if (!/^\d{4,6}$/.test(code)) {
    throw new AccountingValidationError('Account code must be 4 to 6 numeric digits (e.g., 6010).');
  }
  if (!name) {
    throw new AccountingValidationError('Account name is mandatory.');
  }
  if (db.accounts.some((a) => a.code === code)) {
    throw new AccountingValidationError(`GL Account code "${code}" already exists.`);
  }
  const openingDebit = round2(Number(input.openingDebit ?? 0));
  const openingCredit = round2(Number(input.openingCredit ?? 0));
  if (openingDebit !== 0 || openingCredit !== 0) {
    throw new AccountingValidationError(
      'New GL accounts must start with ₹0.00 opening balance. Record opening balances through a balanced Opening Journal Entry to preserve Trial Balance equality.'
    );
  }

  const normalBalance =
    input.type === 'Asset' || input.type === 'Expense' ? 'Debit' : 'Credit';

  const account: GLAccount = {
    code,
    name,
    type: input.type,
    subType: input.subType,
    normalBalance,
    openingDebit,
    openingCredit,
    status: 'Active',
    description: (input.description ?? '').trim(),
  };

  db.accounts.push(account);
  db.accounts.sort((a, b) => a.code.localeCompare(b.code));
  return account;
}

export function updateGLAccountStatus(
  db: AccountingDatabase,
  code: string,
  status: ActiveStatus
): GLAccount {
  const acc = db.accounts.find((a) => a.code === code);
  if (!acc) {
    throw new AccountingValidationError(`GL Account "${code}" not found.`, 404);
  }
  if (acc.isControlAccount && status === 'Inactive') {
    throw new AccountingValidationError(
      `Control account "${acc.code} – ${acc.name}" is required by subledgers and cannot be deactivated.`
    );
  }
  acc.status = status;
  return acc;
}

/**
 * ACCOUNTS PAYABLE — VENDOR MASTER, INVOICES, PAYMENTS
 */
export function createVendor(
  db: AccountingDatabase,
  input: {
    name: string;
    contactNumber: string;
    email: string;
    address: string;
    gstin: string;
    openingBalance?: number;
    paymentTerms: PaymentTerms;
  }
): Vendor {
  const name = (input.name ?? '').trim();
  if (!name) throw new AccountingValidationError('Vendor Name is mandatory.');
  const email = (input.email ?? '').trim();
  if (!email || !email.includes('@')) {
    throw new AccountingValidationError('Valid Vendor Email address is mandatory.');
  }
  const contactNumber = (input.contactNumber ?? '').trim();
  if (!contactNumber) {
    throw new AccountingValidationError('Vendor Contact Number is mandatory.');
  }
  const openingBalance = round2(Number(input.openingBalance ?? 0));
  if (!Number.isFinite(openingBalance) || openingBalance < 0) {
    throw new AccountingValidationError('Opening balance cannot be negative.');
  }

  db.sequences.vendor += 1;
  const vendor: Vendor = {
    id: `VND-${pad(db.sequences.vendor, 3)}`,
    name,
    contactNumber,
    email,
    address: (input.address ?? '').trim() || 'Bengaluru, Karnataka',
    gstin: (input.gstin ?? '').trim().toUpperCase() || '29AABCO0000A1Z5',
    openingBalance,
    paymentTerms: input.paymentTerms || 'Net 30',
    status: 'Active',
    createdAt: new Date().toISOString(),
  };

  db.vendors.unshift(vendor);
  return vendor;
}

export function updateVendor(
  db: AccountingDatabase,
  vendorId: string,
  updates: Partial<Omit<Vendor, 'id' | 'createdAt'>>
): Vendor {
  const vendor = db.vendors.find((v) => v.id === vendorId);
  if (!vendor) throw new AccountingValidationError('Vendor not found.', 404);

  if (updates.name !== undefined) {
    const trimmed = updates.name.trim();
    if (!trimmed) throw new AccountingValidationError('Vendor Name cannot be empty.');
    vendor.name = trimmed;
  }
  if (updates.contactNumber !== undefined) vendor.contactNumber = updates.contactNumber.trim();
  if (updates.email !== undefined) vendor.email = updates.email.trim();
  if (updates.address !== undefined) vendor.address = updates.address.trim();
  if (updates.gstin !== undefined) vendor.gstin = updates.gstin.trim().toUpperCase();
  if (updates.paymentTerms !== undefined) vendor.paymentTerms = updates.paymentTerms;
  if (updates.status !== undefined) vendor.status = updates.status;
  if (updates.openingBalance !== undefined) {
    const val = round2(Number(updates.openingBalance));
    if (!Number.isFinite(val) || val < 0) {
      throw new AccountingValidationError('Opening balance cannot be negative.');
    }
    vendor.openingBalance = val;
  }

  return vendor;
}

export function createVendorInvoice(
  db: AccountingDatabase,
  input: {
    invoiceNumber: string;
    vendorId: string;
    invoiceDate: string;
    dueDate: string;
    expenseAccountCode: string;
    costCentreId?: string;
    hsnSacCode?: string;
    invoiceAmount: number;
    taxAmount?: number;
    description: string;
    createdBy: UserRole;
  }
): { invoice: VendorInvoice; journalEntry: JournalEntry } {
  const invoiceNumber = (input.invoiceNumber ?? '').trim();
  if (!invoiceNumber) {
    throw new AccountingValidationError('Vendor Invoice Number is mandatory.');
  }

  const vendor = db.vendors.find((v) => v.id === input.vendorId);
  if (!vendor) {
    throw new AccountingValidationError('Selected Vendor does not exist.');
  }
  if (vendor.status !== 'Active') {
    throw new AccountingValidationError(
      `Vendor "${vendor.name}" is Inactive. Activate the vendor before posting invoices.`
    );
  }

  // Prevent duplicate invoice numbers for the same vendor
  const duplicate = db.vendorInvoices.find(
    (inv) =>
      inv.vendorId === vendor.id &&
      inv.invoiceNumber.toLowerCase() === invoiceNumber.toLowerCase()
  );
  if (duplicate) {
    throw new AccountingValidationError(
      `Duplicate invoice rejected: Invoice "${invoiceNumber}" already exists for vendor "${vendor.name}".`
    );
  }

  if (!isValidISODate(input.invoiceDate) || !isValidISODate(input.dueDate)) {
    throw new AccountingValidationError('Valid Invoice Date and Due Date are mandatory.');
  }
  if (input.dueDate < input.invoiceDate) {
    throw new AccountingValidationError('Due Date cannot be earlier than Invoice Date.');
  }

  const invoiceAmount = round2(Number(input.invoiceAmount));
  const taxAmount = round2(Number(input.taxAmount ?? 0));
  if (!Number.isFinite(invoiceAmount) || invoiceAmount <= 0) {
    throw new AccountingValidationError('Invoice Amount must be greater than ₹0.00.');
  }
  if (!Number.isFinite(taxAmount) || taxAmount < 0) {
    throw new AccountingValidationError('Tax Amount cannot be negative.');
  }

  const totalAmount = round2(invoiceAmount + taxAmount);

  const expenseAccount = db.accounts.find((a) => a.code === input.expenseAccountCode);
  if (!expenseAccount) {
    throw new AccountingValidationError('Selected Expense/Asset GL Account does not exist.');
  }
  if (expenseAccount.status !== 'Active') {
    throw new AccountingValidationError(
      `GL Account "${expenseAccount.code} – ${expenseAccount.name}" is Inactive.`
    );
  }
  if (expenseAccount.type !== 'Expense' && expenseAccount.type !== 'Asset') {
    throw new AccountingValidationError(
      'Vendor invoice debit account must be an Expense or Asset GL account.'
    );
  }

  const description = (input.description ?? '').trim();
  if (!description) {
    throw new AccountingValidationError('Invoice description is mandatory.');
  }

  let costCentreName: string | undefined;
  const costCentreId = input.costCentreId ? input.costCentreId.trim() : undefined;
  if (costCentreId) {
    const cc = db.costCentres.find((c) => c.id === costCentreId);
    if (!cc || cc.status !== 'Active') {
      throw new AccountingValidationError('Selected Cost Centre is invalid or Inactive.');
    }
    costCentreName = `${cc.code} – ${cc.department}`;
  }

  const gstInfo = computeGstBreakdown(
    invoiceAmount,
    taxAmount,
    vendor.gstin,
    (db.settings.gstin || '29').slice(0, 2)
  );

  // Construct double-entry lines:
  // Debit Expense/Asset Account (taxable value) + optional Input CGST/SGST or IGST on GL 1200
  // Credit Accounts Payable 2001 (gross totalAmount)
  const lines: JournalLineInput[] = [
    {
      accountCode: expenseAccount.code,
      debit: invoiceAmount,
      credit: 0,
      costCentreId,
      narration: `${vendor.name} — ${invoiceNumber}: ${description}`,
    },
  ];
  if (taxAmount > 0) {
    if (gstInfo.supplyType === 'Intra-State (CGST + SGST)') {
      const halfRate = round2(gstInfo.gstRate / 2);
      if (gstInfo.cgstAmount > 0) {
        lines.push({
          accountCode: '1200',
          debit: gstInfo.cgstAmount,
          credit: 0,
          narration: `Input CGST (${halfRate}%) on ${vendor.name} invoice ${invoiceNumber}`,
        });
      }
      if (gstInfo.sgstAmount > 0) {
        lines.push({
          accountCode: '1200',
          debit: gstInfo.sgstAmount,
          credit: 0,
          narration: `Input SGST (${halfRate}%) on ${vendor.name} invoice ${invoiceNumber}`,
        });
      }
    } else {
      lines.push({
        accountCode: '1200',
        debit: gstInfo.igstAmount,
        credit: 0,
        narration: `Input IGST (${gstInfo.gstRate}%) on ${vendor.name} invoice ${invoiceNumber}`,
      });
    }
  }
  lines.push({
    accountCode: '2001',
    debit: 0,
    credit: totalAmount,
    narration: `Accounts Payable recognized for ${vendor.name} (${invoiceNumber})`,
  });

  db.sequences.vendorInvoice += 1;
  const invoiceId = `VINV-${pad(db.sequences.vendorInvoice)}`;

  const journalEntry = createJournalEntry(db, {
    postingDate: input.invoiceDate,
    documentDate: input.invoiceDate,
    referenceNumber: invoiceNumber,
    description: `Vendor Invoice ${invoiceNumber} — ${vendor.name}: ${description}`,
    lines,
    createdBy: input.createdBy,
    status: 'Posted',
    module: 'AP',
    transactionType: 'Vendor Invoice',
    docPrefix: 'APV',
    linkedEntityId: invoiceId,
  });

  const invoice: VendorInvoice = {
    id: invoiceId,
    invoiceNumber,
    vendorId: vendor.id,
    vendorName: vendor.name,
    vendorGstin: vendor.gstin,
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate,
    expenseAccountCode: expenseAccount.code,
    expenseAccountName: expenseAccount.name,
    costCentreId,
    costCentreName,
    hsnSacCode: (input.hsnSacCode ?? '').trim() || '998314',
    gstRate: gstInfo.gstRate,
    supplyType: gstInfo.supplyType,
    cgstAmount: gstInfo.cgstAmount,
    sgstAmount: gstInfo.sgstAmount,
    igstAmount: gstInfo.igstAmount,
    invoiceAmount,
    taxAmount,
    totalAmount,
    paidAmount: 0,
    outstandingAmount: totalAmount,
    description,
    status: computeInvoiceStatus(totalAmount, 0, input.dueDate),
    documentNumber: journalEntry.documentNumber,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };

  db.vendorInvoices.unshift(invoice);
  return { invoice, journalEntry };
}

export function recordVendorPayment(
  db: AccountingDatabase,
  input: {
    invoiceId: string;
    paymentDate: string;
    amount: number;
    bankAccountCode: string;
    paymentReference?: string;
    paymentMode?: PaymentMode;
    notes?: string;
    createdBy: UserRole;
  }
): { payment: VendorPayment; invoice: VendorInvoice; journalEntry: JournalEntry } {
  const invoice = db.vendorInvoices.find((i) => i.id === input.invoiceId);
  if (!invoice) {
    throw new AccountingValidationError('Cannot record payment: Vendor invoice does not exist.', 404);
  }
  if (!isValidISODate(input.paymentDate)) {
    throw new AccountingValidationError('Valid Payment Date is mandatory.');
  }

  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AccountingValidationError('Payment amount must be greater than ₹0.00.');
  }
  if (invoice.outstandingAmount <= 0.005) {
    throw new AccountingValidationError(`Invoice ${invoice.invoiceNumber} is already fully paid.`);
  }
  if (amount > round2(invoice.outstandingAmount + 0.001)) {
    throw new AccountingValidationError(
      `Payment amount (${formatINR(amount)}) exceeds the outstanding invoice balance (${formatINR(invoice.outstandingAmount)}).`
    );
  }

  const bankAccount = db.accounts.find((a) => a.code === input.bankAccountCode);
  if (!bankAccount || bankAccount.status !== 'Active') {
    throw new AccountingValidationError('Selected Bank Account is invalid or Inactive.');
  }
  if (bankAccount.subType !== 'Bank' && bankAccount.subType !== 'Cash') {
    throw new AccountingValidationError('Vendor payment credit account must be a Bank or Cash account.');
  }

  db.sequences.vendorPayment += 1;
  const generatedRef = `PAY-REF-${pad(db.sequences.vendorPayment)}`;
  const paymentReference = (input.paymentReference ?? '').trim() || generatedRef;

  const duplicateRef = db.vendorPayments.find(
    (p) => p.paymentReference.toLowerCase() === paymentReference.toLowerCase()
  );
  if (duplicateRef) {
    db.sequences.vendorPayment -= 1;
    throw new AccountingValidationError(
      `Duplicate payment reference rejected: "${paymentReference}" was already used on ${duplicateRef.documentNumber}.`
    );
  }

  const paymentId = `VPAY-${pad(db.sequences.vendorPayment)}`;

  const journalEntry = createJournalEntry(db, {
    postingDate: input.paymentDate,
    documentDate: input.paymentDate,
    referenceNumber: paymentReference,
    description: `Vendor Payment to ${invoice.vendorName} against ${invoice.invoiceNumber}`,
    lines: [
      {
        accountCode: '2001',
        debit: amount,
        credit: 0,
        narration: `Settlement of ${invoice.vendorName} invoice ${invoice.invoiceNumber}`,
      },
      {
        accountCode: bankAccount.code,
        debit: 0,
        credit: amount,
        narration: `Paid via ${input.paymentMode ?? 'NEFT'} (${paymentReference}) from ${bankAccount.name}`,
      },
    ],
    createdBy: input.createdBy,
    status: 'Posted',
    module: 'AP',
    transactionType: 'Vendor Payment',
    docPrefix: 'PAY',
    linkedEntityId: paymentId,
  });

  invoice.paidAmount = round2(invoice.paidAmount + amount);
  invoice.outstandingAmount = round2(Math.max(0, invoice.totalAmount - invoice.paidAmount));
  invoice.status = computeInvoiceStatus(invoice.totalAmount, invoice.paidAmount, invoice.dueDate);

  const payment: VendorPayment = {
    id: paymentId,
    paymentReference,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    vendorId: invoice.vendorId,
    vendorName: invoice.vendorName,
    paymentDate: input.paymentDate,
    amount,
    bankAccountCode: bankAccount.code,
    bankAccountName: bankAccount.name,
    paymentMode: input.paymentMode ?? 'NEFT',
    notes: (input.notes ?? '').trim(),
    documentNumber: journalEntry.documentNumber,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };

  db.vendorPayments.unshift(payment);
  return { payment, invoice, journalEntry };
}

/**
 * ACCOUNTS RECEIVABLE — CUSTOMER MASTER, INVOICES, RECEIPTS
 */
export function createCustomer(
  db: AccountingDatabase,
  input: {
    name: string;
    contactNumber: string;
    email: string;
    address: string;
    gstin: string;
    openingBalance?: number;
    creditLimit: number;
  }
): Customer {
  const name = (input.name ?? '').trim();
  if (!name) throw new AccountingValidationError('Customer Name is mandatory.');
  const email = (input.email ?? '').trim();
  if (!email || !email.includes('@')) {
    throw new AccountingValidationError('Valid Customer Email is mandatory.');
  }
  const contactNumber = (input.contactNumber ?? '').trim();
  if (!contactNumber) {
    throw new AccountingValidationError('Customer Contact Number is mandatory.');
  }
  const openingBalance = round2(Number(input.openingBalance ?? 0));
  const creditLimit = round2(Number(input.creditLimit ?? 500000));
  if (!Number.isFinite(openingBalance) || openingBalance < 0) {
    throw new AccountingValidationError('Opening balance cannot be negative.');
  }
  if (!Number.isFinite(creditLimit) || creditLimit < 0) {
    throw new AccountingValidationError('Credit Limit cannot be negative.');
  }

  db.sequences.customer += 1;
  const customer: Customer = {
    id: `CUS-${pad(db.sequences.customer, 3)}`,
    name,
    contactNumber,
    email,
    address: (input.address ?? '').trim() || 'Mumbai, Maharashtra',
    gstin: (input.gstin ?? '').trim().toUpperCase() || '27AABCC0000B1Z2',
    openingBalance,
    creditLimit,
    status: 'Active',
    createdAt: new Date().toISOString(),
  };

  db.customers.unshift(customer);
  return customer;
}

export function updateCustomer(
  db: AccountingDatabase,
  customerId: string,
  updates: Partial<Omit<Customer, 'id' | 'createdAt'>>
): Customer {
  const customer = db.customers.find((c) => c.id === customerId);
  if (!customer) throw new AccountingValidationError('Customer not found.', 404);

  if (updates.name !== undefined) {
    const trimmed = updates.name.trim();
    if (!trimmed) throw new AccountingValidationError('Customer Name cannot be empty.');
    customer.name = trimmed;
  }
  if (updates.contactNumber !== undefined) customer.contactNumber = updates.contactNumber.trim();
  if (updates.email !== undefined) customer.email = updates.email.trim();
  if (updates.address !== undefined) customer.address = updates.address.trim();
  if (updates.gstin !== undefined) customer.gstin = updates.gstin.trim().toUpperCase();
  if (updates.status !== undefined) customer.status = updates.status;
  if (updates.creditLimit !== undefined) {
    const val = round2(Number(updates.creditLimit));
    if (!Number.isFinite(val) || val < 0) {
      throw new AccountingValidationError('Credit Limit cannot be negative.');
    }
    customer.creditLimit = val;
  }
  if (updates.openingBalance !== undefined) {
    const val = round2(Number(updates.openingBalance));
    if (!Number.isFinite(val) || val < 0) {
      throw new AccountingValidationError('Opening Balance cannot be negative.');
    }
    customer.openingBalance = val;
  }

  return customer;
}

export function createCustomerInvoice(
  db: AccountingDatabase,
  input: {
    invoiceNumber: string;
    customerId: string;
    invoiceDate: string;
    dueDate: string;
    description: string;
    revenueAccountCode: string;
    hsnSacCode?: string;
    invoiceAmount: number;
    taxAmount?: number;
    createdBy: UserRole;
  }
): { invoice: CustomerInvoice; journalEntry: JournalEntry } {
  const invoiceNumber = (input.invoiceNumber ?? '').trim();
  if (!invoiceNumber) {
    throw new AccountingValidationError('Customer Invoice Number is mandatory.');
  }

  const customer = db.customers.find((c) => c.id === input.customerId);
  if (!customer) {
    throw new AccountingValidationError('Selected Customer does not exist.');
  }
  if (customer.status !== 'Active') {
    throw new AccountingValidationError(
      `Customer "${customer.name}" is Inactive and cannot be billed.`
    );
  }

  const duplicate = db.customerInvoices.find(
    (inv) =>
      inv.customerId === customer.id &&
      inv.invoiceNumber.toLowerCase() === invoiceNumber.toLowerCase()
  );
  if (duplicate) {
    throw new AccountingValidationError(
      `Duplicate customer invoice rejected: Invoice "${invoiceNumber}" already exists for "${customer.name}".`
    );
  }

  if (!isValidISODate(input.invoiceDate) || !isValidISODate(input.dueDate)) {
    throw new AccountingValidationError('Valid Invoice Date and Due Date are mandatory.');
  }
  if (input.dueDate < input.invoiceDate) {
    throw new AccountingValidationError('Due Date cannot be earlier than Invoice Date.');
  }

  const invoiceAmount = round2(Number(input.invoiceAmount));
  const taxAmount = round2(Number(input.taxAmount ?? 0));
  if (!Number.isFinite(invoiceAmount) || invoiceAmount <= 0) {
    throw new AccountingValidationError('Invoice Amount must be greater than ₹0.00.');
  }
  if (!Number.isFinite(taxAmount) || taxAmount < 0) {
    throw new AccountingValidationError('Tax Amount cannot be negative.');
  }
  const totalAmount = round2(invoiceAmount + taxAmount);

  const revenueAccount = db.accounts.find((a) => a.code === input.revenueAccountCode);
  if (!revenueAccount || revenueAccount.status !== 'Active') {
    throw new AccountingValidationError('Selected Revenue GL Account is invalid or Inactive.');
  }
  if (revenueAccount.type !== 'Revenue') {
    throw new AccountingValidationError('Customer invoice credit account must be a Revenue GL account.');
  }

  const description = (input.description ?? '').trim();
  if (!description) {
    throw new AccountingValidationError('Invoice description is mandatory.');
  }

  const gstInfo = computeGstBreakdown(
    invoiceAmount,
    taxAmount,
    customer.gstin,
    (db.settings.gstin || '29').slice(0, 2)
  );

  const lines: JournalLineInput[] = [
    {
      accountCode: '1100',
      debit: totalAmount,
      credit: 0,
      narration: `Accounts Receivable billed to ${customer.name} (${invoiceNumber})`,
    },
    {
      accountCode: revenueAccount.code,
      debit: 0,
      credit: invoiceAmount,
      narration: `${customer.name} — ${invoiceNumber}: ${description}`,
    },
  ];
  if (taxAmount > 0) {
    if (gstInfo.supplyType === 'Intra-State (CGST + SGST)') {
      const halfRate = round2(gstInfo.gstRate / 2);
      if (gstInfo.cgstAmount > 0) {
        lines.push({
          accountCode: '2100',
          debit: 0,
          credit: gstInfo.cgstAmount,
          narration: `Output CGST (${halfRate}%) on customer invoice ${invoiceNumber}`,
        });
      }
      if (gstInfo.sgstAmount > 0) {
        lines.push({
          accountCode: '2100',
          debit: 0,
          credit: gstInfo.sgstAmount,
          narration: `Output SGST (${halfRate}%) on customer invoice ${invoiceNumber}`,
        });
      }
    } else {
      lines.push({
        accountCode: '2100',
        debit: 0,
        credit: gstInfo.igstAmount,
        narration: `Output IGST (${gstInfo.gstRate}%) on customer invoice ${invoiceNumber}`,
      });
    }
  }

  db.sequences.customerInvoice += 1;
  const invoiceId = `CINV-${pad(db.sequences.customerInvoice)}`;

  const journalEntry = createJournalEntry(db, {
    postingDate: input.invoiceDate,
    documentDate: input.invoiceDate,
    referenceNumber: invoiceNumber,
    description: `Customer Invoice ${invoiceNumber} — ${customer.name}: ${description}`,
    lines,
    createdBy: input.createdBy,
    status: 'Posted',
    module: 'AR',
    transactionType: 'Customer Invoice',
    docPrefix: 'ARI',
    linkedEntityId: invoiceId,
  });

  const invoice: CustomerInvoice = {
    id: invoiceId,
    invoiceNumber,
    customerId: customer.id,
    customerName: customer.name,
    customerGstin: customer.gstin,
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate,
    description,
    revenueAccountCode: revenueAccount.code,
    revenueAccountName: revenueAccount.name,
    hsnSacCode: (input.hsnSacCode ?? '').trim() || '998313',
    gstRate: gstInfo.gstRate,
    supplyType: gstInfo.supplyType,
    cgstAmount: gstInfo.cgstAmount,
    sgstAmount: gstInfo.sgstAmount,
    igstAmount: gstInfo.igstAmount,
    invoiceAmount,
    taxAmount,
    totalAmount,
    receivedAmount: 0,
    outstandingAmount: totalAmount,
    status: computeInvoiceStatus(totalAmount, 0, input.dueDate),
    documentNumber: journalEntry.documentNumber,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };

  db.customerInvoices.unshift(invoice);
  return { invoice, journalEntry };
}

export function recordCustomerReceipt(
  db: AccountingDatabase,
  input: {
    invoiceId: string;
    receiptDate: string;
    amount: number;
    bankAccountCode: string;
    receiptReference?: string;
    paymentMode?: PaymentMode;
    notes?: string;
    createdBy: UserRole;
  }
): { receipt: CustomerReceipt; invoice: CustomerInvoice; journalEntry: JournalEntry } {
  const invoice = db.customerInvoices.find((i) => i.id === input.invoiceId);
  if (!invoice) {
    throw new AccountingValidationError('Cannot record receipt: Customer invoice does not exist.', 404);
  }
  if (!isValidISODate(input.receiptDate)) {
    throw new AccountingValidationError('Valid Receipt Date is mandatory.');
  }

  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AccountingValidationError('Receipt amount must be greater than ₹0.00.');
  }
  if (invoice.outstandingAmount <= 0.005) {
    throw new AccountingValidationError(`Invoice ${invoice.invoiceNumber} is already fully collected.`);
  }
  if (amount > round2(invoice.outstandingAmount + 0.001)) {
    throw new AccountingValidationError(
      `Receipt amount (${formatINR(amount)}) exceeds the outstanding invoice balance (${formatINR(invoice.outstandingAmount)}).`
    );
  }

  const bankAccount = db.accounts.find((a) => a.code === input.bankAccountCode);
  if (!bankAccount || bankAccount.status !== 'Active') {
    throw new AccountingValidationError('Selected Bank Account is invalid or Inactive.');
  }
  if (bankAccount.subType !== 'Bank' && bankAccount.subType !== 'Cash') {
    throw new AccountingValidationError('Customer receipt debit account must be a Bank or Cash account.');
  }

  db.sequences.customerReceipt += 1;
  const generatedRef = `RCT-REF-${pad(db.sequences.customerReceipt)}`;
  const receiptReference = (input.receiptReference ?? '').trim() || generatedRef;

  const duplicateRef = db.customerReceipts.find(
    (r) => r.receiptReference.toLowerCase() === receiptReference.toLowerCase()
  );
  if (duplicateRef) {
    db.sequences.customerReceipt -= 1;
    throw new AccountingValidationError(
      `Duplicate receipt reference rejected: "${receiptReference}" was already used on ${duplicateRef.documentNumber}.`
    );
  }

  const receiptId = `CRCT-${pad(db.sequences.customerReceipt)}`;

  const journalEntry = createJournalEntry(db, {
    postingDate: input.receiptDate,
    documentDate: input.receiptDate,
    referenceNumber: receiptReference,
    description: `Customer Receipt from ${invoice.customerName} against ${invoice.invoiceNumber}`,
    lines: [
      {
        accountCode: bankAccount.code,
        debit: amount,
        credit: 0,
        narration: `Received via ${input.paymentMode ?? 'NEFT'} (${receiptReference}) into ${bankAccount.name}`,
      },
      {
        accountCode: '1100',
        debit: 0,
        credit: amount,
        narration: `Receipt applied to ${invoice.customerName} invoice ${invoice.invoiceNumber}`,
      },
    ],
    createdBy: input.createdBy,
    status: 'Posted',
    module: 'AR',
    transactionType: 'Customer Receipt',
    docPrefix: 'RCT',
    linkedEntityId: receiptId,
  });

  invoice.receivedAmount = round2(invoice.receivedAmount + amount);
  invoice.outstandingAmount = round2(Math.max(0, invoice.totalAmount - invoice.receivedAmount));
  invoice.status = computeInvoiceStatus(invoice.totalAmount, invoice.receivedAmount, invoice.dueDate);

  const receipt: CustomerReceipt = {
    id: receiptId,
    receiptReference,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    customerId: invoice.customerId,
    customerName: invoice.customerName,
    receiptDate: input.receiptDate,
    amount,
    bankAccountCode: bankAccount.code,
    bankAccountName: bankAccount.name,
    paymentMode: input.paymentMode ?? 'NEFT',
    notes: (input.notes ?? '').trim(),
    documentNumber: journalEntry.documentNumber,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };

  db.customerReceipts.unshift(receipt);
  return { receipt, invoice, journalEntry };
}

/**
 * COST CENTRE ACCOUNTING — COST CENTRES, BUDGETS, EXPENSES
 */
export function createCostCentre(
  db: AccountingDatabase,
  input: {
    code: string;
    name: string;
    department: string;
    manager: string;
    annualBudget: number;
    description?: string;
  }
): CostCentre {
  const code = (input.code ?? '').trim().toUpperCase();
  const name = (input.name ?? '').trim();
  const department = (input.department ?? '').trim();
  if (!code || !name || !department) {
    throw new AccountingValidationError('Cost Centre Code, Name, and Department are mandatory.');
  }
  if (db.costCentres.some((c) => c.code.toLowerCase() === code.toLowerCase())) {
    throw new AccountingValidationError(`Cost Centre code "${code}" already exists.`);
  }
  const annualBudget = round2(Number(input.annualBudget));
  if (!Number.isFinite(annualBudget) || annualBudget < 0) {
    throw new AccountingValidationError('Annual Budget cannot be negative.');
  }

  db.sequences.costCentre += 1;
  const cc: CostCentre = {
    id: `CC-${pad(db.sequences.costCentre, 3)}`,
    code,
    name,
    department,
    manager: (input.manager ?? '').trim() || 'Department Head',
    annualBudget,
    status: 'Active',
    description: (input.description ?? '').trim(),
  };

  db.costCentres.push(cc);
  return cc;
}

export function updateCostCentreBudget(
  db: AccountingDatabase,
  costCentreId: string,
  updates: { annualBudget?: number; manager?: string; status?: ActiveStatus; name?: string }
): CostCentre {
  const cc = db.costCentres.find((c) => c.id === costCentreId);
  if (!cc) throw new AccountingValidationError('Cost Centre not found.', 404);

  if (updates.annualBudget !== undefined) {
    const val = round2(Number(updates.annualBudget));
    if (!Number.isFinite(val) || val < 0) {
      throw new AccountingValidationError('Budget cannot be negative.');
    }
    cc.annualBudget = val;
  }
  if (updates.manager !== undefined) cc.manager = updates.manager.trim();
  if (updates.name !== undefined && updates.name.trim()) cc.name = updates.name.trim();
  if (updates.status !== undefined) cc.status = updates.status;

  return cc;
}

export function recordCostCentreExpense(
  db: AccountingDatabase,
  input: {
    date: string;
    costCentreId: string;
    expenseCategory: string;
    expenseAccountCode: string;
    creditAccountCode: string;
    description: string;
    amount: number;
    referenceNumber?: string;
    createdBy: UserRole;
  }
): { expense: CostCentreExpense; journalEntry: JournalEntry } {
  if (!isValidISODate(input.date)) {
    throw new AccountingValidationError('Valid Expense Date is mandatory.');
  }
  const cc = db.costCentres.find((c) => c.id === input.costCentreId);
  if (!cc) throw new AccountingValidationError('Selected Cost Centre does not exist.');
  if (cc.status !== 'Active') {
    throw new AccountingValidationError(`Cost Centre "${cc.code} – ${cc.name}" is Inactive.`);
  }

  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AccountingValidationError('Expense amount must be greater than ₹0.00.');
  }

  const expenseAccount = db.accounts.find((a) => a.code === input.expenseAccountCode);
  if (!expenseAccount || expenseAccount.status !== 'Active' || expenseAccount.type !== 'Expense') {
    throw new AccountingValidationError('Selected Expense GL Account must be an Active Expense account.');
  }

  const creditAccount = db.accounts.find((a) => a.code === input.creditAccountCode);
  if (!creditAccount || creditAccount.status !== 'Active') {
    throw new AccountingValidationError('Selected Funding / Credit GL Account is invalid or Inactive.');
  }

  const description = (input.description ?? '').trim();
  if (!description) {
    throw new AccountingValidationError('Expense description is mandatory.');
  }

  db.sequences.costCentreExpense += 1;
  const expenseId = `EXP-2026-${pad(db.sequences.costCentreExpense)}`;
  const referenceNumber = (input.referenceNumber ?? '').trim() || expenseId;

  const duplicate = db.costCentreExpenses.find(
    (e) => e.referenceNumber.toLowerCase() === referenceNumber.toLowerCase()
  );
  if (duplicate) {
    db.sequences.costCentreExpense -= 1;
    throw new AccountingValidationError(
      `Duplicate expense reference "${referenceNumber}" already exists on ${duplicate.id}.`
    );
  }

  const journalEntry = createJournalEntry(db, {
    postingDate: input.date,
    documentDate: input.date,
    referenceNumber,
    description: `Cost Centre Expense (${cc.department} / ${cc.code}): ${description}`,
    lines: [
      {
        accountCode: expenseAccount.code,
        debit: amount,
        credit: 0,
        costCentreId: cc.id,
        narration: `${cc.department} — ${input.expenseCategory || expenseAccount.name}: ${description}`,
      },
      {
        accountCode: creditAccount.code,
        debit: 0,
        credit: amount,
        narration: `Settlement/accrual for ${cc.code} expense (${referenceNumber})`,
      },
    ],
    createdBy: input.createdBy,
    status: 'Posted',
    module: 'CO',
    transactionType: 'Cost Centre Expense',
    docPrefix: 'CCE',
    linkedEntityId: expenseId,
  });

  const expense: CostCentreExpense = {
    id: expenseId,
    date: input.date,
    department: cc.department,
    costCentreId: cc.id,
    costCentreCode: cc.code,
    costCentreName: cc.name,
    expenseCategory: (input.expenseCategory ?? '').trim() || expenseAccount.name,
    expenseAccountCode: expenseAccount.code,
    expenseAccountName: expenseAccount.name,
    creditAccountCode: creditAccount.code,
    creditAccountName: creditAccount.name,
    description,
    amount,
    referenceNumber,
    documentNumber: journalEntry.documentNumber,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };

  db.costCentreExpenses.unshift(expense);
  return { expense, journalEntry };
}

/**
 * INDIAN GST COMPLIANCE — GSTR-3B RETURN OFFSET & PMT-06 CHALLAN SETTLEMENT
 * Debits 2100 Output GST Payable, credits 1200 Input GST Receivable (ITC set-off),
 * and credits Bank Account for net cash GST remitted to the Government Treasury.
 */
export function recordGstSettlement(
  db: AccountingDatabase,
  input: {
    returnPeriod: string;
    settlementDate: string;
    outputGstSettled: number;
    itcUtilized: number;
    bankAccountCode: string;
    challanNumber?: string;
    notes?: string;
    createdBy: UserRole;
  }
): { settlement: GstSettlement; journalEntry: JournalEntry } {
  const returnPeriod = (input.returnPeriod ?? '').trim();
  if (!returnPeriod) {
    throw new AccountingValidationError('GST Return Period is mandatory (e.g., Q2 FY 2026-27).');
  }
  if (!isValidISODate(input.settlementDate)) {
    throw new AccountingValidationError('Valid Settlement / Filing Date is mandatory.');
  }

  const outputGstSettled = round2(Number(input.outputGstSettled));
  const itcUtilized = round2(Number(input.itcUtilized ?? 0));

  if (!Number.isFinite(outputGstSettled) || outputGstSettled <= 0) {
    throw new AccountingValidationError('Output GST Liability to settle must be greater than ₹0.00.');
  }
  if (!Number.isFinite(itcUtilized) || itcUtilized < 0) {
    throw new AccountingValidationError('ITC Utilized amount cannot be negative.');
  }
  if (itcUtilized > round2(outputGstSettled + 0.001)) {
    throw new AccountingValidationError(
      `ITC Utilized (${formatINR(itcUtilized)}) cannot exceed Output GST Liability being settled (${formatINR(outputGstSettled)}).`
    );
  }

  const balances = computeAccountBalances(db);
  const availOutputGst = round2(Math.max(0, balances['2100']?.balance ?? 0));
  const availInputItc = round2(Math.max(0, balances['1200']?.balance ?? 0));

  if (outputGstSettled > round2(availOutputGst + 0.01)) {
    throw new AccountingValidationError(
      `Output GST settlement (${formatINR(outputGstSettled)}) exceeds current GL 2100 Output GST Payable balance (${formatINR(availOutputGst)}).`
    );
  }
  if (itcUtilized > round2(availInputItc + 0.01)) {
    throw new AccountingValidationError(
      `ITC offset (${formatINR(itcUtilized)}) exceeds current GL 1200 Input GST Receivable balance (${formatINR(availInputItc)}).`
    );
  }

  const cashPaid = round2(Math.max(0, outputGstSettled - itcUtilized));
  const bankAccount = db.accounts.find((a) => a.code === input.bankAccountCode);
  if (cashPaid > 0) {
    if (!bankAccount || bankAccount.status !== 'Active') {
      throw new AccountingValidationError('Selected Bank Account for GST Challan payment is invalid or Inactive.');
    }
    if (bankAccount.subType !== 'Bank' && bankAccount.subType !== 'Cash') {
      throw new AccountingValidationError('GST Challan payment must be made from a Bank or Cash account.');
    }
  }

  if (!Array.isArray(db.gstSettlements)) db.gstSettlements = [];
  if (typeof db.sequences.gstSettlement !== 'number') db.sequences.gstSettlement = 0;

  db.sequences.gstSettlement += 1;
  const settlementId = `GST-SET-${pad(db.sequences.gstSettlement)}`;
  const challanNumber =
    (input.challanNumber ?? '').trim() || `PMT06-29-${pad(db.sequences.gstSettlement, 5)}`;

  const duplicate = db.gstSettlements.find(
    (s) => s.challanNumber.toLowerCase() === challanNumber.toLowerCase()
  );
  if (duplicate) {
    db.sequences.gstSettlement -= 1;
    throw new AccountingValidationError(
      `Duplicate GST Challan / Reference "${challanNumber}" already recorded on ${duplicate.documentNumber}.`
    );
  }

  const lines: JournalLineInput[] = [
    {
      accountCode: '2100',
      debit: outputGstSettled,
      credit: 0,
      narration: `GSTR-3B Output GST Liability discharged for ${returnPeriod} (${challanNumber})`,
    },
  ];
  if (itcUtilized > 0) {
    lines.push({
      accountCode: '1200',
      debit: 0,
      credit: itcUtilized,
      narration: `Input Tax Credit (ITC) offset utilized in GSTR-3B (${returnPeriod})`,
    });
  }
  if (cashPaid > 0 && bankAccount) {
    lines.push({
      accountCode: bankAccount.code,
      debit: 0,
      credit: cashPaid,
      narration: `Net GST Cash Challan (${challanNumber}) remitted from ${bankAccount.name}`,
    });
  }

  const journalEntry = createJournalEntry(db, {
    postingDate: input.settlementDate,
    documentDate: input.settlementDate,
    referenceNumber: challanNumber,
    description: `GSTR-3B Tax Settlement (${returnPeriod}) — ITC ${formatINR(itcUtilized)} + Cash ${formatINR(cashPaid)}`,
    lines,
    createdBy: input.createdBy,
    status: 'Posted',
    module: 'TAX',
    transactionType: 'GSTR-3B Settlement',
    docPrefix: 'GST',
    linkedEntityId: settlementId,
  });

  const settlement: GstSettlement = {
    id: settlementId,
    challanNumber,
    returnPeriod,
    settlementDate: input.settlementDate,
    outputGstSettled,
    itcUtilized,
    cashPaid,
    bankAccountCode: bankAccount?.code ?? '1001',
    bankAccountName: bankAccount?.name ?? 'ITC Offset Only',
    documentNumber: journalEntry.documentNumber,
    notes: (input.notes ?? '').trim(),
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };

  db.gstSettlements.unshift(settlement);
  return { settlement, journalEntry };
}

