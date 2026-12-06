import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AccountingValidationError,
  addGLAccount,
  createCostCentre,
  createCustomer,
  createCustomerInvoice,
  createJournalEntry,
  createVendor,
  createVendorInvoice,
  recordCostCentreExpense,
  recordCustomerReceipt,
  recordGstSettlement,
  recordVendorPayment,
  refreshAllInvoiceStatuses,
  reverseJournalEntry,
  updateCostCentreBudget,
  updateCustomer,
  updateDraftJournalEntry,
  updateGLAccountStatus,
  updateVendor,
} from './accountingEngine.js';
import {
  analyzeModuleDeepDive,
  draftCollectionReminder,
  explainAccountingDocument,
  generateAiJournalDraft,
  generateExecutiveBrief,
  runEnterpriseHealthScan,
  runFinancialCopilot,
  suggestAiFormFill,
} from './geminiService.js';
import type { SmartFillFormType } from './geminiService.js';
import { buildRealCompanyDatabase } from './realCompanyLedger.js';
import { fetchLiveCompanyFinancials } from './realMarketDataService.js';
import { buildSeedDatabase } from './seedData.js';
import type { AccountingDatabase, RealCompanyFinancials, UserRole } from '../types/fico.js';
import { USER_ROLES } from '../types/fico.js';
import { computeAccountBalances } from '../utils/reportsEngine.js';

function resolveWritableDataDir(): string {
  const configuredDir = process.env.FICO_DATA_DIR?.trim();
  const candidates = [
    ...(configuredDir ? [path.resolve(configuredDir)] : []),
    ...(process.env.VERCEL === '1'
      ? [path.resolve(os.tmpdir(), 'orane-fico-data')]
      : [path.resolve(process.cwd(), 'data'), path.resolve(os.tmpdir(), 'orane-fico-data')]),
  ];

  for (const dir of candidates) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // Try next candidate directory (e.g., read-only serverless bundle dir -> os.tmpdir())
    }
  }

  return path.resolve(os.tmpdir(), 'orane-fico-data');
}

const DATA_DIR = resolveWritableDataDir();
const DB_FILE = path.resolve(DATA_DIR, 'orane_fico_db.json');

if (!DB_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Resolved database file path escaped designated data directory.');
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function saveDatabase(db: AccountingDatabase): void {
  try {
    ensureDataDir();
    const tmpFile = path.resolve(DATA_DIR, 'orane_fico_db.json.tmp');
    if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
      return;
    }
    fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch (err) {
    console.warn('Warning: Unable to persist database snapshot to disk; continuing in memory:', err);
  }
}

function loadDatabase(): AccountingDatabase {
  try {
    ensureDataDir();
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as AccountingDatabase;
      if (parsed && Array.isArray(parsed.accounts) && Array.isArray(parsed.journalEntries)) {
        if (!Array.isArray(parsed.gstSettlements)) {
          parsed.gstSettlements = [];
          parsed.sequences.gstSettlement = 0;
        }
        refreshAllInvoiceStatuses(parsed);
        return parsed;
      }
    }
  } catch {
    // Fall through to clean seed if file was missing or corrupted
  }
  const seeded = buildSeedDatabase();
  saveDatabase(seeded);
  return seeded;
}

let db: AccountingDatabase = loadDatabase();

function normalizeRole(role: unknown): UserRole {
  if (typeof role === 'string' && (USER_ROLES as string[]).includes(role)) {
    return role as UserRole;
  }
  return 'Finance Manager';
}

/**
 * Runs an accounting mutation atomically: operates on a deep clone so that
 * any validation error leaves the live database and disk state completely untouched.
 */
function runAtomicMutation<T>(fn: (draftDb: AccountingDatabase) => T): T {
  const snapshot: AccountingDatabase = JSON.parse(JSON.stringify(db));
  const result = fn(snapshot);
  refreshAllInvoiceStatuses(snapshot);
  saveDatabase(snapshot);
  db = snapshot;
  return result;
}

