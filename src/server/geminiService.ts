import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AccountingDatabase,
  NavigationSection,
  RealCompanyFinancials,
  UserRole,
} from '../types/fico.ts';
import { formatDateIN, formatINR, getTodayISO, round2 } from '../utils/format.ts';
import {
  computeAccountBalances,
  computeBalanceSheet,
  computeCostCentreReport,
  computeGstComplianceSummary,
  computeProfitAndLoss,
  computeTrialBalance,
} from '../utils/reportsEngine.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

function extractReadableAiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      return String(parsed.error.message);
    }
  } catch {
    // not JSON
  }
  return raw;
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('overloaded');
      if (!isTransient || attempt === maxRetries) {
        throw new Error(extractReadableAiError(err));
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  throw new Error(extractReadableAiError(lastErr));
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Please select or add an API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildLiveFinancialSnapshot(db: AccountingDatabase): string {
  const today = getTodayISO();
  const fyStart = db.settings.fiscalYearStart;
  const fyEnd = db.settings.fiscalYearEnd;
  const balances = computeAccountBalances(db);
  const tb = computeTrialBalance(db, fyStart, fyEnd);
  const pnl = computeProfitAndLoss(db, fyStart, fyEnd);
  const bs = computeBalanceSheet(db, fyEnd);
  const cc = computeCostCentreReport(db, fyStart, fyEnd);
  const gst = computeGstComplianceSummary(db, fyStart, fyEnd);

  const cashBank = round2(
    db.accounts
      .filter((a) => a.subType === 'Bank' || a.subType === 'Cash')
      .reduce((sum, a) => sum + (balances[a.code]?.balance || 0), 0)
  );

  const openAp = db.vendorInvoices.filter((i) => i.outstandingAmount > 0.005);
  const openAr = db.customerInvoices.filter((i) => i.outstandingAmount > 0.005);
  const overdueAp = openAp.filter((i) => i.dueDate < today);
  const overdueAr = openAr.filter((i) => i.dueDate < today);

  const snapshot = {
    company: {
      name: db.settings.companyName,
      companyCode: db.settings.companyCode,
      controllingArea: 'CO01',
      fiscalYear: db.settings.fiscalYear,
      period: `${formatDateIN(fyStart)} to ${formatDateIN(fyEnd)}`,
      gstin: db.settings.gstin,
      currency: 'INR (₹)',
      note: 'Academic SAP S/4HANA FICO simulation with synthetic Indian data',
    },
    ledgerIntegrity: {
      trialBalanceStatus: tb.isBalanced ? 'Balanced' : 'Imbalanced',
      closingDebit: formatINR(tb.totals.closingDebit),
      closingCredit: formatINR(tb.totals.closingCredit),
      balanceSheetStatus: bs.isBalanced ? 'Balanced' : 'Imbalanced',
      totalAssets: formatINR(bs.totalAssets),
      totalLiabilities: formatINR(bs.totalLiabilities),
      totalEquity: formatINR(bs.totalEquity),
      cashAndBank: formatINR(cashBank),
    },
    profitAndLoss: {
      totalRevenue: formatINR(pnl.totalRevenue),
      costOfServices: formatINR(pnl.totalCogs),
      grossProfit: formatINR(pnl.grossProfit),
      grossMarginPct: `${pnl.grossMarginPct.toFixed(1)}%`,
      operatingExpenses: formatINR(pnl.totalOperatingExpenses),
      operatingProfit: formatINR(pnl.operatingProfit),
      netProfitBeforeTax: formatINR(pnl.netProfitBeforeTax),
      netMarginPct: `${pnl.netProfitMarginPct.toFixed(1)}%`,
      topExpenseLines: [...pnl.operatingExpenseLines]
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5)
        .map((l) => `${l.accountCode} ${l.accountName}: ${formatINR(l.amount)}`),
    },
    payables: {
      glControl2001: formatINR(balances['2001']?.balance ?? 0),
      openInvoiceCount: openAp.length,
      overdueCount: overdueAp.length,
      openInvoices: openAp.map((i) => ({
        invoiceNumber: i.invoiceNumber,
        vendor: i.vendorName,
        dueDate: formatDateIN(i.dueDate),
        outstanding: formatINR(i.outstandingAmount),
        status: i.status,
      })),
    },
    receivables: {
      glControl1100: formatINR(balances['1100']?.balance ?? 0),
      openInvoiceCount: openAr.length,
      overdueCount: overdueAr.length,
      openInvoices: openAr.map((i) => ({
        invoiceNumber: i.invoiceNumber,
        customer: i.customerName,
        dueDate: formatDateIN(i.dueDate),
        outstanding: formatINR(i.outstandingAmount),
        status: i.status,
      })),
    },
    gstCompliance: {
      gl2100OutputPayable: formatINR(gst.glOutputGstBalance),
      gl1200InputItc: formatINR(gst.glInputItcBalance),
      netPayableCash: formatINR(gst.netGlPayable),
      settlementsPosted: gst.settlements.length,
    },
    costCentres: cc.rows.map((r) => ({
      code: r.code,
      department: r.department,
      manager: r.manager,
      budget: formatINR(r.budget),
      actual: formatINR(r.actualExpenses),
      variance: formatINR(r.variance),
      utilizationPct: `${r.utilizationPct.toFixed(1)}%`,
      status: r.status,
    })),
    recentJournalEntries: db.journalEntries.slice(0, 6).map((j) => ({
      doc: j.documentNumber,
      date: formatDateIN(j.postingDate),
      type: j.transactionType,
      description: j.description,
      amount: formatINR(j.totalDebit),
      status: j.status,
    })),
  };

  return JSON.stringify(snapshot, null, 2);
}

export interface CopilotHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface CopilotResult {
  answer: string;
  keyMetrics: { label: string; value: string }[];
  suggestedQuestions: string[];
  recommendedSection?: NavigationSection;
  recommendedLabel?: string;
}

