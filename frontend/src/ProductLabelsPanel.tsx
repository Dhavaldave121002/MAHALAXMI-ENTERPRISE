import { useEffect, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Barcode, Download, FileText, LoaderCircle, Search, Upload } from 'lucide-react';
import { callErp, fileToBase64, newIdempotencyKey } from './api';
import { translate, type UiLanguage } from './i18n';

const PAGE_SIZE = 10;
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

function labelsLoadErrorMessage(error: unknown, language: UiLanguage): string {
  const message = errorMessage(error);
  if (/unsupported ERP API action/i.test(message)) {
    return translate(language, 'The connected Apps Script version is outdated. Ask your administrator to publish the latest version.');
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

async function createSkuLabel(record: ProductLabelRecord) {
  if (!record.sku.trim()) throw new Error('This listing has no ERP SKU to encode.');
  const [{ jsPDF }, { default: JsBarcode }] = await Promise.all([
    import('jspdf'),
    import('jsbarcode'),
  ]);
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

export default function ProductLabelsPanel({ accessToken, cacheScope, canUpload, language }: {
  accessToken: string;
  cacheScope: string;
  canUpload: boolean;
  language: UiLanguage;
}) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState('');
  const [page, setPage] = useState(0);
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [downloadingFileId, setDownloadingFileId] = useState('');
  const [generatingLabelId, setGeneratingLabelId] = useState('');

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

  async function downloadGeneratedLabel(record: ProductLabelRecord) {
    setActionError('');
    setActionMessage('');
    setGeneratingLabelId(record.listingId);
    try {
      await createSkuLabel(record);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setGeneratingLabelId('');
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
  const totalRecords = labelsQuery.data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));
  const visibleStart = records.length ? (labelsQuery.data?.offset || 0) + 1 : 0;
  const visibleEnd = (labelsQuery.data?.offset || 0) + records.length;
  const isBusy = uploadMutation.isPending || Boolean(downloadingFileId) || Boolean(generatingLabelId);

  return (
    <section className="product-label-panel" aria-labelledby="product-label-heading">
      <header className="label-panel-heading">
        <span className="label-panel-icon"><Barcode size={19} aria-hidden="true" /></span>
        <div>
          <h2 id="product-label-heading">{translate(language, 'SKU and platform labels')}</h2>
          <p>{translate(language, 'Create a barcode label for each listing, or download its official PDF.')}</p>
        </div>
      </header>
      <p className="label-panel-note">{translate(language, 'Generated PDFs use the ERP product code. They are not courier shipping labels.')}</p>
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
            placeholder={translate(language, 'Search SKU, product, or platform')}
            aria-label={translate(language, 'Search product labels')}
          />
        </label>
        <select
          className="label-platform-filter"
          value={platform}
          onChange={(event) => {
            setPlatform(event.target.value);
            setPage(0);
          }}
          aria-label={translate(language, 'Filter labels by platform')}
        >
          <option value="">{translate(language, 'All platforms')}</option>
          {(labelsQuery.data?.platforms || []).map((name) => <option value={name} key={name}>{name}</option>)}
        </select>
      </div>

      {actionError && <p className="label-feedback label-feedback-error" role="alert">{actionError}</p>}
      {actionMessage && <p className="label-feedback label-feedback-success" role="status">{actionMessage}</p>}
      {labelsQuery.isPending ? (
        <div className="table-state"><LoaderCircle size={17} className="spin" /> {translate(language, 'Loading platform labels…')}</div>
      ) : labelsQuery.isError ? (
        <div className="label-query-error" role="alert">
          <b>{translate(language, 'Platform labels could not be loaded.')}</b>
          <span>{labelsLoadErrorMessage(labelsQuery.error, language)}</span>
          <button className="button secondary compact" onClick={() => labelsQuery.refetch()}>{translate(language, 'Retry')}</button>
        </div>
      ) : !records.length ? (
        <div className="table-empty compact-empty">
          <FileText size={22} aria-hidden="true" />
          <b>{translate(language, labelsQuery.data?.total ? 'No labels match these filters.' : 'No product listings found.')}</b>
          <span>{translate(language, labelsQuery.data?.total ? 'Clear the search or choose another platform.' : 'Add a product listing first. Its product code is used for the label.')}</span>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="label-table">
              <thead><tr><th>{translate(language, 'ERP SKU / Product')}</th><th>{translate(language, 'Platform')}</th><th>{translate(language, 'Platform SKU')}</th><th>{translate(language, 'Official PDF')}</th><th>{translate(language, 'Actions')}</th></tr></thead>
              <tbody>{records.map((record) => (
                <tr key={record.listingId}>
                  <td data-label="ERP SKU / Product"><b>{record.sku}</b><small>{record.productName}</small></td>
                  <td data-label="Platform">{record.platform}</td>
                  <td data-label="Platform SKU">{record.platformSku || '-'}</td>
                  <td data-label={translate(language, 'Official PDF')}>{record.officialPdfFileId ? record.officialPdfFileName : translate(language, 'Not uploaded')}</td>
                  <td data-label="Actions">
                    <div className="label-actions">
                      <button className="button secondary compact" onClick={() => downloadGeneratedLabel(record)} disabled={isBusy}>
                        <Download size={13} aria-hidden="true" /> {translate(language, generatingLabelId === record.listingId ? 'Generating PDF…' : 'ERP SKU PDF')}
                      </button>
                      <button
                        className="button secondary compact"
                        onClick={() => downloadOfficialPdf(record)}
                        disabled={!record.officialPdfFileId || isBusy}
                        title={record.officialPdfFileId ? 'Download the uploaded official PDF' : 'No official PDF uploaded'}
                      >
                        <FileText size={13} aria-hidden="true" /> {translate(language, downloadingFileId === record.officialPdfFileId ? 'Downloading…' : 'Official PDF')}
                      </button>
                      {canUpload && (
                        <label className="label-upload-control">
                          <Upload size={13} aria-hidden="true" />
                          <span>{uploadMutation.isPending && uploadMutation.variables?.record.listingId === record.listingId
                            ? translate(language, 'Uploading…')
                            : translate(language, record.officialPdfFileId ? 'Replace PDF' : 'Upload PDF')}</span>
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
            <span>{translate(language, 'Showing')} {visibleStart}-{visibleEnd} {translate(language, 'of')} {totalRecords} {translate(language, 'listings')} · {translate(language, 'Page')} {page + 1} {translate(language, 'of')} {totalPages} · {PAGE_SIZE} {translate(language, 'per page')}</span>
            <div>
              <button className="button secondary compact" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={page === 0 || labelsQuery.isFetching}>{translate(language, 'Previous')}</button>
              <button className="button secondary compact" onClick={() => setPage((current) => current + 1)} disabled={(page + 1) * PAGE_SIZE >= (labelsQuery.data?.total || 0) || labelsQuery.isFetching}>{translate(language, 'Next')}</button>
            </div>
          </footer>
        </>
      )}
    </section>
  );
}
