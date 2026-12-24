import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, Check, FileText, Pencil, RefreshCw, ShoppingBag, Truck, X } from 'lucide-react';
import { callErp } from './api';
import { translate, type UiLanguage } from './i18n';
import type { ErpRecord, RecordPage } from './types';

const B2B_ORDER_STATUSES = ['PLACED', 'MILL_PROCESSING', 'PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'];
const B2B_PAYMENT_STATUSES = ['PAID', 'PENDING', 'REFUNDED', 'CREDIT_APPROVED'];

export type B2bOrderItem = {
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  gstRate: number;
};

export type B2bOrderRow = {
  id: string;
  orderNumber: string;
  createdAt: string;
  source: string;
  companyName: string;
  isB2b: boolean;
  gstNumber: string;
  subtotal: number;
  totalTax: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  status: string;
  courierName: string;
  trackingNumber: string;
  items: B2bOrderItem[];
};

export type B2bProductRow = {
  id: string;
  name: string;
  sku: string;
  categoryName: string;
  subcategory: string;
  mrp: number;
  retailPrice: number;
  stock: number;
  moq: number;
  hsnCode: string;
  gstRate: number;
  updatedAt: string;
};

export type B2bRfqRow = {
  id: string;
  companyName: string;
  productName: string;
  quantity: number;
  status: string;
  createdAt: string;
};

async function callB2b<T>(accessToken: string, action: string, body: Record<string, unknown> = {}): Promise<T> {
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
    throw new Error(payload.error || `B2B integration request failed (${response.status}).`);
  }
  if (!('data' in payload)) throw new Error('B2B integration API returned an empty response.');
  return payload.data as T;
}

