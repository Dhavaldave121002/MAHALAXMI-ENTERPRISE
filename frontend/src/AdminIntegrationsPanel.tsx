import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, Check, ChevronDown, ChevronUp, FileText, KeyRound, PackageCheck, Pencil, RefreshCw, ShieldCheck, ShoppingBag, Truck, X } from 'lucide-react';
import { callErp } from './api';
import B2bLivePanel from './B2bLivePanel';
import { translate, type UiLanguage } from './i18n';
import type { ErpRecord, RecordPage } from './types';

type ChannelStatus = {
  id: string;
  name: string;
  configured: boolean;
  authMode: string;
  storeDomain: string;
  apiVersion: string;
  readOnly: boolean;
  requiredEnvVars: string[];
  note: string;
};

type IntegrationsStatus = {
  secretStorageMode: string;
  updatedAt: string;
  channels: ChannelStatus[];
};

type ShopifyTestResult = {
  connected: boolean;
  readOnly: boolean;
  apiVersion: string;
  authMode: string;
  shopName: string;
  storeDomain: string;
  currencyCode: string;
  checkedAt: string;
};

export type ShopifyOrderRow = {
  id: string;
  name: string;
  createdAt: string;
  cancelled?: boolean;
  financialStatus: string;
  fulfillmentStatus: string;
  fulfillable?: boolean;
  totalAmount: string;
  currencyCode: string;
  itemUnits: number;
};

export type ShopifyProductRow = {
  id: string;
  title: string;
  status: string;
  totalInventory: number;
  primaryVariantId?: string;
  inventoryItemId?: string;
  primaryLocationId?: string;
  primarySku: string;
  primaryPrice: string;
  variantCount: number;
};

async function callIntegrations<T>(accessToken: string, action: string, body: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch('/api/integrations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ action, ...body }),
  });
  const payload = (await response.json()) as { data?: T; error?: string };
  if (!response.ok) {
    throw new Error(payload.error || `Integration request failed (${response.status}).`);
  }
  if (!('data' in payload)) throw new Error('Integration API returned an empty response.');
  return payload.data as T;
}

