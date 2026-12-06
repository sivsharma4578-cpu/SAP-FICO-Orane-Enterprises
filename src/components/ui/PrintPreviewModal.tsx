import React, { useMemo, useRef, useState } from 'react';
import { Check, Download, FileText, Printer, X } from 'lucide-react';
import { useFico } from '../../context/FicoContext';
import { buildStandalonePrintDocument } from '../../utils/printEngine';

export function PrintPreviewModal() {
  const { db, activePrintJob, closePrintPreview, notify } = useFico();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(
    activePrintJob?.orientation ?? 'portrait'
  );
  const [includeSignatory, setIncludeSignatory] = useState(true);
  const [downloaded, setDownloaded] = useState(false);

  // Keep orientation synced when a new print job opens
  React.useEffect(() => {
    if (activePrintJob) {
      setOrientation(activePrintJob.orientation);
      setDownloaded(false);
    }
  }, [activePrintJob]);

  const previewHtml = useMemo(() => {
    if (!db || !activePrintJob) return '';
    return buildStandalonePrintDocument(db, activePrintJob, {
      orientation,
      includeSignatory,
      includeToolbar: false,
    });
  }, [db, activePrintJob, orientation, includeSignatory]);

  if (!db || !activePrintJob) return null;

  const handlePrintNow = () => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.focus();
        win.print();
        notify(
          'info',
          'Print Dialog Triggered',
          'If your browser sandbox blocks direct printing, click "Download Printable Sheet" to open & save as PDF.'
        );
        return;
      }
      window.print();
    } catch {
      notify(
        'info',
        'Use Download Printable Sheet',
        'Your preview container restricted direct printing. Download the formatted A4 HTML sheet to print or save as PDF.'
      );
    }
  };

  const handleDownloadPrintableHtml = () => {
    const standaloneHtml = buildStandalonePrintDocument(db, activePrintJob, {
      orientation,
      includeSignatory,
      includeToolbar: true,
    });
    const blob = new Blob([standaloneHtml], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activePrintJob.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setDownloaded(true);
    notify(
      'success',
      'Printable A4 Sheet Downloaded',
      `Open ${activePrintJob.filename} in any browser tab to print or Save as PDF.`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D2D3E]/55 p-3 sm:p-5 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={`Print Preview: ${activePrintJob.title}`}
    >
      <div className="bg-white border border-[#D9DDE3] rounded-lg shadow-xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
        {/* Top SAP Output Spool Toolbar */}
        <div className="px-5 py-3.5 bg-[#283848] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-[#4DA3FF] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">
                Print Preview &amp; Output Spool ({activePrintJob.tcode}) — {activePrintJob.title}
              </div>
              <div className="text-[11px] text-[#B8C9D9] truncate">{activePrintJob.subtitle}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={closePrintPreview}
            className="p-1.5 rounded text-[#D1DCE5] hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Close print preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Print Controls Ribbon */}
        <div className="px-5 py-2.5 bg-[#FAFBFD] border-b border-[#D9DDE3] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-[#556B82]">Orientation:</span>
              <div className="inline-flex bg-[#EAECEF] p-0.5 rounded">
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    orientation === 'portrait'
                      ? 'bg-white text-[#0064D9] shadow-xs'
                      : 'text-[#556B82] hover:text-[#1D2D3E]'
                  }`}
                >
                  A4 Portrait
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    orientation === 'landscape'
                      ? 'bg-white text-[#0064D9] shadow-xs'
                      : 'text-[#556B82] hover:text-[#1D2D3E]'
                  }`}
                >
                  A4 Landscape
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-[#354A5F] cursor-pointer">
              <input
                type="checkbox"
                checked={includeSignatory}
                onChange={(e) => setIncludeSignatory(e.target.checked)}
                className="rounded border-[#D9DDE3] accent-[#0064D9]"
              />
              <span>Include Signatory Footer</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPrintableHtml}
              className="px-3.5 py-1.5 text-xs font-medium text-[#1D2D3E] bg-white border border-[#D9DDE3] hover:bg-[#F5F6F7] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {downloaded ? (
                <Check className="w-3.5 h-3.5 text-[#107E3E]" />
              ) : (
                <Download className="w-3.5 h-3.5 text-[#0064D9]" />
              )}
              <span>{downloaded ? 'Sheet Downloaded' : 'Download Printable Sheet'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintNow}
              className="px-4 py-1.5 text-xs font-medium text-white bg-[#0064D9] hover:bg-[#0052B4] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save as PDF</span>
            </button>
          </div>
        </div>

        {/* Live A4 Sheet Preview Stage */}
        <div className="flex-1 bg-[#E8ECEF] p-4 sm:p-6 overflow-auto flex justify-center">
          <div
            className={`bg-white shadow-md border border-[#CFD6DF] rounded-xs transition-all duration-150 ${
              orientation === 'landscape' ? 'w-full max-w-[1040px]' : 'w-full max-w-[794px]'
            } min-h-[680px] flex flex-col`}
          >
            <iframe
              ref={iframeRef}
              title={`Print preview of ${activePrintJob.title}`}
              srcDoc={previewHtml}
              className="w-full flex-1 min-h-[680px] border-0 bg-white"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