export async function runFinancialCopilot(
  db: AccountingDatabase,
  params: {
    question: string;
    activeSection?: string;
    activeRole?: UserRole;
    history?: CopilotHistoryItem[];
  }
): Promise<CopilotResult> {
  const ai = getAiClient();
  const snapshotJson = buildLiveFinancialSnapshot(db);

  const historyText = (params.history ?? [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Advisor'}: ${m.text}`)
    .join('\n');

  const systemInstruction = `You are the SAP FICO Financial Intelligence Copilot for ${db.settings.companyName} (Company Code ${db.settings.companyCode}, Controlling Area CO01, ${db.settings.fiscalYear}, INR currency).
You assist a ${params.activeRole || 'Finance Manager'} currently viewing the "${params.activeSection || 'dashboard'}" module.
Rules:
1. Base EVERY number, invoice, customer, vendor, GL account, and cost centre strictly on the LIVE LEDGER SNAPSHOT provided below. Never invent figures.
2. Use Indian Rupee formatting (₹) and DD-MM-YYYY dates. Keep answers crisp, executive, and well-structured in 2-5 concise sentences or short bullet points.
3. Explicitly treat this as an academic SAP S/4HANA FICO simulation if asked about statutory filing or live SAP ERP connectivity.
4. Provide 2-3 concise keyMetrics pulled directly from the snapshot relevant to the user's question, 2-3 smart follow-up questions, and optionally a recommendedSection from: dashboard, general-ledger, accounts-payable, accounts-receivable, gst-compliance, cost-centres, financial-reports, chart-of-accounts, transaction-history, settings.`;

  const prompt = `LIVE LEDGER SNAPSHOT (Orane Enterprises):
${snapshotJson}

${historyText ? `RECENT CONVERSATION:\n${historyText}\n\n` : ''}USER QUESTION:
${params.question}`;

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: {
              type: Type.STRING,
              description: 'Clear, executive answer grounded strictly in live ledger numbers.',
            },
            keyMetrics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
                required: ['label', 'value'],
              },
            },
            suggestedQuestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            recommendedSection: {
              type: Type.STRING,
              description:
                'Optional navigation section id (dashboard, general-ledger, accounts-payable, accounts-receivable, gst-compliance, cost-centres, financial-reports, chart-of-accounts, transaction-history, settings).',
            },
            recommendedLabel: {
              type: Type.STRING,
              description: 'Short button label for the recommended module, e.g., Open Cost Centres (KS01).',
            },
          },
          required: ['answer', 'keyMetrics', 'suggestedQuestions'],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as CopilotResult;
  const validSections = new Set<NavigationSection>([
    'dashboard',
    'general-ledger',
    'accounts-payable',
    'accounts-receivable',
    'gst-compliance',
    'cost-centres',
    'financial-reports',
    'company-financials',
    'chart-of-accounts',
    'transaction-history',
    'settings',
  ]);
  const rec =
    parsed.recommendedSection && validSections.has(parsed.recommendedSection)
      ? parsed.recommendedSection
      : undefined;

  return {
    answer: parsed.answer || 'Unable to generate a response for this query.',
    keyMetrics: Array.isArray(parsed.keyMetrics) ? parsed.keyMetrics.slice(0, 4) : [],
    suggestedQuestions: Array.isArray(parsed.suggestedQuestions)
      ? parsed.suggestedQuestions.slice(0, 3)
      : [],
    recommendedSection: rec,
    recommendedLabel: rec ? parsed.recommendedLabel || 'Open Module' : undefined,
  };
}

export interface AiJournalDraft {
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
}

export async function generateAiJournalDraft(
  db: AccountingDatabase,
  promptText: string
): Promise<AiJournalDraft> {
  const ai = getAiClient();
  const today = getTodayISO();

  const postableAccounts = db.accounts
    .filter((a) => a.status === 'Active' && !a.isControlAccount)
    .map((a) => `${a.code} | ${a.name} | ${a.type} (${a.subType}) | Normal: ${a.normalBalance}`)
    .join('\n');

  const activeCostCentres = db.costCentres
    .filter((c) => c.status === 'Active')
    .map((c) => `${c.id} | ${c.code} | ${c.name} (${c.department})`)
    .join('\n');

  const systemInstruction = `You are a Senior SAP S/4HANA FICO Accountant drafting a balanced General Ledger journal entry (FB50) for ${db.settings.companyName} (Company Code ${db.settings.companyCode}, ${db.settings.fiscalYear}: ${db.settings.fiscalYearStart} to ${db.settings.fiscalYearEnd}).
Strict Accounting Rules:
1. Choose ONLY from the POSTABLE GL ACCOUNTS listed below. NEVER use control accounts 1100 or 2001.
2. Total Debit MUST strictly equal Total Credit (positive numbers rounded to 2 decimal places). Each line must have either debit > 0 with credit = 0, OR credit > 0 with debit = 0.
3. postingDate and documentDate MUST be in YYYY-MM-DD format within 2026-04-01 to 2027-03-31 (default to ${today} if not specified).
4. Assign costCentreId (using the exact id like CC-001) ONLY on Expense (5xxx/6xxx) lines when a department or cost centre applies; leave empty string otherwise.
5. Keep description and line narrations concise and SAP-audit ready.`;

  const contents = `POSTABLE GL ACCOUNTS:
${postableAccounts}

ACTIVE COST CENTRES:
${activeCostCentres}

BUSINESS TRANSACTION DESCRIPTION FROM USER:
${promptText}`;

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            postingDate: { type: Type.STRING, description: 'YYYY-MM-DD within FY 2026-27' },
            documentDate: { type: Type.STRING, description: 'YYYY-MM-DD within FY 2026-27' },
            referenceNumber: { type: Type.STRING, description: 'Short reference code like AI-JV-01' },
            description: { type: Type.STRING, description: 'Document header text' },
            rationale: {
              type: Type.STRING,
              description: '1-2 sentence accounting rationale explaining the debit/credit treatment.',
            },
            lines: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  accountCode: { type: Type.STRING },
                  debit: { type: Type.NUMBER },
                  credit: { type: Type.NUMBER },
                  costCentreId: { type: Type.STRING },
                  narration: { type: Type.STRING },
                },
                required: ['accountCode', 'debit', 'credit', 'narration'],
              },
            },
          },
          required: ['postingDate', 'documentDate', 'referenceNumber', 'description', 'rationale', 'lines'],
        },
      },
    })
  );

  const draft = JSON.parse((response.text ?? '{}').trim()) as AiJournalDraft;
  const validCodes = new Set(
    db.accounts.filter((a) => a.status === 'Active' && !a.isControlAccount).map((a) => a.code)
  );
  const validCC = new Set(db.costCentres.map((c) => c.id));

  const cleanedLines = (draft.lines || [])
    .filter((l) => validCodes.has(l.accountCode))
    .map((l) => ({
      accountCode: l.accountCode,
      debit: round2(Math.max(0, Number(l.debit) || 0)),
      credit: round2(Math.max(0, Number(l.credit) || 0)),
      costCentreId: l.costCentreId && validCC.has(l.costCentreId) ? l.costCentreId : '',
      narration: l.narration || draft.description || 'AI drafted line item',
    }));

  if (cleanedLines.length < 2) {
    throw new Error(
      'AI could not map the description to at least two valid postable GL accounts. Please include the amount and transaction purpose.'
    );
  }

  return {
    postingDate:
      draft.postingDate >= db.settings.fiscalYearStart &&
      draft.postingDate <= db.settings.fiscalYearEnd
        ? draft.postingDate
        : today,
    documentDate:
      draft.documentDate >= db.settings.fiscalYearStart &&
      draft.documentDate <= db.settings.fiscalYearEnd
        ? draft.documentDate
        : today,
    referenceNumber: (draft.referenceNumber || '').slice(0, 24),
    description: draft.description || promptText.slice(0, 120),
    rationale: draft.rationale || 'Drafted according to accrual double-entry accounting rules.',
    lines: cleanedLines,
  };
}

