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
  DEFAULT_SHIPPING_PACKAGING_RULES,
  calculateShippingAndPackaging,
  formatPaiseToInr,
  paiseToRupeeNumber,
  toInclusiveRupeeSplit,
  type ShippingPackagingRules,
} from '../../lib/shippingPackaging';
import { createApiShippingRepo, readLocalShippingRules } from '../../lib/shippingPackagingRepo';
import {
  INDIAN_STATES,
  type AdminConsoleSession,
  type AdminGstCategory,
  type AdminProductSummary,
  type AdminSellerTaxProfile,
  type ManualInvoiceLineItem,
  type ManualInvoiceRecord,
} from './adminTypes';

interface AdminManualInvoicesTabProps {
  session: AdminConsoleSession;
  products: AdminProductSummary[];
  gstCategories: AdminGstCategory[];
  sellerTaxProfile?: AdminSellerTaxProfile;
  onUnauthorized: () => void;
}

function resolveProductPricing(
  product: AdminProductSummary,
  selectedSize?: string
): { unitPrice: number; mrp: number; size: string } {
  const sizes = Array.isArray(product.sizes) ? product.sizes.filter(Boolean) : [];
  const chosenSize =
    selectedSize && sizes.includes(selectedSize)
      ? selectedSize
      : product.category === 'saree'
        ? 'Standard'
        : sizes[0] || '';

  const sizePriceRaw =
    chosenSize && product.size_prices && Number.isFinite(Number(product.size_prices[chosenSize]))
      ? Number(product.size_prices[chosenSize])
      : 0;
  const basePrice = sizePriceRaw > 0 ? sizePriceRaw : Number(product.price) || 0;
  const mrpRaw = Number(product.mrp) || 0;
  const explicitDiscountPrice = Number(product.discount_price) || 0;
  const discountPct = Number(product.discount_percent) || 0;

  let salePrice = basePrice;
  if (sizePriceRaw <= 0) {
    if (explicitDiscountPrice > 0) {
      salePrice = explicitDiscountPrice;
    } else if (discountPct > 0 && basePrice > 0) {
      salePrice = Math.round(basePrice * (1 - Math.min(95, discountPct) / 100));
    }
  } else if (discountPct > 0 && mrpRaw <= 0) {
    salePrice = Math.round(sizePriceRaw * (1 - Math.min(95, discountPct) / 100));
  }

  const finalMrp = mrpRaw > 0 ? mrpRaw : Math.max(basePrice, salePrice);
  const finalPrice = salePrice > 0 ? salePrice : finalMrp;
  return {
    unitPrice: Math.max(0, finalPrice),
    mrp: Math.max(0, finalMrp),
    size: chosenSize,
  };
}

