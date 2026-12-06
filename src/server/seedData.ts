import type { AccountingDatabase, GLAccount } from '../types/fico.js';
import {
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
} from './accountingEngine.js';

const INITIAL_ACCOUNTS: GLAccount[] = [
  // Assets (1000-1999)
  {
    code: '1001',
    name: 'HDFC Bank – Current Account',
    type: 'Asset',
    subType: 'Bank',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Primary operating corporate bank account (Bengaluru MG Road Branch)',
  },
  {
    code: '1002',
    name: 'ICICI Bank – Collections Account',
    type: 'Asset',
    subType: 'Bank',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Secondary bank account for client NEFT/RTGS receipts and payroll disbursement',
  },
  {
    code: '1010',
    name: 'Petty Cash',
    type: 'Asset',
    subType: 'Cash',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Office imprest cash balance',
  },
  {
    code: '1100',
    name: 'Accounts Receivable – Trade Debtors',
    type: 'Asset',
    subType: 'Accounts Receivable',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Subledger control account for all customer invoices and receipts',
    isControlAccount: true,
  },
  {
    code: '1200',
    name: 'Input GST Receivable',
    type: 'Asset',
    subType: 'Other Current Asset',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'CGST/SGST/IGST input tax credit on vendor purchases',
  },
  {
    code: '1500',
    name: 'Computer Equipment & IT Assets',
    type: 'Asset',
    subType: 'Fixed Asset',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Enterprise workstations, servers, and networking hardware',
  },
  {
    code: '1510',
    name: 'Office Furniture & Fixtures',
    type: 'Asset',
    subType: 'Fixed Asset',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Workstations, conference setups, and office fit-out assets',
  },
  // Liabilities (2000-2999)
  {
    code: '2001',
    name: 'Accounts Payable – Trade Creditors',
    type: 'Liability',
    subType: 'Accounts Payable',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Subledger control account for all vendor invoices and payments',
    isControlAccount: true,
  },
  {
    code: '2100',
    name: 'Output GST Payable',
    type: 'Liability',
    subType: 'Tax Payable',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'GST collected on customer sales invoices payable to government',
  },
  {
    code: '2200',
    name: 'Accrued Expenses & Salaries Payable',
    type: 'Liability',
    subType: 'Other Liability',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Accrued employee compensation and month-end expense provisions',
  },
  {
    code: '2300',
    name: 'SBI Working Capital Term Loan',
    type: 'Liability',
    subType: 'Other Liability',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Long-term business expansion facility',
  },
  // Equity (3000-3999)
  {
    code: '3001',
    name: 'Share Capital – Orane Enterprises',
    type: 'Equity',
    subType: 'Equity',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Authorized and paid-up equity share capital',
  },
  {
    code: '3100',
    name: 'Retained Earnings',
    type: 'Equity',
    subType: 'Equity',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Accumulated undistributed earnings carried forward',
  },
  // Revenue (4000-4999)
  {
    code: '4001',
    name: 'Enterprise Consulting Revenue',
    type: 'Revenue',
    subType: 'Operating Revenue',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Advisory, ERP architecture, and process consulting fees',
  },
  {
    code: '4002',
    name: 'Software Licensing & Implementation Revenue',
    type: 'Revenue',
    subType: 'Operating Revenue',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Enterprise software deployment and integration milestones',
  },
  {
    code: '4003',
    name: 'Annual Maintenance Contract (AMC) Revenue',
    type: 'Revenue',
    subType: 'Operating Revenue',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Recurring support and managed services contracts',
  },
  {
    code: '4100',
    name: 'Other Income – Fixed Deposit Interest',
    type: 'Revenue',
    subType: 'Other Income',
    normalBalance: 'Credit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Non-operating treasury and bank interest income',
  },
  // Cost of Services / COGS (5000-5999)
  {
    code: '5001',
    name: 'Cloud Infrastructure & Hosting Costs',
    type: 'Expense',
    subType: 'Cost of Services',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Production cloud compute, storage, and managed database expenses',
  },
  {
    code: '5002',
    name: 'Subcontractor & Delivery Costs',
    type: 'Expense',
    subType: 'Cost of Services',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Direct project delivery partners and specialized implementation fees',
  },
  // Operating Expenses (6000-6999)
  {
    code: '6001',
    name: 'Salaries & Employee Benefits',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Monthly payroll, PF employer contribution, and employee insurance',
  },
  {
    code: '6002',
    name: 'Office Rent & Facility Lease',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Corporate headquarters commercial lease and common area maintenance',
  },
  {
    code: '6003',
    name: 'Marketing & Digital Advertising',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Brand campaigns, digital acquisition, trade shows, and demand generation',
  },
  {
    code: '6004',
    name: 'IT Software & Telecom Subscriptions',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Enterprise productivity licenses, leased fibre lines, and SaaS subscriptions',
  },
  {
    code: '6005',
    name: 'Professional, Legal & Audit Fees',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Statutory audit, tax compliance, and corporate legal retainers',
  },
  {
    code: '6006',
    name: 'HR Recruitment, Training & Staff Welfare',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Employee upskilling programs, talent onboarding, and team welfare',
  },
  {
    code: '6007',
    name: 'Utilities, Power & Office Administration',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Electricity, housekeeping, stationery, and facility administration',
  },
  {
    code: '6008',
    name: 'Logistics & Operations Supplies',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'Corporate courier, field mobility, and operational supplies',
  },
  // Other Expenses (7000-7999)
  {
    code: '7001',
    name: 'Bank Charges & Loan Finance Costs',
    type: 'Expense',
    subType: 'Other Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Active',
    description: 'RTGS/NEFT fees, bank guarantees, and term loan interest charges',
  },
  // Inactive Legacy Account (useful for testing Inactive Account rejection!)
  {
    code: '6999',
    name: 'Legacy Miscellaneous Suspense (Inactive)',
    type: 'Expense',
    subType: 'Operating Expense',
    normalBalance: 'Debit',
    openingDebit: 0,
    openingCredit: 0,
    status: 'Inactive',
    description: 'Deactivated legacy suspense account — posting is blocked by accounting engine',
  },
];