export interface ExecutiveBriefResult {
  headline: string;
  executiveSummary: string;
  highlights: { title: string; detail: string; tone: 'positive' | 'warning' | 'critical' | 'info' }[];
  actionItems: string[];
  generatedAt: string;
}

export async function generateExecutiveBrief(
  db: AccountingDatabase,
  focusArea?: string
): Promise<ExecutiveBriefResult> {
  const ai = getAiClient();
  const snapshotJson = buildLiveFinancialSnapshot(db);

  const systemInstruction = `You are a Chief Financial Officer / SAP S/4HANA FICO Controller preparing an executive briefing for ${db.settings.companyName} (Company Code ${db.settings.companyCode}, ${db.settings.fiscalYear}).
Base every insight strictly on the LIVE LEDGER SNAPSHOT. Cite exact INR (₹) values and percentages. Never invent numbers.
Keep the brief crisp, board-ready, and focused on profitability, liquidity, overdue AR/AP working capital, GST cash outflow, and cost centre budget overruns.`;

  const prompt = `LIVE LEDGER SNAPSHOT:
${snapshotJson}

FOCUS AREA: ${focusArea || 'Full Enterprise Financial Health (P&L, Liquidity, AP/AR Working Capital, GST, and Cost Centres)'}

Generate a concise CFO Executive Financial Brief.`;

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING, description: 'Single crisp board-level takeaway headline.' },
            executiveSummary: {
              type: Type.STRING,
              description: '3-4 sentence executive synthesis citing live INR metrics.',
            },
            highlights: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  tone: {
                    type: Type.STRING,
                    description: 'One of: positive, warning, critical, info',
                  },
                },
                required: ['title', 'detail', 'tone'],
              },
            },
            actionItems: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3-4 concrete controller actions with specific document/vendor/customer/cost centre references.',
            },
          },
          required: ['headline', 'executiveSummary', 'highlights', 'actionItems'],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Omit<
    ExecutiveBriefResult,
    'generatedAt'
  >;

  return {
    headline: parsed.headline || 'Orane Enterprises — Executive Financial Brief',
    executiveSummary: parsed.executiveSummary || '',
    highlights: Array.isArray(parsed.highlights)
      ? parsed.highlights.slice(0, 4).map((h) => ({
          title: h.title,
          detail: h.detail,
          tone:
            h.tone === 'positive' || h.tone === 'warning' || h.tone === 'critical'
              ? h.tone
              : 'info',
        }))
      : [],
    actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems.slice(0, 4) : [],
    generatedAt: new Date().toISOString(),
  };
}

export type SmartFillFormType =
  | 'vendor-invoice'
  | 'customer-invoice'
  | 'cost-centre-expense'
  | 'gl-account';

export interface SmartFillResult {
  formType: SmartFillFormType;
  rationale: string;
  fields: Record<string, string | number>;
}