function resolveProductTaxRule(
  product: AdminProductSummary,
  gstCategories: AdminGstCategory[],
  unitPrice: number
): { hsnCode: string; gstRate: number } {
  const matchedRule =
    (product.gst_category_id
      ? gstCategories.find((c) => c.id === product.gst_category_id)
      : undefined) ||
    gstCategories.find((c) => c.isDefault) ||
    undefined;

  const fallbackHsn = product.category === 'blouse' ? '6206' : '5007';
  const hsnCode = String(matchedRule?.hsn_code || matchedRule?.hsnCode || fallbackHsn).trim() || fallbackHsn;

  if (!matchedRule) {
    return { hsnCode, gstRate: 5 };
  }

  const ruleType = matchedRule.rule_type || matchedRule.ruleType || 'fixed';
  if (ruleType === 'threshold') {
    const threshold =
      Number(
        matchedRule.threshold_amount ??
          matchedRule.thresholdAmount ??
          matchedRule.applicablePriceThreshold ??
          1000
      ) || 1000;
    const lowRate = Number(matchedRule.low_rate ?? matchedRule.lowRate ?? 5);
    const highRate = Number(matchedRule.high_rate ?? matchedRule.highRate ?? 12);
    return {
      hsnCode,
      gstRate: unitPrice <= threshold ? (Number.isFinite(lowRate) ? lowRate : 5) : (Number.isFinite(highRate) ? highRate : 12),
    };
  }

  const fixed = Number(matchedRule.fixed_rate ?? matchedRule.fixedRate ?? matchedRule.gstRate ?? 5);
  return {
    hsnCode,
    gstRate: Number.isFinite(fixed) ? fixed : 5,
  };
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
    weightGrams: 0,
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
  products,
  gstCategories,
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
  const [openSkuRowIdx, setOpenSkuRowIdx] = useState<number | null>(null);
  const [shippingRules, setShippingRules] = useState<ShippingPackagingRules>(() => {
    const cached = readLocalShippingRules();
    return cached || DEFAULT_SHIPPING_PACKAGING_RULES;
  });
  const [autoShipping, setAutoShipping] = useState(true);

  useEffect(() => {
    let active = true;
    const repo = createApiShippingRepo(session.role, onUnauthorized);
    void repo
      .getRules()
      .then((rules) => {
        if (active && rules) setShippingRules(rules);
      })
      .catch(() => {
        // Keep cached/default shipping rules if unreachable
      });
    return () => {
      active = false;
    };
  }, [session.role, onUnauthorized]);

  const productBySkuMap = useMemo(() => {
    const map = new Map<string, AdminProductSummary>();
    products.forEach((p) => {
      const code = String(p.sku || '').trim().toUpperCase();
      if (code) map.set(code, p);
    });
    return map;
  }, [products]);

  const applyProductToRow = (idx: number, product: AdminProductSummary, preferredSize?: string) => {
    const { unitPrice, mrp, size } = resolveProductPricing(product, preferredSize);
    const { hsnCode, gstRate } = resolveProductTaxRule(product, gstCategories, unitPrice);
    const unitWeightGrams = Math.max(0, Math.round(Number(product.weight_grams) || 0));
    setItems((prev) =>
      prev.map((it, i) =>
        i === idx
          ? {
              ...it,
              title: product.title || it.title,
              sku: String(product.sku || '').trim(),
              size,
              hsnCode,
              unitPrice,
              mrp,
              gstRate,
              weightGrams: unitWeightGrams,
            }
          : it
      )
    );
    setOpenSkuRowIdx(null);
  };

  const getSkuMatches = (query: string) => {
    const q = query.trim().toLowerCase();
    const list = products.filter((p) => String(p.sku || '').trim() || String(p.title || '').trim());
    if (!q) return list.slice(0, 12);
    return list
      .filter((p) =>
        `${p.sku || ''} ${p.title || ''} ${p.subcategory || ''}`.toLowerCase().includes(q)
      )
      .slice(0, 15);
  };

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

  const weightAndItemsMeta = useMemo(() => {
    let totalWeightGrams = 0;
    let totalQty = 0;
    let subtotalRupees = 0;
    items.forEach((it) => {
      const qty = Math.max(0, Math.round(Number(it.quantity) || 0));
      const price = Math.max(0, Number(it.unitPrice) || 0);
      const unitWeight = Math.max(0, Math.round(Number(it.weightGrams) || 0));
      if (it.title.trim() || it.sku.trim() || price > 0 || unitWeight > 0) {
        totalQty += qty;
        totalWeightGrams += unitWeight * qty;
        subtotalRupees += price * qty;
      }
    });
    return {
      totalWeightGrams,
      totalWeightKg: totalWeightGrams / 1000,
      totalQty,
      subtotalPaise: Math.round(subtotalRupees * 100),
    };
  }, [items]);

  const shippingCalc = useMemo(
    () =>
      calculateShippingAndPackaging(shippingRules, {
        destinationState: deliveryState,
        totalWeightKg: weightAndItemsMeta.totalWeightKg,
        cartSubtotalPaise: weightAndItemsMeta.subtotalPaise,
        totalItemsCount: weightAndItemsMeta.totalQty,
      }),
    [shippingRules, deliveryState, weightAndItemsMeta]
  );

  const computedShippingAmount = useMemo(() => {
    if (!shippingCalc.rulesActive) return 0;
    if (pricingMode === 'exclusive') {
      return paiseToRupeeNumber(shippingCalc.taxableValuePaise);
    }
    return toInclusiveRupeeSplit(shippingCalc).combinedCharge;
  }, [shippingCalc, pricingMode]);

  useEffect(() => {
    if (!autoShipping || editingId) return;
    setShippingCharge(String(computedShippingAmount));
    if (shippingCalc.rulesActive) {
      setShippingGstRate(String(shippingCalc.gstRatePercent));
    }
  }, [autoShipping, editingId, computedShippingAmount, shippingCalc.rulesActive, shippingCalc.gstRatePercent]);

  const estimate = useMemo(() => {
    interface ItemBreakdownRow {
      key: string;
      title: string;
      sku: string;
      hsnCode: string;
      qty: number;
      unitPrice: number;
      gstRate: number;
      taxable: number;
      gst: number;
      lineTotal: number;
    }

    const itemRows: ItemBreakdownRow[] = [];
    let itemsBaseTotal = 0;
    let itemsTaxable = 0;
    let itemsGst = 0;
    let itemsTotal = 0;

    items.forEach((it, idx) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      const price = Math.max(0, Number(it.unitPrice) || 0);
      const rate = Math.max(0, Number(it.gstRate) || 0);
      const lineBase = qty * price;
      const taxable = pricingMode === 'inclusive' ? (rate > 0 ? lineBase / (1 + rate / 100) : lineBase) : lineBase;
      const gst = pricingMode === 'inclusive' ? lineBase - taxable : lineBase * (rate / 100);
      const lineTotal = pricingMode === 'inclusive' ? lineBase : lineBase + gst;

      if (it.title.trim() || it.sku.trim() || price > 0) {
        itemRows.push({
          key: `${idx}-${it.sku || it.title}`,
          title: it.title.trim() || `Item ${idx + 1}`,
          sku: it.sku.trim(),
          hsnCode: it.hsnCode.trim() || '5007',
          qty,
          unitPrice: price,
          gstRate: rate,
          taxable,
          gst,
          lineTotal,
        });
      }

      itemsBaseTotal += lineBase;
      itemsTaxable += taxable;
      itemsGst += gst;
      itemsTotal += lineTotal;
    });

    const shipInput = Math.max(0, Number(shippingCharge) || 0);
    const shipRate = Math.max(0, Number(shippingGstRate) || 0);
    let shipTaxable = 0;
    let shipGst = 0;
    let shipTotal = 0;
    if (shipInput > 0) {
      if (pricingMode === 'inclusive') {
        shipTaxable = shipRate > 0 ? shipInput / (1 + shipRate / 100) : shipInput;
        shipGst = shipInput - shipTaxable;
        shipTotal = shipInput;
      } else {
        shipTaxable = shipInput;
        shipGst = shipInput * (shipRate / 100);
        shipTotal = shipInput + shipGst;
      }
    }

    // Proportional delivery vs packaging split when auto-shipping matches rule engine
    let deliveryPart = shipInput;
    let packagingPart = 0;
    const usingAutoSplit = autoShipping && shippingCalc.rulesActive && shippingCalc.combinedShippingAndPackagingPaise > 0;
    if (usingAutoSplit) {
      const ruleBase = shippingCalc.combinedShippingAndPackagingPaise;
      const delShare = shippingCalc.deliveryChargePaise / ruleBase;
      deliveryPart = Number((shipInput * delShare).toFixed(2));
      packagingPart = Number((shipInput - deliveryPart).toFixed(2));
    }

    const taxableTotal = itemsTaxable + shipTaxable;
    const totalGst = itemsGst + shipGst;
    const rawGrandTotal = itemsTotal + shipTotal;
    const roundedGrandTotal = Math.round(rawGrandTotal);
    const roundOff = roundedGrandTotal - rawGrandTotal;

    return {
      itemRows,
      itemsBaseTotal,
      itemsTaxable,
      itemsGst,
      itemsTotal,
      shipInput,
      shipRate,
      deliveryPart,
      packagingPart,
      usingAutoSplit,
      shipTaxable,
      shipGst,
      shipTotal,
      taxableTotal,
      cgst: isIntraState ? totalGst / 2 : 0,
      sgst: isIntraState ? totalGst / 2 : 0,
      igst: isIntraState ? 0 : totalGst,
      totalGst,
      grandTotal: rawGrandTotal,
      roundedGrandTotal,
      roundOff,
    };
  }, [items, pricingMode, shippingCharge, shippingGstRate, isIntraState, autoShipping, shippingCalc]);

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
    setShippingGstRate(String(shippingRules.gstRatePercent ?? 5));
    setAutoShipping(true);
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
    setAutoShipping(false);
    setNotes(rec.notes || '');
    setOrigInvNum(rec.creditNoteMeta?.originalInvoiceNumber || '');
    setOrigInvDate(rec.creditNoteMeta?.originalInvoiceDate || '');
    setCnReason(rec.creditNoteMeta?.reason || '');
    setItems(
      Array.isArray(rec.items) && rec.items.length > 0
        ? rec.items.map((it) => {
            const matched = it.sku
              ? productBySkuMap.get(String(it.sku).trim().toUpperCase())
              : undefined;
            const inferredWeight = Math.max(
              0,
              Math.round(Number(it.weightGrams ?? matched?.weight_grams) || 0)
            );
            return { ...it, weightGrams: inferredWeight };
          })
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
                {items.map((item, idx) => {
                  const matchedProduct = item.sku.trim()
                    ? productBySkuMap.get(item.sku.trim().toUpperCase())
                    : undefined;
                  const skuMatches = openSkuRowIdx === idx ? getSkuMatches(item.sku) : [];
                  const availableSizes =
                    matchedProduct &&
                    matchedProduct.category !== 'saree' &&
                    Array.isArray(matchedProduct.sizes)
                      ? matchedProduct.sizes.filter(Boolean)
                      : [];
                  return (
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
                    <label className="relative sm:col-span-2 space-y-1">
                      <span className="text-[11px] font-medium text-stone-600">SKU</span>
                      <input
                        type="text"
                        value={item.sku}
                        autoComplete="off"
                        placeholder="Search SKU…"
                        onFocus={() => setOpenSkuRowIdx(idx)}
                        onBlur={() => {
                          const exact = productBySkuMap.get(item.sku.trim().toUpperCase());
                          if (exact && item.title.trim() !== exact.title.trim()) {
                            applyProductToRow(idx, exact, item.size);
                          }
                          window.setTimeout(() => {
                            setOpenSkuRowIdx((cur) => (cur === idx ? null : cur));
                          }, 120);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setOpenSkuRowIdx(null);
                            return;
                          }
                          if (e.key === 'Enter') {
                            const exact = productBySkuMap.get(item.sku.trim().toUpperCase());
                            const pick = exact || skuMatches[0];
                            if (pick) {
                              e.preventDefault();
                              applyProductToRow(idx, pick, item.size);
                            }
                          }
                        }}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateItem(idx, { sku: val });
                          setOpenSkuRowIdx(idx);
                          const exact = productBySkuMap.get(val.trim().toUpperCase());
                          if (exact) {
                            applyProductToRow(idx, exact, item.size);
                          }
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                      />
                      {openSkuRowIdx === idx && (
                        <div className="absolute left-0 top-full mt-1 z-30 w-[min(90vw,360px)] max-h-64 overflow-y-auto bg-white border border-stonewarm rounded-xl shadow-lg divide-y divide-stonewarm/60">
                          {skuMatches.length === 0 ? (
                            <div className="px-3 py-2.5 text-[11px] text-stone-500">
                              No matching catalog SKU. You can enter details manually.
                            </div>
                          ) : (
                            skuMatches.map((prod) => {
                              const pricing = resolveProductPricing(prod);
                              const tax = resolveProductTaxRule(prod, gstCategories, pricing.unitPrice);
                              return (
                                <button
                                  key={prod.id}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    applyProductToRow(idx, prod);
                                  }}
                                  className="w-full text-left px-3 py-2 hover:bg-sand/70 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                                >
                                  <div className="min-w-0">
                                    <p className="font-mono text-[11px] font-bold text-[#431067] truncate">
                                      {prod.sku}
                                    </p>
                                    <p className="text-[11px] text-stone-700 truncate">{prod.title}</p>
                                    <p className="text-[10px] text-stone-500 tabular-nums">
                                      HSN {tax.hsnCode} · GST {tax.gstRate}%
                                    </p>
                                  </div>
                                  <div className="text-right shrink-0 tabular-nums">
                                    <p className="text-[11px] font-semibold text-stone-900">
                                      ₹{pricing.unitPrice.toLocaleString('en-IN')}
                                    </p>
                                    {pricing.mrp > pricing.unitPrice && (
                                      <p className="text-[10px] text-stone-400 line-through">
                                        ₹{pricing.mrp.toLocaleString('en-IN')}
                                      </p>
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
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
                    <div className="col-span-2 sm:col-span-12 flex flex-wrap items-center justify-between gap-2 pt-1.5 mt-0.5 border-t border-stonewarm/50 text-[11px] text-stone-600">
                      <div className="flex flex-wrap items-center gap-2">
                        {availableSizes.length > 0 && matchedProduct && (
                          <>
                            <span className="font-medium">Size:</span>
                            <div className="flex flex-wrap gap-1.5">
                              {availableSizes.map((sz) => {
                                const active = item.size === sz;
                                return (
                                  <button
                                    key={sz}
                                    type="button"
                                    onClick={() => applyProductToRow(idx, matchedProduct, sz)}
                                    className={`px-2 py-0.5 rounded-md border font-medium transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-[#431067] text-white border-[#431067]'
                                        : 'bg-white text-stone-700 border-stonewarm hover:border-[#431067]'
                                    }`}
                                  >
                                    {sz}
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                      <label className="inline-flex items-center gap-1.5 ml-auto">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-stone-500">
                          Weight (g) · Admin only
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          value={item.weightGrams ?? 0}
                          onChange={(e) =>
                            updateItem(idx, {
                              weightGrams: Math.max(0, Math.round(Number(e.target.value) || 0)),
                            })
                          }
                          className="w-20 px-2 py-1 bg-white border border-stonewarm rounded-md text-right font-mono tabular-nums text-[11px] text-stone-800"
                        />
                        <span className="text-[10px] text-stone-500 tabular-nums whitespace-nowrap">
                          × {Math.max(1, Math.round(Number(item.quantity) || 1))} ={' '}
                          {(
                            Math.max(0, Math.round(Number(item.weightGrams) || 0)) *
                            Math.max(1, Math.round(Number(item.quantity) || 1))
                          ).toLocaleString('en-IN')}{' '}
                          g
                        </span>
                      </label>
                    </div>
                  </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-stonewarm/60">
                <label className="space-y-1">
                  <span className="flex items-center justify-between gap-2 font-medium text-stone-700">
                    <span>Shipping Charge (₹)</span>
                    <button
                      type="button"
                      onClick={() => {
                        setAutoShipping(true);
                        setShippingCharge(String(computedShippingAmount));
                        if (shippingCalc.rulesActive) {
                          setShippingGstRate(String(shippingCalc.gstRatePercent));
                        }
                      }}
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                        autoShipping
                          ? 'bg-[#431067] text-white border-[#431067]'
                          : 'bg-white text-[#431067] border-[#431067]/30 hover:bg-sand'
                      }`}
                      title="Auto-calculate from weight, state, and Shipping & Packaging rules"
                    >
                      {autoShipping ? 'Auto' : 'Recalc'}
                    </button>
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={shippingCharge}
                    onChange={(e) => {
                      setAutoShipping(false);
                      setShippingCharge(e.target.value);
                    }}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Shipping GST %</span>
                  <select
                    value={shippingGstRate}
                    onChange={(e) => {
                      setAutoShipping(false);
                      setShippingGstRate(e.target.value);
                    }}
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

              {/* Admin-only weight & shipping rule breakdown (never printed on customer invoice PDF) */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-950 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider text-[10px] text-amber-900">
                    Admin Reference Only · Not Shown on Customer Invoice
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    Total Weight: {weightAndItemsMeta.totalWeightGrams.toLocaleString('en-IN')} g ({weightAndItemsMeta.totalWeightKg.toFixed(3)} kg)
                  </span>
                </div>
                {shippingCalc.rulesActive ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-amber-900/90 tabular-nums">
                    <span>
                      Zone:{' '}
                      <strong>
                        {shippingCalc.isPrimaryState
                          ? `Inside ${shippingCalc.primaryState}`
                          : `Outside (${shippingCalc.destinationState})`}
                      </strong>
                    </span>
                    {shippingCalc.bufferAppliedKg > 0 && (
                      <span>
                        Buffer: +{(shippingCalc.bufferAppliedKg * 1000).toFixed(0)} g (Effective{' '}
                        {shippingCalc.effectiveWeightKg.toFixed(3)} kg)
                      </span>
                    )}
                    <span>
                      Slabs: <strong>{shippingCalc.slabUnits}</strong> × {shippingCalc.stepWeightKg} kg
                    </span>
                    <span>
                      Delivery: <strong>{formatPaiseToInr(shippingCalc.deliveryChargePaise)}</strong>
                    </span>
                    <span>
                      Packaging: <strong>{formatPaiseToInr(shippingCalc.packagingChargePaise)}</strong>
                    </span>
                    {shippingCalc.freeThresholdApplied && (
                      <span className="text-emerald-800 font-semibold">
                        Free Shipping Applied (−{formatPaiseToInr(shippingCalc.waivedAmountPaise)})
                      </span>
                    )}
                    <span>
                      Auto Shipping ({pricingMode}):{' '}
                      <strong>₹{computedShippingAmount.toLocaleString('en-IN')}</strong>
                    </span>
                  </div>
                ) : (
                  <p className="text-amber-900/80">
                    Shipping &amp; Packaging rules are currently inactive (auto charge ₹0).
                  </p>
                )}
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
              <div className="space-y-0.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#431067]">
                  Detailed Tax Breakdown
                </p>
                <p className="text-[11px] text-stone-500">
                  {isIntraState
                    ? `Intra-State (${deliveryState}) · CGST + SGST`
                    : `Inter-State (${deliveryState}) · IGST`}{' '}
                  · {pricingMode === 'inclusive' ? 'GST Inclusive' : 'GST Exclusive'}
                </p>
              </div>

              {/* 1. Items Breakdown */}
              <div className="space-y-2 border-t border-stonewarm/70 pt-3 text-[11px] tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Items ({estimate.itemRows.length})
                  </span>
                  <span className="text-[10px] font-medium text-stone-500">
                    Total Qty: {weightAndItemsMeta.totalQty}
                  </span>
                </div>

                {estimate.itemRows.length === 0 ? (
                  <p className="text-stone-400 italic text-[11px]">Add a product or SKU to preview breakdown.</p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                    {estimate.itemRows.map((row) => (
                      <div
                        key={row.key}
                        className="rounded-lg bg-ivory/80 border border-stonewarm/70 px-2.5 py-2 space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-stone-900 truncate">{row.title}</p>
                            <p className="text-[10px] text-stone-500">
                              {row.sku ? `${row.sku} · ` : ''}HSN {row.hsnCode} · {row.qty} × ₹
                              {row.unitPrice.toLocaleString('en-IN')}
                            </p>
                          </div>
                          <span className="font-semibold text-stone-900 shrink-0">
                            ₹{row.lineTotal.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-stone-600 pt-0.5 border-t border-stonewarm/50">
                          <span>Taxable: ₹{row.taxable.toFixed(2)}</span>
                          <span>
                            GST ({row.gstRate}%): ₹{row.gst.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-1 pt-1.5 border-t border-dashed border-stonewarm">
                  <div className="flex justify-between text-stone-600">
                    <span>Items Taxable Value</span>
                    <span>₹{estimate.itemsTaxable.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>Items GST</span>
                    <span>₹{estimate.itemsGst.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-stone-900">
                    <span>Items Subtotal</span>
                    <span>₹{estimate.itemsTotal.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* 2. Shipping & Packaging Breakdown */}
              <div className="space-y-1.5 border-t border-stonewarm/70 pt-3 text-[11px] tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Shipping &amp; Packaging
                  </span>
                  <span className="text-[10px] font-medium text-stone-500">
                    {estimate.usingAutoSplit ? 'Auto-calculated' : 'Manual'}
                  </span>
                </div>

                {estimate.usingAutoSplit ? (
                  <>
                    <div className="flex justify-between text-stone-600">
                      <span>
                        Delivery ({shippingCalc.isPrimaryState ? 'Inside' : 'Outside'} · {shippingCalc.slabUnits} slab
                        {shippingCalc.slabUnits === 1 ? '' : 's'})
                      </span>
                      <span>₹{estimate.deliveryPart.toFixed(2)}</span>
                    </div>
                    {estimate.packagingPart > 0 && (
                      <div className="flex justify-between text-stone-600">
                        <span>
                          Packaging (
                          {shippingCalc.packagingMode === 'per_slab'
                            ? 'per slab'
                            : shippingCalc.packagingMode === 'per_item'
                              ? 'per item'
                              : 'flat'}
                          )
                        </span>
                        <span>₹{estimate.packagingPart.toFixed(2)}</span>
                      </div>
                    )}
                    {shippingCalc.freeThresholdApplied && (
                      <div className="flex justify-between text-emerald-700 font-medium">
                        <span>Free Shipping Waiver</span>
                        <span>−{formatPaiseToInr(shippingCalc.waivedAmountPaise)}</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex justify-between text-stone-600">
                    <span>Shipping &amp; Handling</span>
                    <span>₹{estimate.shipInput.toFixed(2)}</span>
                  </div>
                )}

                <div className="flex justify-between text-stone-600 pt-1 border-t border-dashed border-stonewarm">
                  <span>Shipping Taxable Value</span>
                  <span>₹{estimate.shipTaxable.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Shipping GST ({estimate.shipRate}%)</span>
                  <span>₹{estimate.shipGst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-semibold text-stone-900">
                  <span>Shipping &amp; Packaging Total</span>
                  <span>₹{estimate.shipTotal.toFixed(2)}</span>
                </div>
              </div>

              {/* 3. Consolidated Tax Summary */}
              <div className="space-y-1.5 text-xs border-y border-stonewarm/70 py-3 tabular-nums">
                <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500 mb-1">
                  Consolidated Tax Summary
                </p>
                <div className="flex justify-between">
                  <span className="text-stone-600">Total Taxable Value</span>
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
                {Math.abs(estimate.roundOff) >= 0.005 && (
                  <div className="flex justify-between text-[11px] text-stone-500">
                    <span>Round Off</span>
                    <span>
                      {estimate.roundOff >= 0 ? '+' : ''}₹{estimate.roundOff.toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex justify-between items-baseline">
                <div>
                  <span className="text-sm font-semibold text-stone-800 block">Grand Total</span>
                  <span className="text-[10px] text-stone-500 tabular-nums">
                    Exact: ₹{estimate.grandTotal.toFixed(2)}
                  </span>
                </div>
                <span className="text-2xl font-bold text-[#431067] tabular-nums">
                  ₹{estimate.roundedGrandTotal.toLocaleString('en-IN')}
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
