/**
 * Indian Rupee (INR) currency formatting using en-IN grouping (lakhs/crores)
 * and DD-MM-YYYY date formatting for display.
 */

export function formatINR(amount: number, showDecimals = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isNeg = safe < 0;
  const abs = Math.abs(safe);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(abs);
  return `${isNeg ? '-' : ''}₹${formatted}`;
}

export function formatINRCompact(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 10000000) {
    return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
  }
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(2)} L`;
  }
  return formatINR(safe, false);
}

/**
 * Converts ISO YYYY-MM-DD (or ISO timestamp) to DD-MM-YYYY display format.
 */
export function formatDateIN(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const datePart = isoDate.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return isoDate;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function formatDateTimeIN(isoTimestamp?: string | null): string {
  if (!isoTimestamp) return '—';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}-${mm}-${yyyy} ${hh}:${min}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return getTodayISO();
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export const INDIAN_STATE_CODES: Record<string, string> = {
  '06': 'Haryana',
  '07': 'Delhi',
  '09': 'Uttar Pradesh',
  '19': 'West Bengal',
  '24': 'Gujarat',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '36': 'Telangana',
};

export function getStateFromGstin(gstin?: string): { code: string; name: string } {
  const code = (gstin ?? '').trim().slice(0, 2);
  return {
    code: /^\d{2}$/.test(code) ? code : '29',
    name: INDIAN_STATE_CODES[code] ?? 'Karnataka',
  };
}

/**
 * Splits a GST tax amount into CGST + SGST (Intra-State, matching Company state code 29)
 * or IGST (Inter-State, non-29 state code).
 */
export function computeGstBreakdown(
  baseAmount: number,
  taxAmount: number,
  partyGstin?: string,
  companyStateCode = '29'
): {
  supplyType: 'Intra-State (CGST + SGST)' | 'Inter-State (IGST)';
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  placeOfSupply: string;
} {
  const state = getStateFromGstin(partyGstin);
  const isIntra = state.code === companyStateCode;
  const safeTax = round2(Math.max(0, Number(taxAmount) || 0));
  const safeBase = Math.max(0, Number(baseAmount) || 0);
  const gstRate = safeBase > 0 ? round2((safeTax / safeBase) * 100) : 0;

  if (isIntra) {
    const cgst = round2(safeTax / 2);
    const sgst = round2(safeTax - cgst);
    return {
      supplyType: 'Intra-State (CGST + SGST)',
      gstRate,
      cgstAmount: cgst,
      sgstAmount: sgst,
      igstAmount: 0,
      placeOfSupply: `${state.code} – ${state.name}`,
    };
  }

  return {
    supplyType: 'Inter-State (IGST)',
    gstRate,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: safeTax,
    placeOfSupply: `${state.code} – ${state.name}`,
  };
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number): string => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