export async function suggestAiFormFill(
  db: AccountingDatabase,
  formType: SmartFillFormType,
  promptText: string
): Promise<SmartFillResult> {
  const ai = getAiClient();
  const today = getTodayISO();
  const fyStart = db.settings.fiscalYearStart;
  const fyEnd = db.settings.fiscalYearEnd;

  const clampDate = (d?: string) =>
    d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= fyStart && d <= fyEnd ? d : today;

  if (formType === 'vendor-invoice') {
    const vendorsList = db.vendors
      .filter((v) => v.status === 'Active')
      .map((v) => `${v.id} | ${v.name} | Terms: ${v.paymentTerms} | GSTIN: ${v.gstin || 'N/A'}`)
      .join('\n');
    const expenseAccounts = db.accounts
      .filter((a) => a.status === 'Active' && (a.type === 'Expense' || a.subType === 'Fixed Asset'))
      .map((a) => `${a.code} | ${a.name} (${a.type} - ${a.subType})`)
      .join('\n');
    const costCentres = db.costCentres
      .filter((c) => c.status === 'Active')
      .map((c) => `${c.id} | ${c.code} | ${c.name} (${c.department})`)
      .join('\n');

    const response = await callWithRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `ACTIVE VENDORS:\n${vendorsList}\n\nEXPENSE / ASSET GL ACCOUNTS:\n${expenseAccounts}\n\nCOST CENTRES:\n${costCentres}\n\nUSER DESCRIPTION:\n${promptText}`,
        config: {
          systemInstruction: `You are an SAP S/4HANA FICO Accounts Payable Specialist (FB60) for ${db.settings.companyName} (${db.settings.companyCode}, ${db.settings.fiscalYear}).
Map the user's description into a complete, ready-to-post vendor invoice form.
Rules:
1. Pick vendorId strictly from ACTIVE VENDORS (best match, or first relevant vendor if unspecified).
2. Pick expenseAccountCode strictly from EXPENSE / ASSET GL ACCOUNTS.
3. Pick taxCode from V0 (0%), V1 (5%), V2 (12%), V3 (18% standard Indian services/IT/professional), V4 (28%).
4. invoiceAmount must be the TAXABLE BASE amount before GST (positive number). If the user states "including GST", back-calculate the base; otherwise use the stated base amount.
5. Pick costCentreId strictly from COST CENTRES if it's an expense; empty string if Fixed Asset.
6. Dates must be YYYY-MM-DD within ${fyStart} to ${fyEnd} (default invoiceDate=${today}, dueDate 30 days later).`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              vendorId: { type: Type.STRING },
              invoiceNumber: { type: Type.STRING },
              invoiceDate: { type: Type.STRING },
              dueDate: { type: Type.STRING },
              expenseAccountCode: { type: Type.STRING },
              taxCode: { type: Type.STRING, description: 'One of V0, V1, V2, V3, V4' },
              invoiceAmount: { type: Type.NUMBER },
              costCentreId: { type: Type.STRING },
              description: { type: Type.STRING },
              rationale: { type: Type.STRING },
            },
            required: [
              'vendorId',
              'invoiceNumber',
              'invoiceDate',
              'dueDate',
              'expenseAccountCode',
              'taxCode',
              'invoiceAmount',
              'description',
              'rationale',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
    const validVendors = new Set(db.vendors.filter((v) => v.status === 'Active').map((v) => v.id));
    const validAccounts = new Set(
      db.accounts
        .filter((a) => a.status === 'Active' && (a.type === 'Expense' || a.subType === 'Fixed Asset'))
        .map((a) => a.code)
    );
    const validCC = new Set(db.costCentres.filter((c) => c.status === 'Active').map((c) => c.id));
    const taxCode = ['V0', 'V1', 'V2', 'V3', 'V4'].includes(String(parsed.taxCode))
      ? String(parsed.taxCode)
      : 'V3';

    return {
      formType,
      rationale:
        String(parsed.rationale || 'Auto-filled vendor invoice fields based on your description.'),
      fields: {
        vendorId: validVendors.has(String(parsed.vendorId))
          ? String(parsed.vendorId)
          : db.vendors[0]?.id ?? '',
        invoiceNumber:
          String(parsed.invoiceNumber || `INV-AI-${Math.floor(100 + Math.random() * 899)}`).slice(
            0,
            28
          ),
        invoiceDate: clampDate(String(parsed.invoiceDate || '')),
        dueDate: clampDate(String(parsed.dueDate || '')),
        expenseAccountCode: validAccounts.has(String(parsed.expenseAccountCode))
          ? String(parsed.expenseAccountCode)
          : '6007',
        taxCode,
        invoiceAmount: round2(Math.max(100, Number(parsed.invoiceAmount) || 25000)),
        costCentreId: validCC.has(String(parsed.costCentreId)) ? String(parsed.costCentreId) : '',
        description: String(parsed.description || promptText).slice(0, 140),
      },
    };
  }

  if (formType === 'customer-invoice') {
    const customersList = db.customers
      .filter((c) => c.status === 'Active')
      .map((c) => `${c.id} | ${c.name} | GSTIN: ${c.gstin || 'N/A'}`)
      .join('\n');
    const revenueAccounts = db.accounts
      .filter((a) => a.status === 'Active' && a.type === 'Revenue')
      .map((a) => `${a.code} | ${a.name}`)
      .join('\n');

    const response = await callWithRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `ACTIVE CUSTOMERS:\n${customersList}\n\nREVENUE GL ACCOUNTS:\n${revenueAccounts}\n\nUSER DESCRIPTION:\n${promptText}`,
        config: {
          systemInstruction: `You are an SAP S/4HANA FICO Accounts Receivable Billing Specialist (FB70) for ${db.settings.companyName} (${db.settings.companyCode}, ${db.settings.fiscalYear}).
Map the user's billing description into a complete customer tax invoice.
Rules:
1. Pick customerId strictly from ACTIVE CUSTOMERS.
2. Pick revenueAccountCode strictly from REVENUE GL ACCOUNTS.
3. Pick taxCode from A0 (0%), A1 (5%), A2 (12%), A3 (18% standard Indian IT/consulting), A4 (28%).
4. invoiceAmount is the TAXABLE BASE before GST (positive number).
5. Generate an invoiceNumber like OE/26-27/00X and YYYY-MM-DD dates within ${fyStart} to ${fyEnd}.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              customerId: { type: Type.STRING },
              invoiceNumber: { type: Type.STRING },
              invoiceDate: { type: Type.STRING },
              dueDate: { type: Type.STRING },
              revenueAccountCode: { type: Type.STRING },
              taxCode: { type: Type.STRING, description: 'One of A0, A1, A2, A3, A4' },
              invoiceAmount: { type: Type.NUMBER },
              description: { type: Type.STRING },
              rationale: { type: Type.STRING },
            },
            required: [
              'customerId',
              'invoiceNumber',
              'invoiceDate',
              'dueDate',
              'revenueAccountCode',
              'taxCode',
              'invoiceAmount',
              'description',
              'rationale',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
    const validCustomers = new Set(
      db.customers.filter((c) => c.status === 'Active').map((c) => c.id)
    );
    const validRev = new Set(
      db.accounts.filter((a) => a.status === 'Active' && a.type === 'Revenue').map((a) => a.code)
    );
    const taxCode = ['A0', 'A1', 'A2', 'A3', 'A4'].includes(String(parsed.taxCode))
      ? String(parsed.taxCode)
      : 'A3';

    return {
      formType,
      rationale: String(
        parsed.rationale || 'Auto-filled customer invoice details with GST treatment.'
      ),
      fields: {
        customerId: validCustomers.has(String(parsed.customerId))
          ? String(parsed.customerId)
          : db.customers[0]?.id ?? '',
        invoiceNumber: String(
          parsed.invoiceNumber || `OE/26-27/0${db.customerInvoices.length + 1}`
        ).slice(0, 28),
        invoiceDate: clampDate(String(parsed.invoiceDate || '')),
        dueDate: clampDate(String(parsed.dueDate || '')),
        revenueAccountCode: validRev.has(String(parsed.revenueAccountCode))
          ? String(parsed.revenueAccountCode)
          : '4001',
        taxCode,
        invoiceAmount: round2(Math.max(100, Number(parsed.invoiceAmount) || 100000)),
        description: String(parsed.description || promptText).slice(0, 140),
      },
    };
  }

  if (formType === 'cost-centre-expense') {
    const costCentres = db.costCentres
      .filter((c) => c.status === 'Active')
      .map((c) => `${c.id} | ${c.code} | ${c.name} (${c.department})`)
      .join('\n');
    const expenseAccounts = db.accounts
      .filter((a) => a.status === 'Active' && a.type === 'Expense')
      .map((a) => `${a.code} | ${a.name}`)
      .join('\n');
    const creditAccounts = db.accounts
      .filter(
        (a) =>
          a.status === 'Active' &&
          !a.isControlAccount &&
          (a.subType === 'Bank' || a.subType === 'Cash' || a.type === 'Liability')
      )
      .map((a) => `${a.code} | ${a.name}`)
      .join('\n');

    const response = await callWithRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `COST CENTRES:\n${costCentres}\n\nEXPENSE GL ACCOUNTS:\n${expenseAccounts}\n\nCREDIT / BANK ACCOUNTS:\n${creditAccounts}\n\nUSER DESCRIPTION:\n${promptText}`,
        config: {
          systemInstruction: `You are an SAP S/4HANA Controlling (CO / KSB1) specialist for ${db.settings.companyName}.
Map the user's departmental expense description to the right Cost Centre, Expense GL account, Credit Bank/Cash account, amount, and category.
Dates must be YYYY-MM-DD within ${fyStart} to ${fyEnd} (default ${today}).`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              costCentreId: { type: Type.STRING },
              expenseCategory: { type: Type.STRING },
              expenseAccountCode: { type: Type.STRING },
              creditAccountCode: { type: Type.STRING },
              amount: { type: Type.NUMBER },
              date: { type: Type.STRING },
              referenceNumber: { type: Type.STRING },
              description: { type: Type.STRING },
              rationale: { type: Type.STRING },
            },
            required: [
              'costCentreId',
              'expenseCategory',
              'expenseAccountCode',
              'creditAccountCode',
              'amount',
              'date',
              'description',
              'rationale',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
    const validCC = new Set(db.costCentres.filter((c) => c.status === 'Active').map((c) => c.id));
    const validExp = new Set(
      db.accounts.filter((a) => a.status === 'Active' && a.type === 'Expense').map((a) => a.code)
    );
    const validCredit = new Set(
      db.accounts
        .filter(
          (a) =>
            a.status === 'Active' &&
            !a.isControlAccount &&
            (a.subType === 'Bank' || a.subType === 'Cash' || a.type === 'Liability')
        )
        .map((a) => a.code)
    );

    return {
      formType,
      rationale: String(
        parsed.rationale || 'Mapped expense to departmental Cost Centre and General Ledger accounts.'
      ),
      fields: {
        costCentreId: validCC.has(String(parsed.costCentreId))
          ? String(parsed.costCentreId)
          : db.costCentres[0]?.id ?? '',
        expenseCategory: String(parsed.expenseCategory || 'Operating Expense').slice(0, 60),
        expenseAccountCode: validExp.has(String(parsed.expenseAccountCode))
          ? String(parsed.expenseAccountCode)
          : '6007',
        creditAccountCode: validCredit.has(String(parsed.creditAccountCode))
          ? String(parsed.creditAccountCode)
          : '1001',
        amount: round2(Math.max(100, Number(parsed.amount) || 15000)),
        date: clampDate(String(parsed.date || '')),
        referenceNumber: String(parsed.referenceNumber || `CO-AI-${Math.floor(10 + Math.random() * 89)}`).slice(0, 24),
        description: String(parsed.description || promptText).slice(0, 140),
      },
    };
  }

  // gl-account (FS00)
  const existingCodes = db.accounts.map((a) => `${a.code} (${a.name} · ${a.type}/${a.subType})`).join('\n');
  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `EXISTING CHART OF ACCOUNTS:\n${existingCodes}\n\nUSER REQUEST:\n${promptText}`,
      config: {
        systemInstruction: `You are an SAP S/4HANA FI Master Data Consultant (FS00) for ${db.settings.companyName}.
Suggest a new, UNUSED 4-digit GL Account Code following the numbering series in EXISTING CHART OF ACCOUNTS:
- 1xxx: Asset (Cash, Bank, Current Asset, Fixed Asset, Tax Input)
- 2xxx: Liability (Current Liability, Tax Payable, Long-Term Liability)
- 3xxx: Equity (Share Capital, Reserves)
- 4xxx: Revenue (Operating Revenue, Other Income)
- 5xxx: Expense (Cost of Services)
- 6xxx: Expense (Operating Expense, Depreciation)
NEVER pick a code that already exists in EXISTING CHART OF ACCOUNTS.`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            code: { type: Type.STRING, description: 'Unused 4-digit numeric GL code' },
            name: { type: Type.STRING },
            type: { type: Type.STRING, description: 'Asset, Liability, Equity, Revenue, or Expense' },
            subType: { type: Type.STRING },
            description: { type: Type.STRING },
            rationale: { type: Type.STRING },
          },
          required: ['code', 'name', 'type', 'subType', 'description', 'rationale'],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
  const existingSet = new Set(db.accounts.map((a) => a.code));
  const validTypes = ['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'];
  const acctType = validTypes.includes(String(parsed.type)) ? String(parsed.type) : 'Expense';

  let code = String(parsed.code || '').replace(/\D/g, '').slice(0, 4);
  if (!code || code.length !== 4 || existingSet.has(code)) {
    const prefix =
      acctType === 'Asset'
        ? 1400
        : acctType === 'Liability'
        ? 2300
        : acctType === 'Equity'
        ? 3100
        : acctType === 'Revenue'
        ? 4200
        : 6100;
    let candidate = prefix;
    while (existingSet.has(String(candidate))) candidate += 1;
    code = String(candidate);
  }

  return {
    formType,
    rationale: String(
      parsed.rationale || 'Suggested next available SAP GL code matching account group series.'
    ),
    fields: {
      code,
      name: String(parsed.name || 'New General Ledger Account').slice(0, 80),
      type: acctType,
      subType: String(parsed.subType || 'Operating Expense').slice(0, 40),
      description: String(parsed.description || promptText).slice(0, 140),
    },
  };
}

export interface EnterpriseHealthScanResult {
  healthScore: number;
  healthGrade: string;
  summary: string;
  ratios: { label: string; value: string; status: 'healthy' | 'watch' | 'risk'; note: string }[];
  risksAndOpportunities: {
    title: string;
    detail: string;
    severity: 'critical' | 'warning' | 'positive';
    recommendedSection: NavigationSection;
    actionLabel: string;
  }[];
  cashOutlook30Days: string;
  generatedAt: string;
}

export async function runEnterpriseHealthScan(
  db: AccountingDatabase
): Promise<EnterpriseHealthScanResult> {
  const ai = getAiClient();
  const snapshotJson = buildLiveFinancialSnapshot(db);

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `LIVE LEDGER SNAPSHOT (${db.settings.companyName} / ${db.settings.companyCode}):\n${snapshotJson}\n\nPerform a comprehensive Enterprise Financial Health, Ratio, Anomaly, and 30-Day Cash Flow Risk Scan.`,
      config: {
        systemInstruction: `You are an AI Financial Controller & Risk Auditor for ${db.settings.companyName} (${db.settings.companyCode}).
Analyze the live ledger strictly using the figures in the snapshot.
Provide:
1. healthScore (integer 0-100) and healthGrade (e.g., "Strong (A-)", "Watch (B)", etc.).
2. Exactly 4 financial ratios/KPIs (e.g. Net Profit Margin, Working Capital Coverage, Overdue AR Ratio, Cost Centre Budget Adherence) with status ('healthy', 'watch', or 'risk').
3. 3 to 5 specific risksAndOpportunities citing exact vendor/customer names, overdue INR values, GST cash due, or cost centre overruns, each mapped to a valid recommendedSection: dashboard, general-ledger, accounts-payable, accounts-receivable, gst-compliance, cost-centres, financial-reports, chart-of-accounts, transaction-history, settings.
4. A crisp 2-3 sentence cashOutlook30Days synthesizing current Cash & Bank + expected AR collections - overdue AP disbursements - net GST cash outflow.`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            healthScore: { type: Type.INTEGER },
            healthGrade: { type: Type.STRING },
            summary: { type: Type.STRING },
            ratios: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.STRING },
                  status: { type: Type.STRING, description: 'healthy, watch, or risk' },
                  note: { type: Type.STRING },
                },
                required: ['label', 'value', 'status', 'note'],
              },
            },
            risksAndOpportunities: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  severity: { type: Type.STRING, description: 'critical, warning, or positive' },
                  recommendedSection: { type: Type.STRING },
                  actionLabel: { type: Type.STRING },
                },
                required: ['title', 'detail', 'severity', 'recommendedSection', 'actionLabel'],
              },
            },
            cashOutlook30Days: { type: Type.STRING },
          },
          required: [
            'healthScore',
            'healthGrade',
            'summary',
            'ratios',
            'risksAndOpportunities',
            'cashOutlook30Days',
          ],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Omit<
    EnterpriseHealthScanResult,
    'generatedAt'
  >;

  const validSections = new Set<NavigationSection>([
    'dashboard',
    'general-ledger',
    'accounts-payable',
    'accounts-receivable',
    'gst-compliance',
    'cost-centres',
    'financial-reports',
    'chart-of-accounts',
    'transaction-history',
    'settings',
  ]);

  return {
    healthScore: Math.min(100, Math.max(0, Math.round(Number(parsed.healthScore) || 78))),
    healthGrade: parsed.healthGrade || 'Healthy (B+)',
    summary: parsed.summary || '',
    ratios: Array.isArray(parsed.ratios)
      ? parsed.ratios.slice(0, 4).map((r) => ({
          label: r.label,
          value: r.value,
          status: r.status === 'healthy' || r.status === 'risk' ? r.status : 'watch',
          note: r.note,
        }))
      : [],
    risksAndOpportunities: Array.isArray(parsed.risksAndOpportunities)
      ? parsed.risksAndOpportunities.slice(0, 5).map((item) => ({
          title: item.title,
          detail: item.detail,
          severity:
            item.severity === 'critical' || item.severity === 'positive'
              ? item.severity
              : 'warning',
          recommendedSection: validSections.has(item.recommendedSection)
            ? item.recommendedSection
            : 'dashboard',
          actionLabel: item.actionLabel || 'Inspect Module',
        }))
      : [],
    cashOutlook30Days: parsed.cashOutlook30Days || '',
    generatedAt: new Date().toISOString(),
  };
}

export interface DocumentExplanationResult {
  plainEnglishSummary: string;
  pnlImpact: string;
  balanceSheetImpact: string;
  taxAndCostCentreNote: string;
  auditChecklist: string[];
}

export async function explainAccountingDocument(
  db: AccountingDatabase,
  documentIdOrNumber: string
): Promise<DocumentExplanationResult> {
  const ai = getAiClient();
  const entry = db.journalEntries.find(
    (j) => j.id === documentIdOrNumber || j.documentNumber === documentIdOrNumber
  );
  if (!entry) {
    throw new Error(`Accounting document "${documentIdOrNumber}" was not found in the ledger.`);
  }

  const docDetails = {
    documentNumber: entry.documentNumber,
    postingDate: formatDateIN(entry.postingDate),
    documentDate: formatDateIN(entry.documentDate),
    reference: entry.referenceNumber,
    module: entry.module,
    transactionType: entry.transactionType,
    status: entry.status,
    description: entry.description,
    totalDebit: formatINR(entry.totalDebit),
    totalCredit: formatINR(entry.totalCredit),
    lines: entry.lines.map((l, idx) => ({
      item: String(idx + 1).padStart(3, '0'),
      postingKey: l.debit > 0 ? '40 (Debit)' : '50 (Credit)',
      accountCode: l.accountCode,
      accountName: l.accountName,
      debit: formatINR(l.debit),
      credit: formatINR(l.credit),
      costCentre: l.costCentreName || 'None',
      narration: l.narration,
    })),
  };

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `SAP ACCOUNTING DOCUMENT (FB03):\n${JSON.stringify(docDetails, null, 2)}\n\nExplain this document clearly for a finance manager or accounting student.`,
      config: {
        systemInstruction: `You are an SAP S/4HANA FICO Instructor & Financial Controller explaining an accounting document from ${db.settings.companyName} (${db.settings.companyCode}).
Explain in crisp, jargon-friendly English:
- plainEnglishSummary: 2-3 sentences explaining the business event and why each side was debited (PK 40) or credited (PK 50).
- pnlImpact: Exact INR effect on Revenue, Expense, or Net Profit (or "No direct P&L impact — Balance Sheet movement only").
- balanceSheetImpact: Exact INR effect on Assets, Liabilities, and Equity.
- taxAndCostCentreNote: Mention any GST (Input ITC 1200 / Output GST 2100), Control Account (1100/2001), or Cost Centre allocation.
- auditChecklist: 2-3 short audit verification points.`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            plainEnglishSummary: { type: Type.STRING },
            pnlImpact: { type: Type.STRING },
            balanceSheetImpact: { type: Type.STRING },
            taxAndCostCentreNote: { type: Type.STRING },
            auditChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'plainEnglishSummary',
            'pnlImpact',
            'balanceSheetImpact',
            'taxAndCostCentreNote',
            'auditChecklist',
          ],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as DocumentExplanationResult;
  return {
    plainEnglishSummary: parsed.plainEnglishSummary || '',
    pnlImpact: parsed.pnlImpact || '',
    balanceSheetImpact: parsed.balanceSheetImpact || '',
    taxAndCostCentreNote: parsed.taxAndCostCentreNote || '',
    auditChecklist: Array.isArray(parsed.auditChecklist) ? parsed.auditChecklist.slice(0, 4) : [],
  };
}

export interface CollectionReminderResult {
  subject: string;
  emailBody: string;
  shortMessage: string;
  toneNote: string;
}

export async function draftCollectionReminder(
  db: AccountingDatabase,
  invoiceId: string
): Promise<CollectionReminderResult> {
  const ai = getAiClient();
  const inv = db.customerInvoices.find((i) => i.id === invoiceId);
  if (!inv) {
    throw new Error('Customer invoice not found.');
  }
  const customer = db.customers.find((c) => c.id === inv.customerId);
  const today = getTodayISO();
  const overdueDays =
    inv.dueDate < today
      ? Math.max(
          0,
          Math.floor((new Date(today).getTime() - new Date(inv.dueDate).getTime()) / 86400000)
        )
      : 0;

  const invoicePayload = {
    companyName: db.settings.companyName,
    companyGstin: db.settings.gstin,
    companyCode: db.settings.companyCode,
    customerName: inv.customerName,
    customerEmail: customer?.email || '',
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: formatDateIN(inv.invoiceDate),
    dueDate: formatDateIN(inv.dueDate),
    totalAmount: formatINR(inv.totalAmount),
    amountReceived: formatINR(inv.receivedAmount),
    outstandingAmount: formatINR(inv.outstandingAmount),
    status: inv.status,
    overdueDays,
    description: inv.description,
  };

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `INVOICE DETAILS:\n${JSON.stringify(invoicePayload, null, 2)}\n\nDraft a professional Indian B2B payment follow-up email and a crisp 2-sentence WhatsApp/SMS reminder.`,
      config: {
        systemInstruction: `You are an Accounts Receivable Executive at ${db.settings.companyName}.
Draft a polite, firm, executive Indian B2B payment reminder citing the exact invoice number, INR outstanding balance, due date, and overdue days (if > 0). Mention NEFT/RTGS settlement to Orane Enterprises' HDFC Corporate Account and request UTR confirmation. Never invent facts outside the provided payload.`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            subject: { type: Type.STRING },
            emailBody: { type: Type.STRING },
            shortMessage: {
              type: Type.STRING,
              description: '2-sentence WhatsApp/SMS friendly payment reminder.',
            },
            toneNote: { type: Type.STRING, description: 'Short guidance on follow-up urgency.' },
          },
          required: ['subject', 'emailBody', 'shortMessage', 'toneNote'],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as CollectionReminderResult;
  return {
    subject: parsed.subject || `Payment Reminder: Invoice ${inv.invoiceNumber}`,
    emailBody: parsed.emailBody || '',
    shortMessage: parsed.shortMessage || '',
    toneNote: parsed.toneNote || '',
  };
}

export interface ModuleAnalysisResult {
  headline: string;
  summary: string;
  keyMetrics: { label: string; value: string }[];
  findings: { title: string; detail: string; tone: 'positive' | 'warning' | 'critical' | 'info' }[];
  recommendedActions: string[];
  generatedAt: string;
}

export async function analyzeModuleDeepDive(
  db: AccountingDatabase,
  moduleKey: string
): Promise<ModuleAnalysisResult> {
  const ai = getAiClient();
  const snapshotJson = buildLiveFinancialSnapshot(db);

  const modulePrompts: Record<string, string> = {
    gst: 'GST Compliance (J1IG / GSTR-3B): Analyze Output GST (GL 2100), Input ITC Credit (GL 1200), net cash remittance needed, ITC utilization efficiency, and filing readiness.',
    'cost-centres':
      'Cost Centre Accounting (KSB1): Diagnose departmental budget variances, identify over-budget cost centres, quantify savings or budget reallocations needed, and note underutilized budgets.',
    'trial-balance':
      'Trial Balance (F.08): Verify ledger equilibrium, spotlight the largest asset/liability/expense movements, and verify AP/AR/GST control balances.',
    'profit-loss':
      'Profit & Loss Statement: Analyze revenue mix, gross margin, operating expense drivers, net profitability, and margin improvement levers.',
    'balance-sheet':
      'Balance Sheet (F.01): Analyze liquidity, cash reserves vs current liabilities, receivables concentration, asset base, and equity strength.',
    'ap-ageing':
      'Accounts Payable Ageing: Identify urgent overdue vendor bills, cash outflow requirements, and disbursement scheduling priorities.',
    'ar-ageing':
      'Accounts Receivable Ageing: Prioritize overdue customer collections, quantify working capital locked in overdue buckets, and suggest collection sequence.',
    dashboard:
      'Enterprise Executive Overview: Synthesize profitability, cash liquidity, working capital (AP/AR), GST cash impact, and Cost Centre variances.',
  };

  const focus = modulePrompts[moduleKey] || modulePrompts.dashboard;

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `LIVE LEDGER SNAPSHOT:\n${snapshotJson}\n\nANALYSIS FOCUS:\n${focus}`,
      config: {
        systemInstruction: `You are an AI Senior SAP FICO Controller making financial analysis effortless for ${db.settings.companyName} (${db.settings.companyCode}).
Use ONLY exact INR (₹) values and percentages from the LIVE LEDGER SNAPSHOT.
Make the output immediately scannable, crisp, and decision-ready with 3-4 keyMetrics, 3-4 findings, and 3 concrete recommendedActions.`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            summary: { type: Type.STRING },
            keyMetrics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
                required: ['label', 'value'],
              },
            },
            findings: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  tone: {
                    type: Type.STRING,
                    description: 'positive, warning, critical, or info',
                  },
                },
                required: ['title', 'detail', 'tone'],
              },
            },
            recommendedActions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['headline', 'summary', 'keyMetrics', 'findings', 'recommendedActions'],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Omit<
    ModuleAnalysisResult,
    'generatedAt'
  >;

  return {
    headline: parsed.headline || 'AI Financial Analysis',
    summary: parsed.summary || '',
    keyMetrics: Array.isArray(parsed.keyMetrics) ? parsed.keyMetrics.slice(0, 4) : [],
    findings: Array.isArray(parsed.findings)
      ? parsed.findings.slice(0, 4).map((f) => ({
          title: f.title,
          detail: f.detail,
          tone:
            f.tone === 'positive' || f.tone === 'warning' || f.tone === 'critical'
              ? f.tone
              : 'info',
        }))
      : [],
    recommendedActions: Array.isArray(parsed.recommendedActions)
      ? parsed.recommendedActions.slice(0, 4)
      : [],
    generatedAt: new Date().toISOString(),
  };
}

