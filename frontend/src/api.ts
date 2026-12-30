export type ApiAction =
  | 'getErpBootstrap'
  | 'getDashboardSnapshot'
  | 'getBusinessAlerts'
  | 'getCuttingReport'
  | 'getWorkerEarningsReport'
  | 'getGstSummary'
  | 'lookupBundleByCode'
  | 'getMonthlyAccountingRecords'
  | 'getMonthlyProfitAndLoss'
  | 'getSalesOrderItemOptions'
  | 'getProductionProductOptions'
  | 'getModuleReferenceOptions'
  | 'getSystemStatus'
  | 'listRecords'
  | 'searchRecords'
  | 'getRecord'
  | 'saveRecord'
  | 'createSimpleOrder'
  | 'getDataAuditReport'
  | 'approveOrderPrice'
  | 'assignProductionTask'
  | 'workerUpdateTask'
  | 'packAndDispatchOrder'
  | 'receiveOrderPayment'
  | 'convertLeadToCustomer'
  | 'deleteRecord'
  | 'createErpUser'
  | 'uploadFile'
  | 'searchFiles'
  | 'getAuthorizedFilePreview'
  | 'getProductLabelDownloads'
  | 'getAuthorizedLabelPdf'
  | 'getInventoryItemOptions'
  | 'postInventoryMovement'
  | 'releaseQcStock'
  | 'sendErpEmail'
  | 'sendDailySummaryEmail'
  | 'scheduleErpMeeting'
  | 'cancelErpMeeting'
  | 'deleteErpMeetingRecord'
  | 'listUpcomingErpMeetings'
  | 'getMeetingContactOptions'
  | 'createInterviewAssessment'
  | 'listInterviewAssessments';

export type AuthorizedFilePreview = {
  fileId: string;
  mimeType: string;
  base64Data: string;
};

const MAX_UPLOAD_BYTES = 2.5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1920;
const ERP_REQUEST_TIMEOUT_MS = 28_000;
const ERP_WRITE_ACTIONS = new Set<ApiAction>([
  'saveRecord',
  'createSimpleOrder',
  'getDataAuditReport',
  'approveOrderPrice',
  'assignProductionTask',
  'workerUpdateTask',
  'packAndDispatchOrder',
  'receiveOrderPayment',
  'convertLeadToCustomer',
  'deleteRecord',
  'createErpUser',
  'uploadFile',
  'postInventoryMovement',
  'releaseQcStock',
  'sendErpEmail',
  'sendDailySummaryEmail',
  'scheduleErpMeeting',
  'cancelErpMeeting',
  'deleteErpMeetingRecord',
  'createInterviewAssessment',
]);

const IN_FLIGHT_READS = new Map<string, Promise<unknown>>();
const RETRYABLE_READ_STATUSES = new Set([502, 503, 504]);
const READ_RETRY_DELAY_MS = 350;

function readTokenTag(accessToken: string): string {
  const len = accessToken.length;
  return `${len}:${accessToken.slice(0, 6)}:${accessToken.slice(Math.max(0, len - 6))}`;
}

function buildReadDedupKey(accessToken: string, action: ApiAction, args: unknown[]): string {
  return `${readTokenTag(accessToken)}|${action}|${JSON.stringify(args)}`;
}

