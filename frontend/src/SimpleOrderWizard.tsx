import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Mic, Minus, Plus, Search, Volume2 } from 'lucide-react';
import { callErp, newIdempotencyKey } from './api';
import type { UiLanguage } from './i18n';
import type { ErpRecord } from './types';

type CartItem = {
  productId: string;
  productName: string;
  imageUrl: string;
  price: number | '';
  qty: number;
};

type DraftState = {
  step: 1 | 2 | 3;
  customerId: string;
  customerName: string;
  customerPhone: string;
  cart: CartItem[];
};

const DRAFT_KEY = 'mahalaxmi_simple_order_draft_v1';

const TEXT = {
  gu: {
    title: 'નવો ઓર્ડર',
    step1: '૧. ગ્રાહક',
    step2: '૨. માલ',
    step3: '૩. પાક્કું',
    back: 'પાછા',
    next: 'આગળ',
    searchCust: 'નામ કે મોબાઇલ શોધો...',
    newCustBtn: '+ નવો ગ્રાહક',
    custName: 'ગ્રાહકનું નામ',
    custPhone: 'મોબાઇલ નંબર',
    addCustSave: 'ગ્રાહક ઉમેરો',
    allCats: 'બધી કેટેગરી',
    searchProd: 'માલ શોધો...',
    noPrice: 'ભાવ નથી (માલિક નક્કી કરશે)',
    total: 'કુલ રકમ',
    placeOrder: 'ઓર્ડર નાખો',
    saving: 'સેવ થાય છે...',
    success: 'ઓર્ડર સેવ થઈ ગયો!',
    successPending: 'ઓર્ડર સેવ થયો (ભાવ માટે માલિકને મોકલ્યો છે).',
    heard: 'સાંભળ્યું:',
    confirmVoice: 'બરાબર છે?',
    yes: 'હા',
    no: 'ના',
    speakLabel: 'સાંભળો',
    micLabel: 'બોલો',
    stock: 'સ્ટોક',
    emptyCart: 'ઓછામાં ઓછો ૧ માલ પસંદ કરો.',
  },
  hi: {
    title: 'नया ऑर्डर',
    step1: '१. ग्राहक',
    step2: '२. माल',
    step3: '३. पक्का',
    back: 'पीछे',
    next: 'आगे',
    searchCust: 'नाम या मोबाइल खोजें...',
    newCustBtn: '+ नया ग्राहक',
    custName: 'ग्राहक का नाम',
    custPhone: 'मोबाइल नंबर',
    addCustSave: 'ग्राहक जोड़ें',
    allCats: 'सभी कैटेगरी',
    searchProd: 'माल खोजें...',
    noPrice: 'भाव नहीं (मालिक तय करेंगे)',
    total: 'कुल रकम',
    placeOrder: 'ऑर्डर डालें',
    saving: 'सेव हो रहा है...',
    success: 'ऑर्डर सेव हो गया!',
    successPending: 'ऑर्डर सेव हुआ (भाव के लिए मालिक को भेजा है)।',
    heard: 'सुना:',
    confirmVoice: 'बराबर है?',
    yes: 'हाँ',
    no: 'नहीं',
    speakLabel: 'सुनें',
    micLabel: 'बोलें',
    stock: 'स्टॉक',
    emptyCart: 'कम से कम १ माल चुनें।',
  },
  en: {
    title: 'New Order',
    step1: '1. Customer',
    step2: '2. Products',
    step3: '3. Confirm',
    back: 'Back',
    next: 'Next',
    searchCust: 'Search name or mobile...',
    newCustBtn: '+ New Customer',
    custName: 'Customer Name',
    custPhone: 'Mobile Number',
    addCustSave: 'Add Customer',
    allCats: 'All Categories',
    searchProd: 'Search product...',
    noPrice: 'No price (Owner will set)',
    total: 'Total',
    placeOrder: 'Place Order',
    saving: 'Saving...',
    success: 'Order saved!',
    successPending: 'Order saved (sent to Owner for price).',
    heard: 'Heard:',
    confirmVoice: 'Is this right?',
    yes: 'Yes',
    no: 'No',
    speakLabel: 'Listen',
    micLabel: 'Speak',
    stock: 'Stock',
    emptyCart: 'Select at least 1 product.',
  },
};

