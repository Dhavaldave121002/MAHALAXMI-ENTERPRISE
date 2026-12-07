import { useEffect, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Barcode, Download, FileText, LoaderCircle, Search, Upload } from 'lucide-react';
import { jsPDF } from 'jspdf';
import JsBarcode from 'jsbarcode';
import { callErp, fileToBase64, newIdempotencyKey } from './api';

const PAGE_SIZE = 25;
const MAX_PDF_BYTES = 2.5 * 1024 * 1024;

type ProductLabelRecord = {
  listingId: string;
  sku: string;
  productName: string;
  platform: string;
  platformSku: string;
  officialPdfFileId: string;
  officialPdfFileName: string;
};

type ProductLabelPage = {
  records: ProductLabelRecord[];
  offset: number;
  limit: number;
  total: number;
  platforms: string[];
};

type AuthorizedLabelPdf = {
  fileName: string;
  mimeType: 'application/pdf';
  base64Data: string;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The label request failed. Please retry.';
}

function labelsLoadErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  if (/unsupported ERP API action/i.test(message)) {
    return 'The connected Apps Script version is outdated. An administrator must deploy the latest Apps Script version, then reload this page.';
  }
  return message;
}

function safeFilePart(value: string): string {
  return value.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'product';
}

function downloadBase64Pdf(file: AuthorizedLabelPdf) {
  const binary = atob(file.base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createSkuLabel(record: ProductLabelRecord) {
  if (!record.sku.trim()) throw new Error('This listing has no ERP SKU to encode.');
  const barcodeCanvas = document.createElement('canvas');
  JsBarcode(barcodeCanvas, record.sku, {
    format: 'CODE128',
    displayValue: false,
    margin: 0,
    width: 2,
    height: 64,
  });

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a6' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const margin = 9;
  const contentWidth = pageWidth - margin * 2;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.text(record.platform.toUpperCase(), pageWidth / 2, 15, { align: 'center', maxWidth: contentWidth });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  const productLines = pdf.splitTextToSize(record.productName || 'Product', contentWidth).slice(0, 2);
  pdf.text(productLines, margin, 26);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(`ERP SKU: ${record.sku}`, margin, 42);
  pdf.addImage(barcodeCanvas.toDataURL('image/png'), 'PNG', margin, 49, contentWidth, 24);
  pdf.setFontSize(9);
  pdf.text(`Platform SKU: ${record.platformSku || 'Not set'}`, margin, 81, { maxWidth: contentWidth });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.text('ERP SKU barcode label; not an official shipping label.', margin, 92, { maxWidth: contentWidth });
  pdf.text('Use the uploaded official PDF where the platform requires one.', margin, 98, { maxWidth: contentWidth });
  pdf.save(`${safeFilePart(record.sku)}-${safeFilePart(record.platform)}-sku-label.pdf`);
}

export default function ProductLabelsPanel({ accessToken, cacheScope, canUpload }: {
  accessToken: string;
  cacheScope: string;
  canUpload: boolean;
}) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState('');
  const [page, setPage] = useState(0);
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [downloadingFileId, setDownloadingFileId] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const labelsQuery = useQuery({
    queryKey: ['product-label-downloads', cacheScope, search, platform, page],
    queryFn: ({ signal }) => callErp<ProductLabelPage>(
      accessToken,
      'getProductLabelDownloads',
      [{ query: search, platform, offset: page * PAGE_SIZE, limit: PAGE_SIZE }],
      signal,
    ),
    retry: false,
  });

  const uploadMutation = useMutation({
    mutationFn: async ({ record, file }: { record: ProductLabelRecord; file: File }) => {
      const base64Data = await fileToBase64(file);
      return callErp<unknown>(accessToken, 'uploadFile', [{
        recordModule: 'Product_Listings',
        recordId: record.listingId,
        fileName: file.name,
        mimeType: 'application/pdf',
        purpose: 'platform-label',
        base64Data,
        idempotencyKey: newIdempotencyKey(),
      }]);
    },
    onSuccess: async () => {
      setActionError('');
      setActionMessage('Official platform PDF uploaded.');
      await queryClient.invalidateQueries({ queryKey: ['product-label-downloads'] });
    },
    onError: (error) => {
      setActionMessage('');
      setActionError(errorMessage(error));
    },
  });

  async function downloadOfficialPdf(record: ProductLabelRecord) {
    if (!record.officialPdfFileId) return;
    setActionError('');
    setActionMessage('');
    setDownloadingFileId(record.officialPdfFileId);
    try {
      const file = await callErp<AuthorizedLabelPdf>(accessToken, 'getAuthorizedLabelPdf', [record.officialPdfFileId]);
      downloadBase64Pdf(file);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setDownloadingFileId('');
    }
  }

  function downloadGeneratedLabel(record: ProductLabelRecord) {
    setActionError('');
    setActionMessage('');
    try {
      createSkuLabel(record);
    } catch (error) {
      setActionError(errorMessage(error));
    }
  }

  function uploadOfficialPdf(record: ProductLabelRecord, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const hasPdfExtension = file.name.toLowerCase().endsWith('.pdf');
    if (file.type !== 'application/pdf' && !hasPdfExtension) {
      setActionError('Choose a PDF file for the official platform label.');
      setActionMessage('');
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setActionError('Official platform PDFs are limited to 2.5 MB.');
      setActionMessage('');
      return;
    }
    setActionError('');
    setActionMessage('');
    uploadMutation.mutate({ record, file });
  }

  const records = labelsQuery.data?.records || [];
  const totalPages = Math.max(1, Math.ceil((labelsQuery.data?.total || 0) / PAGE_SIZE));
  const isBusy = uploadMutation.isPending || Boolean(downloadingFileId);

  return (
    <section className="product-label-panel" aria-labelledby="product-label-heading">
      <header className="label-panel-heading">
        <span className="label-panel-icon"><Barcode size={19} aria-hidden="true" /></span>
        <div>
          <h2 id="product-label-heading">SKU and platform labels</h2>
          <p>Generate one scannable ERP SKU label per listing, or download its uploaded official PDF.</p>
        </div>
      </header>
      <p className="label-panel-note">Generated PDFs encode the ERP SKU in Code 128. They are not marketplace shipping or FNSKU labels.</p>
      <div className="label-panel-toolbar">
        <label className="label-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
              setPage(0);
            }}
            placeholder="Search SKU, product, or platform"
            aria-label="Search product labels"
          />
        </label>
        <select
          className="label-platform-filter"
          value={platform}
          onChange={(event) => {
            setPlatform(event.target.value);
            setPage(0);
          }}
          aria-label="Filter labels by platform"
        >
          <option value="">All platforms</option>
          {(labelsQuery.data?.platforms || []).map((name) => <option value={name} key={name}>{name}</option>)}
        </select>
      </div>

      {actionError && <p className="label-feedback label-feedback-error" role="alert">{actionError}</p>}
      {actionMessage && <p className="label-feedback label-feedback-success" role="status">{actionMessage}</p>}
      {labelsQuery.isPending ? (
        <div className="table-state"><LoaderCircle size={17} className="spin" /> Loading platform labels...</div>
      ) : labelsQuery.isError ? (
        <div className="label-query-error" role="alert">
          <b>Platform labels could not be loaded.</b>
          <span>{labelsLoadErrorMessage(labelsQuery.error)}</span>
          <button className="button secondary compact" onClick={() => labelsQuery.refetch()}>Retry</button>
        </div>
      ) : !records.length ? (
        <div className="table-empty compact-empty">
          <FileText size={22} aria-hidden="true" />
          <b>{labelsQuery.data?.total ? 'No labels match these filters.' : 'No product listings found.'}</b>
          <span>{labelsQuery.data?.total ? 'Clear the search or choose another platform.' : 'Add a Product Listing first; its ERP SKU will be used for the generated label.'}</span>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="label-table">
              <thead><tr><th>ERP SKU / Product</th><th>Platform</th><th>Platform SKU</th><th>Official PDF</th><th>Actions</th></tr></thead>
              <tbody>{records.map((record) => (
                <tr key={record.listingId}>
                  <td data-label="ERP SKU / Product"><b>{record.sku}</b><small>{record.productName}</small></td>
                  <td data-label="Platform">{record.platform}</td>
                  <td data-label="Platform SKU">{record.platformSku || '-'}</td>
                  <td data-label="Official PDF">{record.officialPdfFileId ? record.officialPdfFileName : 'Not uploaded'}</td>
                  <td data-label="Actions">
                    <div className="label-actions">
                      <button className="button secondary compact" onClick={() => downloadGeneratedLabel(record)} disabled={isBusy}>
                        <Download size={13} aria-hidden="true" /> ERP SKU PDF
                      </button>
                      <button
                        className="button secondary compact"
                        onClick={() => downloadOfficialPdf(record)}
                        disabled={!record.officialPdfFileId || isBusy}
                        title={record.officialPdfFileId ? 'Download the uploaded official PDF' : 'No official PDF uploaded'}
                      >
                        <FileText size={13} aria-hidden="true" /> {downloadingFileId === record.officialPdfFileId ? 'Downloading...' : 'Official PDF'}
                      </button>
                      {canUpload && (
                        <label className="label-upload-control">
                          <Upload size={13} aria-hidden="true" />
                          <span>{uploadMutation.isPending && uploadMutation.variables?.record.listingId === record.listingId
                            ? 'Uploading...'
                            : record.officialPdfFileId ? 'Replace PDF' : 'Upload PDF'}</span>
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            aria-label={`Upload official platform PDF for ${record.sku} on ${record.platform}`}
                            disabled={isBusy}
                            onChange={(event) => uploadOfficialPdf(record, event)}
                          />
                        </label>
                      )}
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <footer className="pagination">
            <span>{labelsQuery.data?.total || 0} listing{labelsQuery.data?.total === 1 ? '' : 's'} | Page {page + 1} of {totalPages}</span>
            <div>
              <button className="button secondary compact" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={page === 0 || labelsQuery.isFetching}>Previous</button>
              <button className="button secondary compact" onClick={() => setPage((current) => current + 1)} disabled={(page + 1) * PAGE_SIZE >= (labelsQuery.data?.total || 0) || labelsQuery.isFetching}>Next</button>
            </div>
          </footer>
        </>
      )}
    </section>
  );
}
