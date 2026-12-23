import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronUp, KeyRound, PackageCheck, Pencil, RefreshCw, ShieldCheck, ShoppingBag, Truck, X } from 'lucide-react';
import { translate, type UiLanguage } from './i18n';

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

type ShopifyOrderRow = {
  id: string;
  name: string;
  createdAt: string;
  financialStatus: string;
  fulfillmentStatus: string;
  fulfillable?: boolean;
  totalAmount: string;
  currencyCode: string;
  itemUnits: number;
};

type ShopifyProductRow = {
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

export default function AdminIntegrationsPanel({
  accessToken,
  language,
}: {
  accessToken: string;
  language: UiLanguage;
}) {
  const [open, setOpen] = useState(false);
  const [shopifyTest, setShopifyTest] = useState<ShopifyTestResult | null>(null);
  const [shopifyOrders, setShopifyOrders] = useState<ShopifyOrderRow[] | null>(null);
  const [shopifyProducts, setShopifyProducts] = useState<ShopifyProductRow[] | null>(null);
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

  const ordersMutation = useMutation({
    mutationFn: () => callIntegrations<{ orders: ShopifyOrderRow[] }>(accessToken, 'listShopifyOrders', { limit: 10 }),
    onSuccess: (data) => {
      setActionError('');
      setShopifyOrders(data.orders);
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Could not fetch Shopify orders.'),
  });

  const productsMutation = useMutation({
    mutationFn: () => callIntegrations<{ products: ShopifyProductRow[] }>(accessToken, 'listShopifyProducts', { limit: 10 }),
    onSuccess: (data) => {
      setActionError('');
      setShopifyProducts(data.products);
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Could not fetch Shopify products.'),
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
      setActionNotice('Shopify product updated successfully.');
      setEditingProduct(null);
      productsMutation.mutate();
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
      ordersMutation.mutate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Could not fulfill Shopify order.'),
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

  const shopifyChannel = statusQuery.data?.channels.find((channel) => channel.id === 'shopify');
  const anyBusy = testMutation.isPending || ordersMutation.isPending || productsMutation.isPending || saveProductMutation.isPending || fulfillMutation.isPending;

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
                  {channel.id === 'shopify' && channel.configured && (
                    <div className="integration-actions">
                      <button type="button" className="button primary compact" disabled={anyBusy} onClick={() => testMutation.mutate()}>
                        <ShieldCheck size={13} /> {testMutation.isPending ? 'Testing…' : 'Test Connection'}
                      </button>
                      <button type="button" className="button secondary compact" disabled={anyBusy} onClick={() => ordersMutation.mutate()}>
                        <ShoppingBag size={13} /> {ordersMutation.isPending ? 'Loading…' : 'Preview Orders'}
                      </button>
                      <button type="button" className="button secondary compact" disabled={anyBusy} onClick={() => productsMutation.mutate()}>
                        <PackageCheck size={13} /> {productsMutation.isPending ? 'Loading…' : 'Preview Products'}
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {actionNotice && <div className="assistant-answer ok"><b>{actionNotice}</b></div>}
          {actionError && <div className="table-error compact-error"><span>{actionError}</span></div>}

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

          {fulfillingOrder && (
            <form className="assistant-answer info" onSubmit={submitFulfill}>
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

          {shopifyChannel?.configured && shopifyOrders && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Order</th><th>Date</th><th>Units</th><th>Payment</th><th>Fulfillment</th><th>Total</th><th>Action</th></tr></thead>
                <tbody>
                  {shopifyOrders.length ? shopifyOrders.map((order) => (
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
                  )) : <tr><td colSpan={7}>No recent Shopify orders returned.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {editingProduct && (
            <form className="assistant-answer info" onSubmit={submitProductEdit}>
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

          {shopifyChannel?.configured && shopifyProducts && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Product</th><th>Primary SKU</th><th>Price</th><th>Stock</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {shopifyProducts.length ? shopifyProducts.map((product) => (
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
                  )) : <tr><td colSpan={6}>No Shopify products returned.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
