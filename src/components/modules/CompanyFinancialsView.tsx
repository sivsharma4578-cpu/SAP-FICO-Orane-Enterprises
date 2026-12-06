import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFico } from '../../context/FicoContext';
import { ficoApi } from '../../services/api';
import type { RealCompanyFinancials } from '../../types/fico';
import { downloadCSV, round2 } from '../../utils/format';
import { computeAccountBalances, computeBalanceSheet, computeProfitAndLoss } from '../../utils/reportsEngine';
import { ErrorBanner, PageHeaderBand, UnderlineTabs } from '../ui/FioriPrimitives';

type MarketTab = 'statements' | 'benchmark' | 'sources';

const QUICK_COMPANIES = [
  { label: 'TCS (NSE: TCS)', query: 'Tata Consultancy Services TCS NSE' },
  { label: 'Infosys (NSE: INFY)', query: 'Infosys Limited INFY NSE' },
  { label: 'Reliance Industries', query: 'Reliance Industries Limited NSE RELIANCE' },
  { label: 'Wipro (NSE: WIPRO)', query: 'Wipro Limited NSE WIPRO' },
  { label: 'Tata Motors', query: 'Tata Motors Limited NSE TATAMOTORS' },
  { label: 'HCLTech', query: 'HCL Technologies NSE HCLTECH' },
  { label: 'ITC Limited', query: 'ITC Limited NSE ITC' },
  { label: 'Microsoft (NASDAQ)', query: 'Microsoft Corporation MSFT' },
];