async function executeErpFetch<T>(
  accessToken: string,
  action: ApiAction,
  args: unknown[],
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), ERP_REQUEST_TIMEOUT_MS);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  let response: Response;
  try {
    response = await fetch('/api/erp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action, args }),
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted) {
      const requestError = new Error(ERP_WRITE_ACTIONS.has(action)
        ? 'ERP change request timed out. The server may have completed it. Refresh and verify before retrying.'
        : 'ERP request timed out. Please retry; the backend may be busy.');
      Object.assign(requestError, { code: 'ERP_REQUEST_TIMEOUT', action });
      throw requestError;
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
  const payload = (await response.json()) as { data?: T; error?: string; code?: string };
  if (!response.ok) {
    const deploymentMismatch = payload.error === 'Unsupported ERP API action.';
    const message = deploymentMismatch
      ? 'ERP API versions are out of sync. Publish the latest Apps Script Web App and deploy the latest Vercel API, then refresh.'
      : payload.error || `ERP request failed (${response.status}).`;
    const error = new Error(message);
    Object.assign(error, {
      code: payload.code || (deploymentMismatch ? 'ERP_API_OUTDATED' : undefined),
      status: response.status,
    });
    throw error;
  }
  if (!('data' in payload)) throw new Error('ERP API returned an empty response.');
  return payload.data as T;
}

export async function callErp<T>(
  accessToken: string,
  action: ApiAction,
  args: unknown[] = [],
  signal?: AbortSignal,
): Promise<T> {
  const isWrite = ERP_WRITE_ACTIONS.has(action);
  if (isWrite) {
    return executeErpFetch<T>(accessToken, action, args, signal);
  }

  const canDedup = !signal;
  const dedupKey = canDedup ? buildReadDedupKey(accessToken, action, args) : '';
  if (canDedup) {
    const existing = IN_FLIGHT_READS.get(dedupKey);
    if (existing) return existing as Promise<T>;
  }

  const runRead = async (): Promise<T> => {
    try {
      return await executeErpFetch<T>(accessToken, action, args, signal);
    } catch (error) {
      const err = error as { status?: number; code?: string; name?: string };
      const abortedByCaller = Boolean(signal?.aborted) || err?.name === 'AbortError';
      const transient = !abortedByCaller && (
        RETRYABLE_READ_STATUSES.has(Number(err?.status))
        || (error instanceof TypeError)
      );
      if (!transient) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, READ_RETRY_DELAY_MS));
      if (signal?.aborted) throw error;
      return executeErpFetch<T>(accessToken, action, args, signal);
    }
  };

  const promise = runRead();
  if (canDedup) {
    IN_FLIGHT_READS.set(dedupKey, promise);
    promise.finally(() => {
      if (IN_FLIGHT_READS.get(dedupKey) === promise) {
        IN_FLIGHT_READS.delete(dedupKey);
      }
    });
  }
  return promise;
}

export function newIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `erp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function fileToBase64(file: File): Promise<string> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${file.name}: uploads are limited to 2.5 MB when using Vercel.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function prepareFileForUpload(file: File): Promise<File> {
  const sourceMimeType = file.type.toLowerCase();
  const isWebp = sourceMimeType === 'image/webp';
  if (!sourceMimeType.startsWith('image/') || (file.size <= MAX_UPLOAD_BYTES && !isWebp)) return file;
  if (typeof createImageBitmap !== 'function') {
    throw new Error(`${file.name}: this browser cannot optimize this image. Try a browser with image-resize support.`);
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name}: the image could not be opened for resizing. Choose a JPG, PNG, or WebP image.`);
  }

  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error(`${file.name}: image resizing is unavailable in this browser.`);

    let outputMimeType = sourceMimeType === 'image/png' || sourceMimeType === 'image/apng'
      ? 'image/png'
      : 'image/jpeg';
    let scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 24; attempt += 1) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      if (outputMimeType === 'image/jpeg') {
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const quality = Math.max(0.3, 0.86 - attempt * 0.035);
      const compressed = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => blob ? resolve(blob) : reject(new Error(`${file.name}: the resized image could not be created.`)),
          outputMimeType,
          quality,
        );
      });

      if (compressed.size <= MAX_UPLOAD_BYTES) {
        const extension = compressed.type === 'image/jpeg' ? '.jpg'
          : compressed.type === 'image/png' ? '.png' : '';
        const baseName = file.name.replace(/\.[^.]+$/, '');
        return new File([compressed], `${baseName}${extension}`, {
          type: compressed.type || outputMimeType,
          lastModified: file.lastModified,
        });
      }

      scale *= 0.8;
    }
    throw new Error(`${file.name}: this image could not be optimized for upload. Try exporting it as JPG or PNG.`);
  } finally {
    bitmap.close();
  }
}

export function decodeAuthorizedImagePreview(preview: AuthorizedFilePreview): Blob {
  if (!preview.mimeType.toLowerCase().startsWith('image/')) {
    throw new Error('The authorized preview is not an image.');
  }
  const binary = atob(preview.base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: preview.mimeType });
}
