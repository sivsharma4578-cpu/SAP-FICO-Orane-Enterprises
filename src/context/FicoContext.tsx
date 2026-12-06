import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ficoApi } from '../services/api';
import type { AccountingDatabase, NavigationSection, UserRole } from '../types/fico';
import type { PrintJob } from '../utils/printEngine';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  detail?: string;
}

interface FicoContextValue {
  db: AccountingDatabase | null;
  loading: boolean;
  error: string | null;
  activeSection: NavigationSection;
  setActiveSection: (section: NavigationSection) => void;
  activeRole: UserRole;
  setActiveRole: (role: UserRole) => void;
  inspectedDocNumber: string | null;
  openDocumentViewer: (docNumber: string) => void;
  closeDocumentViewer: () => void;
  activePrintJob: PrintJob | null;
  openPrintPreview: (job: PrintJob) => void;
  closePrintPreview: () => void;
  aiDrawerOpen: boolean;
  setAiDrawerOpen: (open: boolean) => void;
  refreshState: () => Promise<void>;
  applyServerData: (data: AccountingDatabase) => void;
  notify: (type: ToastMessage['type'], title: string, detail?: string) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

const FicoContext = createContext<FicoContextValue | null>(null);

const ROLE_STORAGE_KEY = 'orane_fico_active_role';

export function FicoProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<AccountingDatabase | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<NavigationSection>('dashboard');
  const [inspectedDocNumber, setInspectedDocNumber] = useState<string | null>(null);
  const [activePrintJob, setActivePrintJob] = useState<PrintJob | null>(null);
  const [aiDrawerOpen, setAiDrawerOpen] = useState<boolean>(false);
  const [activeRole, setActiveRoleState] = useState<UserRole>(() => {
    try {
      const saved = localStorage.getItem(ROLE_STORAGE_KEY) as UserRole | null;
      return saved || 'Finance Manager';
    } catch {
      return 'Finance Manager';
    }
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const setActiveRole = useCallback((role: UserRole) => {
    setActiveRoleState(role);
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, role);
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const openDocumentViewer = useCallback((docNumber: string) => {
    setInspectedDocNumber(docNumber);
  }, []);

  const closeDocumentViewer = useCallback(() => {
    setInspectedDocNumber(null);
  }, []);

  const openPrintPreview = useCallback((job: PrintJob) => {
    setActivePrintJob(job);
  }, []);

  const closePrintPreview = useCallback(() => {
    setActivePrintJob(null);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (type: ToastMessage['type'], title: string, detail?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, type, title, detail }, ...prev].slice(0, 4));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    },
    []
  );

  const refreshState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await ficoApi.getState();
      setDb(res.data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load accounting database.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  const applyServerData = useCallback((data: AccountingDatabase) => {
    setDb(data);
  }, []);

  return (
    <FicoContext.Provider
      value={{
        db,
        loading,
        error,
        activeSection,
        setActiveSection,
        activeRole,
        setActiveRole,
        inspectedDocNumber,
        openDocumentViewer,
        closeDocumentViewer,
        activePrintJob,
        openPrintPreview,
        closePrintPreview,
        aiDrawerOpen,
        setAiDrawerOpen,
        refreshState,
        applyServerData,
        notify,
        toasts,
        dismissToast,
      }}
    >
      {children}
    </FicoContext.Provider>
  );
}

export function useFico(): FicoContextValue {
  const ctx = useContext(FicoContext);
  if (!ctx) {
    throw new Error('useFico must be used inside FicoProvider');
  }
  return ctx;
}