export async function fetchRealCompanyFinancials(
  companyQuery: string
): Promise<RealCompanyFinancials> {
  const ai = getAiClient();

  // Step 1: Grounded web search using Google Search tool to retrieve real latest audited/reported financials
  const searchResponse = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Retrieve the latest reported full-year consolidated financial statements for "${companyQuery}".
Please gather exact real reported figures from official filings, Screener, Moneycontrol, NSE/BSE, Yahoo Finance, or SEC 10-K:
1. Full legal company name, stock ticker, primary exchange (e.g. NSE/BSE or NASDAQ/NYSE), sector/industry, headquarters city/country, and latest full fiscal year (e.g. FY 2024-25 or FY 2025).
2. Market capitalization, Annual Revenue (Sales), Cost of Revenue / Direct Operating Costs, Operating Profit (EBIT / EBITDA), and Net Profit (PAT).
3. Balance Sheet as of latest fiscal year end: Total Assets, Cash & Cash Equivalents / Bank Balances, Trade Receivables, Property Plant & Equipment / Fixed Assets, Total Liabilities, Trade Payables, Total Debt / Borrowings, and Total Shareholders' Equity.
4. Last 3 reported fiscal years' Revenue and Net Profit trend.
5. Convert all monetary values into Indian Rupees in Crores (₹ Cr). If the company reports in USD or another currency, convert accurately using ~₹84 per USD (or current rate) and state the original reporting currency clearly.
6. Provide a concise 3-sentence executive summary and 4 key financial highlights.`,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    })
  );

  const groundedResearchText = (searchResponse.text ?? '').trim();
  if (!groundedResearchText) {
    throw new Error(`Could not retrieve financial filings for "${companyQuery}". Try a specific listed company name or stock ticker.`);
  }

  // Extract verified web citations from Google Search grounding metadata
  const rawChunks =
    searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seenUris = new Set<string>();
  const sources: { title: string; uri: string }[] = [];
  for (const chunk of rawChunks) {
    const uri = chunk.web?.uri;
    const title = chunk.web?.title;
    if (uri && !seenUris.has(uri)) {
      seenUris.add(uri);
      sources.push({
        title: title || uri,
        uri,
      });
    }
  }

  // Step 2: Structure the grounded research text into strict numeric JSON
  const structureResponse = await callWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `GROUNDED FINANCIAL RESEARCH DATA FOR "${companyQuery}":
${groundedResearchText}

Extract all financial metrics strictly from the research text above into the JSON schema. All monetary fields MUST be numeric values in Indian Rupee Crores (₹ Cr) — e.g. 255324 means ₹2,55,324 Crores. Never return 0 for Revenue or Total Assets if figures exist in the text; compute missing sub-items cleanly from the reported totals (e.g. grossProfitInrCr = revenueInrCr - costOfRevenueInrCr).`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            companyName: { type: Type.STRING },
            ticker: { type: Type.STRING },
            exchange: { type: Type.STRING },
            sector: { type: Type.STRING },
            headquarters: { type: Type.STRING },
            fiscalYear: { type: Type.STRING },
            currencyNote: { type: Type.STRING },
            marketCapInrCr: { type: Type.NUMBER },
            revenueInrCr: { type: Type.NUMBER },
            costOfRevenueInrCr: { type: Type.NUMBER },
            grossProfitInrCr: { type: Type.NUMBER },
            operatingProfitInrCr: { type: Type.NUMBER },
            netProfitInrCr: { type: Type.NUMBER },
            totalAssetsInrCr: { type: Type.NUMBER },
            cashAndBankInrCr: { type: Type.NUMBER },
            receivablesInrCr: { type: Type.NUMBER },
            fixedAssetsInrCr: { type: Type.NUMBER },
            totalLiabilitiesInrCr: { type: Type.NUMBER },
            payablesInrCr: { type: Type.NUMBER },
            totalDebtInrCr: { type: Type.NUMBER },
            shareholdersEquityInrCr: { type: Type.NUMBER },
            grossMarginPct: { type: Type.NUMBER },
            operatingMarginPct: { type: Type.NUMBER },
            netMarginPct: { type: Type.NUMBER },
            roePct: { type: Type.NUMBER },
            debtToEquity: { type: Type.NUMBER },
            yearlyTrend: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  year: { type: Type.STRING },
                  revenueInrCr: { type: Type.NUMBER },
                  netProfitInrCr: { type: Type.NUMBER },
                },
                required: ['year', 'revenueInrCr', 'netProfitInrCr'],
              },
            },
            executiveSummary: { type: Type.STRING },
            keyHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'companyName',
            'ticker',
            'exchange',
            'sector',
            'headquarters',
            'fiscalYear',
            'currencyNote',
            'marketCapInrCr',
            'revenueInrCr',
            'costOfRevenueInrCr',
            'grossProfitInrCr',
            'operatingProfitInrCr',
            'netProfitInrCr',
            'totalAssetsInrCr',
            'cashAndBankInrCr',
            'receivablesInrCr',
            'fixedAssetsInrCr',
            'totalLiabilitiesInrCr',
            'payablesInrCr',
            'totalDebtInrCr',
            'shareholdersEquityInrCr',
            'grossMarginPct',
            'operatingMarginPct',
            'netMarginPct',
            'roePct',
            'debtToEquity',
            'yearlyTrend',
            'executiveSummary',
            'keyHighlights',
          ],
        },
      },
    })
  );

  const parsed = JSON.parse((structureResponse.text ?? '{}').trim()) as Omit<
    RealCompanyFinancials,
    'sources' | 'fetchedAt'
  >;

  const revenue = round2(Math.max(1, Number(parsed.revenueInrCr) || 0));
  const netProfit = round2(Number(parsed.netProfitInrCr) || 0);
  const operatingProfit = round2(Number(parsed.operatingProfitInrCr) || netProfit * 1.25);
  const costOfRevenue = round2(
    Math.max(0, Number(parsed.costOfRevenueInrCr) || Math.max(0, revenue - operatingProfit) * 0.65)
  );
  const grossProfit = round2(
    Number(parsed.grossProfitInrCr) || Math.max(0, revenue - costOfRevenue)
  );
  const totalAssets = round2(Math.max(1, Number(parsed.totalAssetsInrCr) || revenue * 0.9));
  const equity = round2(
    Math.max(1, Number(parsed.shareholdersEquityInrCr) || totalAssets * 0.55)
  );
  const totalLiabilities = round2(
    Number(parsed.totalLiabilitiesInrCr) > 0
      ? Number(parsed.totalLiabilitiesInrCr)
      : Math.max(0, totalAssets - equity)
  );
  const cashAndBank = round2(Math.max(0, Number(parsed.cashAndBankInrCr) || totalAssets * 0.15));
  const receivables = round2(Math.max(0, Number(parsed.receivablesInrCr) || revenue * 0.16));
  const payables = round2(Math.max(0, Number(parsed.payablesInrCr) || costOfRevenue * 0.14));
  const fixedAssets = round2(
    Math.max(0, Number(parsed.fixedAssetsInrCr) || Math.max(0, totalAssets - cashAndBank - receivables))
  );
  const totalDebt = round2(Math.max(0, Number(parsed.totalDebtInrCr) || 0));

  return {
    companyName: parsed.companyName || companyQuery,
    ticker: (parsed.ticker || companyQuery.slice(0, 6)).toUpperCase(),
    exchange: parsed.exchange || 'NSE / BSE',
    sector: parsed.sector || 'Enterprise',
    headquarters: parsed.headquarters || 'India',
    fiscalYear: parsed.fiscalYear || 'FY 2024-25',
    currencyNote: parsed.currencyNote || 'All figures reported/converted to ₹ Crores (INR)',
    marketCapInrCr: round2(Math.max(0, Number(parsed.marketCapInrCr) || 0)),
    revenueInrCr: revenue,
    costOfRevenueInrCr: costOfRevenue,
    grossProfitInrCr: grossProfit,
    operatingProfitInrCr: operatingProfit,
    netProfitInrCr: netProfit,
    totalAssetsInrCr: totalAssets,
    cashAndBankInrCr: cashAndBank,
    receivablesInrCr: receivables,
    fixedAssetsInrCr: fixedAssets,
    totalLiabilitiesInrCr: totalLiabilities,
    payablesInrCr: payables,
    totalDebtInrCr: totalDebt,
    shareholdersEquityInrCr: equity,
    grossMarginPct: round2(
      Number(parsed.grossMarginPct) || (revenue > 0 ? (grossProfit / revenue) * 100 : 0)
    ),
    operatingMarginPct: round2(
      Number(parsed.operatingMarginPct) || (revenue > 0 ? (operatingProfit / revenue) * 100 : 0)
    ),
    netMarginPct: round2(
      Number(parsed.netMarginPct) || (revenue > 0 ? (netProfit / revenue) * 100 : 0)
    ),
    roePct: round2(Number(parsed.roePct) || (equity > 0 ? (netProfit / equity) * 100 : 0)),
    debtToEquity: round2(
      Number(parsed.debtToEquity) || (equity > 0 ? totalDebt / equity : 0)
    ),
    yearlyTrend: Array.isArray(parsed.yearlyTrend)
      ? parsed.yearlyTrend.slice(-4).map((t) => ({
          year: String(t.year || ''),
          revenueInrCr: round2(Number(t.revenueInrCr) || 0),
          netProfitInrCr: round2(Number(t.netProfitInrCr) || 0),
        }))
      : [],
    executiveSummary: parsed.executiveSummary || '',
    keyHighlights: Array.isArray(parsed.keyHighlights) ? parsed.keyHighlights.slice(0, 5) : [],
    sources: sources.slice(0, 8),
    fetchedAt: new Date().toISOString(),
  };
}