export default function SimpleOrderWizard({
  accessToken,
  language,
  onClose,
}: {
  accessToken: string;
  language: UiLanguage;
  onClose: () => void;
}) {
  const t = TEXT[language] || TEXT.gu;

  const [draft, setDraft] = useState<DraftState>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) return JSON.parse(raw) as DraftState;
    } catch { /* ignore */ }
    return { step: 1, customerId: '', customerName: '', customerPhone: '', cart: [] };
  });

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch { /* ignore */ }
  }, [draft]);

  const [customers, setCustomers] = useState<ErpRecord[]>([]);
  const [categories, setCategories] = useState<ErpRecord[]>([]);
  const [products, setProducts] = useState<ErpRecord[]>([]);
  const [custSearch, setCustSearch] = useState('');
  const [showNewCust, setShowNewCust] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [selectedCat, setSelectedCat] = useState('');
  const [prodSearch, setProdSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [doneMsg, setDoneMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [idemKey] = useState(() => newIdempotencyKey());
  const [voiceHeard, setVoiceHeard] = useState('');

  const supportsSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const supportsMic =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition,
    );

  useEffect(() => {
    callErp<{ rows?: ErpRecord[] }>(accessToken, 'listRecords', ['Customers', { pageSize: 50 }])
      .then((r) => setCustomers(r?.rows || []))
      .catch(() => {});
    callErp<{ rows?: ErpRecord[] }>(accessToken, 'listRecords', ['Product_Categories', { pageSize: 50 }])
      .then((r) => setCategories(r?.rows || []))
      .catch(() => {});
    callErp<{ rows?: ErpRecord[] }>(accessToken, 'listRecords', ['Products', { pageSize: 100 }])
      .then((r) => setProducts(r?.rows || []))
      .catch(() => {});
  }, [accessToken]);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 12);
    return customers.filter((c) =>
      String(c.Customer_Name || c.Name || '').toLowerCase().includes(q) ||
      String(c.Phone || c.Mobile || '').toLowerCase().includes(q),
    ).slice(0, 15);
  }, [custSearch, customers]);

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCat && String(p.Category_ID || '') !== selectedCat) return false;
      if (!q) return true;
      return String(p.Product_Name || p.Name || '').toLowerCase().includes(q);
    });
  }, [prodSearch, products, selectedCat]);

  function speakScreen() {
    if (!supportsSpeak) return;
    window.speechSynthesis.cancel();
    const msg =
      draft.step === 1
        ? t.step1
        : draft.step === 2
          ? t.step2
          : `${t.step3}. ${draft.customerName}`;
    const utt = new SpeechSynthesisUtterance(msg);
    utt.lang = language === 'gu' ? 'gu-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
    window.speechSynthesis.speak(utt);
  }

  function startMic() {
    const Rec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!Rec) return;
    const rec = new Rec() as {
      lang: string;
      interimResults: boolean;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      start: () => void;
    };
    rec.lang = language === 'gu' ? 'gu-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const txt = e.results?.[0]?.[0]?.transcript || '';
      if (txt) setVoiceHeard(txt);
    };
    rec.start();
  }

  function applyVoice() {
    if (!voiceHeard) return;
    if (draft.step === 1) {
      if (showNewCust) setNewCustName(voiceHeard);
      else setCustSearch(voiceHeard);
    } else if (draft.step === 2) {
      setProdSearch(voiceHeard);
    }
    setVoiceHeard('');
  }

  function updateQty(prod: ErpRecord, delta: number) {
    const pid = String(prod.ID || '');
    const pname = String(prod.Product_Name || prod.Name || 'Product');
    const img = String(prod.Image_URL || prod.image_url || prod.Photo_URL || '').trim();
    const rawPrice = prod.Selling_Price ?? prod.Price ?? '';
    const price = rawPrice !== '' && Number(rawPrice) > 0 ? Number(rawPrice) : '';

    setDraft((prev) => {
      const existing = prev.cart.find((c) => c.productId === pid);
      let nextCart: CartItem[];
      if (existing) {
        const nextQty = existing.qty + delta;
        nextCart = nextQty <= 0
          ? prev.cart.filter((c) => c.productId !== pid)
          : prev.cart.map((c) => (c.productId === pid ? { ...c, qty: nextQty } : c));
      } else if (delta > 0) {
        nextCart = [...prev.cart, { productId: pid, productName: pname, imageUrl: img, price, qty: delta }];
      } else {
        nextCart = prev.cart;
      }
      return { ...prev, cart: nextCart };
    });
  }

  const hasMissingPrice = draft.cart.some((c) => c.price === '');
  const totalAmount = draft.cart.reduce((s, c) => s + (c.price === '' ? 0 : c.price * c.qty), 0);

  async function submitOrder() {
    if (saving || draft.cart.length === 0) return;
    setSaving(true);
    setErrMsg('');
    try {
      const res = await callErp<{ ok: boolean; id: string; status: string }>(accessToken, 'createSimpleOrder', [{
        idempotencyKey: idemKey,
        customerId: draft.customerId,
        customerName: draft.customerName,
        customerPhone: draft.customerPhone,
        items: draft.cart.map((c) => ({
          productId: c.productId,
          productName: c.productName,
          qty: c.qty,
          price: c.price,
        })),
      }]);
      localStorage.removeItem(DRAFT_KEY);
      setDoneMsg(res?.status === 'PRICE_PENDING' ? t.successPending : t.success);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Order failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="simple-wizard">
      <div className="simple-wizard-head">
        <button type="button" className="button secondary simple-btn-lg" onClick={() => {
          if (draft.step > 1 && !doneMsg) setDraft((d) => ({ ...d, step: (d.step - 1) as 1 | 2 | 3 }));
          else onClose();
        }}>
          <ArrowLeft size={20} /> {t.back}
        </button>
        <h2>{t.title}</h2>
        <div style={{ display: 'flex', gap: 6 }}>
          {supportsSpeak && (
            <button type="button" className="button secondary" onClick={speakScreen} aria-label={t.speakLabel}>
              <Volume2 size={20} />
            </button>
          )}
          {supportsMic && (
            <button type="button" className="button secondary" onClick={startMic} aria-label={t.micLabel}>
              <Mic size={20} />
            </button>
          )}
        </div>
      </div>

      <div className="simple-steps-bar">
        <span className={draft.step >= 1 ? 'is-active' : ''}>{t.step1}</span>
        <span className={draft.step >= 2 ? 'is-active' : ''}>{t.step2}</span>
        <span className={draft.step >= 3 ? 'is-active' : ''}>{t.step3}</span>
      </div>

      {voiceHeard && (
        <div className="simple-voice-confirm">
          <span>{t.heard} <b>{voiceHeard}</b> — {t.confirmVoice}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="button primary" onClick={applyVoice}>{t.yes}</button>
            <button type="button" className="button secondary" onClick={() => setVoiceHeard('')}>{t.no}</button>
          </div>
        </div>
      )}

      {doneMsg ? (
        <div className="simple-done-box">
          <CheckCircle2 size={44} color="#15803d" />
          <h3>{doneMsg}</h3>
          <button type="button" className="button primary simple-btn-lg" onClick={onClose}>{t.back}</button>
        </div>
      ) : draft.step === 1 ? (
        <div className="simple-step-body">
          <div className="simple-search-row">
            <Search size={20} />
            <input
              type="search"
              value={custSearch}
              onChange={(e) => setCustSearch(e.target.value)}
              placeholder={t.searchCust}
            />
          </div>
          <button type="button" className="button secondary simple-btn-lg" onClick={() => setShowNewCust((v) => !v)}>
            {t.newCustBtn}
          </button>
          {showNewCust && (
            <div className="simple-new-cust">
              <input type="text" value={newCustName} onChange={(e) => setNewCustName(e.target.value)} placeholder={t.custName} />
              <input type="tel" value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)} placeholder={t.custPhone} />
              <button
                type="button"
                className="button primary simple-btn-lg"
                onClick={() => {
                  if (!newCustName.trim()) return;
                  setDraft((d) => ({ ...d, step: 2, customerId: '', customerName: newCustName.trim(), customerPhone: newCustPhone.trim() }));
                }}
              >
                {t.addCustSave}
              </button>
            </div>
          )}
          <div className="simple-cust-list">
            {filteredCustomers.map((c) => {
              const cname = String(c.Customer_Name || c.Name || 'Customer');
              const cphone = String(c.Phone || c.Mobile || '');
              return (
                <button
                  key={String(c.ID)}
                  type="button"
                  className="simple-cust-card"
                  onClick={() => setDraft((d) => ({ ...d, step: 2, customerId: String(c.ID || ''), customerName: cname, customerPhone: cphone }))}
                >
                  <b>{cname}</b>
                  {cphone && <span>{cphone}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ) : draft.step === 2 ? (
        <div className="simple-step-body">
          <div className="simple-search-row">
            <Search size={20} />
            <input type="search" value={prodSearch} onChange={(e) => setProdSearch(e.target.value)} placeholder={t.searchProd} />
          </div>
          {categories.length > 0 && (
            <div className="simple-cat-strip">
              <button type="button" className={`simple-cat-chip${selectedCat === '' ? ' is-active' : ''}`} onClick={() => setSelectedCat('')}>
                {t.allCats}
              </button>
              {categories.map((cat) => (
                <button
                  key={String(cat.ID)}
                  type="button"
                  className={`simple-cat-chip${selectedCat === String(cat.ID) ? ' is-active' : ''}`}
                  onClick={() => setSelectedCat(String(cat.ID))}
                >
                  {String(cat.Category_Name || 'Category')}
                </button>
              ))}
            </div>
          )}
          <div className="simple-prod-grid">
            {filteredProducts.map((p) => {
              const pid = String(p.ID || '');
              const inCart = draft.cart.find((c) => c.productId === pid)?.qty || 0;
              const imgUrl = String(p.Image_URL || p.image_url || p.Photo_URL || '').trim();
              return (
                <div key={pid} className={`simple-prod-card${inCart > 0 ? ' is-selected' : ''}`}>
                  <div className="simple-prod-img-wrap" onClick={() => updateQty(p, 1)}>
                    {imgUrl ? (
                      <img src={imgUrl} alt={String(p.Product_Name || '')} loading="lazy" />
                    ) : (
                      <span className="simple-prod-placeholder">No Photo</span>
                    )}
                  </div>
                  <b>{String(p.Product_Name || p.Name || 'Product')}</b>
                  <small>{t.stock}: {String(p.Current_Stock ?? p.Stock ?? 0)}</small>
                  <div className="simple-qty-row">
                    <button type="button" className="button secondary" onClick={() => updateQty(p, -1)} aria-label="Minus"><Minus size={18} /></button>
                    <span>{inCart}</span>
                    <button type="button" className="button primary" onClick={() => updateQty(p, 1)} aria-label="Plus"><Plus size={18} /></button>
                  </div>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="button primary simple-btn-lg"
            disabled={draft.cart.length === 0}
            onClick={() => setDraft((d) => ({ ...d, step: 3 }))}
          >
            {t.next} ({draft.cart.reduce((s, c) => s + c.qty, 0)})
          </button>
        </div>
      ) : (
        <div className="simple-step-body">
          <div className="simple-confirm-cust">
            <b>{draft.customerName}</b> {draft.customerPhone && <span>({draft.customerPhone})</span>}
          </div>
          <div className="simple-confirm-list">
            {draft.cart.map((c) => (
              <div key={c.productId} className="simple-confirm-item">
                {c.imageUrl && <img src={c.imageUrl} alt={c.productName} loading="lazy" />}
                <div style={{ flex: 1 }}>
                  <b>{c.productName}</b>
                  <div>{c.qty} × {c.price === '' ? t.noPrice : `₹${c.price}`}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="simple-confirm-total">
            {hasMissingPrice ? t.noPrice : `${t.total}: ₹${totalAmount}`}
          </div>
          {errMsg && <div className="inline-error">{errMsg}</div>}
          <button type="button" className="button primary simple-btn-lg" disabled={saving} onClick={submitOrder}>
            {saving ? t.saving : t.placeOrder}
          </button>
        </div>
      )}
    </section>
  );
}
