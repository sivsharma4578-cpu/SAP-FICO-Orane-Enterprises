import type { AccountingDatabase, JournalLineInput, PaymentMode, PaymentTerms, UserRole } from '../types/fico';

export interface ApiResponse<T = Record<string, unknown>> {
  ok: boolean;
  data?: AccountingDatabase;
  error?: string;
  message?: string;
  [key: string]: unknown;
}

/**
 * Resolves the optional external backend API origin configured via VITE_API_BASE_URL.
 * - When omitted (default), API requests use same-origin relative `/api/*` routes
 *   (served by Express locally / in Cloud Run, or by `/api/index.ts` on Vercel).
 * - When set (e.g. `https://your-backend.onrender.com`), strips trailing slashes
 *   and any duplicate trailing `/api` suffix so endpoints always resolve cleanly.
 */
export function getApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
  if (!raw) return '';

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    const normalizedPath = parsed.pathname.replace(/\/+$/, '').replace(/\/api$/i, '');
    return `${parsed.origin}${normalizedPath}`;
  } catch {
    return '';
  }
}

export function resolveApiUrl(endpoint: string): string {
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const baseUrl = getApiBaseUrl();
  return baseUrl ? `${baseUrl}${normalizedEndpoint}` : normalizedEndpoint;
}

async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const method = (options?.method || 'GET').toUpperCase();
  const targetUrl = resolveApiUrl(endpoint);

  let res: Response;
  try {
    res = await fetch(targetUrl, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
    });
  } catch (networkErr) {
    const detail = networkErr instanceof Error ? networkErr.message : 'Network error';
    throw new Error(
      `Network error reaching ${method} ${targetUrl} (${detail}). Confirm the accounting backend is running, CORS allows this origin, and VITE_API_BASE_URL is configured correctly.`
    );
  }

  const rawText = await res.text();
  const contentType = res.headers.get('content-type') || '';
  let payload: Record<string, unknown> | null = null;

  if (rawText.trim()) {
    try {
      payload = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      payload = null;
    }
  }

  if (!payload) {
    if (res.status === 404) {
      throw new Error(
        `HTTP 404 on ${method} ${targetUrl}: Accounting API route was not found (received non-JSON ${contentType || 'response'}). Ensure Vercel Serverless API (/api) is deployed or set VITE_API_BASE_URL to your hosted Express backend.`
      );
    }
    throw new Error(
      `HTTP ${res.status} on ${method} ${targetUrl}: Server returned an unreadable ${contentType || 'non-JSON'} response.`
    );
  }

  if (!res.ok || payload.ok === false) {
    const serverError =
      typeof payload.error === 'string' && payload.error.trim()
        ? payload.error.trim()
        : `Request failed with HTTP ${res.status} on ${method} ${targetUrl}`;
    throw new Error(serverError);
  }

  return payload as T;
}