function formatCr(val: number): string {
  const num = Number(val) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Cr`;
}

export function CompanyFinancialsView() {
  const { db, activeRole, applyServerData, setActiveSection, notify } = useFico();
  const [query, setQuery] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [profile, setProfile] = useState<RealCompanyFinancials | null>(null);
  const [recentProfiles, setRecentProfiles] = useState<RealCompanyFinancials[]>([]);
  const [tab, setTab] = useState<MarketTab>('statements');
  const [importing, setImporting] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const currentLedgerBenchmark = useMemo(() => {
    if (!db) return null;
    const pnl = computeProfitAndLoss(db, db.settings.fiscalYearStart, db.settings.fiscalYearEnd);
    const bs = computeBalanceSheet(db, db.settings.fiscalYearEnd);
    const balances = computeAccountBalances(db);
    const cash = round2(
      db.accounts
        .filter((a) => a.subType === 'Bank' || a.subType === 'Cash')
        .reduce((sum, a) => sum + (balances[a.code]?.balance || 0), 0)
    );
    const opMarginPct = pnl.totalRevenue > 0 ? (pnl.operatingProfit / pnl.totalRevenue) * 100 : 0;
    const roePct = bs.totalEquity > 0 ? (pnl.netProfitBeforeTax / bs.totalEquity) * 100 : 0;
    const cashToAssetsPct = bs.totalAssets > 0 ? (cash / bs.totalAssets) * 100 : 0;
    return {
      companyName: db.settings.companyName,
      companyCode: db.settings.companyCode,
      grossMarginPct: round2(pnl.grossMarginPct),
      operatingMarginPct: round2(opMarginPct),
      netMarginPct: round2(pnl.netProfitMarginPct),
      roePct: round2(roePct),
      cashToAssetsPct: round2(cashToAssetsPct),
    };
  }, [db]);

  if (!db) return null;

  const isCustomCompanyLoaded = db.settings.companyCode !== 'ORAN-1000';

  const handleFetchCompany = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q || fetching) return;
    if (overrideQuery) setQuery(overrideQuery);
    setFetchError(null);
    setFetching(true);
    try {
      const res = await ficoApi.fetchRealCompanyFinancials(q);
      setProfile(res.profile);
      setTab('statements');
      setRecentProfiles((prev) => {
        const filtered = prev.filter(
          (p) => p.ticker.toLowerCase() !== res.profile.ticker.toLowerCase()
        );
        return [res.profile, ...filtered].slice(0, 5);
      });
      notify(
        'success',
        `Fetched ${res.profile.companyName}`,
        `Retrieved web-grounded ${res.profile.fiscalYear} financial statements (${res.profile.sources.length} sources).`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to fetch real company financial statements.';
      setFetchError(msg);
      notify('error', 'Financial Fetch Failed', msg);
    } finally {
      setFetching(false);
    }
  };

  const handleLoadIntoLedger = async () => {
    if (!profile || importing) return;
    setImporting(true);
    setFetchError(null);
    try {
      const res = await ficoApi.importRealCompanyLedger(profile, activeRole);
      applyServerData(res.data);
      notify(
        'success',
        `Loaded ${profile.companyName} Into SAP FICO`,
        `Company Code ${res.data.settings.companyCode} is now active across Dashboard, GL, AP, AR, Cost Centres & Reports.`
      );
      setActiveSection('dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load company into SAP FICO ledger.';
      setFetchError(msg);
      notify('error', 'Import Failed', msg);
    } finally {
      setImporting(false);
    }
  };

  const handleRestoreOrane = async () => {
    if (restoring) return;
    setRestoring(true);
    try {
      const res = await ficoApi.resetDemoData();
      applyServerData(res.data);
      notify(
        'success',
        'Restored Orane Enterprises (ORAN-1000)',
        'Returned live SAP FICO Ledger 0L to the initial Orane Enterprises demonstration dataset.'
      );
    } catch (err) {
      notify(
        'error',
        'Restore Failed',
        err instanceof Error ? err.message : 'Unable to restore Orane Enterprises dataset.'
      );
    } finally {
      setRestoring(false);
    }
  };

  const handleExportProfileCsv = () => {
    if (!profile) return;
    downloadCSV(
      `${profile.ticker.toLowerCase()}_real_financials.csv`,
      ['Metric', 'Value', 'Unit / Notes'],
      [
        ['Company Name', profile.companyName, `${profile.exchange}: ${profile.ticker}`],
        ['Fiscal Year', profile.fiscalYear, profile.sector],
        ['Market Capitalization', profile.marketCapInrCr.toFixed(2), 'INR Crores'],
        ['Annual Revenue', profile.revenueInrCr.toFixed(2), 'INR Crores'],
        ['Cost of Revenue', profile.costOfRevenueInrCr.toFixed(2), 'INR Crores'],
        ['Gross Profit', profile.grossProfitInrCr.toFixed(2), `${profile.grossMarginPct.toFixed(1)}% margin`],
        ['Operating Profit (EBIT/EBITDA)', profile.operatingProfitInrCr.toFixed(2), `${profile.operatingMarginPct.toFixed(1)}% margin`],
        ['Net Profit (PAT)', profile.netProfitInrCr.toFixed(2), `${profile.netMarginPct.toFixed(1)}% margin`],
        ['Total Assets', profile.totalAssetsInrCr.toFixed(2), 'INR Crores'],
        ['Cash & Bank Equivalents', profile.cashAndBankInrCr.toFixed(2), 'INR Crores'],
        ['Trade Receivables', profile.receivablesInrCr.toFixed(2), 'INR Crores'],
        ['Fixed Assets / PP&E', profile.fixedAssetsInrCr.toFixed(2), 'INR Crores'],
        ['Total Liabilities', profile.totalLiabilitiesInrCr.toFixed(2), 'INR Crores'],
        ['Trade Payables', profile.payablesInrCr.toFixed(2), 'INR Crores'],
        ['Total Debt', profile.totalDebtInrCr.toFixed(2), `Debt/Equity ${profile.debtToEquity.toFixed(2)}x`],
        ['Shareholders Equity', profile.shareholdersEquityInrCr.toFixed(2), `ROE ${profile.roePct.toFixed(1)}%`],
      ]
    );
  };

  const realCashToAssetsPct =
    profile && profile.totalAssetsInrCr > 0
      ? round2((profile.cashAndBankInrCr / profile.totalAssetsInrCr) * 100)
      : 0;

  return (
    <div className="space-y-5">
      <PageHeaderBand
        tcodes={['MKT1', 'F.01']}
        breadcrumb={`Market Intelligence · Real-World Company Financials · Active CoCd ${db.settings.companyCode}`}
        title="Live Company Financials & SAP Ledger Loader"
        subtitle="Fetch real reported annual statements of any listed Indian or global company via live web search, benchmark against your books, or load directly into SAP FICO Ledger 0L."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {isCustomCompanyLoaded && (
              <button
                type="button"
                onClick={handleRestoreOrane}
                disabled={restoring}
                className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {restoring ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5 text-[#006CE0]" />
                )}
                <span>Restore Orane Enterprises</span>
              </button>
            )}
            {profile && (
              <>
                <button
                  type="button"
                  onClick={handleExportProfileCsv}
                  className="px-3.5 py-2 text-xs font-medium text-[#152232] bg-white border border-[#DDE2E8] hover:bg-[#F4F6F9] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadIntoLedger}
                  disabled={importing}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {importing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Database className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {importing ? 'Loading SAP Ledger...' : `Load ${profile.ticker} Into Live Ledger`}
                  </span>
                </button>
              </>
            )}
          </div>
        }
        kpis={
          profile
            ? [
                {
                  label: `Annual Revenue (${profile.fiscalYear})`,
                  value: formatCr(profile.revenueInrCr),
                  subtext: `Gross Margin ${profile.grossMarginPct.toFixed(1)}% · ${profile.ticker}`,
                },
                {
                  label: 'Net Profit (PAT)',
                  value: formatCr(profile.netProfitInrCr),
                  subtext: `Net Margin ${profile.netMarginPct.toFixed(1)}% · Op Margin ${profile.operatingMarginPct.toFixed(1)}%`,
                  tone: profile.netProfitInrCr >= 0 ? 'positive' : 'negative',
                },
                {
                  label: 'Total Assets',
                  value: formatCr(profile.totalAssetsInrCr),
                  subtext: `Equity ${formatCr(profile.shareholdersEquityInrCr)} · ROE ${profile.roePct.toFixed(1)}%`,
                },
                {
                  label: 'Cash & Bank Equivalents',
                  value: formatCr(profile.cashAndBankInrCr),
                  subtext:
                    profile.marketCapInrCr > 0
                      ? `Market Cap ${formatCr(profile.marketCapInrCr)}`
                      : `Debt/Equity ${profile.debtToEquity.toFixed(2)}x`,
                  tone: 'accent',
                },
              ]
            : undefined
        }
      />

      {/* Active Real Company Banner */}
      {isCustomCompanyLoaded && (
        <div className="bg-[#EBF4FF] border border-[#BBD9FB] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#0052B4]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              <strong>Active SAP FICO Ledger:</strong> {db.settings.companyName} (CoCd{' '}
              <span className="font-mono font-semibold">{db.settings.companyCode}</span>). All GL,
              AP, AR, Cost Centre, and Financial Reports are currently running on this company&apos;s
              reported figures.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('dashboard')}
            className="text-xs font-semibold text-[#006CE0] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>View Dashboard</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Real Company Search & Quick Pick Bar */}
      <div className="bg-white border border-[#DDE2E8] rounded-lg p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#152232]">
            <Globe className="w-4 h-4 text-[#006CE0]" />
            <span>Search Any Listed Company (NSE, BSE, NASDAQ, NYSE)</span>
          </div>
          <span className="text-[11px] text-[#5A6B7C]">
            Grounded via live web search · Values standardized in ₹ Crores (INR)
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleFetchCompany();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#6B7C8E] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={fetching}
              placeholder="Enter company name or stock ticker (e.g., TCS, Infosys, Reliance Industries, HDFC Bank, Apple)..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#DDE2E8] rounded-md focus:outline-none focus:border-[#006CE0] disabled:bg-[#F8FAFC]"
            />
          </div>
          <button
            type="submit"
            disabled={fetching || !query.trim()}
            className="px-4 py-2 text-xs font-medium text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {fetching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{fetching ? 'Fetching Live Filings...' : 'Fetch Real Financials'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5A6B7C] mr-1">
            Popular:
          </span>
          {QUICK_COMPANIES.map((c) => (
            <button
              key={c.label}
              type="button"
              disabled={fetching}
              onClick={() => void handleFetchCompany(c.query)}
              className="px-2.5 py-1 text-[11px] font-medium text-[#0052B4] bg-[#F2F7FE] border border-[#C6DDFB] hover:bg-[#DCEBFF] rounded transition-colors disabled:opacity-50 cursor-pointer"
            >
              {c.label}
            </button>
          ))}
        </div>

        {recentProfiles.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#EDF1F5]">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5A6B7C] mr-1">
              Recent Fetched:
            </span>
            {recentProfiles.map((rp) => (
              <button
                key={rp.ticker}
                type="button"
                onClick={() => setProfile(rp)}
                className={`px-2.5 py-1 text-[11px] rounded border transition-colors cursor-pointer ${
                  profile?.ticker === rp.ticker
                    ? 'bg-[#006CE0] text-white border-[#006CE0]'
                    : 'bg-white text-[#152232] border-[#DDE2E8] hover:bg-[#F4F6F9]'
                }`}
              >
                {rp.companyName} ({rp.ticker})
              </button>
            ))}
          </div>
        )}
      </div>

      <ErrorBanner message={fetchError} />

      {fetching && (
        <div className="bg-white border border-[#DDE2E8] rounded-lg p-10 text-center space-y-2.5">
          <Loader2 className="w-6 h-6 animate-spin text-[#006CE0] mx-auto" />
          <div className="text-sm font-semibold text-[#152232]">
            Searching Real Annual Filings &amp; Financial Statements...
          </div>
          <div className="text-xs text-[#5A6B7C]">
            Retrieving latest reported Revenue, PAT, Assets, Liabilities, Cash, and 3-year trend via
            live web search.
          </div>
        </div>
      )}

      {!fetching && !profile && (
        <div className="bg-white border border-[#DDE2E8] rounded-lg p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-lg bg-[#EBF4FF] text-[#006CE0] flex items-center justify-center mx-auto">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-[#152232]">
            Fetch Any Real Company&apos;s Financials in One Click
          </div>
          <p className="text-xs text-[#5A6B7C] max-w-xl mx-auto leading-relaxed">
            Pick a listed company above (such as TCS, Infosys, Reliance Industries, or Microsoft) or
            search any stock ticker. You can inspect its live Income Statement &amp; Balance Sheet,
            compare its margins against Orane Enterprises, or load its financials directly into the
            entire SAP FICO General Ledger.
          </p>
        </div>
      )}

      {!fetching && profile && (
        <div className="space-y-5">
          {/* Profile Metadata Banner */}
          <div className="bg-white border border-[#DDE2E8] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-[#006CE0] bg-[#EBF4FF] px-2 py-0.5 rounded">
                  {profile.exchange}: {profile.ticker}
                </span>
                <span className="text-xs text-[#5A6B7C]">
                  {profile.sector} · {profile.headquarters} · {profile.fiscalYear}
                </span>
              </div>
              <h2 className="text-base font-bold text-[#152232]">{profile.companyName}</h2>
              <p className="text-xs text-[#2D3E50] leading-relaxed max-w-3xl">
                {profile.executiveSummary}
              </p>
              <div className="text-[11px] text-[#5A6B7C] pt-1">{profile.currencyNote}</div>
            </div>
            <div className="shrink-0 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleLoadIntoLedger}
                disabled={importing}
                className="px-4 py-2.5 text-xs font-semibold text-white bg-[#006CE0] hover:bg-[#0058B8] rounded-md inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {importing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Database className="w-4 h-4" />
                )}
                <span>
                  {importing
                    ? 'Building Balanced Ledger...'
                    : 'Load Into Live SAP FICO Ledger'}
                </span>
              </button>
              <div className="text-[10px] text-[#5A6B7C] text-center">
                Reconciles GL, AP, AR &amp; Cost Centres · Restore Orane anytime
              </div>
            </div>
          </div>

          <UnderlineTabs<MarketTab>
            activeTab={tab}
            onChange={setTab}
            tabs={[
              { id: 'statements', label: 'Income Statement, Balance Sheet & 3Y Trend' },
              { id: 'benchmark', label: `Benchmark vs ${db.settings.companyCode}` },
              { id: 'sources', label: `Verified Web Sources (${profile.sources.length})` },
            ]}
          />

          {/* TAB 1: STATEMENTS & 3-YEAR CHART */}
          {tab === 'statements' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Income Statement Table */}
                <div className="bg-white border border-[#DDE2E8] rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#EDF1F5] flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#152232]">
                      Consolidated Income Statement ({profile.fiscalYear})
                    </h3>
                    <span className="font-mono text-[11px] text-[#5A6B7C]">INR Crores</span>
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-[#EDF1F5]">
                      <tr>
                        <td className="py-2.5 px-5 font-medium text-[#152232]">
                          Operating Revenue (Sales)
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono font-semibold text-[#152232]">
                          {formatCr(profile.revenueInrCr)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-5 text-[#5A6B7C]">
                          Less: Cost of Revenue / Direct Costs
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono text-[#5A6B7C]">
                          ({formatCr(profile.costOfRevenueInrCr)})
                        </td>
                      </tr>
                      <tr className="bg-[#F8FAFC]">
                        <td className="py-2.5 px-5 font-semibold text-[#152232]">
                          Gross Profit ({profile.grossMarginPct.toFixed(1)}%)
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono font-semibold text-[#152232]">
                          {formatCr(profile.grossProfitInrCr)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-5 font-medium text-[#152232]">
                          Operating Profit / EBIT ({profile.operatingMarginPct.toFixed(1)}%)
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono font-semibold text-[#006CE0]">
                          {formatCr(profile.operatingProfitInrCr)}
                        </td>
                      </tr>
                      <tr className="bg-[#F5FBF7]">
                        <td className="py-3 px-5 font-bold text-[#107E3E]">
                          Net Profit / PAT ({profile.netMarginPct.toFixed(1)}%)
                        </td>
                        <td className="py-3 px-5 text-right font-mono font-bold text-[#107E3E]">
                          {formatCr(profile.netProfitInrCr)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Balance Sheet Summary Table */}
                <div className="bg-white border border-[#DDE2E8] rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#EDF1F5] flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#152232]">
                      Balance Sheet Position ({profile.fiscalYear})
                    </h3>
                    <span className="font-mono text-[11px] text-[#5A6B7C]">INR Crores</span>
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-[#EDF1F5]">
                      <tr className="bg-[#F8FAFC]">
                        <td className="py-2.5 px-5 font-semibold text-[#152232]">Total Assets</td>
                        <td className="py-2.5 px-5 text-right font-mono font-bold text-[#152232]">
                          {formatCr(profile.totalAssetsInrCr)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-5 text-[#5A6B7C]">Cash &amp; Bank Equivalents</td>
                        <td className="py-2.5 px-5 text-right font-mono text-[#152232]">
                          {formatCr(profile.cashAndBankInrCr)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-5 text-[#5A6B7C]">Trade Receivables (AR)</td>
                        <td className="py-2.5 px-5 text-right font-mono text-[#152232]">
                          {formatCr(profile.receivablesInrCr)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-5 text-[#5A6B7C]">Fixed Assets &amp; PP&amp;E</td>
                        <td className="py-2.5 px-5 text-right font-mono text-[#152232]">
                          {formatCr(profile.fixedAssetsInrCr)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-5 text-[#5A6B7C]">
                          Total Liabilities (Payables {formatCr(profile.payablesInrCr)} · Debt{' '}
                          {formatCr(profile.totalDebtInrCr)})
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono text-[#152232]">
                          {formatCr(profile.totalLiabilitiesInrCr)}
                        </td>
                      </tr>
                      <tr className="bg-[#F2F7FE]">
                        <td className="py-3 px-5 font-bold text-[#0052B4]">
                          Total Shareholders&apos; Equity (ROE {profile.roePct.toFixed(1)}%)
                        </td>
                        <td className="py-3 px-5 text-right font-mono font-bold text-[#0052B4]">
                          {formatCr(profile.shareholdersEquityInrCr)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 3-Year Revenue & Net Profit Chart + Highlights */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-white border border-[#DDE2E8] rounded-lg p-5">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-xs font-semibold text-[#152232]">
                        Multi-Year Revenue &amp; Net Profit Trend (₹ Crores)
                      </h3>
                      <p className="text-[11px] text-[#5A6B7C]">
                        Reported historical performance for {profile.companyName}
                      </p>
                    </div>
                    <TrendingUp className="w-4 h-4 text-[#006CE0]" />
                  </div>
                  {profile.yearlyTrend.length > 0 ? (
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={profile.yearlyTrend} barGap={6}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#EDF1F5" vertical={false} />
                          <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#5A6B7C' }} />
                          <YAxis
                            tick={{ fontSize: 11, fill: '#5A6B7C' }}
                            tickFormatter={(v) => `₹${Number(v).toLocaleString('en-IN')}`}
                          />
                          <Tooltip
                            formatter={(val: unknown) => formatCr(Number(val) || 0)}
                            contentStyle={{ fontSize: 12, borderRadius: 8 }}
                          />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar
                            dataKey="revenueInrCr"
                            name="Revenue (₹ Cr)"
                            fill="#006CE0"
                            radius={[4, 4, 0, 0]}
                          />
                          <Bar
                            dataKey="netProfitInrCr"
                            name="Net Profit (₹ Cr)"
                            fill="#107E3E"
                            radius={[4, 4, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="h-48 flex items-center justify-center text-xs text-[#5A6B7C]">
                      Multi-year historical series not returned for this query.
                    </div>
                  )}
                </div>

                <div className="bg-white border border-[#DDE2E8] rounded-lg p-5 space-y-3">
                  <h3 className="text-xs font-semibold text-[#152232]">Key Financial Highlights</h3>
                  <ul className="space-y-2.5 text-xs text-[#2D3E50]">
                    {profile.keyHighlights.map((hl, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#006CE0] shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{hl}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: BENCHMARK VS CURRENT SAP LEDGER */}
          {tab === 'benchmark' && currentLedgerBenchmark && (
            <div className="bg-white border border-[#DDE2E8] rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EDF1F5]">
                <h3 className="text-sm font-semibold text-[#152232]">
                  Ratio Benchmark: {currentLedgerBenchmark.companyName} vs {profile.companyName}
                </h3>
                <p className="text-xs text-[#5A6B7C] mt-0.5">
                  Scale-independent profitability, capital return, and liquidity comparison against
                  your active SAP FICO Ledger 0L.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#DDE2E8] text-[11px] font-semibold text-[#5A6B7C]">
                      <th className="py-3 px-5">Financial Ratio</th>
                      <th className="py-3 px-4 text-right">
                        Active SAP Ledger ({currentLedgerBenchmark.companyCode})
                      </th>
                      <th className="py-3 px-4 text-right">
                        {profile.companyName} ({profile.ticker})
                      </th>
                      <th className="py-3 px-5 text-right">Spread (Active vs Peer)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1F5]">
                    {[
                      {
                        label: 'Gross Profit Margin (%)',
                        ours: currentLedgerBenchmark.grossMarginPct,
                        peer: profile.grossMarginPct,
                      },
                      {
                        label: 'Operating Margin (%)',
                        ours: currentLedgerBenchmark.operatingMarginPct,
                        peer: profile.operatingMarginPct,
                      },
                      {
                        label: 'Net Profit Margin (%)',
                        ours: currentLedgerBenchmark.netMarginPct,
                        peer: profile.netMarginPct,
                      },
                      {
                        label: 'Return on Equity — ROE (%)',
                        ours: currentLedgerBenchmark.roePct,
                        peer: profile.roePct,
                      },
                      {
                        label: 'Cash & Bank / Total Assets (%)',
                        ours: currentLedgerBenchmark.cashToAssetsPct,
                        peer: realCashToAssetsPct,
                      },
                    ].map((row) => {
                      const diff = round2(row.ours - row.peer);
                      return (
                        <tr key={row.label} className="hover:bg-[#FAFBFD]">
                          <td className="py-3 px-5 font-medium text-[#152232]">{row.label}</td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-[#152232]">
                            {row.ours.toFixed(1)}%
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-[#006CE0]">
                            {row.peer.toFixed(1)}%
                          </td>
                          <td
                            className={`py-3 px-5 text-right font-mono font-semibold ${
                              diff >= 0 ? 'text-[#107E3E]' : 'text-[#C81E1E]'
                            }`}
                          >
                            {diff >= 0 ? '+' : ''}
                            {diff.toFixed(1)} pp
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: VERIFIED WEB SOURCES */}
          {tab === 'sources' && (
            <div className="bg-white border border-[#DDE2E8] rounded-lg p-5 space-y-3">
              <div className="text-xs font-semibold text-[#152232]">
                Google Search Grounding Citations ({profile.sources.length})
              </div>
              {profile.sources.length === 0 ? (
                <p className="text-xs text-[#5A6B7C]">
                  No external citation links were returned by search grounding for this query.
                </p>
              ) : (
                <div className="divide-y divide-[#EDF1F5]">
                  {profile.sources.map((src, idx) => (
                    <a
                      key={idx}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[#F8FAFC] px-2 rounded transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#006CE0] truncate">{src.title}</div>
                        <div className="text-[11px] text-[#5A6B7C] truncate">{src.uri}</div>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-[#5A6B7C] shrink-0" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