/**
 * Generates a realistic, internally consistent Indian enterprise dataset for Orane Enterprises
 * with 40+ unique financial transactions posted exclusively through the centralized Accounting Engine.
 */
export function buildSeedDatabase(): AccountingDatabase {
  const db: AccountingDatabase = {
    settings: {
      companyCode: 'ORAN-1000',
      companyName: 'Orane Enterprises Pvt. Ltd.',
      fiscalYear: 'FY 2026-27',
      fiscalYearStart: '2026-04-01',
      fiscalYearEnd: '2027-03-31',
      currency: 'INR',
      currencySymbol: '₹',
      dateFormat: 'DD-MM-YYYY',
      accountingMethod: 'Accrual (Double-Entry)',
      headquarters: 'MG Road, Bengaluru, Karnataka 560001, India',
      gstin: '29AABCO4821F1Z7',
      cin: 'U72900KA2021PTC149832',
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
    accounts: INITIAL_ACCOUNTS.map((a) => ({ ...a })),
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

  // 1. Seed 5 Core Departments / Cost Centres
  const ccFin = createCostCentre(db, {
    code: 'CC-FIN-100',
    name: 'Corporate Finance & Treasury',
    department: 'Finance',
    manager: 'Ananya Deshmukh',
    annualBudget: 450000,
    description: 'Statutory audit, financial reporting, treasury, and tax compliance',
  });
  const ccHR = createCostCentre(db, {
    code: 'CC-HR-200',
    name: 'People & Talent Operations',
    department: 'Human Resources',
    manager: 'Rajeshwari Iyer',
    annualBudget: 350000,
    description: 'Talent acquisition, learning & development, and employee benefits administration',
  });
  const ccMkt = createCostCentre(db, {
    code: 'CC-MKT-300',
    name: 'Brand & Digital Marketing',
    department: 'Marketing',
    manager: 'Vikramaditya Menon',
    annualBudget: 400000,
    description: 'Digital acquisition campaigns, enterprise events, and collateral',
  });
  const ccOps = createCostCentre(db, {
    code: 'CC-OPS-400',
    name: 'Enterprise Delivery & Operations',
    department: 'Operations',
    manager: 'Siddharth Kulkarni',
    annualBudget: 950000,
    description: 'Cloud infrastructure, implementation delivery, and client support operations',
  });
  const ccAdm = createCostCentre(db, {
    code: 'CC-ADM-500',
    name: 'Facilities & General Administration',
    department: 'Administration',
    manager: 'Prakash Narayan',
    annualBudget: 650000,
    description: 'Bengaluru headquarters lease, utilities, security, and office supplies',
  });

  // 2. Seed Opening Capitalization & Initial Assets (FY 2026-27 Opening Entry)
  createJournalEntry(db, {
    postingDate: '2026-04-01',
    documentDate: '2026-04-01',
    referenceNumber: 'CAP-FY2627-001',
    description: 'Opening Capitalization & Asset Bring-Forward for FY 2026-27',
    createdBy: 'Finance Manager',
    status: 'Posted',
    module: 'GL',
    transactionType: 'Opening Entry',
    lines: [
      { accountCode: '1001', debit: 2200000, credit: 0, narration: 'Opening HDFC Bank corporate balance' },
      { accountCode: '1002', debit: 850000, credit: 0, narration: 'Opening ICICI Bank collections balance' },
      { accountCode: '1010', debit: 50000, credit: 0, narration: 'Opening office petty cash float' },
      { accountCode: '1500', debit: 420000, credit: 0, narration: 'IT equipment & servers carried forward' },
      { accountCode: '1510', debit: 180000, credit: 0, narration: 'Office furniture & fixtures carried forward' },
      { accountCode: '2300', debit: 0, credit: 500000, narration: 'SBI Working Capital Term Loan carried forward' },
      { accountCode: '3001', debit: 0, credit: 2500000, narration: 'Paid-up equity share capital' },
      { accountCode: '3100', debit: 0, credit: 700000, narration: 'Retained earnings brought forward' },
    ],
  });

  // 3. Seed 6 Realistic Synthetic Indian Vendors
  const vMeera = createVendor(db, {
    name: 'Meera Cloud Technologies Pvt. Ltd.',
    contactNumber: '+91 80 4125 8900',
    email: 'billing@meeracloud.in',
    address: 'Outer Ring Road, Bellandur, Bengaluru, Karnataka 560103',
    gstin: '29AABCM4512K1Z4',
    openingBalance: 0,
    paymentTerms: 'Net 30',
  });
  const vKaveri = createVendor(db, {
    name: 'Kaveri Commercial Spaces LLP',
    contactNumber: '+91 80 2558 4310',
    email: 'accounts@kaverispaces.in',
    address: 'Residency Road, Ashok Nagar, Bengaluru, Karnataka 560025',
    gstin: '29AADFK8821P1Z2',
    openingBalance: 0,
    paymentTerms: 'Net 15',
  });
  const vZenith = createVendor(db, {
    name: 'Zenith Digital Media Works',
    contactNumber: '+91 22 6184 2210',
    email: 'finance@zenithmedia.in',
    address: 'Lower Parel, Senapati Bapat Marg, Mumbai, Maharashtra 400013',
    gstin: '27AABCZ3190M1Z8',
    openingBalance: 0,
    paymentTerms: 'Net 30',
  });
  const vDeccan = createVendor(db, {
    name: 'Deccan Office Solutions Pvt. Ltd.',
    contactNumber: '+91 40 2311 7745',
    email: 'receivables@deccanoffice.in',
    address: 'HITEC City, Madhapur, Hyderabad, Telangana 500081',
    gstin: '36AABCD6745R1Z1',
    openingBalance: 0,
    paymentTerms: 'Net 30',
  });
  const vNair = createVendor(db, {
    name: 'Nair & Associates Chartered Accountants',
    contactNumber: '+91 484 236 9021',
    email: 'billing@nairca.in',
    address: 'MG Road, Ernakulam, Kochi, Kerala 682016',
    gstin: '32AABFN2109L1Z6',
    openingBalance: 0,
    paymentTerms: 'Net 45',
  });
  const vSurya = createVendor(db, {
    name: 'Surya Corporate Mobility & Logistics',
    contactNumber: '+91 20 2612 5509',
    email: 'invoicing@suryalogistics.in',
    address: 'Shivajinagar, Pune, Maharashtra 411005',
    gstin: '27AABCS9041D1Z3',
    openingBalance: 0,
    paymentTerms: 'Net 30',
  });

  // 4. Seed 5 Realistic Synthetic Indian Customers
  const cBharati = createCustomer(db, {
    name: 'Bharati Precision Engineering Ltd.',
    contactNumber: '+91 20 2747 9012',
    email: 'ap@bharatiprecision.in',
    address: 'Pimpri Industrial Estate, Pune, Maharashtra 411018',
    gstin: '27AABCB7712N1Z9',
    openingBalance: 0,
    creditLimit: 1800000,
  });
  const cNavrang = createCustomer(db, {
    name: 'Navrang Retail Holdings Pvt. Ltd.',
    contactNumber: '+91 22 4092 3100',
    email: 'finance@navrangretail.in',
    address: 'Bandra Kurla Complex, Mumbai, Maharashtra 400051',
    gstin: '27AABCN5381F1Z5',
    openingBalance: 0,
    creditLimit: 1500000,
  });
  const cIndraprastha = createCustomer(db, {
    name: 'Indraprastha MedTech Systems',
    contactNumber: '+91 124 468 1900',
    email: 'accounts@indraprasthamedtech.in',
    address: 'Cyber City, DLF Phase II, Gurugram, Haryana 122002',
    gstin: '06AABCI1924E1Z7',
    openingBalance: 0,
    creditLimit: 1200000,
  });
  const cCoromandel = createCustomer(db, {
    name: 'Coromandel Agro Exports Ltd.',
    contactNumber: '+91 44 2815 6200',
    email: 'payments@coromandelagro.in',
    address: 'Nungambakkam High Road, Chennai, Tamil Nadu 600034',
    gstin: '33AABCC8432H1Z1',
    openingBalance: 0,
    creditLimit: 1000000,
  });
  const cVindhya = createCustomer(db, {
    name: 'Vindhya Logistics Network Pvt. Ltd.',
    contactNumber: '+91 79 2656 4410',
    email: 'treasury@vindhyalogistics.in',
    address: 'SG Highway, Bodakdev, Ahmedabad, Gujarat 380054',
    gstin: '24AABCV3619J1Z4',
    openingBalance: 0,
    creditLimit: 1000000,
  });

  // 5. Seed Vendor Invoices & Payments across Apr–Dec 2026 (covering all Ageing brackets: 0-30, 31-60, 61-90, >90)
  const vi1 = createVendorInvoice(db, {
    invoiceNumber: 'MCT/26-27/041',
    vendorId: vMeera.id,
    invoiceDate: '2026-06-15',
    dueDate: '2026-07-15',
    expenseAccountCode: '5001',
    costCentreId: ccOps.id,
    invoiceAmount: 240000,
    taxAmount: 43200,
    description: 'Q1 Cloud Infrastructure & Managed Kubernetes Cluster Hosting',
    createdBy: 'Accounts Payable Executive',
  });
  recordVendorPayment(db, {
    invoiceId: vi1.invoice.id,
    paymentDate: '2026-07-10',
    amount: 283200,
    bankAccountCode: '1001',
    paymentReference: 'NEFT-HDFC-26071001',
    paymentMode: 'NEFT',
    notes: 'Full settlement of Q1 cloud hosting invoice',
    createdBy: 'Accounts Payable Executive',
  });

  const vi2 = createVendorInvoice(db, {
    invoiceNumber: 'KCS/26-27/112',
    vendorId: vKaveri.id,
    invoiceDate: '2026-07-01',
    dueDate: '2026-07-16',
    expenseAccountCode: '6002',
    costCentreId: ccAdm.id,
    invoiceAmount: 185000,
    taxAmount: 33300,
    description: 'Corporate Office Lease & Facility Maintenance — Q2 Bengaluru HQ',
    createdBy: 'Accounts Payable Executive',
  });
  recordVendorPayment(db, {
    invoiceId: vi2.invoice.id,
    paymentDate: '2026-07-14',
    amount: 218300,
    bankAccountCode: '1001',
    paymentReference: 'RTGS-HDFC-26071402',
    paymentMode: 'RTGS',
    notes: 'Rent paid on schedule',
    createdBy: 'Accounts Payable Executive',
  });

  // >90 days ageing vendor invoice (Overdue, Unpaid)
  createVendorInvoice(db, {
    invoiceNumber: 'ZDM/26-27/088',
    vendorId: vZenith.id,
    invoiceDate: '2026-08-18',
    dueDate: '2026-09-17',
    expenseAccountCode: '6003',
    costCentreId: ccMkt.id,
    invoiceAmount: 165000,
    taxAmount: 29700,
    description: 'Enterprise ERP Summit Sponsorship & LinkedIn Demand Campaign',
    createdBy: 'Accounts Payable Executive',
  });

  // 61-90 days ageing vendor invoice (Partially Paid)
  const vi4 = createVendorInvoice(db, {
    invoiceNumber: 'MCT/26-27/109',
    vendorId: vMeera.id,
    invoiceDate: '2026-09-20',
    dueDate: '2026-10-20',
    expenseAccountCode: '5001',
    costCentreId: ccOps.id,
    invoiceAmount: 210000,
    taxAmount: 37800,
    description: 'Q2 Production Cloud Hosting & Disaster Recovery Storage',
    createdBy: 'Accounts Payable Executive',
  });
  recordVendorPayment(db, {
    invoiceId: vi4.invoice.id,
    paymentDate: '2026-10-18',
    amount: 147800,
    bankAccountCode: '1001',
    paymentReference: 'NEFT-HDFC-26101803',
    paymentMode: 'NEFT',
    notes: 'Partial tranche 1 settled; balance ₹1,00,000 scheduled next cycle',
    createdBy: 'Accounts Payable Executive',
  });

  // 31-60 days ageing vendor invoice (Overdue, Unpaid)
  createVendorInvoice(db, {
    invoiceNumber: 'NAC/26-27/034',
    vendorId: vNair.id,
    invoiceDate: '2026-10-12',
    dueDate: '2026-11-26',
    expenseAccountCode: '6005',
    costCentreId: ccFin.id,
    invoiceAmount: 135000,
    taxAmount: 24300,
    description: 'Mid-Year Statutory Audit & GST Reconciliation Retainer',
    createdBy: 'Accounts Payable Executive',
  });

  // 31-60 days ageing vendor invoice (Partially Paid)
  const vi6 = createVendorInvoice(db, {
    invoiceNumber: 'DOS/26-27/215',
    vendorId: vDeccan.id,
    invoiceDate: '2026-10-28',
    dueDate: '2026-11-27',
    expenseAccountCode: '6004',
    costCentreId: ccOps.id,
    invoiceAmount: 95000,
    taxAmount: 17100,
    description: 'Annual Enterprise Productivity & Security Software Renewals',
    createdBy: 'Accounts Payable Executive',
  });
  recordVendorPayment(db, {
    invoiceId: vi6.invoice.id,
    paymentDate: '2026-11-15',
    amount: 62100,
    bankAccountCode: '1002',
    paymentReference: 'NEFT-ICIC-26111504',
    paymentMode: 'NEFT',
    notes: 'Partial settlement of IT renewal bill',
    createdBy: 'Accounts Payable Executive',
  });

  // 0-30 days ageing vendor invoices (Current, Unpaid)
  createVendorInvoice(db, {
    invoiceNumber: 'KCS/26-27/289',
    vendorId: vKaveri.id,
    invoiceDate: '2026-11-22',
    dueDate: '2026-12-15',
    expenseAccountCode: '6002',
    costCentreId: ccAdm.id,
    invoiceAmount: 195000,
    taxAmount: 35100,
    description: 'Corporate Office Lease & Facility Maintenance — Q3 Bengaluru HQ',
    createdBy: 'Accounts Payable Executive',
  });

  createVendorInvoice(db, {
    invoiceNumber: 'SCL/26-27/076',
    vendorId: vSurya.id,
    invoiceDate: '2026-11-28',
    dueDate: '2026-12-28',
    expenseAccountCode: '6008',
    costCentreId: ccOps.id,
    invoiceAmount: 68000,
    taxAmount: 12240,
    description: 'Field Hardware Deployment Logistics & Regional Courier Services',
    createdBy: 'Accounts Payable Executive',
  });

  // 6. Seed Customer Invoices & Receipts across May–Dec 2026 (all Ageing brackets populated)
  const ci1 = createCustomerInvoice(db, {
    invoiceNumber: 'ORANE/26-27/001',
    customerId: cBharati.id,
    invoiceDate: '2026-05-18',
    dueDate: '2026-06-17',
    description: 'SAP FICO Blueprinting & Enterprise Finance Architecture Consulting',
    revenueAccountCode: '4001',
    invoiceAmount: 780000,
    taxAmount: 140400,
    createdBy: 'Accounts Receivable Executive',
  });
  recordCustomerReceipt(db, {
    invoiceId: ci1.invoice.id,
    receiptDate: '2026-06-12',
    amount: 920400,
    bankAccountCode: '1002',
    receiptReference: 'RTGS-BPE-26061201',
    paymentMode: 'RTGS',
    notes: 'Full payment received against Milestone 1',
    createdBy: 'Accounts Receivable Executive',
  });

  const ci2 = createCustomerInvoice(db, {
    invoiceNumber: 'ORANE/26-27/002',
    customerId: cNavrang.id,
    invoiceDate: '2026-07-08',
    dueDate: '2026-08-07',
    description: 'Retail ERP Treasury Module Implementation & Data Migration',
    revenueAccountCode: '4002',
    invoiceAmount: 640000,
    taxAmount: 115200,
    createdBy: 'Accounts Receivable Executive',
  });
  recordCustomerReceipt(db, {
    invoiceId: ci2.invoice.id,
    receiptDate: '2026-08-04',
    amount: 755200,
    bankAccountCode: '1001',
    receiptReference: 'NEFT-NRH-26080402',
    paymentMode: 'NEFT',
    notes: 'Full realization received into HDFC Bank',
    createdBy: 'Accounts Receivable Executive',
  });

  // >90 days ageing customer invoice (Overdue, Partially Paid)
  const ci3 = createCustomerInvoice(db, {
    invoiceNumber: 'ORANE/26-27/003',
    customerId: cIndraprastha.id,
    invoiceDate: '2026-08-22',
    dueDate: '2026-09-21',
    description: 'Healthcare Financial Controls & Compliance Reporting Suite',
    revenueAccountCode: '4002',
    invoiceAmount: 520000,
    taxAmount: 93600,
    createdBy: 'Accounts Receivable Executive',
  });
  recordCustomerReceipt(db, {
    invoiceId: ci3.invoice.id,
    receiptDate: '2026-09-25',
    amount: 313600,
    bankAccountCode: '1002',
    receiptReference: 'NEFT-IMS-26092503',
    paymentMode: 'NEFT',
    notes: 'Partial receipt; ₹3,00,000 overdue follow-up active',
    createdBy: 'Accounts Receivable Executive',
  });

  // 61-90 days ageing customer invoice (Overdue, Unpaid)
  createCustomerInvoice(db, {
    invoiceNumber: 'ORANE/26-27/004',
    customerId: cCoromandel.id,
    invoiceDate: '2026-09-24',
    dueDate: '2026-10-24',
    description: 'Annual Maintenance Contract & Cost Accounting Analytics Support',
    revenueAccountCode: '4003',
    invoiceAmount: 360000,
    taxAmount: 64800,
    createdBy: 'Accounts Receivable Executive',
  });

  // 31-60 days ageing customer invoice (Partially Paid)
  const ci5 = createCustomerInvoice(db, {
    invoiceNumber: 'ORANE/26-27/005',
    customerId: cBharati.id,
    invoiceDate: '2026-10-16',
    dueDate: '2026-11-15',
    description: 'Phase 2 Controlling & Profitability Analysis (CO-PA) Rollout',
    revenueAccountCode: '4001',
    invoiceAmount: 690000,
    taxAmount: 124200,
    createdBy: 'Accounts Receivable Executive',
  });
  recordCustomerReceipt(db, {
    invoiceId: ci5.invoice.id,
    receiptDate: '2026-11-12',
    amount: 514200,
    bankAccountCode: '1002',
    receiptReference: 'RTGS-BPE-26111204',
    paymentMode: 'RTGS',
    notes: 'First tranche collected; ₹3,00,000 balance pending sign-off',
    createdBy: 'Accounts Receivable Executive',
  });

  // 0-30 days ageing customer invoices (Current)
  const ci6 = createCustomerInvoice(db, {
    invoiceNumber: 'ORANE/26-27/006',
    customerId: cVindhya.id,
    invoiceDate: '2026-11-18',
    dueDate: '2026-12-18',
    description: 'Multi-Branch Accounts Payable Automation & Bank Reconciliation',
    revenueAccountCode: '4002',
    invoiceAmount: 540000,
    taxAmount: 97200,
    createdBy: 'Accounts Receivable Executive',
  });
  recordCustomerReceipt(db, {
    invoiceId: ci6.invoice.id,
    receiptDate: '2026-11-29',
    amount: 237200,
    bankAccountCode: '1001',
    receiptReference: 'IMPS-VLN-26112905',
    paymentMode: 'IMPS',
    notes: 'Advance milestone receipt',
    createdBy: 'Accounts Receivable Executive',
  });

  createCustomerInvoice(db, {
    invoiceNumber: 'ORANE/26-27/007',
    customerId: cNavrang.id,
    invoiceDate: '2026-11-27',
    dueDate: '2026-12-27',
    description: 'Q3 Managed ERP Support & Quarterly Financial Close Advisory',
    revenueAccountCode: '4003',
    invoiceAmount: 410000,
    taxAmount: 73800,
    createdBy: 'Accounts Receivable Executive',
  });

  // 7. Seed Cost Centre Expenses across all 5 Departments (Marketing intentionally exceeds budget for Decision Support)
  recordCostCentreExpense(db, {
    date: '2026-08-05',
    costCentreId: ccMkt.id,
    expenseCategory: 'Digital Advertising',
    expenseAccountCode: '6003',
    creditAccountCode: '1001',
    description: 'Q2 Performance Search & Enterprise Lead Generation Campaigns',
    amount: 145000,
    referenceNumber: 'MKT-CAMP-2608',
    createdBy: 'Management Accountant',
  });
  recordCostCentreExpense(db, {
    date: '2026-11-10',
    costCentreId: ccMkt.id,
    expenseCategory: 'Trade Exhibition & Brand Summit',
    expenseAccountCode: '6003',
    creditAccountCode: '1001',
    description: 'Bengaluru FinTech & ERP Expo Pavilion & Print Collateral',
    amount: 120000,
    referenceNumber: 'MKT-EXPO-2611',
    createdBy: 'Management Accountant',
  });
  recordCostCentreExpense(db, {
    date: '2026-09-14',
    costCentreId: ccHR.id,
    expenseCategory: 'Training & Certification',
    expenseAccountCode: '6006',
    creditAccountCode: '1001',
    description: 'SAP Finance Academy Certification & Technical Upskilling Batch',
    amount: 195000,
    referenceNumber: 'HR-TRN-2609',
    createdBy: 'Management Accountant',
  });
  recordCostCentreExpense(db, {
    date: '2026-11-04',
    costCentreId: ccHR.id,
    expenseCategory: 'Recruitment & Onboarding',
    expenseAccountCode: '6006',
    creditAccountCode: '1001',
    description: 'Campus Hiring Drive & Consultant Onboarding Expenses',
    amount: 112000,
    referenceNumber: 'HR-REC-2611',
    createdBy: 'Management Accountant',
  });
  recordCostCentreExpense(db, {
    date: '2026-10-06',
    costCentreId: ccFin.id,
    expenseCategory: 'Tax & Regulatory Filing',
    expenseAccountCode: '6005',
    creditAccountCode: '1001',
    description: 'ROC Annual Filing, Transfer Pricing Review & Tax Software',
    amount: 118000,
    referenceNumber: 'FIN-TAX-2610',
    createdBy: 'Management Accountant',
  });
  recordCostCentreExpense(db, {
    date: '2026-11-19',
    costCentreId: ccAdm.id,
    expenseCategory: 'Power & Utilities',
    expenseAccountCode: '6007',
    creditAccountCode: '1001',
    description: 'Electricity, DG Backup Fuel, Security & Office Housekeeping (Oct–Nov)',
    amount: 142000,
    referenceNumber: 'ADM-UTL-2611',
    createdBy: 'Management Accountant',
  });
  recordCostCentreExpense(db, {
    date: '2026-10-22',
    costCentreId: ccOps.id,
    expenseCategory: 'Subcontractor Delivery',
    expenseAccountCode: '5002',
    creditAccountCode: '1001',
    description: 'Specialized ABAP & Integration Subcontractor Milestone Payout',
    amount: 215000,
    referenceNumber: 'OPS-SUB-2610',
    createdBy: 'Management Accountant',
  });

  // 8. Seed Additional General Ledger Journal Entries (Payroll, Interest Income, Bank Charges, Asset Purchase, plus 1 Draft Entry)
  createJournalEntry(db, {
    postingDate: '2026-08-31',
    documentDate: '2026-08-31',
    referenceNumber: 'PAYROLL-AUG-2026',
    description: 'Monthly Employee Payroll Disbursement — August 2026',
    createdBy: 'Accountant',
    status: 'Posted',
    module: 'GL',
    transactionType: 'Journal Entry',
    lines: [
      { accountCode: '6001', debit: 485000, credit: 0, narration: 'Gross staff salaries & employer PF — Aug 2026' },
      { accountCode: '1001', debit: 0, credit: 485000, narration: 'Payroll disbursed via HDFC corporate banking' },
    ],
  });

  createJournalEntry(db, {
    postingDate: '2026-10-31',
    documentDate: '2026-10-31',
    referenceNumber: 'PAYROLL-OCT-2026',
    description: 'Monthly Employee Payroll Disbursement — October 2026',
    createdBy: 'Accountant',
    status: 'Posted',
    module: 'GL',
    transactionType: 'Journal Entry',
    lines: [
      { accountCode: '6001', debit: 510000, credit: 0, narration: 'Gross staff salaries & employer PF — Oct 2026' },
      { accountCode: '1001', debit: 0, credit: 510000, narration: 'Payroll disbursed via HDFC corporate banking' },
    ],
  });

  createJournalEntry(db, {
    postingDate: '2026-11-30',
    documentDate: '2026-11-30',
    referenceNumber: 'PAYROLL-NOV-2026',
    description: 'Monthly Employee Payroll Accrual — November 2026',
    createdBy: 'Accountant',
    status: 'Posted',
    module: 'GL',
    transactionType: 'Journal Entry',
    lines: [
      { accountCode: '6001', debit: 525000, credit: 0, narration: 'Accrued salaries & benefits — Nov 2026' },
      { accountCode: '2200', debit: 0, credit: 525000, narration: 'Salaries payable recognized under accrual basis' },
    ],
  });

  createJournalEntry(db, {
    postingDate: '2026-11-25',
    documentDate: '2026-11-25',
    referenceNumber: 'TREASURY-INT-Q3',
    description: 'Quarterly Fixed Deposit Interest Credited & Term Loan Finance Charges',
    createdBy: 'Finance Manager',
    status: 'Posted',
    module: 'GL',
    transactionType: 'Journal Entry',
    lines: [
      { accountCode: '1002', debit: 42500, credit: 0, narration: 'FD interest credited to ICICI Bank' },
      { accountCode: '4100', debit: 0, credit: 42500, narration: 'Other treasury interest income recognized' },
      { accountCode: '7001', debit: 18500, credit: 0, narration: 'SBI term loan quarterly interest & bank fees' },
      { accountCode: '1001', debit: 0, credit: 18500, narration: 'Finance charges auto-debited from HDFC Bank' },
    ],
  });

  // One Draft Journal Entry ready for review/edit/posting in GL module
  createJournalEntry(db, {
    postingDate: '2026-12-04',
    documentDate: '2026-12-04',
    referenceNumber: 'DRAFT-PROV-DEC26',
    description: 'Draft Provision for Q3 IT Equipment Depreciation & Audit Accrual',
    createdBy: 'Accountant',
    status: 'Draft',
    module: 'GL',
    transactionType: 'Journal Entry',
    lines: [
      {
        accountCode: '6005',
        debit: 35000,
        credit: 0,
        costCentreId: ccFin.id,
        narration: 'Estimated Q3 statutory review provision',
      },
      {
        accountCode: '2200',
        debit: 0,
        credit: 35000,
        narration: 'Accrued audit fees payable',
      },
    ],
  });

  // 9. Seed Q1 FY 2026-27 GSTR-3B Return Settlement (ITC offset + PMT-06 Cash Challan)
  recordGstSettlement(db, {
    returnPeriod: 'Q1 FY 2026-27 (Apr–Jun 2026)',
    settlementDate: '2026-07-20',
    outputGstSettled: 140400,
    itcUtilized: 43200,
    bankAccountCode: '1001',
    challanNumber: 'PMT06-29-26072001',
    notes: 'Q1 GSTR-3B filed on GST Portal; Input Tax Credit offset + net IGST cash remitted via HDFC Bank',
    createdBy: 'Finance Manager',
  });

  refreshAllInvoiceStatuses(db);
  return db;
}
