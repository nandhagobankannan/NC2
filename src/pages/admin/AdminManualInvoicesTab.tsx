import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import {
  adminApiRequest,
  adminDownloadFile,
  formatAdminTimestamp,
  formatInrPlain,
  hasAdminPerm,
} from './adminApi';
import {
  INDIAN_STATES,
  type AdminConsoleSession,
  type AdminSellerTaxProfile,
  type ManualInvoiceLineItem,
  type ManualInvoiceRecord,
} from './adminTypes';

interface AdminManualInvoicesTabProps {
  session: AdminConsoleSession;
  sellerTaxProfile?: AdminSellerTaxProfile;
  onUnauthorized: () => void;
}

type InvoiceSubTab = 'editor' | 'history';

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function emptyItem(): ManualInvoiceLineItem {
  return {
    title: '',
    sku: '',
    size: '',
    hsnCode: '5007',
    quantity: 1,
    unitPrice: 0,
    mrp: 0,
    gstRate: 5,
  };
}

function generateSuggestedNumber(docType: 'b2c' | 'b2b' | 'credit_note'): string {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(100 + Math.random() * 900);
  const prefix = docType === 'credit_note' ? 'NC-CN' : docType === 'b2b' ? 'NC-B2B' : 'NC-INV';
  return `${prefix}-${ymd}-${rand}`;
}