function handleRouteError(res: express.Response, err: unknown): void {
  if (err instanceof AccountingValidationError) {
    res.status(err.statusCode).json({ ok: false, error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error occurred.';
  res.status(500).json({ ok: false, error: message });
}

function isOriginAllowed(origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const configuredRaw = process.env.CORS_ALLOWED_ORIGINS?.trim();
  const explicitOrigins = new Set<string>();

  if (configuredRaw) {
    for (const item of configuredRaw.split(',')) {
      const cleaned = item.trim().replace(/\/+$/, '');
      if (cleaned) explicitOrigins.add(cleaned);
    }
  }

  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (appUrl && appUrl !== 'MY_APP_URL') {
    explicitOrigins.add(appUrl);
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    explicitOrigins.add(`https://${vercelUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`);
  }

  const normalizedOrigin = parsed.origin;
  if (explicitOrigins.has(normalizedOrigin)) {
    return true;
  }

  // If explicit CORS_ALLOWED_ORIGINS is configured, enforce that allowlist strictly
  if (configuredRaw) {
    return false;
  }

  // Default trusted deployment & local development hosts (Vercel, Cloud Run, localhost)
  const hostname = parsed.hostname.toLowerCase();
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname.endsWith('.vercel.app') ||
    hostname.endsWith('.run.app')
  );
}

export function createFicoApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // CORS handling for cross-origin Vercel frontend -> separately hosted Express backend deployments
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ ok: false, error: 'Malformed JSON request payload.' });
        return;
      }
      next(err);
    }
  );

  // Health check endpoint for Vercel / Cloud Run / Render / Railway verification
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'SAP FICO Accounting Engine',
      companyCode: db.settings.companyCode,
      companyName: db.settings.companyName,
      runtime: process.env.VERCEL === '1' ? 'vercel-serverless' : 'node-express',
      storageMode: DATA_DIR.startsWith(os.tmpdir()) ? 'ephemeral-tmp' : 'persistent-disk',
      timestamp: new Date().toISOString(),
    });
  });

  // Full database state endpoint
  app.get('/api/state', (_req, res) => {
    refreshAllInvoiceStatuses(db);
    res.json({ ok: true, data: db });
  });

  // Reset to initial synthetic demonstration dataset
  app.post('/api/reset', (_req, res) => {
    try {
      const seeded = buildSeedDatabase();
      saveDatabase(seeded);
      db = seeded;
      res.json({ ok: true, data: db, message: 'Demonstration dataset restored successfully.' });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Chart of Accounts
  app.post('/api/accounts', (req, res) => {
    try {
      const account = runAtomicMutation((draft) => addGLAccount(draft, req.body));
      res.status(201).json({ ok: true, account, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/accounts/:code/status', (req, res) => {
    try {
      const status = req.body?.status === 'Inactive' ? 'Inactive' : 'Active';
      const account = runAtomicMutation((draft) =>
        updateGLAccountStatus(draft, req.params.code, status)
      );
      res.json({ ok: true, account, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // General Ledger Journal Entries
  app.post('/api/journal-entries', (req, res) => {
    try {
      const entry = runAtomicMutation((draft) =>
        createJournalEntry(draft, {
          postingDate: req.body?.postingDate,
          documentDate: req.body?.documentDate,
          referenceNumber: req.body?.referenceNumber,
          description: req.body?.description,
          lines: req.body?.lines,
          status: req.body?.status === 'Draft' ? 'Draft' : 'Posted',
          createdBy: normalizeRole(req.body?.createdBy),
          module: 'GL',
          transactionType: 'Journal Entry',
        })
      );
      res.status(201).json({ ok: true, entry, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.put('/api/journal-entries/:id', (req, res) => {
    try {
      const entry = runAtomicMutation((draft) =>
        updateDraftJournalEntry(draft, req.params.id, {
          postingDate: req.body?.postingDate,
          documentDate: req.body?.documentDate,
          referenceNumber: req.body?.referenceNumber,
          description: req.body?.description,
          lines: req.body?.lines,
          status: req.body?.status === 'Posted' ? 'Posted' : 'Draft',
          createdBy: normalizeRole(req.body?.createdBy),
        })
      );
      res.json({ ok: true, entry, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/journal-entries/:id/reverse', (req, res) => {
    try {
      const result = runAtomicMutation((draft) =>
        reverseJournalEntry(
          draft,
          req.params.id,
          req.body?.reversalDate,
          typeof req.body?.reason === 'string' ? req.body.reason : 'Correction reversal entry',
          normalizeRole(req.body?.createdBy)
        )
      );
      res.status(201).json({ ok: true, ...result, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Accounts Payable: Vendors, Invoices, Payments
  app.post('/api/vendors', (req, res) => {
    try {
      const vendor = runAtomicMutation((draft) => createVendor(draft, req.body));
      res.status(201).json({ ok: true, vendor, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/vendors/:id', (req, res) => {
    try {
      const vendor = runAtomicMutation((draft) => updateVendor(draft, req.params.id, req.body));
      res.json({ ok: true, vendor, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/vendor-invoices', (req, res) => {
    try {
      const result = runAtomicMutation((draft) =>
        createVendorInvoice(draft, {
          ...req.body,
          createdBy: normalizeRole(req.body?.createdBy),
        })
      );
      res.status(201).json({ ok: true, ...result, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/vendor-payments', (req, res) => {
    try {
      const result = runAtomicMutation((draft) =>
        recordVendorPayment(draft, {
          ...req.body,
          createdBy: normalizeRole(req.body?.createdBy),
        })
      );
      res.status(201).json({ ok: true, ...result, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Accounts Receivable: Customers, Invoices, Receipts
  app.post('/api/customers', (req, res) => {
    try {
      const customer = runAtomicMutation((draft) => createCustomer(draft, req.body));
      res.status(201).json({ ok: true, customer, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/customers/:id', (req, res) => {
    try {
      const customer = runAtomicMutation((draft) => updateCustomer(draft, req.params.id, req.body));
      res.json({ ok: true, customer, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/customer-invoices', (req, res) => {
    try {
      const result = runAtomicMutation((draft) =>
        createCustomerInvoice(draft, {
          ...req.body,
          createdBy: normalizeRole(req.body?.createdBy),
        })
      );
      res.status(201).json({ ok: true, ...result, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/customer-receipts', (req, res) => {
    try {
      const result = runAtomicMutation((draft) =>
        recordCustomerReceipt(draft, {
          ...req.body,
          createdBy: normalizeRole(req.body?.createdBy),
        })
      );
      res.status(201).json({ ok: true, ...result, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Cost Centre Accounting
  app.post('/api/cost-centres', (req, res) => {
    try {
      const costCentre = runAtomicMutation((draft) => createCostCentre(draft, req.body));
      res.status(201).json({ ok: true, costCentre, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/cost-centres/:id', (req, res) => {
    try {
      const costCentre = runAtomicMutation((draft) =>
        updateCostCentreBudget(draft, req.params.id, req.body)
      );
      res.json({ ok: true, costCentre, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/cost-centre-expenses', (req, res) => {
    try {
      const result = runAtomicMutation((draft) =>
        recordCostCentreExpense(draft, {
          ...req.body,
          createdBy: normalizeRole(req.body?.createdBy),
        })
      );
      res.status(201).json({ ok: true, ...result, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // GST Compliance & GSTR-3B Settlement
  app.post('/api/gst-settlements', (req, res) => {
    try {
      const result = runAtomicMutation((draft) =>
        recordGstSettlement(draft, {
          ...req.body,
          createdBy: normalizeRole(req.body?.createdBy),
        })
      );
      res.status(201).json({ ok: true, ...result, data: db });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Sandboxed live validation test runner (executes real accounting engine against an isolated clone of current DB)
  app.post('/api/run-validation-tests', (_req, res) => {
    const executedAt = new Date().toISOString();
    const results: {
      id: string;
      name: string;
      description: string;
      input: string;
      expected: string;
      actual: string;
      passed: boolean;
      testedAt: string;
    }[] = [];

    // Test Case 1: Valid Balanced Journal Entry (Debit ₹50,000 Office Admin/Supplies, Credit ₹50,000 HDFC Bank)
    try {
      const clone1: AccountingDatabase = JSON.parse(JSON.stringify(db));
      const initAudit1 = clone1.auditTrail.length;
      const je = createJournalEntry(clone1, {
        postingDate: '2026-12-05',
        documentDate: '2026-12-05',
        referenceNumber: 'TEST-TC1-BALANCED',
        description: 'Test Case 1: Balanced Journal Entry Validation (Office Supplies)',
        createdBy: 'Accountant',
        status: 'Posted',
        lines: [
          {
            accountCode: '6007',
            debit: 50000,
            credit: 0,
            narration: 'Office supplies & administration test debit',
          },
          {
            accountCode: '1001',
            debit: 0,
            credit: 50000,
            narration: 'HDFC Bank test credit',
          },
        ],
      });
      const auditRecorded = clone1.auditTrail.length === initAudit1 + 1;
      const passed =
        je.status === 'Posted' &&
        je.totalDebit === 50000 &&
        je.totalCredit === 50000 &&
        Boolean(je.documentNumber) &&
        auditRecorded;
      results.push({
        id: 'TC-01',
        name: 'Valid Balanced Journal Entry',
        description: 'Post a balanced GL journal entry within open FY 2026-27 and verify ledger & audit logging',
        input: 'Debit ₹50,000.00 (6007 Office Admin & Supplies) / Credit ₹50,000.00 (1001 HDFC Bank)',
        expected: 'Accepted and posted with unique document number, balanced Dr/Cr totals, and 1 new audit trail record',
        actual: `Posted ${je.documentNumber} (Dr ₹50,000.00 = Cr ₹50,000.00); audit trail incremented (${initAudit1} → ${clone1.auditTrail.length})`,
        passed,
        testedAt: new Date().toISOString(),
      });
    } catch (e) {
      results.push({
        id: 'TC-01',
        name: 'Valid Balanced Journal Entry',
        description: 'Post a balanced GL journal entry within open FY 2026-27 and verify ledger & audit logging',
        input: 'Debit ₹50,000.00 (6007) / Credit ₹50,000.00 (1001)',
        expected: 'Accepted and posted with unique document number',
        actual: `Unexpected error: ${e instanceof Error ? e.message : String(e)}`,
        passed: false,
        testedAt: new Date().toISOString(),
      });
    }

    // Test Case 2: Invalid Unbalanced Journal Entry (Debit ₹50,000, Credit ₹40,000)
    {
      const clone2: AccountingDatabase = JSON.parse(JSON.stringify(db));
      const initialCount = clone2.journalEntries.length;
      const initialAuditCount = clone2.auditTrail.length;
      try {
        createJournalEntry(clone2, {
          postingDate: '2026-12-05',
          documentDate: '2026-12-05',
          referenceNumber: 'TEST-TC2-UNBALANCED',
          description: 'Test Case 2: Unbalanced Journal Entry Validation',
          createdBy: 'Accountant',
          status: 'Posted',
          lines: [
            { accountCode: '6007', debit: 50000, credit: 0, narration: 'Unbalanced debit' },
            { accountCode: '1001', debit: 0, credit: 40000, narration: 'Unbalanced credit' },
          ],
        });
        results.push({
          id: 'TC-02',
          name: 'Invalid Unbalanced Journal Entry',
          description: 'Reject an unbalanced GL journal entry with zero partial writes to ledger or audit log',
          input: 'Debit ₹50,000.00 (6007) / Credit ₹40,000.00 (1001) — ₹10,000.00 imbalance',
          expected: 'Rejected with AccountingValidationError; 0 journal entries and 0 audit rows added',
          actual: 'FAILED: Unbalanced entry was unexpectedly accepted',
          passed: false,
          testedAt: new Date().toISOString(),
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const noPartialWrites =
          clone2.journalEntries.length === initialCount &&
          clone2.auditTrail.length === initialAuditCount;
        results.push({
          id: 'TC-02',
          name: 'Invalid Unbalanced Journal Entry',
          description: 'Reject an unbalanced GL journal entry with zero partial writes to ledger or audit log',
          input: 'Debit ₹50,000.00 (6007) / Credit ₹40,000.00 (1001) — ₹10,000.00 imbalance',
          expected: 'Rejected with clear validation error; 0 partial ledger or audit records created',
          actual: `Rejected cleanly ("${msg}"); ledger count unchanged (${clone2.journalEntries.length}/${initialCount}), audit count unchanged (${clone2.auditTrail.length}/${initialAuditCount})`,
          passed: e instanceof AccountingValidationError && noPartialWrites,
          testedAt: new Date().toISOString(),
        });
      }
    }

    // Test Case 3: End-to-End Vendor Invoice ₹50,000 -> Partial Payment ₹20,000 -> Outstanding ₹30,000 & GL 2001 Reconciliation
    try {
      const clone3: AccountingDatabase = JSON.parse(JSON.stringify(db));
      const apBefore = computeAccountBalances(clone3)['2001']?.balance ?? 0;
      const v = createVendor(clone3, {
        name: 'Test Workflow Vendor Pvt. Ltd.',
        contactNumber: '+91 98450 11223',
        email: 'billing@testworkflowvendor.in',
        address: 'Bengaluru, Karnataka',
        gstin: '29AABCT1234F1Z5',
        paymentTerms: 'Net 30',
      });
      const { invoice, journalEntry: invJe } = createVendorInvoice(clone3, {
        invoiceNumber: 'TEST-WF-50K',
        vendorId: v.id,
        invoiceDate: '2026-12-01',
        dueDate: '2026-12-31',
        expenseAccountCode: '6007',
        invoiceAmount: 50000,
        taxAmount: 0,
        description: 'End-to-End Vendor Invoice-to-Payment Workflow Verification',
        createdBy: 'Accounts Payable Executive',
      });
      const { invoice: updatedInv, journalEntry: payJe } = recordVendorPayment(clone3, {
        invoiceId: invoice.id,
        paymentDate: '2026-12-05',
        amount: 20000,
        bankAccountCode: '1001',
        paymentReference: 'TEST-PAY-20K',
        paymentMode: 'NEFT',
        createdBy: 'Accounts Payable Executive',
      });
      const apAfter = computeAccountBalances(clone3)['2001']?.balance ?? 0;
      const apGlDelta = Math.round((apAfter - apBefore) * 100) / 100;
      const passed =
        invJe.totalDebit === 50000 &&
        payJe.totalDebit === 20000 &&
        updatedInv.outstandingAmount === 30000 &&
        updatedInv.status === 'Partially Paid' &&
        Math.abs(apGlDelta - 30000) < 0.01;
      results.push({
        id: 'TC-03',
        name: 'Partial Vendor Payment & AP→GL Reconciliation',
        description: 'Post ₹50,000 vendor invoice, settle ₹20,000 partial payment, and reconcile subledger to GL 2001',
        input: 'Vendor Invoice ₹50,000.00 (0% GST) → Partial NEFT Payment ₹20,000.00 via 1001 HDFC Bank',
        expected: 'Outstanding ₹30,000.00, Status = Partially Paid, and GL 2001 AP Control net increase = ₹30,000.00',
        actual: `Invoice ${invJe.documentNumber} (₹50,000) & Payment ${payJe.documentNumber} (₹20,000) → Outstanding ₹${updatedInv.outstandingAmount.toLocaleString('en-IN')}, Status: ${updatedInv.status}, GL 2001 Δ = +₹${apGlDelta.toLocaleString('en-IN')}`,
        passed,
        testedAt: new Date().toISOString(),
      });
    } catch (e) {
      results.push({
        id: 'TC-03',
        name: 'Partial Vendor Payment & AP→GL Reconciliation',
        description: 'Post ₹50,000 vendor invoice, settle ₹20,000 partial payment, and reconcile subledger to GL 2001',
        input: 'Vendor Invoice ₹50,000.00 → Partial Payment ₹20,000.00',
        expected: 'Outstanding ₹30,000.00, Status = Partially Paid, GL 2001 Δ = +₹30,000.00',
        actual: `Error: ${e instanceof Error ? e.message : String(e)}`,
        passed: false,
        testedAt: new Date().toISOString(),
      });
    }

    res.json({ ok: true, results, executedAt });
  });

  // Server-Side Gemini AI Financial Intelligence Routes
  app.post('/api/ai/copilot', async (req, res) => {
    try {
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      if (!question) {
        res.status(400).json({ ok: false, error: 'Please enter a financial question.' });
        return;
      }
      refreshAllInvoiceStatuses(db);
      const result = await runFinancialCopilot(db, {
        question,
        activeSection: typeof req.body?.activeSection === 'string' ? req.body.activeSection : 'dashboard',
        activeRole: normalizeRole(req.body?.activeRole),
        history: Array.isArray(req.body?.history) ? req.body.history : [],
      });
      res.json({ ok: true, result });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/ai/draft-journal', async (req, res) => {
    try {
      const promptText = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (!promptText) {
        res.status(400).json({ ok: false, error: 'Please describe the business transaction to draft.' });
        return;
      }
      const draft = await generateAiJournalDraft(db, promptText);
      res.json({ ok: true, draft });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/ai/executive-brief', async (req, res) => {
    try {
      refreshAllInvoiceStatuses(db);
      const focusArea = typeof req.body?.focusArea === 'string' ? req.body.focusArea.trim() : undefined;
      const brief = await generateExecutiveBrief(db, focusArea);
      res.json({ ok: true, brief });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/ai/suggest-form', async (req, res) => {
    try {
      const formType = String(req.body?.formType || '') as SmartFillFormType;
      const promptText = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const allowedTypes: SmartFillFormType[] = [
        'vendor-invoice',
        'customer-invoice',
        'cost-centre-expense',
        'gl-account',
      ];
      if (!allowedTypes.includes(formType)) {
        res.status(400).json({ ok: false, error: 'Unsupported form type for AI Smart-Fill.' });
        return;
      }
      if (!promptText) {
        res.status(400).json({ ok: false, error: 'Please enter a short description to auto-fill.' });
        return;
      }
      const suggestion = await suggestAiFormFill(db, formType, promptText);
      res.json({ ok: true, suggestion });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/ai/health-scan', async (_req, res) => {
    try {
      refreshAllInvoiceStatuses(db);
      const scan = await runEnterpriseHealthScan(db);
      res.json({ ok: true, scan });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/ai/explain-document', async (req, res) => {
    try {
      const documentId =
        typeof req.body?.documentId === 'string' ? req.body.documentId.trim() : '';
      if (!documentId) {
        res.status(400).json({ ok: false, error: 'Document ID or number is required.' });
        return;
      }
      const explanation = await explainAccountingDocument(db, documentId);
      res.json({ ok: true, explanation });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/ai/draft-collection', async (req, res) => {
    try {
      refreshAllInvoiceStatuses(db);
      const invoiceId = typeof req.body?.invoiceId === 'string' ? req.body.invoiceId.trim() : '';
      if (!invoiceId) {
        res.status(400).json({ ok: false, error: 'Customer invoice ID is required.' });
        return;
      }
      const reminder = await draftCollectionReminder(db, invoiceId);
      res.json({ ok: true, reminder });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/ai/analyze-module', async (req, res) => {
    try {
      refreshAllInvoiceStatuses(db);
      const moduleKey =
        typeof req.body?.moduleKey === 'string' ? req.body.moduleKey.trim() : 'dashboard';
      const analysis = await analyzeModuleDeepDive(db, moduleKey);
      res.json({ ok: true, analysis });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/ai/fetch-company-financials', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!query) {
        res.status(400).json({ ok: false, error: 'Please enter a listed company name or stock ticker.' });
        return;
      }
      const profile = await fetchLiveCompanyFinancials(query);
      res.json({ ok: true, profile });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/import-real-company', (req, res) => {
    try {
      const profile = req.body?.profile as RealCompanyFinancials | undefined;
      if (!profile || !profile.companyName || !Number(profile.revenueInrCr)) {
        res.status(400).json({ ok: false, error: 'Valid fetched company financial profile is required.' });
        return;
      }
      const built = buildRealCompanyDatabase(profile, normalizeRole(req.body?.createdBy));
      saveDatabase(built);
      db = built;
      res.json({
        ok: true,
        data: db,
        message: `Loaded ${profile.companyName} (${profile.fiscalYear}) real financials into live SAP FICO Ledger 0L.`,
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Always return JSON for unknown /api/* endpoints instead of HTML 404 pages
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      ok: false,
      error: `API endpoint not found: ${req.method} ${req.path}`,
    });
  });

  // Final Express error handler guarantees JSON error payloads instead of plain-text/HTML 500s
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      handleRouteError(res, err);
    }
  );

  return app;
}