export const ficoApi = {
  getHealth: () =>
    request<{
      ok: true;
      service: string;
      companyCode: string;
      companyName: string;
      runtime: string;
      storageMode: string;
      timestamp: string;
    }>('/api/health'),

  getState: () => request<{ ok: true; data: AccountingDatabase }>('/api/state'),

  resetDemoData: () =>
    request<{ ok: true; data: AccountingDatabase; message: string }>('/api/reset', {
      method: 'POST',
    }),

  addAccount: (body: {
    code: string;
    name: string;
    type: string;
    subType: string;
    openingDebit?: number;
    openingCredit?: number;
    description?: string;
  }) =>
    request<{ ok: true; data: AccountingDatabase }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateAccountStatus: (code: string, status: 'Active' | 'Inactive') =>
    request<{ ok: true; data: AccountingDatabase }>(`/api/accounts/${encodeURIComponent(code)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  createJournalEntry: (body: {
    postingDate: string;
    documentDate: string;
    referenceNumber?: string;
    description: string;
    lines: JournalLineInput[];
    status: 'Draft' | 'Posted';
    createdBy: UserRole;
  }) =>
    request<{ ok: true; entry: { documentNumber: string }; data: AccountingDatabase }>(
      '/api/journal-entries',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  updateDraftJournalEntry: (
    id: string,
    body: {
      postingDate: string;
      documentDate: string;
      referenceNumber?: string;
      description: string;
      lines: JournalLineInput[];
      status: 'Draft' | 'Posted';
      createdBy: UserRole;
    }
  ) =>
    request<{ ok: true; entry: { documentNumber: string }; data: AccountingDatabase }>(
      `/api/journal-entries/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(body),
      }
    ),

  reverseJournalEntry: (id: string, body: { reversalDate: string; reason: string; createdBy: UserRole }) =>
    request<{ ok: true; reversal: { documentNumber: string }; data: AccountingDatabase }>(
      `/api/journal-entries/${encodeURIComponent(id)}/reverse`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  createVendor: (body: {
    name: string;
    contactNumber: string;
    email: string;
    address: string;
    gstin: string;
    openingBalance?: number;
    paymentTerms: PaymentTerms;
  }) =>
    request<{ ok: true; vendor: { id: string; name: string }; data: AccountingDatabase }>(
      '/api/vendors',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  updateVendor: (id: string, body: Record<string, unknown>) =>
    request<{ ok: true; data: AccountingDatabase }>(`/api/vendors/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  createVendorInvoice: (body: {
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
  }) =>
    request<{
      ok: true;
      invoice: { invoiceNumber: string };
      journalEntry: { documentNumber: string };
      data: AccountingDatabase;
    }>('/api/vendor-invoices', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  recordVendorPayment: (body: {
    invoiceId: string;
    paymentDate: string;
    amount: number;
    bankAccountCode: string;
    paymentReference?: string;
    paymentMode: PaymentMode;
    notes?: string;
    createdBy: UserRole;
  }) =>
    request<{
      ok: true;
      payment: { paymentReference: string };
      journalEntry: { documentNumber: string };
      data: AccountingDatabase;
    }>('/api/vendor-payments', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createCustomer: (body: {
    name: string;
    contactNumber: string;
    email: string;
    address: string;
    gstin: string;
    openingBalance?: number;
    creditLimit: number;
  }) =>
    request<{ ok: true; customer: { id: string; name: string }; data: AccountingDatabase }>(
      '/api/customers',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  updateCustomer: (id: string, body: Record<string, unknown>) =>
    request<{ ok: true; data: AccountingDatabase }>(`/api/customers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  createCustomerInvoice: (body: {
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
  }) =>
    request<{
      ok: true;
      invoice: { invoiceNumber: string };
      journalEntry: { documentNumber: string };
      data: AccountingDatabase;
    }>('/api/customer-invoices', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  recordCustomerReceipt: (body: {
    invoiceId: string;
    receiptDate: string;
    amount: number;
    bankAccountCode: string;
    receiptReference?: string;
    paymentMode: PaymentMode;
    notes?: string;
    createdBy: UserRole;
  }) =>
    request<{
      ok: true;
      receipt: { receiptReference: string };
      journalEntry: { documentNumber: string };
      data: AccountingDatabase;
    }>('/api/customer-receipts', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createCostCentre: (body: {
    code: string;
    name: string;
    department: string;
    manager: string;
    annualBudget: number;
    description?: string;
  }) =>
    request<{ ok: true; data: AccountingDatabase }>('/api/cost-centres', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateCostCentre: (
    id: string,
    body: { annualBudget?: number; manager?: string; status?: 'Active' | 'Inactive'; name?: string }
  ) =>
    request<{ ok: true; data: AccountingDatabase }>(`/api/cost-centres/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  recordCostCentreExpense: (body: {
    date: string;
    costCentreId: string;
    expenseCategory: string;
    expenseAccountCode: string;
    creditAccountCode: string;
    description: string;
    amount: number;
    referenceNumber?: string;
    createdBy: UserRole;
  }) =>
    request<{
      ok: true;
      expense: { id: string };
      journalEntry: { documentNumber: string };
      data: AccountingDatabase;
    }>('/api/cost-centre-expenses', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  recordGstSettlement: (body: {
    returnPeriod: string;
    settlementDate: string;
    outputGstSettled: number;
    itcUtilized: number;
    bankAccountCode: string;
    challanNumber?: string;
    notes?: string;
    createdBy: UserRole;
  }) =>
    request<{
      ok: true;
      settlement: { challanNumber: string };
      journalEntry: { documentNumber: string };
      data: AccountingDatabase;
    }>('/api/gst-settlements', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  runValidationTests: () =>
    request<{
      ok: true;
      executedAt: string;
      results: {
        id: string;
        name: string;
        description: string;
        input: string;
        expected: string;
        actual: string;
        passed: boolean;
        testedAt: string;
      }[];
    }>('/api/run-validation-tests', { method: 'POST' }),

  askAiCopilot: (body: {
    question: string;
    activeSection: string;
    activeRole: UserRole;
    history?: { role: 'user' | 'assistant'; text: string }[];
  }) =>
    request<{
      ok: true;
      result: {
        answer: string;
        keyMetrics: { label: string; value: string }[];
        suggestedQuestions: string[];
        recommendedSection?: import('../types/fico').NavigationSection;
        recommendedLabel?: string;
      };
    }>('/api/ai/copilot', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  draftAiJournal: (prompt: string) =>
    request<{
      ok: true;
      draft: {
        postingDate: string;
        documentDate: string;
        referenceNumber: string;
        description: string;
        rationale: string;
        lines: {
          accountCode: string;
          debit: number;
          credit: number;
          costCentreId?: string;
          narration: string;
        }[];
      };
    }>('/api/ai/draft-journal', {
      method: 'POST',
      body: JSON.stringify({ prompt }),
    }),

  getAiExecutiveBrief: (focusArea?: string) =>
    request<{
      ok: true;
      brief: {
        headline: string;
        executiveSummary: string;
        highlights: {
          title: string;
          detail: string;
          tone: 'positive' | 'warning' | 'critical' | 'info';
        }[];
        actionItems: string[];
        generatedAt: string;
      };
    }>('/api/ai/executive-brief', {
      method: 'POST',
      body: JSON.stringify({ focusArea }),
    }),

  suggestAiFormFill: (
    formType: 'vendor-invoice' | 'customer-invoice' | 'cost-centre-expense' | 'gl-account',
    prompt: string
  ) =>
    request<{
      ok: true;
      suggestion: {
        formType: 'vendor-invoice' | 'customer-invoice' | 'cost-centre-expense' | 'gl-account';
        rationale: string;
        fields: Record<string, string | number>;
      };
    }>('/api/ai/suggest-form', {
      method: 'POST',
      body: JSON.stringify({ formType, prompt }),
    }),

  runAiHealthScan: () =>
    request<{
      ok: true;
      scan: {
        healthScore: number;
        healthGrade: string;
        summary: string;
        ratios: {
          label: string;
          value: string;
          status: 'healthy' | 'watch' | 'risk';
          note: string;
        }[];
        risksAndOpportunities: {
          title: string;
          detail: string;
          severity: 'critical' | 'warning' | 'positive';
          recommendedSection: import('../types/fico').NavigationSection;
          actionLabel: string;
        }[];
        cashOutlook30Days: string;
        generatedAt: string;
      };
    }>('/api/ai/health-scan', { method: 'POST' }),

  explainAiDocument: (documentId: string) =>
    request<{
      ok: true;
      explanation: {
        plainEnglishSummary: string;
        pnlImpact: string;
        balanceSheetImpact: string;
        taxAndCostCentreNote: string;
        auditChecklist: string[];
      };
    }>('/api/ai/explain-document', {
      method: 'POST',
      body: JSON.stringify({ documentId }),
    }),

  draftAiCollectionReminder: (invoiceId: string) =>
    request<{
      ok: true;
      reminder: {
        subject: string;
        emailBody: string;
        shortMessage: string;
        toneNote: string;
      };
    }>('/api/ai/draft-collection', {
      method: 'POST',
      body: JSON.stringify({ invoiceId }),
    }),

  analyzeAiModule: (moduleKey: string) =>
    request<{
      ok: true;
      analysis: {
        headline: string;
        summary: string;
        keyMetrics: { label: string; value: string }[];
        findings: {
          title: string;
          detail: string;
          tone: 'positive' | 'warning' | 'critical' | 'info';
        }[];
        recommendedActions: string[];
        generatedAt: string;
      };
    }>('/api/ai/analyze-module', {
      method: 'POST',
      body: JSON.stringify({ moduleKey }),
    }),

  fetchRealCompanyFinancials: (query: string) =>
    request<{
      ok: true;
      profile: import('../types/fico').RealCompanyFinancials;
    }>('/api/ai/fetch-company-financials', {
      method: 'POST',
      body: JSON.stringify({ query }),
    }),

  importRealCompanyLedger: (
    profile: import('../types/fico').RealCompanyFinancials,
    createdBy: UserRole
  ) =>
    request<{
      ok: true;
      data: AccountingDatabase;
      message: string;
    }>('/api/import-real-company', {
      method: 'POST',
      body: JSON.stringify({ profile, createdBy }),
    }),
};
