/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Layout } from './components/Layout';
import { AccountsPayableView } from './components/modules/AccountsPayableView';
import { AccountsReceivableView } from './components/modules/AccountsReceivableView';
import { ChartOfAccountsView } from './components/modules/ChartOfAccountsView';
import { CompanyFinancialsView } from './components/modules/CompanyFinancialsView';
import { CostCentresView } from './components/modules/CostCentresView';
import { DashboardView } from './components/modules/DashboardView';
import { FinancialReportsView } from './components/modules/FinancialReportsView';
import { GeneralLedgerView } from './components/modules/GeneralLedgerView';
import { GstComplianceView } from './components/modules/GstComplianceView';
import { SettingsView } from './components/modules/SettingsView';
import { TransactionHistoryView } from './components/modules/TransactionHistoryView';
import { FicoProvider, useFico } from './context/FicoContext';
import { resolveApiUrl } from './services/api';

function FicoWorkspace() {
  const { db, loading, error, activeSection, refreshState } = useFico();

  if (loading && !db) {
    return (
      <Layout>
        <div className="space-y-6 animate-pulse">
          <div className="h-12 bg-[#EAECEF] rounded-lg w-1/3" />
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-28 bg-white border border-[#D9DDE3] rounded-lg" />
            ))}
          </div>
          <div className="h-72 bg-white border border-[#D9DDE3] rounded-lg" />
        </div>
      </Layout>
    );
  }

  if (error && !db) {
    return (
      <Layout>
        <div className="bg-white border border-[#F5C2C7] rounded-lg p-8 text-center max-w-lg mx-auto mt-12">
          <h2 className="text-base font-semibold text-[#1D2D3E]">
            Unable to Connect to Accounting Engine
          </h2>
          <p className="text-xs text-[#556B82] mt-2 leading-relaxed">{error}</p>
          <p className="text-[11px] font-mono text-[#6A7B8D] mt-2 break-all">
            Target endpoint: {resolveApiUrl('/api/state')}
          </p>
          <button
            type="button"
            onClick={() => void refreshState()}
            className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Connection</span>
          </button>
        </div>
      </Layout>
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <DashboardView />;
      case 'general-ledger':
        return <GeneralLedgerView />;
      case 'accounts-payable':
        return <AccountsPayableView />;
      case 'accounts-receivable':
        return <AccountsReceivableView />;
      case 'gst-compliance':
        return <GstComplianceView />;
      case 'cost-centres':
        return <CostCentresView />;
      case 'financial-reports':
        return <FinancialReportsView />;
      case 'company-financials':
        return <CompanyFinancialsView />;
      case 'chart-of-accounts':
        return <ChartOfAccountsView />;
      case 'transaction-history':
        return <TransactionHistoryView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <DashboardView />;
    }
  };

  return <Layout>{renderSection()}</Layout>;
}

export default function App() {
  return (
    <FicoProvider>
      <FicoWorkspace />
    </FicoProvider>
  );
}
