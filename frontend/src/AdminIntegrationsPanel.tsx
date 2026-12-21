import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, KeyRound, PackageCheck, RefreshCw, ShieldCheck, ShoppingBag } from 'lucide-react';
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
  totalAmount: string;
  currencyCode: string;
  itemUnits: number;
};

type ShopifyProductRow = {
  id: string;
  title: string;
  status: string;
  totalInventory: number;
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

  const shopifyChannel = statusQuery.data?.channels.find((channel) => channel.id === 'shopify');
  const anyBusy = testMutation.isPending || ordersMutation.isPending || productsMutation.isPending;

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
          <small>{translate(language, 'Admin only · Server-side secrets · Read-only sync checks')}</small>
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

          {actionError && <div className="table-error compact-error"><span>{actionError}</span></div>}

          {shopifyTest && (
            <div className="assistant-answer ok">
              <b>Shopify connected (Read-only): {shopifyTest.shopName || shopifyTest.storeDomain}</b>
              <ul>
                <li>Domain: {shopifyTest.storeDomain}</li>
                <li>Currency: {shopifyTest.currencyCode || '—'} · API version: {shopifyTest.apiVersion}</li>
                <li>Auth mode: {shopifyTest.authMode}</li>
              </ul>
            </div>
          )}

          {shopifyChannel?.configured && shopifyOrders && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Order</th><th>Date</th><th>Units</th><th>Payment</th><th>Fulfillment</th><th>Total</th></tr></thead>
                <tbody>
                  {shopifyOrders.length ? shopifyOrders.map((order) => (
                    <tr key={order.id}>
                      <td>{order.name}</td>
                      <td>{order.createdAt}</td>
                      <td>{order.itemUnits}</td>
                      <td>{order.financialStatus || '—'}</td>
                      <td>{order.fulfillmentStatus || '—'}</td>
                      <td>{order.currencyCode} {order.totalAmount}</td>
                    </tr>
                  )) : <tr><td colSpan={6}>No recent Shopify orders returned.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {shopifyChannel?.configured && shopifyProducts && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Product</th><th>Primary SKU</th><th>Price</th><th>Stock</th><th>Status</th></tr></thead>
                <tbody>
                  {shopifyProducts.length ? shopifyProducts.map((product) => (
                    <tr key={product.id}>
                      <td>{product.title}</td>
                      <td>{product.primarySku || '—'}</td>
                      <td>{product.primaryPrice || '—'}</td>
                      <td>{product.totalInventory}</td>
                      <td>{product.status}</td>
                    </tr>
                  )) : <tr><td colSpan={5}>No Shopify products returned.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
