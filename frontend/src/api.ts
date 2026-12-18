export type ApiAction =
  | 'getErpBootstrap'
  | 'getDashboardSnapshot'
  | 'getCuttingReport'
  | 'getMonthlyAccountingRecords'
  | 'getMonthlyProfitAndLoss'
  | 'getSalesOrderItemOptions'
  | 'getProductionProductOptions'
  | 'getSystemStatus'
  | 'listRecords'
  | 'searchRecords'
  | 'getRecord'
  | 'saveRecord'
  | 'deleteRecord'
  | 'createErpUser'
  | 'uploadFile'
  | 'searchFiles'
  | 'getAuthorizedFilePreview'
  | 'getProductLabelDownloads'
  | 'getAuthorizedLabelPdf'
  | 'getInventoryItemOptions'
  | 'postInventoryMovement'
  | 'releaseQcStock';

export async function callErp<T>(
  accessToken: string,
  action: ApiAction,
  args: unknown[] = [],
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 25_000);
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
      throw new Error('ERP request timed out. Please retry; the backend may be busy.');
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

export function newIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `erp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function fileToBase64(file: File): Promise<string> {
  if (file.size > 2.5 * 1024 * 1024) {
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