export default function B2bLivePanel({
  accessToken,
  language,
  defaultTab = 'orders',
  canSyncOrders = false,
  onOrdersSynced,
}: {
  accessToken: string;
  language: UiLanguage;
  defaultTab?: 'orders' | 'products' | 'rfqs';
  canSyncOrders?: boolean;
  onOrdersSynced?: () => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'orders' | 'products' | 'rfqs'>(defaultTab);
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [editingOrder, setEditingOrder] = useState<B2bOrderRow | null>(null);
  const [orderStatus, setOrderStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [courierName, setCourierName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [orderNote, setOrderNote] = useState('');

  const [editingProduct, setEditingProduct] = useState<B2bProductRow | null>(null);
  const [editStock, setEditStock] = useState('');
  const [editRetailPrice, setEditRetailPrice] = useState('');
  const [editMrp, setEditMrp] = useState('');
  const [editMoq, setEditMoq] = useState('');
  const [editGst, setEditGst] = useState('');
  const [editHsn, setEditHsn] = useState('');

  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const ordersQuery = useQuery({
    queryKey: ['b2b-live-orders'],
    queryFn: () => callB2b<{ orders: B2bOrderRow[] }>(accessToken, 'listB2bOrders', { limit: 100 }),
    enabled: Boolean(accessToken),
    staleTime: 30_000,
    retry: false,
  });

  const productsQuery = useQuery({
    queryKey: ['b2b-live-products', lowStockOnly],
    queryFn: () => callB2b<{ products: B2bProductRow[] }>(accessToken, 'listB2bProducts', { limit: 200, lowStock: lowStockOnly }),
    enabled: Boolean(accessToken) && tab === 'products',
    staleTime: 30_000,
    retry: false,
  });

  const rfqsQuery = useQuery({
    queryKey: ['b2b-live-rfqs'],
    queryFn: () => callB2b<{ rfqs: B2bRfqRow[] }>(accessToken, 'listB2bRfqs', { limit: 50 }),
    enabled: Boolean(accessToken) && tab === 'rfqs',
    staleTime: 30_000,
    retry: false,
  });

  const updateOrderMutation = useMutation({
    mutationFn: (order: B2bOrderRow) => callB2b<{ success: boolean; orderNumber: string }>(accessToken, 'updateB2bOrderStatus', {
      confirmed: true,
      orderNumber: order.orderNumber || undefined,
      id: order.orderNumber ? undefined : order.id,
      ...(orderStatus ? { status: orderStatus } : {}),
      ...(paymentStatus ? { paymentStatus } : {}),
      ...(courierName.trim() ? { courierName: courierName.trim() } : {}),
      ...(trackingNumber.trim() ? { trackingNumber: trackingNumber.trim() } : {}),
      ...(orderNote.trim() ? { note: orderNote.trim() } : {}),
    }),
    onSuccess: (data) => {
      setErrorMsg('');
      setNotice(`B2B order ${data.orderNumber || ''} updated live on mahalaxmimanufacturer.com.`.trim());
      setEditingOrder(null);
      void ordersQuery.refetch();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update B2B order.'),
  });

  const updateProductMutation = useMutation({
    mutationFn: (product: B2bProductRow) => callB2b<{ success: boolean; updatedCount: number }>(accessToken, 'updateB2bStock', {
      confirmed: true,
      items: [{
        ...(product.sku ? { sku: product.sku } : { id: product.id }),
        ...(editStock.trim() !== '' ? { stock: Number(editStock) } : {}),
        ...(editRetailPrice.trim() !== '' ? { retail_price: Number(editRetailPrice) } : {}),
        ...(editMrp.trim() !== '' ? { mrp: Number(editMrp) } : {}),
        ...(editMoq.trim() !== '' ? { moq: Number(editMoq) } : {}),
        ...(editGst.trim() !== '' ? { gst_rate: Number(editGst) } : {}),
        ...(editHsn.trim() !== '' ? { hsn_code: editHsn.trim() } : {}),
      }],
    }),
    onSuccess: () => {
      setErrorMsg('');
      setNotice('B2B product stock / pricing updated live.');
      setEditingProduct(null);
      void productsQuery.refetch();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update B2B stock/pricing.'),
  });

  const syncOrdersMutation = useMutation({
    mutationFn: async () => {
      const liveOrders = ordersQuery.data?.orders || [];
      if (!liveOrders.length) return { created: 0, skipped: 0, failed: 0 };

      const existing = await callErp<RecordPage>(accessToken, 'listRecords', ['B2B_Orders', { offset: 0, limit: 250 }]);
      const existingNumbers = new Set<string>();
      (existing.records || []).forEach((rec: ErpRecord) => {
        const num = String(rec.Order_Number || '').trim().toUpperCase();
        if (num) existingNumbers.add(num);
      });

      let created = 0;
      let skipped = 0;
      let failed = 0;
      for (const order of liveOrders) {
        const orderNumber = String(order.orderNumber || '').trim();
        if (!orderNumber || existingNumbers.has(orderNumber.toUpperCase())) {
          skipped += 1;
          continue;
        }
        try {
          await callErp(accessToken, 'saveRecord', [{
            sheetName: 'B2B_Orders',
            record: {
              Order_Number: orderNumber,
              Order_Date: order.createdAt || new Date().toISOString().slice(0, 10),
              Status: order.status || 'PLACED',
              Total_Amount: Number(order.totalAmount) || 0,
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
      setErrorMsg(failed > 0 ? `${failed} order(s) could not be synced. Retry to complete.` : '');
      setNotice(`B2B orders synced: ${created} added to B2B Orders, ${skipped} already existed.`);
      void queryClient.invalidateQueries({ queryKey: ['records', 'B2B_Orders'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] });
      onOrdersSynced?.();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'B2B order sync failed.'),
  });

  function startEditOrder(order: B2bOrderRow) {
    setNotice('');
    setErrorMsg('');
    setEditingOrder(order);
    setOrderStatus(order.status || '');
    setPaymentStatus(order.paymentStatus || '');
    setCourierName(order.courierName || '');
    setTrackingNumber(order.trackingNumber || '');
    setOrderNote('');
  }

  function startEditProduct(product: B2bProductRow) {
    setNotice('');
    setErrorMsg('');
    setEditingProduct(product);
    setEditStock(String(product.stock ?? 0));
    setEditRetailPrice(String(product.retailPrice ?? 0));
    setEditMrp(String(product.mrp ?? 0));
    setEditMoq(String(product.moq || 1));
    setEditGst(String(product.gstRate ?? 0));
    setEditHsn(product.hsnCode || '');
  }

  function submitOrderEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingOrder) return;
    if (!window.confirm(`Update live B2B order ${editingOrder.orderNumber}?`)) return;
    updateOrderMutation.mutate(editingOrder);
  }

  function submitProductEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingProduct) return;
    if (!window.confirm(`Update live stock/price for "${editingProduct.name}" (${editingProduct.sku})?`)) return;
    updateProductMutation.mutate(editingProduct);
  }

  function confirmSyncOrders() {
    const count = ordersQuery.data?.orders?.length || 0;
    if (!count) return;
    if (!window.confirm(`Sync up to ${count} live B2B order(s) into ERP B2B Orders? Existing orders will be skipped safely.`)) return;
    syncOrdersMutation.mutate();
  }

  const orders = ordersQuery.data?.orders || [];
  const products = productsQuery.data?.products || [];
  const rfqs = rfqsQuery.data?.rfqs || [];
  const anyBusy = ordersQuery.isFetching || productsQuery.isFetching || rfqsQuery.isFetching
    || updateOrderMutation.isPending || updateProductMutation.isPending || syncOrdersMutation.isPending;

  return (
    <section className="cutting-report integrations-panel" aria-label="Live Mahalaxmi B2B website">
      <div className="cutting-report-head">
        <div>
          <p className="eyebrow">{translate(language, 'MAHALAXMI B2B LIVE')}</p>
          <h2>{translate(language, 'Orders, Inventory & Wholesale RFQs')}</h2>
        </div>
        <div className="integration-actions">
          <button type="button" className={`button compact ${tab === 'orders' ? 'primary' : 'secondary'}`} onClick={() => setTab('orders')}>
            <ShoppingBag size={13} /> Orders ({ordersQuery.isSuccess ? orders.length : '…'})
          </button>
          <button type="button" className={`button compact ${tab === 'products' ? 'primary' : 'secondary'}`} onClick={() => setTab('products')}>
            <Boxes size={13} /> Inventory ({productsQuery.isSuccess ? products.length : '…'})
          </button>
          <button type="button" className={`button compact ${tab === 'rfqs' ? 'primary' : 'secondary'}`} onClick={() => setTab('rfqs')}>
            <FileText size={13} /> RFQs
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
              setNotice('');
              setErrorMsg('');
              if (tab === 'orders') void ordersQuery.refetch();
              if (tab === 'products') void productsQuery.refetch();
              if (tab === 'rfqs') void rfqsQuery.refetch();
            }}
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {notice && <div className="assistant-answer ok" style={{ margin: '10px 14px 0' }}><b>{notice}</b></div>}
      {errorMsg && <div className="table-error compact-error"><span>{errorMsg}</span></div>}

      {tab === 'orders' && (
        <>
          {editingOrder && (
            <form className="assistant-answer info" style={{ margin: '10px 14px' }} onSubmit={submitOrderEdit}>
              <b>Update B2B Order {editingOrder.orderNumber}</b>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="b2b-order-status">Order Status</label>
                  <select id="b2b-order-status" value={orderStatus} onChange={(e) => setOrderStatus(e.target.value)}>
                    <option value="">Keep unchanged</option>
                    {B2B_ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="b2b-pay-status">Payment Status</label>
                  <select id="b2b-pay-status" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
                    <option value="">Keep unchanged</option>
                    {B2B_PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="b2b-courier">Courier Name</label>
                  <input id="b2b-courier" value={courierName} onChange={(e) => setCourierName(e.target.value)} maxLength={100} />
                </div>
                <div className="field">
                  <label htmlFor="b2b-tracking">Tracking Number</label>
                  <input id="b2b-tracking" value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} maxLength={100} />
                </div>
                <div className="field full">
                  <label htmlFor="b2b-note">Note (optional, max 240 chars)</label>
                  <input id="b2b-note" value={orderNote} onChange={(e) => setOrderNote(e.target.value)} maxLength={240} />
                </div>
              </div>
              <div className="integration-actions">
                <button type="submit" className="button primary compact" disabled={updateOrderMutation.isPending}>
                  <Check size={13} /> {updateOrderMutation.isPending ? 'Saving…' : 'Save to B2B Site'}
                </button>
                <button type="button" className="button secondary compact" onClick={() => setEditingOrder(null)}>
                  <X size={13} /> Cancel
                </button>
              </div>
            </form>
          )}
          {ordersQuery.isPending ? (
            <div className="table-state">Loading live Mahalaxmi B2B orders…</div>
          ) : ordersQuery.isError ? (
            <div className="table-error compact-error">
              <span>{ordersQuery.error instanceof Error ? ordersQuery.error.message : 'Could not load B2B orders.'}</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Order #</th><th>Date</th><th>Company / Party</th><th>Items</th><th>Payment</th><th>Status</th><th>Total</th><th>Action</th></tr></thead>
                <tbody>
                  {orders.length ? orders.map((order) => (
                    <tr key={order.id || order.orderNumber}>
                      <td data-label="Order #">{order.orderNumber}</td>
                      <td data-label="Date">{order.createdAt}</td>
                      <td data-label="Company">{order.companyName || '—'}{order.source ? ` · ${order.source}` : ''}</td>
                      <td data-label="Items">{order.items.reduce((sum, i) => sum + i.quantity, 0)} units</td>
                      <td data-label="Payment">{order.paymentStatus || '—'}</td>
                      <td data-label="Status">{order.status || '—'}</td>
                      <td data-label="Total">₹{order.totalAmount}</td>
                      <td data-label="Action">
                        <button type="button" className="table-action" disabled={anyBusy} onClick={() => startEditOrder(order)}>
                          <Truck size={13} /> Update
                        </button>
                      </td>
                    </tr>
                  )) : <tr><td colSpan={8}>No live B2B orders returned.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'products' && (
        <>
          <div style={{ display: 'flex', gap: 8, padding: '10px 14px 0', alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600 }}>
              <input type="checkbox" checked={lowStockOnly} onChange={(e) => setLowStockOnly(e.target.checked)} />
              Low stock only
            </label>
          </div>
          {editingProduct && (
            <form className="assistant-answer info" style={{ margin: '10px 14px' }} onSubmit={submitProductEdit}>
              <b>Edit B2B Stock & Price: {editingProduct.name} ({editingProduct.sku})</b>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="b2b-prod-stock">Stock</label>
                  <input id="b2b-prod-stock" type="number" step="1" min="0" value={editStock} onChange={(e) => setEditStock(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="b2b-prod-price">Retail / Sale Price</label>
                  <input id="b2b-prod-price" type="number" step="0.01" min="0" value={editRetailPrice} onChange={(e) => setEditRetailPrice(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="b2b-prod-mrp">MRP</label>
                  <input id="b2b-prod-mrp" type="number" step="0.01" min="0" value={editMrp} onChange={(e) => setEditMrp(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="b2b-prod-moq">MOQ</label>
                  <input id="b2b-prod-moq" type="number" step="1" min="1" value={editMoq} onChange={(e) => setEditMoq(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="b2b-prod-gst">GST Rate (%)</label>
                  <input id="b2b-prod-gst" type="number" step="0.01" min="0" max="100" value={editGst} onChange={(e) => setEditGst(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="b2b-prod-hsn">HSN Code</label>
                  <input id="b2b-prod-hsn" value={editHsn} onChange={(e) => setEditHsn(e.target.value)} maxLength={32} />
                </div>
              </div>
              <div className="integration-actions">
                <button type="submit" className="button primary compact" disabled={updateProductMutation.isPending}>
                  <Check size={13} /> {updateProductMutation.isPending ? 'Saving…' : 'Save to B2B Site'}
                </button>
                <button type="button" className="button secondary compact" onClick={() => setEditingProduct(null)}>
                  <X size={13} /> Cancel
                </button>
              </div>
            </form>
          )}
          {productsQuery.isPending ? (
            <div className="table-state">Loading live B2B products & inventory…</div>
          ) : productsQuery.isError ? (
            <div className="table-error compact-error">
              <span>{productsQuery.error instanceof Error ? productsQuery.error.message : 'Could not load B2B products.'}</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Price</th><th>MRP</th><th>Stock</th><th>MOQ</th><th>Action</th></tr></thead>
                <tbody>
                  {products.length ? products.map((product) => (
                    <tr key={product.id || product.sku}>
                      <td data-label="Product">{product.name}</td>
                      <td data-label="SKU">{product.sku || '—'}</td>
                      <td data-label="Category">{product.categoryName || '—'}</td>
                      <td data-label="Price">₹{product.retailPrice}</td>
                      <td data-label="MRP">₹{product.mrp}</td>
                      <td data-label="Stock">{product.stock}</td>
                      <td data-label="MOQ">{product.moq}</td>
                      <td data-label="Action">
                        <button type="button" className="table-action" disabled={anyBusy} onClick={() => startEditProduct(product)}>
                          <Pencil size={13} /> Edit
                        </button>
                      </td>
                    </tr>
                  )) : <tr><td colSpan={8}>No live B2B products returned.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'rfqs' && (
        rfqsQuery.isPending ? (
          <div className="table-state">Loading wholesale RFQs…</div>
        ) : rfqsQuery.isError ? (
          <div className="table-error compact-error">
            <span>{rfqsQuery.error instanceof Error ? rfqsQuery.error.message : 'Could not load wholesale RFQs.'}</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Company</th><th>Product / Subject</th><th>Qty</th><th>Status</th></tr></thead>
              <tbody>
                {rfqs.length ? rfqs.map((rfq) => (
                  <tr key={rfq.id}>
                    <td data-label="Date">{rfq.createdAt || '—'}</td>
                    <td data-label="Company">{rfq.companyName || '—'}</td>
                    <td data-label="Product">{rfq.productName || '—'}</td>
                    <td data-label="Qty">{rfq.quantity || '—'}</td>
                    <td data-label="Status">{rfq.status || '—'}</td>
                  </tr>
                )) : <tr><td colSpan={5}>No wholesale RFQs found.</td></tr>}
              </tbody>
            </table>
          </div>
        )
      )}
    </section>
  );
}
