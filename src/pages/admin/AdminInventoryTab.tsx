import React, { useEffect, useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import {
  adminApiRequest,
  adminDownloadFile,
  downloadCsvFile,
  formatInrPlain,
  hasAdminPerm,
  readConsoleBearerToken,
} from './adminApi';
import type {
  AdminConsoleSession,
  AdminGstCategory,
  AdminProductSummary,
} from './adminTypes';

interface AdminInventoryTabProps {
  session: AdminConsoleSession;
  products: AdminProductSummary[];
  categories: { saree?: string[]; blouse?: string[] };
  categoryImages?: Record<string, string>;
  hiddenCategories: string[];
  gstCategories: AdminGstCategory[];
  focusProductId?: string;
  onClearFocusProduct?: () => void;
  onRefresh: () => Promise<void>;
  onUnauthorized: () => void;
}

const DEFAULT_BLOUSE_SIZES = ['32', '34', '36', '38', '40', '42', '44'];
const MAX_LINKED_VARIANTS = 24;

interface ProductFormState {
  id: string;
  sku: string;
  title: string;
  category: 'saree' | 'blouse';
  subcategory: string;
  fabric: string;
  description: string;
  price: string;
  discount_price: string;
  cost_price: string;
  cost_gst_mode: 'inclusive' | 'exclusive';
  gst_category_id: string;
  offer_zone: boolean;
  out_of_stock: boolean;
  stock_quantity: string;
  sizes: string[];
  size_stock: Record<string, number>;
  size_prices: Record<string, number>;
  imagesText: string;
  color_variants: string[];
  weight_grams: string;
  with_blouse: boolean;
  saree_length: string;
  hidden: boolean;
}

function emptyProductForm(defaultSub = ''): ProductFormState {
  return {
    id: '',
    sku: '',
    title: '',
    category: 'saree',
    subcategory: defaultSub,
    fabric: '',
    description: '',
    price: '',
    discount_price: '',
    cost_price: '',
    cost_gst_mode: 'inclusive',
    gst_category_id: '',
    offer_zone: false,
    out_of_stock: false,
    stock_quantity: '1',
    sizes: ['Free Size'],
    size_stock: {},
    size_prices: {},
    imagesText: '',
    color_variants: [],
    weight_grams: '',
    with_blouse: true,
    saree_length: '6.2m',
    hidden: false,
  };
}

function formatMoney2(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function resolveDefaultGstCategory(
  gstCategories: AdminGstCategory[],
  selectedId: string | null | undefined,
  productCategory: 'saree' | 'blouse'
): AdminGstCategory | null {
  if (selectedId) {
    const exact = gstCategories.find((g) => g.id === selectedId);
    if (exact) return exact;
  }
  const byType = gstCategories.find((g) =>
    productCategory === 'saree'
      ? /saree/i.test(g.name || '') || g.id === 'gst-saree-5'
      : /blouse|apparel/i.test(g.name || '') || g.id === 'gst-apparel-threshold'
  );
  return byType || gstCategories.find((g) => g.isDefault) || gstCategories[0] || null;
}

function getGstRateForSellingPrice(
  sellingPriceInclGst: number,
  gstCategory: AdminGstCategory | null
): number {
  if (!gstCategory) return 5;
  const ruleType = gstCategory.rule_type || gstCategory.ruleType || 'fixed';
  if (ruleType === 'threshold') {
    const threshold = Number(
      gstCategory.threshold_amount ??
        gstCategory.thresholdAmount ??
        gstCategory.applicablePriceThreshold ??
        2500
    );
    const lowRate = Number(gstCategory.low_rate ?? gstCategory.lowRate ?? gstCategory.gstRate ?? 5);
    const highRate = Number(gstCategory.high_rate ?? gstCategory.highRate ?? 18);
    const safeLow = Number.isFinite(lowRate) && lowRate >= 0 ? lowRate : 5;
    const safeHigh = Number.isFinite(highRate) && highRate >= 0 ? highRate : safeLow;
    if (Number.isFinite(threshold) && threshold > 0 && sellingPriceInclGst > threshold) {
      return safeHigh;
    }
    return safeLow;
  }
  const fixed = Number(gstCategory.fixed_rate ?? gstCategory.fixedRate ?? gstCategory.gstRate ?? 5);
  return Number.isFinite(fixed) && fixed >= 0 ? fixed : 5;
}

interface ProfitItcBreakdown {
  gstRate: number;
  hsnCode: string;
  effectiveSellingPrice: number;
  taxableSale: number;
  outputGst: number;
  costInput: number;
  costExclGst: number;
  inputGstItc: number;
  costCashPaid: number;
  netGstPayable: number;
  itcCarryForward: number;
  profitWithoutItc: number;
  marginWithoutItcPct: number;
  profitWithItc: number;
  marginWithItcPct: number;
}

function computeProfitItcBreakdown(
  effectiveSellingPrice: number,
  costInput: number,
  costGstMode: 'inclusive' | 'exclusive',
  gstCategory: AdminGstCategory | null
): ProfitItcBreakdown {
  const gstRate = getGstRateForSellingPrice(effectiveSellingPrice, gstCategory);
  const tau = gstRate / 100;
  const hsnCode = String(gstCategory?.hsn_code || gstCategory?.hsnCode || '').trim();

  const taxableSale = effectiveSellingPrice > 0 ? effectiveSellingPrice / (1 + tau) : 0;
  const outputGst = Math.max(0, effectiveSellingPrice - taxableSale);

  const costExclGst =
    costGstMode === 'exclusive' ? costInput : costInput / (1 + tau);
  const inputGstItc =
    costGstMode === 'exclusive' ? costInput * tau : Math.max(0, costInput - costExclGst);
  const costCashPaid = costExclGst + inputGstItc;

  const netGstDiff = outputGst - inputGstItc;
  const netGstPayable = Math.max(0, netGstDiff);
  const itcCarryForward = Math.max(0, -netGstDiff);

  const profitWithoutItc = taxableSale - costCashPaid;
  const profitWithItc = taxableSale - costExclGst;

  const marginWithoutItcPct =
    effectiveSellingPrice > 0 ? (profitWithoutItc / effectiveSellingPrice) * 100 : 0;
  const marginWithItcPct =
    effectiveSellingPrice > 0 ? (profitWithItc / effectiveSellingPrice) * 100 : 0;

  return {
    gstRate,
    hsnCode,
    effectiveSellingPrice,
    taxableSale,
    outputGst,
    costInput,
    costExclGst,
    inputGstItc,
    costCashPaid,
    netGstPayable,
    itcCarryForward,
    profitWithoutItc,
    marginWithoutItcPct,
    profitWithItc,
    marginWithItcPct,
  };
}

function solveSellingPriceForTargetMargin(
  costBasis: number,
  targetMarginPct: number,
  gstCategory: AdminGstCategory | null
): { price: number; gstRate: number } | null {
  if (!Number.isFinite(costBasis) || costBasis <= 0) return null;
  if (!Number.isFinite(targetMarginPct) || targetMarginPct < 0) return null;
  const m = targetMarginPct / 100;

  const ruleType = gstCategory?.rule_type || gstCategory?.ruleType || 'fixed';
  if (ruleType === 'threshold' && gstCategory) {
    const threshold = Number(
      gstCategory.threshold_amount ??
        gstCategory.thresholdAmount ??
        gstCategory.applicablePriceThreshold ??
        2500
    );
    const lowRate = Number(gstCategory.low_rate ?? gstCategory.lowRate ?? gstCategory.gstRate ?? 5);
    const highRate = Number(gstCategory.high_rate ?? gstCategory.highRate ?? 18);

    const lowDenom = 1 / (1 + lowRate / 100) - m;
    if (lowDenom > 0) {
      const lowPrice = Math.ceil(costBasis / lowDenom);
      if (lowPrice <= threshold) {
        return { price: lowPrice, gstRate: lowRate };
      }
    }

    const highDenom = 1 / (1 + highRate / 100) - m;
    if (highDenom <= 0) return null;
    const highPrice = Math.ceil(costBasis / highDenom);
    return { price: Math.max(highPrice, Math.floor(threshold) + 1), gstRate: highRate };
  }

  const fixedRate = getGstRateForSellingPrice(0, gstCategory);
  const denom = 1 / (1 + fixedRate / 100) - m;
  if (denom <= 0) return null;
  return { price: Math.ceil(costBasis / denom), gstRate: fixedRate };
}

export const AdminInventoryTab: React.FC<AdminInventoryTabProps> = ({
  session,
  products,
  categories,
  categoryImages = {},
  hiddenCategories,
  gstCategories,
  focusProductId,
  onClearFocusProduct,
  onRefresh,
  onUnauthorized,
}) => {
  const { showToast } = useToast();
  const [subtab, setSubtab] = useState<'products' | 'categories'>('products');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | 'saree' | 'blouse'>('ALL');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'IN' | 'LOW' | 'OUT'>('ALL');
  const [visFilter, setVisFilter] = useState<'ALL' | 'PUBLISHED' | 'HIDDEN'>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  // Product Editor Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(() => emptyProductForm());
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [targetMarginPct, setTargetMarginPct] = useState('25');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [variantSearch, setVariantSearch] = useState('');
  const [variantScope, setVariantScope] = useState<'same' | 'all'>('same');

  // Categories manager
  const [newCatType, setNewCatType] = useState<'saree' | 'blouse'>('saree');
  const [newCatName, setNewCatName] = useState('');
  const [newCatImageUrl, setNewCatImageUrl] = useState('');
  const [newCatPublished, setNewCatPublished] = useState(true);
  const [uploadingCatImage, setUploadingCatImage] = useState(false);
  const [uploadingCatKey, setUploadingCatKey] = useState<string | null>(null);
  const [catBusy, setCatBusy] = useState(false);

  const canWrite = Boolean(session.isPermanent || hasAdminPerm(session, 'inventory', 'write'));

  const openEditProduct = (prod: AdminProductSummary) => {
    const imgs = Array.isArray(prod.images) && prod.images.length > 0
      ? prod.images
      : prod.image_url
        ? [prod.image_url]
        : [];
    setForm({
      id: prod.id,
      sku: prod.sku || '',
      title: prod.title || '',
      category: prod.category === 'blouse' ? 'blouse' : 'saree',
      subcategory: prod.subcategory || '',
      fabric: prod.fabric || '',
      description: prod.description || '',
      price: String(prod.price ?? prod.mrp ?? ''),
      discount_price: prod.discount_price ? String(prod.discount_price) : '',
      cost_price: prod.cost_price ? String(prod.cost_price) : '',
      cost_gst_mode: prod.cost_gst_mode === 'exclusive' ? 'exclusive' : 'inclusive',
      gst_category_id: prod.gst_category_id || '',
      offer_zone: Boolean(prod.offer_zone),
      out_of_stock: Boolean(prod.out_of_stock),
      stock_quantity: String(prod.stock_quantity ?? 0),
      sizes: Array.isArray(prod.sizes) && prod.sizes.length > 0
        ? prod.sizes
        : prod.category === 'blouse'
          ? ['34', '36', '38']
          : ['Standard'],
      size_stock: prod.size_stock ? { ...prod.size_stock } : {},
      size_prices: prod.size_prices ? { ...prod.size_prices } : {},
      imagesText: imgs.join('\n'),
      color_variants: Array.isArray(prod.color_variants)
        ? Array.from(
            new Set(
              prod.color_variants
                .map((vid) => String(vid || '').trim())
                .filter((vid) => vid && vid !== prod.id)
            )
          ).slice(0, MAX_LINKED_VARIANTS)
        : [],
      weight_grams:
        Number.isFinite(Number(prod.weight_grams)) && Number(prod.weight_grams) > 0
          ? String(Math.round(Number(prod.weight_grams)))
          : '',
      with_blouse: prod.with_blouse !== false,
      saree_length:
        (prod.saree_length || '').trim() ||
        (prod.with_blouse === false ? '5.5m' : '6.2m'),
      hidden: Boolean(prod.hidden),
    });
    setVariantSearch('');
    setVariantScope('same');
    setEditorOpen(true);
  };

  useEffect(() => {
    if (focusProductId) {
      const target = products.find((p) => p.id === focusProductId || p.sku === focusProductId);
      if (target) {
        setSubtab('products');
        setSearch(target.sku || target.title);
      }
    }
  }, [focusProductId, products]);

  const stats = useMemo(() => {
    let outCount = 0;
    let lowCount = 0;
    let inCount = 0;
    let totalUnits = 0;
    products.forEach((p) => {
      const qty = Number(p.stock_quantity) || 0;
      totalUnits += Math.max(0, qty);
      if (p.out_of_stock || qty <= 0) outCount += 1;
      else if (qty <= 2) lowCount += 1;
      else inCount += 1;
    });
    return { total: products.length, inCount, lowCount, outCount, totalUnits };
  }, [products]);

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => catFilter === 'ALL' || p.category === catFilter)
      .filter((p) => {
        const qty = Number(p.stock_quantity) || 0;
        const isOut = Boolean(p.out_of_stock) || qty <= 0;
        if (stockFilter === 'OUT') return isOut;
        if (stockFilter === 'LOW') return !isOut && qty <= 2;
        if (stockFilter === 'IN') return !isOut;
        return true;
      })
      .filter((p) => {
        if (visFilter === 'PUBLISHED') return !p.hidden;
        if (visFilter === 'HIDDEN') return Boolean(p.hidden);
        return true;
      })
      .filter((p) => {
        if (!q) return true;
        return [p.sku, p.title, p.category, p.subcategory, p.fabric]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
  }, [products, catFilter, stockFilter, visFilter, search]);

  const handleQuickStockDelta = async (prod: AdminProductSummary, delta: number) => {
    const nextQty = Math.max(0, (Number(prod.stock_quantity) || 0) + delta);
    setBusyId(prod.id);
    try {
      await adminApiRequest(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body:
          prod.category === 'blouse'
            ? { stock_quantity: nextQty, out_of_stock: nextQty <= 0 }
            : {
                stock_quantity: nextQty,
                size_stock: { Standard: nextQty },
                out_of_stock: nextQty <= 0,
              },
      });
      await onRefresh();
      showToast(`Updated ${prod.sku} stock to ${nextQty}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update stock.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickSizeStockDelta = async (
    prod: AdminProductSummary,
    size: string,
    delta: number
  ) => {
    const rawSizes = Array.isArray(prod.sizes)
      ? prod.sizes.map((s) => String(s).trim()).filter(Boolean)
      : [];
    const existingStock: Record<string, number> =
      prod.size_stock && typeof prod.size_stock === 'object' ? { ...prod.size_stock } : {};
    const sizes = Array.from(
      new Set([
        ...rawSizes,
        ...Object.keys(existingStock)
          .map((s) => String(s).trim())
          .filter(Boolean),
        size,
      ])
    ).filter((s) => s.toLowerCase() !== 'standard');

    const normalizedStock: Record<string, number> = {};
    sizes.forEach((sz) => {
      const val = Number(existingStock[sz]);
      normalizedStock[sz] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
    });
    const nextSizeQty = Math.max(0, (normalizedStock[size] || 0) + delta);
    normalizedStock[size] = nextSizeQty;
    const totalQty = sizes.reduce((sum, sz) => sum + (normalizedStock[sz] || 0), 0);

    setBusyId(prod.id);
    try {
      await adminApiRequest(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: {
          sizes,
          size_stock: normalizedStock,
          stock_quantity: totalQty,
          out_of_stock: totalQty <= 0,
        },
      });
      await onRefresh();
      showToast(
        `Updated ${prod.sku} (Size ${size}) stock to ${nextSizeQty}. Total: ${totalQty}.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update size stock.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleOos = async (prod: AdminProductSummary) => {
    const next = !prod.out_of_stock;
    setBusyId(prod.id);
    try {
      await adminApiRequest(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: { out_of_stock: next },
      });
      await onRefresh();
      showToast(`${prod.sku} marked ${next ? 'Out of Stock' : 'In Stock'}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not toggle stock status.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProduct = async (prod: AdminProductSummary) => {
    setBusyId(prod.id);
    try {
      await adminApiRequest(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: 'DELETE',
        roleHint: session.role,
        onUnauthorized,
      });
      setConfirmDeleteId(null);
      await onRefresh();
      showToast(`Deleted ${prod.sku}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete product.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleImageFileUpload = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': file.type || 'image/jpeg',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Upload-Filename': file.name,
      };
      const tok = readConsoleBearerToken(session.role);
      if (tok) headers.Authorization = `Bearer ${tok}`;
      const res = await fetch(
        `/api/admin/r2/upload-binary?folder=products&filename=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          credentials: 'include',
          headers,
          body: file,
        }
      );
      const data = (await res.json().catch(() => ({}))) as { url?: string; publicUrl?: string; error?: string };
      if (!res.ok) throw new Error(data.error || `Upload failed (HTTP ${res.status}).`);
      const uploadedUrl = data.publicUrl || data.url || '';
      if (!uploadedUrl) throw new Error('Server did not return an uploaded image URL.');
      setForm((prev) => ({
        ...prev,
        imagesText: [prev.imagesText.trim(), uploadedUrl].filter(Boolean).join('\n'),
      }));
      showToast('Image uploaded and added to gallery.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image upload failed.', 'error');
    } finally {
      setUploadingImage(false);
      ev.target.value = '';
    }
  };

  const handleSaveProduct = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const priceNum = Number(form.price);
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      showToast('Enter a valid selling price / MRP.', 'error');
      return;
    }
    const images = form.imagesText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const totalBlouseStock =
      form.category === 'blouse' && form.sizes.length > 0
        ? form.sizes.reduce((s, sz) => s + Math.max(0, Number(form.size_stock[sz]) || 0), 0)
        : Math.max(0, Math.floor(Number(form.stock_quantity) || 0));
    const discountNum = form.discount_price.trim() ? Number(form.discount_price) : null;
    const costNum = form.cost_price.trim() ? Number(form.cost_price) : null;
    const payload = {
      sku: form.sku.trim(),
      title: form.title.trim(),
      category: form.category,
      subcategory: form.subcategory.trim(),
      fabric: form.fabric.trim(),
      description: form.description.trim(),
      price: priceNum,
      discount_price: discountNum && Number.isFinite(discountNum) && discountNum > 0 ? discountNum : null,
      discount_percent:
        discountNum && discountNum > 0 && discountNum < priceNum
          ? Math.round(((priceNum - discountNum) / priceNum) * 100)
          : 0,
      cost_price: costNum && Number.isFinite(costNum) && costNum >= 0 ? costNum : null,
      cost_gst_mode: form.cost_gst_mode,
      gst_category_id: form.gst_category_id || null,
      offer_zone: form.offer_zone,
      out_of_stock: form.out_of_stock || totalBlouseStock <= 0,
      stock_quantity: totalBlouseStock,
      sizes: form.category === 'blouse' ? form.sizes : ['Standard'],
      size_stock:
        form.category === 'blouse'
          ? form.size_stock
          : { Standard: totalBlouseStock },
      size_prices: form.category === 'blouse' ? form.size_prices : {},
      image_url: images[0] || '',
      images,
      color_variants: form.color_variants.filter((vid) => vid && vid !== form.id).slice(0, MAX_LINKED_VARIANTS),
      weight_grams: Math.max(0, Math.min(100000, Math.round(Number(form.weight_grams) || 0))),
      ...(form.category === 'saree'
        ? {
            with_blouse: form.with_blouse,
            saree_length:
              form.saree_length.trim().slice(0, 40) ||
              (form.with_blouse ? '6.2m' : '5.5m'),
          }
        : {}),
      hidden: form.hidden,
      published: !form.hidden,
    };

    setSaving(true);
    try {
      if (form.id) {
        await adminApiRequest(`/api/admin/products/${encodeURIComponent(form.id)}`, {
          method: 'PATCH',
          roleHint: session.role,
          onUnauthorized,
          body: payload,
        });
        showToast(`Updated product ${payload.sku || payload.title}.`, 'success');
      } else {
        await adminApiRequest('/api/admin/products', {
          method: 'POST',
          roleHint: session.role,
          onUnauthorized,
          body: payload,
        });
        showToast(`Created product ${payload.sku || payload.title}.`, 'success');
      }
      setEditorOpen(false);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save product.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleInventoryPdf = async () => {
    setPdfBusy(true);
    try {
      await adminDownloadFile('/api/admin/inventory/pdf', {
        body: {
          category: catFilter === 'ALL' ? '' : catFilter,
          stockFilter,
          search: search.trim(),
        },
        fallbackFileName: `neydhal-inventory-${new Date().toISOString().slice(0, 10)}.pdf`,
        roleHint: session.role,
        onUnauthorized,
      });
      showToast('Inventory PDF downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not download Inventory PDF.', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportCsv = () => {
    downloadCsvFile(
      `neydhal-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      ['SKU', 'Title', 'Category', 'Subcategory', 'Price', 'Discount Price', 'Stock', 'Out of Stock', 'Visibility', 'Offer Zone', 'Image URL'],
      visibleProducts.map((p) => [
        p.sku,
        p.title,
        p.category,
        p.subcategory,
        p.price ?? p.mrp ?? 0,
        p.discount_price ?? '',
        p.stock_quantity,
        p.out_of_stock ? 'Yes' : 'No',
        p.hidden ? 'Hidden' : 'Published',
        p.offer_zone ? 'Yes' : 'No',
        p.image_url || '',
      ])
    );
    showToast(`Exported ${visibleProducts.length} product(s) to CSV.`, 'success');
  };

  const hiddenCatSetLower = useMemo(
    () => new Set(hiddenCategories.map((c) => c.trim().toLowerCase()).filter(Boolean)),
    [hiddenCategories]
  );

  const isCategoryHidden = (type: string, name: string): boolean => {
    const key = `${type}::${name}`.trim().toLowerCase();
    return hiddenCatSetLower.has(key) || hiddenCatSetLower.has(name.trim().toLowerCase());
  };

  const getCategoryImageUrl = (type: string, name: string): string => {
    const exact = categoryImages[`${type}::${name}`];
    if (exact) return exact;
    const matchKey = Object.keys(categoryImages).find(
      (k) => k.toLowerCase() === `${type}::${name}`.toLowerCase()
    );
    return matchKey ? categoryImages[matchKey] || '' : '';
  };

  const uploadCategoryImageFile = async (file: File): Promise<string> => {
    const headers: Record<string, string> = {
      'Content-Type': file.type || 'image/jpeg',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Upload-Filename': file.name,
    };
    const tok = readConsoleBearerToken(session.role);
    if (tok) headers.Authorization = `Bearer ${tok}`;
    try {
      const res = await fetch(
        `/api/admin/r2/upload-binary?folder=categories&filename=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          credentials: 'include',
          headers,
          body: file,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        publicUrl?: string;
        error?: string;
      };
      if (res.ok && (data.publicUrl || data.url)) {
        return data.publicUrl || data.url || '';
      }
      if (res.status !== 503 && res.status !== 501 && res.status !== 404) {
        throw new Error(data.error || `Upload failed (HTTP ${res.status}).`);
      }
    } catch (err) {
      if (err instanceof Error && !/fetch|network|503|501|404/i.test(err.message)) {
        throw err;
      }
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new Error('Image must be under 2 MB when cloud storage is not configured.');
    }
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.readAsDataURL(file);
    });
  };

  const handleNewCatImageUpload = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setUploadingCatImage(true);
    try {
      const uploadedUrl = await uploadCategoryImageFile(file);
      if (!uploadedUrl) throw new Error('No image URL returned.');
      setNewCatImageUrl(uploadedUrl);
      showToast('Category card image ready.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not upload category image.', 'error');
    } finally {
      setUploadingCatImage(false);
      ev.target.value = '';
    }
  };

  const handleExistingCatImageUpload = async (
    type: 'saree' | 'blouse',
    name: string,
    ev: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const key = `${type}::${name}`;
    setUploadingCatKey(key);
    try {
      const uploadedUrl = await uploadCategoryImageFile(file);
      if (!uploadedUrl) throw new Error('No image URL returned.');
      await adminApiRequest('/api/admin/categories/image', {
        method: 'PUT',
        roleHint: session.role,
        onUnauthorized,
        body: { type, name, imageUrl: uploadedUrl },
      });
      await onRefresh();
      showToast(`Updated image for "${name}".`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update category image.', 'error');
    } finally {
      setUploadingCatKey(null);
      ev.target.value = '';
    }
  };

  const handleToggleProductVisibility = async (prod: AdminProductSummary) => {
    const nextHidden = !prod.hidden;
    setBusyId(prod.id);
    try {
      await adminApiRequest(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: { hidden: nextHidden, published: !nextHidden },
      });
      await onRefresh();
      showToast(
        `${prod.sku} is now ${nextHidden ? 'hidden (unpublished)' : 'published on storefront'}.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update product visibility.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddCategory = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!newCatName.trim()) return;
    setCatBusy(true);
    try {
      await adminApiRequest('/api/admin/categories', {
        method: 'POST',
        roleHint: session.role,
        onUnauthorized,
        body: {
          type: newCatType,
          name: newCatName.trim(),
          imageUrl: newCatImageUrl.trim(),
          published: newCatPublished,
          hidden: !newCatPublished,
        },
      });
      setNewCatName('');
      setNewCatImageUrl('');
      setNewCatPublished(true);
      await onRefresh();
      showToast(
        `Added ${newCatType} category${newCatPublished ? ' (Published)' : ' (Hidden)'}.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add category.', 'error');
    } finally {
      setCatBusy(false);
    }
  };

  const handleDeleteCategory = async (type: 'saree' | 'blouse', name: string) => {
    setCatBusy(true);
    try {
      await adminApiRequest('/api/admin/categories', {
        method: 'DELETE',
        roleHint: session.role,
        onUnauthorized,
        body: { type, name },
      });
      await onRefresh();
      showToast(`Removed category "${name}".`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove category.', 'error');
    } finally {
      setCatBusy(false);
    }
  };

  const handleToggleCategoryVisibility = async (
    type: 'saree' | 'blouse',
    name: string,
    nextHidden: boolean,
    publishProducts = false
  ) => {
    setCatBusy(true);
    try {
      const resp = await adminApiRequest<{ publishedProductsCount?: number }>(
        '/api/admin/categories/visibility',
        {
          method: 'PUT',
          roleHint: session.role,
          onUnauthorized,
          body: { type, name, hidden: nextHidden, publishProducts },
        }
      );
      await onRefresh();
      const pubCount = Number(resp?.publishedProductsCount || 0);
      if (nextHidden) {
        showToast(
          `Hidden "${name}" and all products under it from the storefront.`,
          'success'
        );
      } else if (publishProducts && pubCount > 0) {
        showToast(
          `Published "${name}" and ${pubCount} previously unpublished product(s) under it.`,
          'success'
        );
      } else {
        showToast(`Published "${name}" on storefront.`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update category visibility.', 'error');
    } finally {
      setCatBusy(false);
    }
  };

  const availableSubcats = form.category === 'blouse' ? categories.blouse || [] : categories.saree || [];

  const linkedVariantProducts = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    return form.color_variants
      .map((vid) => byId.get(vid))
      .filter((p): p is AdminProductSummary => Boolean(p && p.id !== form.id));
  }, [products, form.color_variants, form.id]);

  const variantCandidates = useMemo(() => {
    const q = variantSearch.trim().toLowerCase();
    const linkedSet = new Set(form.color_variants);
    return products
      .filter((p) => p.id !== form.id)
      .filter((p) => {
        if (variantScope === 'same' && !q) {
          return p.category === form.category;
        }
        return true;
      })
      .filter((p) => {
        if (!q) return true;
        return [p.sku, p.title, p.subcategory, p.fabric, p.category]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const aLinked = linkedSet.has(a.id) ? 0 : 1;
        const bLinked = linkedSet.has(b.id) ? 0 : 1;
        if (aLinked !== bLinked) return aLinked - bLinked;
        const aSameSub = form.subcategory && a.subcategory === form.subcategory ? 0 : 1;
        const bSameSub = form.subcategory && b.subcategory === form.subcategory ? 0 : 1;
        if (aSameSub !== bSameSub) return aSameSub - bSameSub;
        const aSameCat = a.category === form.category ? 0 : 1;
        const bSameCat = b.category === form.category ? 0 : 1;
        if (aSameCat !== bSameCat) return aSameCat - bSameCat;
        return (a.sku || a.title).localeCompare(b.sku || b.title);
      })
      .slice(0, 40);
  }, [products, form.id, form.category, form.subcategory, form.color_variants, variantSearch, variantScope]);

  const toggleLinkedVariant = (targetId: string) => {
    if (!targetId || targetId === form.id) return;
    setForm((prev) => {
      const exists = prev.color_variants.includes(targetId);
      if (exists) {
        return {
          ...prev,
          color_variants: prev.color_variants.filter((id) => id !== targetId),
        };
      }
      if (prev.color_variants.length >= MAX_LINKED_VARIANTS) {
        showToast(`You can link up to ${MAX_LINKED_VARIANTS} products per item.`, 'error');
        return prev;
      }
      return {
        ...prev,
        color_variants: [...prev.color_variants, targetId],
      };
    });
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stonewarm rounded-xl p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stonewarm pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Catalog Management
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              Inventory
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Manage sarees &amp; blouses, per-size stock, R2 images, pricing, and storefront categories.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex p-1 bg-sand border border-stonewarm rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setSubtab('products')}
                className={
                  subtab === 'products'
                    ? 'px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#431067] text-white cursor-pointer'
                    : 'px-3.5 py-1.5 text-xs font-medium rounded-lg text-stone-700 cursor-pointer'
                }
              >
                Products ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setSubtab('categories')}
                className={
                  subtab === 'categories'
                    ? 'px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#431067] text-white cursor-pointer'
                    : 'px-3.5 py-1.5 text-xs font-medium rounded-lg text-stone-700 cursor-pointer'
                }
              >
                Categories
              </button>
            </div>
            {canWrite && subtab === 'products' && (
              <button
                type="button"
                onClick={() => {
                  setForm(emptyProductForm((categories.saree || [])[0] || ''));
                  setVariantSearch('');
                  setVariantScope('same');
                  setEditorOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm cursor-pointer"
              >
                <i className="fa-solid fa-plus text-[11px] text-gold-soft" aria-hidden="true" />
                <span>Add Product</span>
              </button>
            )}
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-ivory border border-stonewarm rounded-xl p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Total Products</p>
            <p className="mt-1 text-2xl font-bold text-[#431067] tabular-nums">{stats.total}</p>
          </div>
          <div className="bg-ivory border border-stonewarm rounded-xl p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Total Units in Stock</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">{stats.totalUnits}</p>
          </div>
          <div className="bg-ivory border border-stonewarm rounded-xl p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Low Stock (≤ 2)</p>
            <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">{stats.lowCount}</p>
          </div>
          <div className="bg-ivory border border-stonewarm rounded-xl p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Out of Stock</p>
            <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">{stats.outCount}</p>
          </div>
        </div>

        {subtab === 'products' && (
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, title, fabric, category…"
              className="flex-1 min-w-[200px] px-3.5 py-2 text-xs sm:text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30"
            />
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as 'ALL' | 'saree' | 'blouse')}
              className="px-3 py-2 text-xs bg-ivory border border-stonewarm rounded-lg"
            >
              <option value="ALL">All Types</option>
              <option value="saree">Sarees</option>
              <option value="blouse">Blouses</option>
            </select>
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'ALL' | 'IN' | 'LOW' | 'OUT')}
              className="px-3 py-2 text-xs bg-ivory border border-stonewarm rounded-lg"
            >
              <option value="ALL">All Stock</option>
              <option value="IN">In Stock</option>
              <option value="LOW">Low Stock</option>
              <option value="OUT">Out of Stock</option>
            </select>
            <select
              value={visFilter}
              onChange={(e) => setVisFilter(e.target.value as 'ALL' | 'PUBLISHED' | 'HIDDEN')}
              className="px-3 py-2 text-xs bg-ivory border border-stonewarm rounded-lg"
            >
              <option value="ALL">All Visibility</option>
              <option value="PUBLISHED">Published</option>
              <option value="HIDDEN">Hidden / Unpublished</option>
            </select>
            <button
              type="button"
              disabled={pdfBusy}
              onClick={() => void handleInventoryPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg cursor-pointer"
            >
              <i className="fa-solid fa-file-pdf text-[11px]" aria-hidden="true" />
              <span>{pdfBusy ? 'Generating…' : 'PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-stone-700 bg-ivory hover:bg-sand border border-stonewarm rounded-lg cursor-pointer"
            >
              <i className="fa-solid fa-download text-[11px]" aria-hidden="true" />
              <span>CSV</span>
            </button>
            {(search || focusProductId || visFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setVisFilter('ALL');
                  onClearFocusProduct?.();
                }}
                className="px-2.5 py-2 text-xs text-stone-600 bg-white border border-stonewarm rounded-lg cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        )}
      </section>

      {subtab === 'products' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleProducts.map((prod) => {
            const qty = Number(prod.stock_quantity) || 0;
            const isOut = Boolean(prod.out_of_stock) || qty <= 0;
            const img = prod.image_url || (Array.isArray(prod.images) ? prod.images[0] : '') || '';
            const price = Number(prod.price ?? prod.mrp ?? 0);
            const disc = prod.discount_price ? Number(prod.discount_price) : null;
            const isBusy = busyId === prod.id;
            return (
              <article
                key={prod.id}
                className="bg-white border border-stonewarm rounded-xl p-4 shadow-sm flex flex-col justify-between gap-3"
              >
                <div className="flex gap-3 min-w-0">
                  {img ? (
                    <img
                      src={img}
                      alt={prod.title}
                      className="w-20 h-24 rounded-lg object-cover border border-stonewarm bg-ivory shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-24 rounded-lg bg-sand border border-stonewarm flex items-center justify-center text-stone-400 shrink-0">
                      <i className="fa-regular fa-image text-lg" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-bold text-[#431067]">{prod.sku}</span>
                      {prod.hidden ? (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-stone-200 text-stone-700">
                          Hidden
                        </span>
                      ) : isCategoryHidden(prod.category, prod.subcategory) ? (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-amber-100 text-amber-800 border border-amber-200">
                          Cat Hidden
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          Published
                        </span>
                      )}
                      {prod.offer_zone && (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-gold-soft text-[#2F094B]">
                          Offer
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-stone-900 line-clamp-2">{prod.title}</h3>
                    <p className="text-[11px] text-stone-500 capitalize">
                      {prod.category} · {prod.subcategory}
                    </p>
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm font-bold text-stone-900 tabular-nums">
                        ₹{formatInrPlain(disc && disc > 0 ? disc : price)}
                      </span>
                      {disc && disc > 0 && disc < price && (
                        <span className="text-[11px] text-stone-400 line-through tabular-nums">
                          ₹{formatInrPlain(price)}
                        </span>
                      )}
                    </div>
                    {prod.cost_price && Number(prod.cost_price) > 0 && (() => {
                      const effPrice = disc && disc > 0 && disc < price ? disc : price;
                      const gCat = resolveDefaultGstCategory(
                        gstCategories,
                        prod.gst_category_id,
                        prod.category === 'blouse' ? 'blouse' : 'saree'
                      );
                      const stats = computeProfitItcBreakdown(
                        effPrice,
                        Number(prod.cost_price),
                        prod.cost_gst_mode === 'exclusive' ? 'exclusive' : 'inclusive',
                        gCat
                      );
                      return (
                        <div className="mt-1 rounded-lg bg-ivory border border-stonewarm/70 px-2 py-1 text-[10px] leading-snug space-y-0.5 tabular-nums">
                          <div className="flex flex-wrap items-center justify-between gap-x-2 text-stone-600">
                            <span>Cost ₹{formatMoney2(stats.costInput)}</span>
                            <span className="text-[#431067] font-semibold">
                              ITC ₹{formatMoney2(stats.inputGstItc)} ({stats.gstRate}%)
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-x-2">
                            <span className={stats.profitWithoutItc >= 0 ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                              In hand: ₹{formatMoney2(stats.profitWithoutItc)}
                            </span>
                            <span className={stats.profitWithItc >= 0 ? 'text-[#431067] font-bold' : 'text-rose-700 font-bold'}>
                              With ITC: ₹{formatMoney2(stats.profitWithItc)}
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {prod.category === 'blouse' && (() => {
                  const rawSizes = Array.isArray(prod.sizes)
                    ? prod.sizes.map((s) => String(s).trim()).filter(Boolean)
                    : [];
                  const stockKeys =
                    prod.size_stock && typeof prod.size_stock === 'object'
                      ? Object.keys(prod.size_stock)
                          .map((s) => String(s).trim())
                          .filter(Boolean)
                      : [];
                  const cardSizes = Array.from(new Set([...rawSizes, ...stockKeys])).filter(
                    (s) => s.toLowerCase() !== 'standard'
                  );
                  if (cardSizes.length === 0) return null;
                  return (
                    <div className="pt-2 border-t border-stonewarm/60 space-y-1.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                        Sizes &amp; Stock
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {cardSizes.map((sz) => {
                          const szQtyRaw =
                            prod.size_stock && typeof prod.size_stock === 'object'
                              ? Number(prod.size_stock[sz])
                              : 0;
                          const szQty =
                            Number.isFinite(szQtyRaw) && szQtyRaw >= 0 ? Math.floor(szQtyRaw) : 0;
                          const szTone =
                            szQty <= 0
                              ? 'border-rose-200 bg-rose-50/70'
                              : szQty <= 2
                                ? 'border-amber-200 bg-amber-50/70'
                                : 'border-emerald-200 bg-emerald-50/60';
                          const szTextTone =
                            szQty <= 0
                              ? 'text-rose-800'
                              : szQty <= 2
                                ? 'text-amber-800'
                                : 'text-emerald-800';
                          return (
                            <div
                              key={sz}
                              className={`inline-flex items-center rounded-md border overflow-hidden text-[10px] tabular-nums ${szTone}`}
                            >
                              <span className="px-1.5 py-0.5 font-bold text-[#431067] bg-white/80 border-r border-stonewarm/60">
                                {sz}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 font-bold min-w-[1.25rem] text-center ${szTextTone}`}
                              >
                                {szQty}
                              </span>
                              {canWrite && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy || szQty <= 0}
                                    onClick={() => void handleQuickSizeStockDelta(prod, sz, -1)}
                                    aria-label={`Decrease ${prod.sku} size ${sz} stock`}
                                    title={`Decrease size ${sz} stock`}
                                    className="px-1.5 py-0.5 text-[11px] font-bold text-stone-700 bg-ivory hover:bg-sand border-l border-stonewarm/70 disabled:opacity-40 cursor-pointer"
                                  >
                                    −
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleQuickSizeStockDelta(prod, sz, 1)}
                                    aria-label={`Increase ${prod.sku} size ${sz} stock`}
                                    title={`Increase size ${sz} stock`}
                                    className="px-1.5 py-0.5 text-[11px] font-bold text-[#431067] bg-ivory hover:bg-sand border-l border-stonewarm/70 disabled:opacity-40 cursor-pointer"
                                  >
                                    +
                                  </button>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-stonewarm/70">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-full border tabular-nums ${
                        isOut
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : qty <= 2
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      {isOut ? 'Out of Stock' : `${qty} in stock`}
                    </span>
                    {canWrite && prod.category !== 'blouse' && (
                      <div className="inline-flex items-center border border-stonewarm rounded-md overflow-hidden bg-ivory">
                        <button
                          type="button"
                          disabled={isBusy || qty <= 0}
                          onClick={() => void handleQuickStockDelta(prod, -1)}
                          aria-label={`Decrease ${prod.sku} stock`}
                          title="Decrease stock"
                          className="px-2 py-0.5 text-xs font-bold text-stone-700 hover:bg-sand disabled:opacity-40 cursor-pointer"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleQuickStockDelta(prod, 1)}
                          aria-label={`Increase ${prod.sku} stock`}
                          title="Increase stock"
                          className="px-2 py-0.5 text-xs font-bold text-[#431067] hover:bg-sand border-l border-stonewarm disabled:opacity-40 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleProductVisibility(prod)}
                        title={
                          prod.hidden
                            ? 'Publish product on storefront'
                            : 'Hide / unpublish product from storefront'
                        }
                        className={`px-2 py-1 text-[10px] font-semibold rounded-md border cursor-pointer ${
                          prod.hidden
                            ? 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                            : 'text-stone-700 bg-ivory hover:bg-sand border-stonewarm'
                        }`}
                      >
                        {prod.hidden ? 'Publish' : 'Hide'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleOos(prod)}
                        className="px-2 py-1 text-[10px] font-medium text-stone-700 bg-ivory hover:bg-sand border border-stonewarm rounded-md cursor-pointer"
                      >
                        {isOut ? 'Restock' : 'Mark OOS'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditProduct(prod)}
                        className="px-2.5 py-1 text-[10px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-md cursor-pointer"
                      >
                        Edit
                      </button>
                      {confirmDeleteId === prod.id ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteProduct(prod)}
                          className="px-2 py-1 text-[10px] font-semibold text-white bg-rose-700 rounded-md cursor-pointer"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(prod.id)}
                          className="px-2 py-1 text-[10px] text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-md cursor-pointer"
                          title="Delete product"
                        >
                          <i className="fa-regular fa-trash-can" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="bg-white border border-stonewarm rounded-xl p-5 shadow-sm space-y-5">
          {canWrite && (
            <form onSubmit={handleAddCategory} className="space-y-3 pb-4 border-b border-stonewarm">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Type</label>
                  <select
                    value={newCatType}
                    onChange={(e) => setNewCatType(e.target.value as 'saree' | 'blouse')}
                    className="px-3 py-2 text-xs bg-ivory border border-stonewarm rounded-lg"
                  >
                    <option value="saree">Saree</option>
                    <option value="blouse">Blouse</option>
                  </select>
                </div>
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    New Category Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="e.g. Tissue Silk Sarees"
                    className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                  />
                </div>
                <div>
                  <span className="block text-xs font-semibold text-stone-700 mb-1">
                    Storefront Status
                  </span>
                  <div className="inline-flex rounded-lg border border-stonewarm overflow-hidden bg-ivory">
                    <button
                      type="button"
                      onClick={() => setNewCatPublished(true)}
                      className={`px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                        newCatPublished
                          ? 'bg-emerald-700 text-white'
                          : 'text-stone-700 hover:bg-sand'
                      }`}
                    >
                      Published
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewCatPublished(false)}
                      className={`px-2.5 py-2 text-xs font-semibold border-l border-stonewarm cursor-pointer ${
                        !newCatPublished
                          ? 'bg-stone-700 text-white'
                          : 'text-stone-700 hover:bg-sand'
                      }`}
                    >
                      Hidden
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={catBusy || uploadingCatImage}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  Add Category
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {newCatImageUrl ? (
                  <img
                    src={newCatImageUrl}
                    alt="Category card preview"
                    className="w-12 h-12 rounded-lg object-cover border border-stonewarm bg-ivory shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-lg border border-dashed border-stonewarm bg-ivory flex items-center justify-center text-stone-400 shrink-0">
                    <i className="fa-regular fa-image text-sm" aria-hidden="true" />
                  </div>
                )}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/80 border border-[#431067]/25 rounded-lg cursor-pointer shrink-0">
                  <i className="fa-solid fa-upload text-[10px]" aria-hidden="true" />
                  <span>{uploadingCatImage ? 'Uploading…' : 'Upload Card Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingCatImage}
                    onChange={(e) => void handleNewCatImageUpload(e)}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={newCatImageUrl}
                  onChange={(e) => setNewCatImageUrl(e.target.value)}
                  placeholder="Or paste category image URL (optional)"
                  className="flex-1 min-w-[180px] px-3 py-1.5 text-xs bg-ivory border border-stonewarm rounded-lg"
                />
                {newCatImageUrl && (
                  <button
                    type="button"
                    onClick={() => setNewCatImageUrl('')}
                    className="px-2 py-1.5 text-[11px] text-rose-700 bg-white border border-rose-200 rounded-lg cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {(['saree', 'blouse'] as const).map((type) => {
              const list = type === 'saree' ? categories.saree || [] : categories.blouse || [];
              return (
                <div key={type} className="space-y-2.5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#431067]">
                    {type === 'saree' ? 'Saree Categories' : 'Blouse Categories'} ({list.length})
                  </h2>
                  {list.length === 0 ? (
                    <p className="text-xs text-stone-500">No categories yet.</p>
                  ) : (
                    list.map((name) => {
                      const hidden = isCategoryHidden(type, name);
                      const imgUrl = getCategoryImageUrl(type, name);
                      const catKey = `${type}::${name}`;
                      const catProducts = products.filter(
                        (p) =>
                          p.category === type &&
                          (p.subcategory || '').trim().toLowerCase() === name.trim().toLowerCase()
                      );
                      const unpublishedCount = catProducts.filter((p) => Boolean(p.hidden)).length;
                      const isUploadingThis = uploadingCatKey === catKey;
                      return (
                        <div
                          key={`${type}-${name}`}
                          className="flex flex-wrap items-center justify-between gap-2.5 bg-ivory border border-stonewarm rounded-lg px-3 py-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {imgUrl ? (
                              <img
                                src={imgUrl}
                                alt={name}
                                className="w-10 h-10 rounded-lg object-cover border border-stonewarm bg-white shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-sand border border-stonewarm flex items-center justify-center text-stone-400 shrink-0">
                                <i className="fa-regular fa-image text-xs" aria-hidden="true" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-semibold text-stone-900 truncate">
                                  {name}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 text-[9px] font-bold uppercase rounded ${
                                    hidden
                                      ? 'bg-stone-200 text-stone-700'
                                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  }`}
                                >
                                  {hidden ? 'Hidden' : 'Published'}
                                </span>
                              </div>
                              <p className="text-[10px] text-stone-500 tabular-nums">
                                {catProducts.length}{' '}
                                {catProducts.length === 1 ? 'product' : 'products'}
                                {unpublishedCount > 0 && (
                                  <span className="text-amber-700 font-semibold">
                                    {' · '}
                                    {unpublishedCount} unpublished
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                          {canWrite && (
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <label className="px-2 py-1 text-[10px] font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded cursor-pointer">
                                {isUploadingThis ? 'Uploading…' : imgUrl ? 'Image' : '+ Image'}
                                <input
                                  type="file"
                                  accept="image/*"
                                  disabled={isUploadingThis || catBusy}
                                  onChange={(e) => void handleExistingCatImageUpload(type, name, e)}
                                  className="hidden"
                                />
                              </label>
                              {(hidden || unpublishedCount > 0) && (
                                <button
                                  type="button"
                                  disabled={catBusy}
                                  onClick={() =>
                                    void handleToggleCategoryVisibility(type, name, false, true)
                                  }
                                  title={
                                    unpublishedCount > 0
                                      ? `Publish category and ${unpublishedCount} unpublished product(s)`
                                      : 'Publish category on storefront'
                                  }
                                  className="px-2 py-1 text-[10px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded cursor-pointer"
                                >
                                  {unpublishedCount > 0 ? 'Publish All' : 'Publish'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={catBusy}
                                onClick={() =>
                                  void handleToggleCategoryVisibility(type, name, !hidden, false)
                                }
                                title={
                                  hidden
                                    ? 'Show category on storefront'
                                    : 'Hide category and its products from storefront'
                                }
                                className="px-2 py-1 text-[10px] font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded cursor-pointer"
                              >
                                {hidden ? 'Show' : 'Hide'}
                              </button>
                              <button
                                type="button"
                                disabled={catBusy}
                                onClick={() => void handleDeleteCategory(type, name)}
                                className="px-2 py-1 text-[10px] text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Product Create / Edit Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveProduct}
            className="bg-white border border-stonewarm rounded-2xl shadow-xl w-full max-w-2xl my-8 max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-stonewarm pb-3">
              <h2 className="font-display text-xl font-semibold text-stone-900">
                {form.id ? `Edit Product (${form.sku})` : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="w-8 h-8 rounded-lg bg-sand text-stone-700 hover:bg-stonewarm flex items-center justify-center cursor-pointer"
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">SKU *</label>
                <input
                  type="text"
                  required
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Category *</label>
                <select
                  value={form.category}
                  onChange={(e) => {
                    const nextCat = e.target.value as 'saree' | 'blouse';
                    setForm({
                      ...form,
                      category: nextCat,
                      sizes: nextCat === 'blouse' ? ['34', '36', '38'] : ['Free Size'],
                    });
                  }}
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                >
                  <option value="saree">Saree</option>
                  <option value="blouse">Blouse</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-stone-700 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Subcategory *</label>
                <input
                  type="text"
                  list="nc-subcat-list"
                  required
                  value={form.subcategory}
                  onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                />
                <datalist id="nc-subcat-list">
                  {availableSubcats.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Fabric</label>
                <input
                  type="text"
                  value={form.fabric}
                  onChange={(e) => setForm({ ...form, fabric: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">MRP / Selling Price (₹) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Discount / Offer Price (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.discount_price}
                  onChange={(e) => setForm({ ...form, discount_price: e.target.value })}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">GST Category</label>
                <select
                  value={form.gst_category_id}
                  onChange={(e) => setForm({ ...form, gst_category_id: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                >
                  <option value="">Default GST Category</option>
                  {gstCategories.map((gc) => (
                    <option key={gc.id} value={gc.id}>
                      {gc.name} (HSN {gc.hsnCode} · {gc.gstRate}%)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Cost Price (₹, optional)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.cost_price}
                  onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                  placeholder="Purchase cost"
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Cost Price GST Mode</label>
                <select
                  value={form.cost_gst_mode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cost_gst_mode: e.target.value === 'exclusive' ? 'exclusive' : 'inclusive',
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                >
                  <option value="inclusive">GST Included (Inclusive)</option>
                  <option value="exclusive">GST Extra (Exclusive)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Product Weight (grams)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    step="1"
                    value={form.weight_grams}
                    onChange={(e) => setForm({ ...form, weight_grams: e.target.value })}
                    placeholder={form.category === 'saree' ? 'e.g. 650' : 'e.g. 250'}
                    className="w-full px-3 py-2 pr-10 text-sm bg-ivory border border-stonewarm rounded-lg tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-stone-500">
                    g
                  </span>
                </div>
                <p className="mt-1 text-[10px] text-stone-500 tabular-nums">
                  {Number(form.weight_grams) > 0
                    ? `= ${(Math.round(Number(form.weight_grams)) / 1000).toFixed(3)} kg per unit · used for weight-slab shipping at checkout`
                    : 'Leave 0 to use fallback flat state delivery rate at checkout'}
                </p>
              </div>
            </div>

            {/* Live GST, ITC, Profit & Reverse Margin Calculator */}
            {Number(form.cost_price) > 0 && (() => {
              const priceNum = Math.max(0, Number(form.price) || 0);
              const discNum = Math.max(0, Number(form.discount_price) || 0);
              const effectivePrice = discNum > 0 && (priceNum <= 0 || discNum < priceNum) ? discNum : priceNum;
              const costNum = Math.max(0, Number(form.cost_price) || 0);
              const gCat = resolveDefaultGstCategory(
                gstCategories,
                form.gst_category_id,
                form.category
              );
              const stats = computeProfitItcBreakdown(
                effectivePrice,
                costNum,
                form.cost_gst_mode,
                gCat
              );
              const parsedMargin = Number(targetMarginPct);
              const validMargin =
                targetMarginPct.trim() !== '' && Number.isFinite(parsedMargin) && parsedMargin >= 0;
              const suggestedWithItc = validMargin
                ? solveSellingPriceForTargetMargin(stats.costExclGst, parsedMargin, gCat)
                : null;
              const suggestedNoItc = validMargin
                ? solveSellingPriceForTargetMargin(stats.costCashPaid, parsedMargin, gCat)
                : null;

              const applySuggestedPrice = (suggestedPrice: number, label: string) => {
                setForm((prev) => ({
                  ...prev,
                  price: String(suggestedPrice),
                  discount_price: '',
                }));
                showToast(`Set selling price to ₹${suggestedPrice} (${label}).`, 'success');
              };

              return (
                <div className="rounded-xl border border-[#431067]/25 bg-[#F9F5FC] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <i className="fa-solid fa-calculator text-xs text-[#431067]" aria-hidden="true" />
                      <h3 className="text-xs font-bold text-[#431067] uppercase tracking-wider">
                        GST, ITC &amp; Profit Calculator
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                      <span className="px-2 py-0.5 rounded bg-white border border-stonewarm text-stone-700">
                        GST {stats.gstRate}%{stats.hsnCode ? ` · HSN ${stats.hsnCode}` : ''}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-stonewarm text-stone-700">
                        Sale: ₹{formatMoney2(stats.effectiveSellingPrice)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs tabular-nums">
                    <div className="bg-white border border-stonewarm rounded-lg p-2.5 space-y-0.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                        Output GST (Sale)
                      </p>
                      <p className="text-sm font-bold text-stone-900">₹{formatMoney2(stats.outputGst)}</p>
                      <p className="text-[10px] text-stone-500">
                        Taxable: ₹{formatMoney2(stats.taxableSale)}
                      </p>
                    </div>

                    <div className="bg-white border border-stonewarm rounded-lg p-2.5 space-y-0.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                        ITC to File / Claim
                      </p>
                      <p className="text-sm font-bold text-[#431067]">₹{formatMoney2(stats.inputGstItc)}</p>
                      <p className="text-[10px] text-stone-500">
                        Paid: ₹{formatMoney2(stats.costCashPaid)} · Base: ₹{formatMoney2(stats.costExclGst)}
                      </p>
                    </div>

                    <div
                      className={`border rounded-lg p-2.5 space-y-0.5 ${
                        stats.profitWithoutItc >= 0
                          ? 'bg-emerald-50/70 border-emerald-200'
                          : 'bg-rose-50/70 border-rose-200'
                      }`}
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-600">
                        Profit in Hand (No ITC)
                      </p>
                      <p
                        className={`text-sm font-bold ${
                          stats.profitWithoutItc >= 0 ? 'text-emerald-800' : 'text-rose-800'
                        }`}
                      >
                        ₹{formatMoney2(stats.profitWithoutItc)}
                      </p>
                      <p className="text-[10px] text-stone-600">
                        {effectivePrice > 0 ? `${stats.marginWithoutItcPct.toFixed(1)}% of sale price` : 'Enter selling price'}
                      </p>
                    </div>

                    <div
                      className={`border rounded-lg p-2.5 space-y-0.5 ${
                        stats.profitWithItc >= 0
                          ? 'bg-white border-[#431067]/35'
                          : 'bg-rose-50/70 border-rose-200'
                      }`}
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#431067]">
                        Profit After ITC Claim
                      </p>
                      <p
                        className={`text-sm font-bold ${
                          stats.profitWithItc >= 0 ? 'text-[#431067]' : 'text-rose-800'
                        }`}
                      >
                        ₹{formatMoney2(stats.profitWithItc)}
                      </p>
                      <p className="text-[10px] text-stone-600">
                        {effectivePrice > 0 ? `${stats.marginWithItcPct.toFixed(1)}% of sale price` : 'Enter selling price'}
                      </p>
                    </div>
                  </div>

                  <p className="text-[11px] text-stone-600 tabular-nums">
                    {stats.itcCarryForward > 0.005 ? (
                      <>
                        Net GST Payable: <strong>₹0.00</strong> · Excess ITC Carry-Forward:{' '}
                        <strong className="text-[#431067]">₹{formatMoney2(stats.itcCarryForward)}</strong>
                      </>
                    ) : (
                      <>
                        Net GST Payable after claiming ITC:{' '}
                        <strong className="text-stone-900">₹{formatMoney2(stats.netGstPayable)}</strong>{' '}
                        <span className="text-stone-500">
                          (Output ₹{formatMoney2(stats.outputGst)} − ITC ₹{formatMoney2(stats.inputGstItc)})
                        </span>
                      </>
                    )}
                  </p>

                  {/* Target Profit Margin -> Suggested Selling Price */}
                  <div className="pt-2.5 border-t border-[#431067]/15 grid grid-cols-1 md:grid-cols-3 gap-2.5 items-end">
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                        Target Profit Margin (% of sale)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="94"
                        step="0.5"
                        value={targetMarginPct}
                        onChange={(e) => setTargetMarginPct(e.target.value)}
                        placeholder="e.g. 25"
                        className="w-full px-3 py-1.5 text-sm bg-white border border-stonewarm rounded-lg tabular-nums"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-white border border-stonewarm rounded-lg px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#431067]">
                          Sell Price (With ITC)
                        </p>
                        <p className="text-sm font-bold text-stone-900 tabular-nums">
                          {suggestedWithItc ? `₹${formatInrPlain(suggestedWithItc.price)}` : 'Margin too high'}
                        </p>
                        {suggestedWithItc && (
                          <p className="text-[9px] text-stone-500">at {suggestedWithItc.gstRate}% GST incl.</p>
                        )}
                      </div>
                      {suggestedWithItc && (
                        <button
                          type="button"
                          onClick={() => applySuggestedPrice(suggestedWithItc.price, `${parsedMargin}% with ITC`)}
                          className="shrink-0 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-md cursor-pointer"
                        >
                          Use
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-white border border-emerald-200 rounded-lg px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                          Sell Price (In Hand, No ITC)
                        </p>
                        <p className="text-sm font-bold text-stone-900 tabular-nums">
                          {suggestedNoItc ? `₹${formatInrPlain(suggestedNoItc.price)}` : 'Margin too high'}
                        </p>
                        {suggestedNoItc && (
                          <p className="text-[9px] text-stone-500">at {suggestedNoItc.gstRate}% GST incl.</p>
                        )}
                      </div>
                      {suggestedNoItc && (
                        <button
                          type="button"
                          onClick={() => applySuggestedPrice(suggestedNoItc.price, `${parsedMargin}% in hand`)}
                          className="shrink-0 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                        >
                          Use
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
              />
            </div>

            {/* Stock Editor */}
            {form.category === 'saree' ? (
              <div className="space-y-3 bg-ivory border border-stonewarm rounded-xl p-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Stock Quantity
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={form.stock_quantity}
                      onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white border border-stonewarm rounded-lg tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-8">
                    <span className="block text-xs font-semibold text-stone-700 mb-1">
                      Blouse Piece Option
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Saree blouse piece option"
                      className="grid grid-cols-2 w-full rounded-lg border border-stonewarm overflow-hidden bg-white"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={form.with_blouse}
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            with_blouse: true,
                            saree_length:
                              !prev.saree_length.trim() || prev.saree_length.trim() === '5.5m'
                                ? '6.2m'
                                : prev.saree_length,
                          }))
                        }
                        className={`px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap text-center ${
                          form.with_blouse
                            ? 'bg-[#431067] text-white'
                            : 'text-stone-700 hover:bg-sand'
                        }`}
                      >
                        With Blouse
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!form.with_blouse}
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            with_blouse: false,
                            saree_length:
                              !prev.saree_length.trim() || prev.saree_length.trim() === '6.2m'
                                ? '5.5m'
                                : prev.saree_length,
                          }))
                        }
                        className={`px-3 py-2 text-xs font-semibold border-l border-stonewarm transition-colors cursor-pointer whitespace-nowrap text-center ${
                          !form.with_blouse
                            ? 'bg-[#431067] text-white'
                            : 'text-stone-700 hover:bg-sand'
                        }`}
                      >
                        Without Blouse
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="saree-length-input"
                    className="block text-xs font-semibold text-stone-700 mb-1"
                  >
                    Saree Length
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id="saree-length-input"
                      type="text"
                      maxLength={40}
                      value={form.saree_length}
                      onChange={(e) => setForm({ ...form, saree_length: e.target.value })}
                      placeholder={form.with_blouse ? '6.2m' : '5.5m'}
                      className="w-40 px-3 py-2 text-sm bg-white border border-stonewarm rounded-lg"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {['5.5m', '6.2m', '6.3m', '6.5m', '9 Yards'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setForm({ ...form, saree_length: preset })}
                          className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer transition-colors ${
                            form.saree_length.trim() === preset
                              ? 'bg-[#431067] text-white border-[#431067]'
                              : 'bg-white text-stone-600 border-stonewarm hover:bg-sand'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2 bg-ivory border border-stonewarm rounded-xl p-3">
                <p className="text-xs font-semibold text-[#431067]">Blouse Per-Size Stock &amp; Price</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {DEFAULT_BLOUSE_SIZES.map((sz) => {
                    const enabled = form.sizes.includes(sz);
                    return (
                      <div key={sz} className="bg-white border border-stonewarm rounded-lg p-2 space-y-1.5">
                        <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...form.sizes, sz]
                                : form.sizes.filter((s) => s !== sz);
                              setForm({ ...form, sizes: next });
                            }}
                          />
                          <span>Size {sz}</span>
                        </label>
                        {enabled && (
                          <div className="space-y-1">
                            <input
                              type="number"
                              min="0"
                              placeholder="Qty"
                              value={form.size_stock[sz] ?? 0}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  size_stock: { ...form.size_stock, [sz]: Math.max(0, Number(e.target.value) || 0) },
                                })
                              }
                              className="w-full px-2 py-1 text-xs border border-stonewarm rounded tabular-nums"
                            />
                            <input
                              type="number"
                              min="0"
                              placeholder="Price ₹"
                              value={form.size_prices[sz] ?? ''}
                              onChange={(e) => {
                                const nextPrices = { ...form.size_prices };
                                if (e.target.value === '') delete nextPrices[sz];
                                else nextPrices[sz] = Math.max(0, Number(e.target.value) || 0);
                                setForm({ ...form, size_prices: nextPrices });
                              }}
                              className="w-full px-2 py-1 text-xs border border-stonewarm rounded tabular-nums"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Flags */}
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.offer_zone}
                  onChange={(e) => setForm({ ...form, offer_zone: e.target.checked })}
                />
                <span>Include in Offer Zone</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.out_of_stock}
                  onChange={(e) => setForm({ ...form, out_of_stock: e.target.checked })}
                />
                <span>Mark Out of Stock</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!form.hidden}
                  onChange={(e) => setForm({ ...form, hidden: !e.target.checked })}
                />
                <span>{form.hidden ? 'Hidden / Unpublished (not visible to customers)' : 'Published (visible to customers)'}</span>
              </label>
            </div>

            {/* Images */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-stone-700">Product Image URLs (one per line)</label>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg cursor-pointer">
                  <i className="fa-solid fa-cloud-arrow-up text-[10px]" aria-hidden="true" />
                  <span>{uploadingImage ? 'Uploading…' : 'Upload to R2'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingImage}
                    onChange={(e) => void handleImageFileUpload(e)}
                  />
                </label>
              </div>
              <textarea
                rows={3}
                value={form.imagesText}
                onChange={(e) => setForm({ ...form, imagesText: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 text-xs bg-ivory border border-stonewarm rounded-lg font-mono"
              />
            </div>

            {/* Linked Same Colour & Same Pattern Products */}
            <div className="space-y-3 rounded-xl border border-stonewarm bg-ivory/70 p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-[#431067] uppercase tracking-wider flex items-center gap-1.5">
                    <i className="fa-solid fa-link text-[11px]" aria-hidden="true" />
                    <span>Link Same Colour &amp; Pattern Products</span>
                  </h3>
                  <p className="text-[11px] text-stone-600 mt-0.5">
                    Customers can switch directly between linked sarees on the product detail page. Two-way links sync automatically on save.
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-stonewarm text-[#431067] tabular-nums shrink-0">
                  {form.color_variants.length} / {MAX_LINKED_VARIANTS} linked
                </span>
              </div>

              {linkedVariantProducts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {linkedVariantProducts.map((item) => {
                    const thumb =
                      item.image_url || (Array.isArray(item.images) ? item.images[0] : '') || '';
                    return (
                      <div
                        key={item.id}
                        className="inline-flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg bg-white border border-[#431067]/30 max-w-full"
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={item.title}
                            className="w-7 h-7 rounded object-cover border border-stonewarm shrink-0"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded bg-sand border border-stonewarm flex items-center justify-center text-stone-400 shrink-0">
                            <i className="fa-regular fa-image text-[10px]" aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-[10px] font-mono font-bold text-[#431067] leading-tight">
                            {item.sku}
                          </p>
                          <p className="text-[11px] font-medium text-stone-800 truncate max-w-[160px] leading-tight">
                            {item.title}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleLinkedVariant(item.id)}
                          aria-label={`Unlink ${item.sku || item.title}`}
                          className="ml-0.5 w-5 h-5 rounded-full hover:bg-rose-50 text-stone-400 hover:text-rose-700 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <i className="fa-solid fa-xmark text-[10px]" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={variantSearch}
                  onChange={(e) => setVariantSearch(e.target.value)}
                  placeholder="Search SKU, title, fabric, or category to link…"
                  className="flex-1 min-w-[180px] px-3 py-1.5 text-xs bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/25"
                />
                <div className="inline-flex p-0.5 rounded-lg bg-white border border-stonewarm text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => setVariantScope('same')}
                    className={
                      variantScope === 'same'
                        ? 'px-2.5 py-1 rounded-md font-semibold bg-[#431067] text-white cursor-pointer capitalize'
                        : 'px-2.5 py-1 rounded-md font-medium text-stone-600 hover:text-stone-900 cursor-pointer capitalize'
                    }
                  >
                    {form.category}s
                  </button>
                  <button
                    type="button"
                    onClick={() => setVariantScope('all')}
                    className={
                      variantScope === 'all'
                        ? 'px-2.5 py-1 rounded-md font-semibold bg-[#431067] text-white cursor-pointer'
                        : 'px-2.5 py-1 rounded-md font-medium text-stone-600 hover:text-stone-900 cursor-pointer'
                    }
                  >
                    All Products
                  </button>
                </div>
              </div>

              {variantCandidates.length === 0 ? (
                <p className="text-[11px] text-stone-500 py-2 text-center">
                  {products.length <= 1
                    ? 'Add more products to link matching colours or patterns.'
                    : 'No matching products found.'}
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-stonewarm/60 rounded-lg border border-stonewarm bg-white">
                  {variantCandidates.map((cand) => {
                    const isLinked = form.color_variants.includes(cand.id);
                    const thumb =
                      cand.image_url || (Array.isArray(cand.images) ? cand.images[0] : '') || '';
                    const price = Number(cand.discount_price || cand.price || cand.mrp || 0);
                    return (
                      <div
                        key={cand.id}
                        className={`flex items-center justify-between gap-2.5 px-2.5 py-2 transition-colors ${
                          isLinked ? 'bg-[#F9F5FC]' : 'hover:bg-ivory'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={cand.title}
                              className="w-9 h-10 rounded object-cover border border-stonewarm bg-ivory shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-10 rounded bg-sand border border-stonewarm flex items-center justify-center text-stone-400 shrink-0">
                              <i className="fa-regular fa-image text-xs" aria-hidden="true" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[10px] font-bold text-[#431067]">
                                {cand.sku}
                              </span>
                              {cand.subcategory && (
                                <span className="text-[10px] text-stone-500 truncate">
                                  · {cand.subcategory}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-medium text-stone-900 truncate">
                              {cand.title}
                            </p>
                            {price > 0 && (
                              <p className="text-[10px] text-stone-500 tabular-nums">
                                ₹{formatInrPlain(price)}
                                {cand.out_of_stock || Number(cand.stock_quantity) <= 0
                                  ? ' · Out of Stock'
                                  : ''}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleLinkedVariant(cand.id)}
                          className={
                            isLinked
                              ? 'shrink-0 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#431067] text-white hover:bg-[#2F094B] cursor-pointer'
                              : 'shrink-0 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-white text-[#431067] border border-[#431067]/35 hover:bg-sand cursor-pointer'
                          }
                        >
                          {isLinked ? 'Linked ✓' : 'Link'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-stonewarm">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-stone-700 bg-sand rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {saving ? 'Saving…' : form.id ? 'Save Changes' : 'Create Product'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