export const AdminManualInvoicesTab: React.FC<AdminManualInvoicesTabProps> = ({
  session,
  sellerTaxProfile,
  onUnauthorized,
}) => {
  const { showToast } = useToast();
  const canWrite =
    hasAdminPerm(session, 'analytics', 'write') || hasAdminPerm(session, 'staff_buckets', 'write');

  const [subTab, setSubTab] = useState<InvoiceSubTab>('editor');
  const [history, setHistory] = useState<ManualInvoiceRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Form state
  const [editingId, setEditingId] = useState<string>('');
  const [docType, setDocType] = useState<'b2c' | 'b2b' | 'credit_note'>('b2c');
  const [pricingMode, setPricingMode] = useState<'inclusive' | 'exclusive'>('inclusive');
  const [invoiceNumber, setInvoiceNumber] = useState(() => generateSuggestedNumber('b2c'));
  const [invoiceDate, setInvoiceDate] = useState(() => todayIso());
  const [orderReference, setOrderReference] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerBusinessName, setCustomerBusinessName] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryState, setDeliveryState] = useState('Tamil Nadu');
  const [pincode, setPincode] = useState('');
  const [shippingCharge, setShippingCharge] = useState('0');
  const [shippingGstRate, setShippingGstRate] = useState('5');
  const [notes, setNotes] = useState('');
  const [origInvNum, setOrigInvNum] = useState('');
  const [origInvDate, setOrigInvDate] = useState('');
  const [cnReason, setCnReason] = useState('');
  const [items, setItems] = useState<ManualInvoiceLineItem[]>([emptyItem()]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await adminApiRequest<{ invoices?: ManualInvoiceRecord[] }>(
        '/api/admin/manual-invoices',
        { roleHint: session.role, onUnauthorized }
      );
      setHistory(Array.isArray(res.invoices) ? res.invoices : []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load saved invoices.', 'error');
    } finally {
      setHistoryLoading(false);
    }
  }, [session.role, onUnauthorized, showToast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const sellerState = (sellerTaxProfile?.state || 'Tamil Nadu').trim().toLowerCase();
  const isIntraState = deliveryState.trim().toLowerCase() === sellerState;

  const estimate = useMemo(() => {
    let taxableTotal = 0;
    let totalGst = 0;
    let grandTotal = 0;

    items.forEach((it) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      const price = Math.max(0, Number(it.unitPrice) || 0);
      const rate = Math.max(0, Number(it.gstRate) || 0);
      const lineBase = qty * price;
      if (pricingMode === 'inclusive') {
        const taxable = rate > 0 ? lineBase / (1 + rate / 100) : lineBase;
        const gst = lineBase - taxable;
        taxableTotal += taxable;
        totalGst += gst;
        grandTotal += lineBase;
      } else {
        const gst = lineBase * (rate / 100);
        taxableTotal += lineBase;
        totalGst += gst;
        grandTotal += lineBase + gst;
      }
    });

    const ship = Math.max(0, Number(shippingCharge) || 0);
    const shipRate = Math.max(0, Number(shippingGstRate) || 0);
    if (ship > 0) {
      if (pricingMode === 'inclusive') {
        const taxable = shipRate > 0 ? ship / (1 + shipRate / 100) : ship;
        taxableTotal += taxable;
        totalGst += ship - taxable;
        grandTotal += ship;
      } else {
        const gst = ship * (shipRate / 100);
        taxableTotal += ship;
        totalGst += gst;
        grandTotal += ship + gst;
      }
    }

    return {
      taxableTotal,
      cgst: isIntraState ? totalGst / 2 : 0,
      sgst: isIntraState ? totalGst / 2 : 0,
      igst: isIntraState ? 0 : totalGst,
      totalGst,
      grandTotal,
    };
  }, [items, pricingMode, shippingCharge, shippingGstRate, isIntraState]);

  const resetForm = (nextType: 'b2c' | 'b2b' | 'credit_note' = 'b2c') => {
    setEditingId('');
    setDocType(nextType);
    setPricingMode('inclusive');
    setInvoiceNumber(generateSuggestedNumber(nextType));
    setInvoiceDate(todayIso());
    setOrderReference('');
    setCustomerName('');
    setCustomerBusinessName('');
    setCustomerGstin('');
    setCustomerPhone('');
    setCustomerEmail('');
    setDeliveryAddress('');
    setDeliveryState(sellerTaxProfile?.state || 'Tamil Nadu');
    setPincode('');
    setShippingCharge('0');
    setShippingGstRate('5');
    setNotes('');
    setOrigInvNum('');
    setOrigInvDate('');
    setCnReason('');
    setItems([emptyItem()]);
  };

  const loadIntoEditor = (rec: ManualInvoiceRecord) => {
    setEditingId(rec.id);
    setDocType(rec.docType || 'b2c');
    setPricingMode(rec.pricingMode || 'inclusive');
    setInvoiceNumber(rec.invoiceNumber || '');
    setInvoiceDate(rec.invoiceDate || todayIso());
    setOrderReference(rec.orderReference || '');
    setCustomerName(rec.customerName || '');
    setCustomerBusinessName(rec.customerBusinessName || '');
    setCustomerGstin(rec.customerGstin || '');
    setCustomerPhone(rec.customerPhone || '');
    setCustomerEmail(rec.customerEmail || '');
    setDeliveryAddress(rec.deliveryAddress || rec.billingAddress || '');
    setDeliveryState(rec.deliveryState || sellerTaxProfile?.state || 'Tamil Nadu');
    setPincode(rec.pincode || '');
    setShippingCharge(String(rec.shippingCharge || 0));
    setShippingGstRate(String(rec.shippingGstRate ?? 5));
    setNotes(rec.notes || '');
    setOrigInvNum(rec.creditNoteMeta?.originalInvoiceNumber || '');
    setOrigInvDate(rec.creditNoteMeta?.originalInvoiceDate || '');
    setCnReason(rec.creditNoteMeta?.reason || '');
    setItems(
      Array.isArray(rec.items) && rec.items.length > 0
        ? rec.items.map((it) => ({ ...it }))
        : [emptyItem()]
    );
    setSubTab('editor');
  };

  const buildPayload = () => ({
    ...(editingId ? { id: editingId } : {}),
    docType,
    pricingMode,
    invoiceNumber: invoiceNumber.trim(),
    invoiceDate,
    orderReference: orderReference.trim(),
    customerName: customerName.trim(),
    customerBusinessName: customerBusinessName.trim(),
    customerGstin: customerGstin.trim().toUpperCase(),
    customerPhone: customerPhone.trim(),
    customerEmail: customerEmail.trim(),
    billingAddress: deliveryAddress.trim(),
    deliveryAddress: deliveryAddress.trim(),
    deliveryState,
    pincode: pincode.trim(),
    shippingCharge: Math.max(0, Number(shippingCharge) || 0),
    shippingGstRate: Math.max(0, Number(shippingGstRate) || 0),
    notes: notes.trim(),
    ...(docType === 'credit_note'
      ? {
          creditNoteMeta: {
            originalInvoiceNumber: origInvNum.trim(),
            originalInvoiceDate: origInvDate,
            reason: cnReason.trim(),
          },
        }
      : {}),
    items: items
      .filter((it) => it.title.trim())
      .map((it) => ({
        title: it.title.trim(),
        sku: it.sku.trim(),
        size: it.size.trim(),
        hsnCode: it.hsnCode.trim() || '5007',
        quantity: Math.max(1, Math.round(Number(it.quantity) || 1)),
        unitPrice: Math.max(0, Number(it.unitPrice) || 0),
        mrp: Math.max(0, Number(it.mrp) || 0),
        gstRate: Math.max(0, Number(it.gstRate) || 0),
      })),
  });

  const validateBeforeSubmit = (): string | null => {
    if (!invoiceNumber.trim()) return 'Invoice / Credit Note number is required.';
    if (!customerName.trim()) return 'Customer name is required.';
    if (docType === 'b2b' && !customerGstin.trim()) return 'Customer GSTIN is required for B2B invoices.';
    const validItems = items.filter((it) => it.title.trim() && Number(it.unitPrice) > 0);
    if (validItems.length === 0) return 'Add at least one line item with a title and price > 0.';
    return null;
  };

  const handleSave = async () => {
    if (!canWrite) return;
    const errMsg = validateBeforeSubmit();
    if (errMsg) {
      showToast(errMsg, 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await adminApiRequest<{ invoice?: ManualInvoiceRecord }>(
        '/api/admin/manual-invoices',
        { method: 'POST', body: buildPayload(), roleHint: session.role, onUnauthorized }
      );
      if (res.invoice?.id) setEditingId(res.invoice.id);
      await loadHistory();
      showToast(`Saved ${invoiceNumber.trim()} successfully.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save invoice.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePdf = async (inline: boolean, customPayload?: ManualInvoiceRecord) => {
    if (!customPayload) {
      const errMsg = validateBeforeSubmit();
      if (errMsg) {
        showToast(errMsg, 'error');
        return;
      }
    }
    setPdfBusy(true);
    try {
      const payload = customPayload || buildPayload();
      await adminDownloadFile(`/api/admin/manual-invoices/pdf${inline ? '?inline=1' : ''}`, {
        method: 'POST',
        body: payload,
        openInline: inline,
        fallbackFileName: `${(payload.invoiceNumber || 'GST_Invoice').replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`,
        roleHint: session.role,
        onUnauthorized,
      });
      if (!inline) showToast('A4 GST PDF downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF generation failed.', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canWrite) return;
    setDeletingId(id);
    try {
      await adminApiRequest(`/api/admin/manual-invoices/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        roleHint: session.role,
        onUnauthorized,
      });
      if (editingId === id) resetForm();
      await loadHistory();
      showToast('Deleted saved invoice.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return history;
    return history.filter((r) =>
      `${r.invoiceNumber} ${r.customerName} ${r.customerBusinessName || ''} ${r.customerGstin || ''} ${r.deliveryState || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [history, historySearch]);

  const updateItem = (idx: number, patch: Partial<ManualInvoiceLineItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Manual Billing &amp; Adjustments
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              GST Invoice Generator
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Create compliant B2C, B2B, or Credit Note A4 tax invoices with automatic CGST/SGST or IGST calculation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 bg-sand border border-stonewarm p-1 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setSubTab('editor')}
              className={`px-3.5 py-1.5 text-xs rounded-lg cursor-pointer ${
                subTab === 'editor' ? 'font-semibold bg-[#431067] text-white' : 'font-medium text-stone-700'
              }`}
            >
              {editingId ? 'Edit Invoice' : 'Create Invoice'}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('history')}
              className={`px-3.5 py-1.5 text-xs rounded-lg cursor-pointer ${
                subTab === 'history' ? 'font-semibold bg-[#431067] text-white' : 'font-medium text-stone-700'
              }`}
            >
              Saved History ({history.length})
            </button>
          </div>
        </div>
      </section>

      {subTab === 'editor' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 space-y-5">
            {/* Document Details */}
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold text-stone-900">Document Details</h2>
                <button
                  type="button"
                  onClick={() => resetForm(docType)}
                  className="text-xs font-medium text-[#431067] hover:underline cursor-pointer"
                >
                  New Blank Form
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Document Type</span>
                  <select
                    value={docType}
                    onChange={(e) => {
                      const next = e.target.value as 'b2c' | 'b2b' | 'credit_note';
                      setDocType(next);
                      if (!editingId) setInvoiceNumber(generateSuggestedNumber(next));
                    }}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  >
                    <option value="b2c">B2C Tax Invoice</option>
                    <option value="b2b">B2B Tax Invoice</option>
                    <option value="credit_note">Credit Note</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Pricing Mode</span>
                  <select
                    value={pricingMode}
                    onChange={(e) => setPricingMode(e.target.value as 'inclusive' | 'exclusive')}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  >
                    <option value="inclusive">GST Inclusive</option>
                    <option value="exclusive">GST Exclusive</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Invoice / CN Number *</span>
                  <input
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Invoice Date *</span>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
              </div>

              {docType === 'credit_note' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-stonewarm/60">
                  <label className="space-y-1">
                    <span className="font-medium text-stone-700">Original Invoice No</span>
                    <input
                      type="text"
                      value={origInvNum}
                      onChange={(e) => setOrigInvNum(e.target.value)}
                      className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-stone-700">Original Invoice Date</span>
                    <input
                      type="date"
                      value={origInvDate}
                      onChange={(e) => setOrigInvDate(e.target.value)}
                      className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-stone-700">Credit Note Reason</span>
                    <input
                      type="text"
                      value={cnReason}
                      onChange={(e) => setCnReason(e.target.value)}
                      placeholder="Return / Price adjustment"
                      className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                    />
                  </label>
                </div>
              )}
            </section>

            {/* Customer Details */}
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <h2 className="font-display text-lg font-semibold text-stone-900">Customer &amp; Supply Details</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Customer Name *</span>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">
                    Business Name {docType === 'b2b' ? '*' : ''}
                  </span>
                  <input
                    type="text"
                    value={customerBusinessName}
                    onChange={(e) => setCustomerBusinessName(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">
                    Customer GSTIN {docType === 'b2b' ? '*' : ''}
                  </span>
                  <input
                    type="text"
                    value={customerGstin}
                    onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                    placeholder="33ABCDE1234F1Z5"
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono uppercase"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Phone</span>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Email</span>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Place of Supply (State)</span>
                  <select
                    value={deliveryState}
                    onChange={(e) => setDeliveryState(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-stone-700">Billing / Delivery Address</span>
                  <input
                    type="text"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Pincode</span>
                  <input
                    type="text"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono"
                  />
                </label>
              </div>
            </section>

            {/* Line Items */}
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-stone-900">Line Items</h2>
                <button
                  type="button"
                  onClick={() => setItems((prev) => [...prev, emptyItem()])}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg cursor-pointer"
                >
                  <i className="fa-solid fa-plus text-[10px]" aria-hidden="true" />
                  <span>Add Item</span>
                </button>
              </div>

              <div className="space-y-3">
                {items.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-ivory border border-stonewarm rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-12 gap-2.5 text-xs items-end"
                  >
                    <label className="col-span-2 sm:col-span-4 space-y-1">
                      <span className="text-[11px] font-medium text-stone-600">Title *</span>
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => updateItem(idx, { title: e.target.value })}
                        placeholder="Soft Silk Saree"
                        className="w-full px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg"
                      />
                    </label>
                    <label className="sm:col-span-2 space-y-1">
                      <span className="text-[11px] font-medium text-stone-600">SKU</span>
                      <input
                        type="text"
                        value={item.sku}
                        onChange={(e) => updateItem(idx, { sku: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg font-mono"
                      />
                    </label>
                    <label className="sm:col-span-1 space-y-1">
                      <span className="text-[11px] font-medium text-stone-600">HSN</span>
                      <input
                        type="text"
                        value={item.hsnCode}
                        onChange={(e) => updateItem(idx, { hsnCode: e.target.value })}
                        className="w-full px-2 py-1.5 bg-white border border-stonewarm rounded-lg font-mono"
                      />
                    </label>
                    <label className="sm:col-span-1 space-y-1">
                      <span className="text-[11px] font-medium text-stone-600">Qty</span>
                      <input
                        type="number"
                        min={1}
                        value={item.quantity}
                        onChange={(e) => updateItem(idx, { quantity: Number(e.target.value) || 1 })}
                        className="w-full px-2 py-1.5 bg-white border border-stonewarm rounded-lg tabular-nums"
                      />
                    </label>
                    <label className="sm:col-span-2 space-y-1">
                      <span className="text-[11px] font-medium text-stone-600">Unit Price (₹)</span>
                      <input
                        type="number"
                        min={0}
                        value={item.unitPrice}
                        onChange={(e) => updateItem(idx, { unitPrice: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg tabular-nums"
                      />
                    </label>
                    <label className="sm:col-span-1 space-y-1">
                      <span className="text-[11px] font-medium text-stone-600">GST %</span>
                      <select
                        value={item.gstRate}
                        onChange={(e) => updateItem(idx, { gstRate: Number(e.target.value) })}
                        className="w-full px-1.5 py-1.5 bg-white border border-stonewarm rounded-lg"
                      >
                        <option value={0}>0%</option>
                        <option value={5}>5%</option>
                        <option value={12}>12%</option>
                        <option value={18}>18%</option>
                      </select>
                    </label>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={items.length === 1}
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="w-8 h-8 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-30 cursor-pointer"
                        aria-label="Remove item"
                      >
                        <i className="fa-regular fa-trash-can text-[11px]" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-stonewarm/60">
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Shipping Charge (₹)</span>
                  <input
                    type="number"
                    min={0}
                    value={shippingCharge}
                    onChange={(e) => setShippingCharge(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Shipping GST %</span>
                  <select
                    value={shippingGstRate}
                    onChange={(e) => setShippingGstRate(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  >
                    <option value="0">0%</option>
                    <option value="5">5%</option>
                    <option value="12">12%</option>
                    <option value="18">18%</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Order Ref (Optional)</span>
                  <input
                    type="text"
                    value={orderReference}
                    onChange={(e) => setOrderReference(e.target.value)}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-stone-700">Notes / Remarks</span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional invoice notes printed at the bottom."
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
            </section>
          </div>

          {/* Summary Sidebar */}
          <aside className="space-y-4">
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4 xl:sticky xl:top-36">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#431067]">
                  Estimated Tax Breakdown
                </p>
                <p className="text-[11px] text-stone-500">
                  {isIntraState
                    ? `Intra-State (${deliveryState}) · CGST + SGST`
                    : `Inter-State (${deliveryState}) · IGST`}
                </p>
              </div>

              <div className="space-y-2 text-xs border-y border-stonewarm/70 py-3 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-stone-600">Taxable Value</span>
                  <span className="font-semibold text-stone-900">₹{estimate.taxableTotal.toFixed(2)}</span>
                </div>
                {isIntraState ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-stone-600">CGST</span>
                      <span>₹{estimate.cgst.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-600">SGST</span>
                      <span>₹{estimate.sgst.toFixed(2)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="text-stone-600">IGST</span>
                    <span>₹{estimate.igst.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-medium text-[#B8863B]">
                  <span>Total GST</span>
                  <span>₹{estimate.totalGst.toFixed(2)}</span>
                </div>
              </div>

              <div className="flex justify-between items-baseline">
                <span className="text-sm font-semibold text-stone-800">Grand Total</span>
                <span className="text-2xl font-bold text-[#431067] tabular-nums">
                  ₹{Math.round(estimate.grandTotal).toLocaleString('en-IN')}
                </span>
              </div>

              <div className="space-y-2 pt-2">
                {canWrite && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm cursor-pointer"
                  >
                    <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-floppy-disk'} text-xs`} aria-hidden="true" />
                    <span>{editingId ? 'Update Invoice' : 'Save Invoice'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={() => void handlePdf(false)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <i className={`fa-solid ${pdfBusy ? 'fa-spinner fa-spin' : 'fa-file-pdf'} text-xs`} aria-hidden="true" />
                  <span>Download A4 PDF</span>
                </button>
                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={() => void handlePdf(true)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-stone-700 bg-ivory hover:bg-sand border border-stonewarm disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <i className="fa-regular fa-eye text-xs" aria-hidden="true" />
                  <span>Preview PDF in New Tab</span>
                </button>
              </div>
            </section>
          </aside>
        </div>
      )}

      {subTab === 'history' && (
        <section className="bg-white border border-stonewarm rounded-2xl shadow-sm overflow-hidden">
          <div className="p-5 border-b border-stonewarm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold text-stone-900">
              Saved Manual Invoices ({filteredHistory.length})
            </h2>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search number, customer, GSTIN…"
                className="px-3 py-1.5 text-xs bg-ivory border border-stonewarm rounded-lg"
              />
              <button
                type="button"
                onClick={() => void loadHistory()}
                className="px-3 py-1.5 text-xs font-medium bg-ivory hover:bg-sand border border-stonewarm rounded-lg cursor-pointer"
              >
                <i className={`fa-solid ${historyLoading ? 'fa-spinner fa-spin' : 'fa-rotate'}`} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px] text-xs">
              <thead>
                <tr className="bg-sand/60 border-b border-stonewarm text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                  <th className="py-3 px-4">Invoice No</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3">State</th>
                  <th className="py-3 px-3 text-right">GST</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stonewarm/70">
                {filteredHistory.map((rec) => (
                  <tr key={rec.id} className="hover:bg-ivory/70">
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-[#431067]">{rec.invoiceNumber}</p>
                      <p className="text-[10px] text-stone-500">
                        {rec.invoiceDate} {rec.createdAt ? `· ${formatAdminTimestamp(rec.createdAt)}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-3 uppercase font-semibold text-[10px]">
                      <span
                        className={`px-2 py-0.5 rounded-full border ${
                          rec.docType === 'credit_note'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : rec.docType === 'b2b'
                              ? 'bg-gold-soft/40 text-[#2F094B] border-gold-soft'
                              : 'bg-sand text-stone-700 border-stonewarm'
                        }`}
                      >
                        {rec.docType.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-medium text-stone-900">{rec.customerName}</p>
                      {rec.customerGstin && (
                        <p className="font-mono text-[10px] text-stone-500">{rec.customerGstin}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-stone-600">{rec.deliveryState || '—'}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-stone-700">
                      ₹{formatInrPlain(rec.gstBreakdown?.totals?.totalGst)}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-[#431067] tabular-nums">
                      ₹{formatInrPlain(rec.gstBreakdown?.totals?.grandTotal)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handlePdf(false, rec)}
                          title="Download PDF"
                          className="px-2 py-1 text-[11px] font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg cursor-pointer"
                        >
                          PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => loadIntoEditor(rec)}
                          className="px-2 py-1 text-[11px] font-medium text-stone-700 bg-ivory hover:bg-sand border border-stonewarm rounded-lg cursor-pointer"
                        >
                          Edit
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            disabled={deletingId === rec.id}
                            onClick={() => void handleDelete(rec.id)}
                            className="px-2 py-1 text-[11px] text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <i className="fa-regular fa-trash-can" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!historyLoading && filteredHistory.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-stone-500">
                      No saved manual GST invoices yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