export function normalizeShopifyOrderNumber(rawName: string): string {
  const clean = String(rawName || '').trim().replace(/^#/, '');
  return clean ? `SHP-${clean}` : '';
}

export function mapShopifyOrderStatus(order: Pick<ShopifyOrderRow, 'cancelled' | 'financialStatus' | 'fulfillmentStatus'>): string {
  if (order.cancelled) return 'CANCELLED';
  const fin = String(order.financialStatus || '').toUpperCase();
  const ful = String(order.fulfillmentStatus || '').toUpperCase();
  if (fin === 'REFUNDED') return 'RETURNED';
  if (ful === 'FULFILLED') return 'FULFILLED';
  if (ful === 'PARTIALLY_FULFILLED') return 'PARTIALLY_FULFILLED';
  if (fin === 'VOIDED') return 'CANCELLED';
  return 'PENDING';
}

export function ShopifyLivePanel({
  accessToken,
  language,
  defaultTab = 'orders',
  canSyncOrders = false,
  onOrdersSynced,
}: {
  accessToken: string;
  language: UiLanguage;
  defaultTab?: 'orders' | 'products';
  canSyncOrders?: boolean;
  onOrdersSynced?: () => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'orders' | 'products'>(defaultTab);
  const [editingProduct, setEditingProduct] = useState<ShopifyProductRow | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editStatus, setEditStatus] = useState('ACTIVE');
  const [editPrice, setEditPrice] = useState('');
  const [editStock, setEditStock] = useState('');
  const [fulfillingOrder, setFulfillingOrder] = useState<ShopifyOrderRow | null>(null);
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingCompany, setTrackingCompany] = useState('');
  const [notifyCustomer, setNotifyCustomer] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const ordersQuery = useQuery({
    queryKey: ['shopify-live-orders'],
    queryFn: () => callIntegrations<{ orders: ShopifyOrderRow[] }>(accessToken, 'listShopifyOrders', { limit: 50 }),
    enabled: Boolean(accessToken),
    staleTime: 30_000,
    retry: false,
  });

  const productsQuery = useQuery({
    queryKey: ['shopify-live-products'],
    queryFn: () => callIntegrations<{ products: ShopifyProductRow[] }>(accessToken, 'listShopifyProducts', { limit: 50 }),
    enabled: Boolean(accessToken),
    staleTime: 30_000,
    retry: false,
  });

  const saveProductMutation = useMutation({
    mutationFn: async (product: ShopifyProductRow) => {
      const updated = await callIntegrations<{ updated: boolean }>(accessToken, 'updateShopifyProduct', {
        confirmed: true,
        productId: product.id,
        title: editTitle.trim(),
        status: editStatus,
        ...(product.primaryVariantId && editPrice.trim() !== '' ? { variantId: product.primaryVariantId, price: editPrice.trim() } : {}),
      });
      const stockTrimmed = editStock.trim();
      const stockChanged = stockTrimmed !== '' && Number(stockTrimmed) !== product.totalInventory;
      if (stockChanged && product.inventoryItemId && product.primaryLocationId) {
        await callIntegrations<{ updated: boolean }>(accessToken, 'setShopifyInventory', {
          confirmed: true,
          inventoryItemId: product.inventoryItemId,
          locationId: product.primaryLocationId,
          quantity: Number(stockTrimmed),
        });
      }
      return updated;
    },
    onSuccess: () => {
      setActionError('');
      setActionNotice('Shopify product updated live.');
      setEditingProduct(null);
      void productsQuery.refetch();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Could not update Shopify product.'),
  });

  const fulfillMutation = useMutation({
    mutationFn: (order: ShopifyOrderRow) => callIntegrations<{ fulfilled: boolean; orderName: string }>(accessToken, 'fulfillShopifyOrder', {
      confirmed: true,
      orderId: order.id,
      trackingNumber: trackingNumber.trim(),
      trackingCompany: trackingCompany.trim(),
      notifyCustomer,
    }),
    onSuccess: (data) => {
      setActionError('');
      setActionNotice(`Order ${data.orderName || ''} marked fulfilled on Shopify.`.trim());
      setFulfillingOrder(null);
      setTrackingNumber('');
      setTrackingCompany('');
      setNotifyCustomer(false);
      void ordersQuery.refetch();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Could not fulfill Shopify order.'),
  });

  const syncOrdersMutation = useMutation({
    mutationFn: async () => {
      const liveOrders = ordersQuery.data?.orders || [];
      if (!liveOrders.length) return { created: 0, skipped: 0, failed: 0 };

      const existing = await callErp<RecordPage>(accessToken, 'searchRecords', ['Marketplace_Orders', 'Shopify', { offset: 0, limit: 200 }]);
      const existingNumbers = new Set<string>();
      (existing.records || []).forEach((rec: ErpRecord) => {
        const num = String(rec.Order_Number || '').trim().toUpperCase();
        if (num) {
          existingNumbers.add(num);
          existingNumbers.add(num.replace(/^#/, ''));
          existingNumbers.add(num.replace(/^SHP-/, ''));
        }
      });

      let created = 0;
      let skipped = 0;
      let failed = 0;
      for (const order of liveOrders) {
        const orderNumber = normalizeShopifyOrderNumber(order.name);
        const rawNoHash = String(order.name || '').trim().replace(/^#/, '').toUpperCase();
        if (!orderNumber || existingNumbers.has(orderNumber.toUpperCase()) || existingNumbers.has(rawNoHash)) {
          skipped += 1;
          continue;
        }
        try {
          await callErp(accessToken, 'saveRecord', [{
            sheetName: 'Marketplace_Orders',
            record: {
              Order_Number: orderNumber,
              Order_Date: order.createdAt,
              Status: mapShopifyOrderStatus(order),
              Total_Amount: Number(order.totalAmount) || 0,
              Marketplace: 'Shopify',
            },
          }]);
          existingNumbers.add(orderNumber.toUpperCase());
          created += 1;
        } catch {
          failed += 1;
        }
      }
      return { created, skipped, failed };
    },
    onSuccess: ({ created, skipped, failed }) => {
      setActionError(failed > 0 ? `${failed} order(s) could not be imported. Retry sync to complete.` : '');
      setActionNotice(`Shopify orders synced: ${created} added to Marketplace Orders, ${skipped} already existed.`);
      void queryClient.invalidateQueries({ queryKey: ['records', 'Marketplace_Orders'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] });
      onOrdersSynced?.();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Shopify order sync failed.'),
  });

  function startEditProduct(product: ShopifyProductRow) {
    setActionNotice('');
    setActionError('');
    setEditingProduct(product);
    setEditTitle(product.title);
    setEditStatus(product.status || 'ACTIVE');
    setEditPrice(product.primaryPrice || '');
    setEditStock(String(product.totalInventory ?? 0));
  }

  function submitProductEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingProduct) return;
    if (!window.confirm(`Update live Shopify product "${editingProduct.title}"?`)) return;
    saveProductMutation.mutate(editingProduct);
  }

  function submitFulfill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fulfillingOrder) return;
    if (!window.confirm(`Mark live Shopify order ${fulfillingOrder.name} as fulfilled?`)) return;
    fulfillMutation.mutate(fulfillingOrder);
  }

  function confirmSyncOrders() {
    const count = ordersQuery.data?.orders?.length || 0;
    if (!count) return;
    if (!window.confirm(`Sync up to ${count} live Shopify order(s) into ERP Marketplace Orders? Existing orders will be skipped safely.`)) return;
    syncOrdersMutation.mutate();
  }

  const orders = ordersQuery.data?.orders || [];
  const products = productsQuery.data?.products || [];
  const anyBusy = ordersQuery.isFetching || productsQuery.isFetching || saveProductMutation.isPending || fulfillMutation.isPending || syncOrdersMutation.isPending;

  return (
    <section className="cutting-report integrations-panel" aria-label="Live Shopify store">
      <div className="cutting-report-head">
        <div>
          <p className="eyebrow">{translate(language, 'SHOPIFY LIVE · WRAPZY')}</p>
          <h2>{translate(language, 'Live Shopify Orders & Product Listings')}</h2>
        </div>
        <div className="integration-actions">
          <button type="button" className={`button compact ${tab === 'orders' ? 'primary' : 'secondary'}`} onClick={() => setTab('orders')}>
            <ShoppingBag size={13} /> Orders ({ordersQuery.isSuccess ? orders.length : '…'})
          </button>
          <button type="button" className={`button compact ${tab === 'products' ? 'primary' : 'secondary'}`} onClick={() => setTab('products')}>
            <PackageCheck size={13} /> Products / Listings ({productsQuery.isSuccess ? products.length : '…'})
          </button>
          {canSyncOrders && tab === 'orders' && orders.length > 0 && (
            <button type="button" className="button secondary compact" disabled={anyBusy} onClick={confirmSyncOrders}>
              <RefreshCw size={13} /> {syncOrdersMutation.isPending ? 'Syncing…' : 'Sync Orders → ERP'}
            </button>
          )}
          <button
            type="button"
            className="button secondary compact"
            disabled={anyBusy}
            onClick={() => {
              setActionNotice('');
              setActionError('');
              void ordersQuery.refetch();
              void productsQuery.refetch();
            }}
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {actionNotice && <div className="assistant-answer ok" style={{ margin: '10px 14px 0' }}><b>{actionNotice}</b></div>}
      {actionError && <div className="table-error compact-error"><span>{actionError}</span></div>}

      {tab === 'orders' && (
        <>
          {fulfillingOrder && (
            <form className="assistant-answer info" style={{ margin: '10px 14px' }} onSubmit={submitFulfill}>
              <b>Fulfill Shopify Order {fulfillingOrder.name}</b>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="shopify-track-no">Tracking number (optional)</label>
                  <input id="shopify-track-no" value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} maxLength={100} />
                </div>
                <div className="field">
                  <label htmlFor="shopify-track-co">Courier company (optional)</label>
                  <input id="shopify-track-co" value={trackingCompany} onChange={(e) => setTrackingCompany(e.target.value)} maxLength={100} placeholder="Delhivery, Shiprocket, Bluedart…" />
                </div>
                <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={notifyCustomer} onChange={(e) => setNotifyCustomer(e.target.checked)} />
                  Notify customer on Shopify
                </label>
              </div>
              <div className="integration-actions">
                <button type="submit" className="button primary compact" disabled={fulfillMutation.isPending}>
                  <Check size={13} /> {fulfillMutation.isPending ? 'Fulfilling…' : 'Confirm Fulfill'}
                </button>
                <button type="button" className="button secondary compact" onClick={() => setFulfillingOrder(null)}>
                  <X size={13} /> Cancel
                </button>
              </div>
            </form>
          )}
          {ordersQuery.isPending ? (
            <div className="table-state">Loading live Shopify orders…</div>
          ) : ordersQuery.isError ? (
            <div className="table-error compact-error">
              <span>{ordersQuery.error instanceof Error ? ordersQuery.error.message : 'Could not load Shopify orders.'}</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Order</th><th>Date</th><th>Units</th><th>Payment</th><th>Fulfillment</th><th>Total</th><th>Action</th></tr></thead>
                <tbody>
                  {orders.length ? orders.map((order) => (
                    <tr key={order.id}>
                      <td data-label="Order">{order.name}</td>
                      <td data-label="Date">{order.createdAt}</td>
                      <td data-label="Units">{order.itemUnits}</td>
                      <td data-label="Payment">{order.financialStatus || '—'}</td>
                      <td data-label="Fulfillment">{order.fulfillmentStatus || '—'}</td>
                      <td data-label="Total">{order.currencyCode} {order.totalAmount}</td>
                      <td data-label="Action">
                        {order.fulfillable ? (
                          <button type="button" className="table-action" disabled={anyBusy} onClick={() => { setActionNotice(''); setFulfillingOrder(order); }}>
                            <Truck size={13} /> Fulfill
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                  )) : <tr><td colSpan={7}>No live Shopify orders found.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'products' && (
        <>
          {editingProduct && (
            <form className="assistant-answer info" style={{ margin: '10px 14px' }} onSubmit={submitProductEdit}>
              <b>Edit Shopify Product: {editingProduct.title}</b>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="shopify-prod-title">Title</label>
                  <input id="shopify-prod-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required maxLength={255} />
                </div>
                <div className="field">
                  <label htmlFor="shopify-prod-status">Status</label>
                  <select id="shopify-prod-status" value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="DRAFT">DRAFT</option>
                    <option value="ARCHIVED">ARCHIVED</option>
                  </select>
                </div>
                {editingProduct.primaryVariantId && (
                  <div className="field">
                    <label htmlFor="shopify-prod-price">Primary Price</label>
                    <input id="shopify-prod-price" type="number" step="0.01" min="0" value={editPrice} onChange={(e) => setEditPrice(e.target.value)} />
                  </div>
                )}
                {editingProduct.inventoryItemId && editingProduct.primaryLocationId && (
                  <div className="field">
                    <label htmlFor="shopify-prod-stock">Primary Stock Qty</label>
                    <input id="shopify-prod-stock" type="number" step="1" min="0" value={editStock} onChange={(e) => setEditStock(e.target.value)} />
                  </div>
                )}
              </div>
              <div className="integration-actions">
                <button type="submit" className="button primary compact" disabled={saveProductMutation.isPending}>
                  <Check size={13} /> {saveProductMutation.isPending ? 'Saving…' : 'Save to Shopify'}
                </button>
                <button type="button" className="button secondary compact" onClick={() => setEditingProduct(null)}>
                  <X size={13} /> Cancel
                </button>
              </div>
            </form>
          )}
          {productsQuery.isPending ? (
            <div className="table-state">Loading live Shopify products…</div>
          ) : productsQuery.isError ? (
            <div className="table-error compact-error">
              <span>{productsQuery.error instanceof Error ? productsQuery.error.message : 'Could not load Shopify products.'}</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Product</th><th>Primary SKU</th><th>Price</th><th>Stock</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {products.length ? products.map((product) => (
                    <tr key={product.id}>
                      <td data-label="Product">{product.title}</td>
                      <td data-label="Primary SKU">{product.primarySku || '—'}</td>
                      <td data-label="Price">{product.primaryPrice || '—'}</td>
                      <td data-label="Stock">{product.totalInventory}</td>
                      <td data-label="Status">{product.status}</td>
                      <td data-label="Action">
                        <button type="button" className="table-action" disabled={anyBusy} onClick={() => startEditProduct(product)}>
                          <Pencil size={13} /> Edit
                        </button>
                      </td>
                    </tr>
                  )) : <tr><td colSpan={6}>No live Shopify products found.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function AdminIntegrationsPanel({
  accessToken,
  language,
}: {
  accessToken: string;
  language: UiLanguage;
}) {
  const [open, setOpen] = useState(false);
  const [shopifyTest, setShopifyTest] = useState<ShopifyTestResult | null>(null);
  const [showShopifyLive, setShowShopifyLive] = useState<'orders' | 'products' | null>(null);
  const [b2bTestMsg, setB2bTestMsg] = useState('');
  const [showB2bLive, setShowB2bLive] = useState<'orders' | 'products' | 'rfqs' | null>(null);
  const [actionError, setActionError] = useState('');

  const statusQuery = useQuery({
    queryKey: ['admin-integrations-status'],
    queryFn: () => callIntegrations<IntegrationsStatus>(accessToken, 'getStatus'),
    enabled: open && Boolean(accessToken),
    staleTime: 60_000,
    retry: false,
  });

  const testMutation = useMutation({
    mutationFn: () => callIntegrations<ShopifyTestResult>(accessToken, 'testShopify'),
    onSuccess: (data) => {
      setActionError('');
      setShopifyTest(data);
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Shopify test failed.'),
  });

  const testB2bMutation = useMutation({
    mutationFn: () => callIntegrations<{ connected: boolean; siteUrl: string }>(accessToken, 'testB2b'),
    onSuccess: (data) => {
      setActionError('');
      setB2bTestMsg(`Mahalaxmi B2B connected: ${data.siteUrl}`);
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Mahalaxmi B2B test failed.'),
  });

  const shopifyChannel = statusQuery.data?.channels.find((channel) => channel.id === 'shopify');
  const b2bChannel = statusQuery.data?.channels.find((channel) => channel.id === 'mahalaxmi_b2b');

  return (
    <section className="assistant-panel integrations-panel" aria-label="Admin marketplace API integrations">
      <button
        type="button"
        className="assistant-toggle"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
      >
        <span className="assistant-title">
          <KeyRound size={15} aria-hidden="true" />
          <b>{translate(language, 'Admin API Integrations Hub')}</b>
          <small>{translate(language, 'Admin only · Server-side secrets · Read & confirmed write sync')}</small>
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {open && (
        <div className="assistant-body">
          <div className="integration-security-banner">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>
              {translate(language, 'All API tokens stay strictly on the server (Vercel Env Vars / frontend/.env.local). Secrets are never sent to the browser, stored in Google Sheets, or committed to Git.')}
            </span>
          </div>

          {statusQuery.isPending && <div className="table-state">{translate(language, 'Checking server-side integration status…')}</div>}
          {statusQuery.isError && (
            <div className="table-error compact-error">
              <span>{statusQuery.error instanceof Error ? statusQuery.error.message : 'Unable to load integration status.'}</span>
              <button type="button" className="button secondary compact" onClick={() => statusQuery.refetch()}>
                <RefreshCw size={12} /> {translate(language, 'Retry')}
              </button>
            </div>
          )}

          {statusQuery.data && (
            <div className="integration-cards">
              {statusQuery.data.channels.map((channel) => (
                <article key={channel.id} className={`integration-card${channel.configured ? ' is-ready' : ''}`}>
                  <header>
                    <b>{channel.name}</b>
                    <span className={`integration-badge${channel.configured ? ' is-live' : ''}`}>
                      {channel.configured ? translate(language, 'Configured') : translate(language, 'Not configured')}
                    </span>
                  </header>
                  <p>{channel.note}</p>
                  {channel.storeDomain && <small>Store: <code>{channel.storeDomain}</code> · API: <code>{channel.apiVersion}</code></small>}
                  {!channel.configured && channel.requiredEnvVars.length > 0 && (
                    <small className="integration-env">Env: {channel.requiredEnvVars.join(', ')}</small>
                  )}
                  {channel.id === 'mahalaxmi_b2b' && channel.configured && (
                    <div className="integration-actions">
                      <button type="button" className="button primary compact" disabled={testB2bMutation.isPending} onClick={() => testB2bMutation.mutate()}>
                        <ShieldCheck size={13} /> {testB2bMutation.isPending ? 'Testing…' : 'Test Connection'}
                      </button>
                      <button type="button" className="button secondary compact" onClick={() => setShowB2bLive('orders')}>
                        <ShoppingBag size={13} /> Live Orders
                      </button>
                      <button type="button" className="button secondary compact" onClick={() => setShowB2bLive('products')}>
                        <Boxes size={13} /> Live Inventory
                      </button>
                      <button type="button" className="button secondary compact" onClick={() => setShowB2bLive('rfqs')}>
                        <FileText size={13} /> RFQs
                      </button>
                    </div>
                  )}
                  {channel.id === 'shopify' && channel.configured && (
                    <div className="integration-actions">
                      <button type="button" className="button primary compact" disabled={testMutation.isPending} onClick={() => testMutation.mutate()}>
                        <ShieldCheck size={13} /> {testMutation.isPending ? 'Testing…' : 'Test Connection'}
                      </button>
                      <button type="button" className="button secondary compact" onClick={() => setShowShopifyLive('orders')}>
                        <ShoppingBag size={13} /> Live Orders
                      </button>
                      <button type="button" className="button secondary compact" onClick={() => setShowShopifyLive('products')}>
                        <PackageCheck size={13} /> Live Products
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {actionError && <div className="table-error compact-error"><span>{actionError}</span></div>}

          {b2bTestMsg && (
            <div className="assistant-answer ok">
              <b>{b2bTestMsg}</b>
            </div>
          )}

          {shopifyTest && (
            <div className="assistant-answer ok">
              <b>Shopify connected (Read & Write ready): {shopifyTest.shopName || shopifyTest.storeDomain}</b>
              <ul>
                <li>Domain: {shopifyTest.storeDomain}</li>
                <li>Currency: {shopifyTest.currencyCode || '—'} · API version: {shopifyTest.apiVersion}</li>
                <li>Auth mode: {shopifyTest.authMode}</li>
              </ul>
            </div>
          )}

          {b2bChannel?.configured && showB2bLive && (
            <B2bLivePanel
              key={showB2bLive}
              accessToken={accessToken}
              language={language}
              defaultTab={showB2bLive}
              canSyncOrders={true}
            />
          )}

          {shopifyChannel?.configured && showShopifyLive && (
            <ShopifyLivePanel
              key={showShopifyLive}
              accessToken={accessToken}
              language={language}
              defaultTab={showShopifyLive}
              canSyncOrders={true}
            />
          )}
        </div>
      )}
    </section>
  );
}
