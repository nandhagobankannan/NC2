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
  hiddenCategories: string[];
  gstCategories: AdminGstCategory[];
  focusProductId?: string;
  onClearFocusProduct?: () => void;
  onRefresh: () => Promise<void>;
  onUnauthorized: () => void;
}

const DEFAULT_BLOUSE_SIZES = ['32', '34', '36', '38', '40', '42', '44'];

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
  };
}

export const AdminInventoryTab: React.FC<AdminInventoryTabProps> = ({
  session,
  products,
  categories,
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
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  // Product Editor Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(() => emptyProductForm());
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Categories manager
  const [newCatType, setNewCatType] = useState<'saree' | 'blouse'>('saree');
  const [newCatName, setNewCatName] = useState('');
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
          : ['Free Size'],
      size_stock: prod.size_stock ? { ...prod.size_stock } : {},
      size_prices: prod.size_prices ? { ...prod.size_prices } : {},
      imagesText: imgs.join('\n'),
    });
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
        if (!q) return true;
        return [p.sku, p.title, p.category, p.subcategory, p.fabric]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
  }, [products, catFilter, stockFilter, search]);

  const handleQuickStockDelta = async (prod: AdminProductSummary, delta: number) => {
    const nextQty = Math.max(0, (Number(prod.stock_quantity) || 0) + delta);
    setBusyId(prod.id);
    try {
      await adminApiRequest(`/api/admin/products/${encodeURIComponent(prod.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: { stock_quantity: nextQty, out_of_stock: nextQty <= 0 },
      });
      await onRefresh();
      showToast(`Updated ${prod.sku} stock to ${nextQty}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update stock.', 'error');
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
        : Math.max(0, Number(form.stock_quantity) || 0);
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
      sizes: form.category === 'blouse' ? form.sizes : ['Free Size'],
      size_stock: form.category === 'blouse' ? form.size_stock : {},
      size_prices: form.category === 'blouse' ? form.size_prices : {},
      image_url: images[0] || '',
      images,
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
      ['SKU', 'Title', 'Category', 'Subcategory', 'Price', 'Discount Price', 'Stock', 'Out of Stock', 'Offer Zone', 'Image URL'],
      visibleProducts.map((p) => [
        p.sku,
        p.title,
        p.category,
        p.subcategory,
        p.price ?? p.mrp ?? 0,
        p.discount_price ?? '',
        p.stock_quantity,
        p.out_of_stock ? 'Yes' : 'No',
        p.offer_zone ? 'Yes' : 'No',
        p.image_url || '',
      ])
    );
    showToast(`Exported ${visibleProducts.length} product(s) to CSV.`, 'success');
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
        body: { type: newCatType, name: newCatName.trim() },
      });
      setNewCatName('');
      await onRefresh();
      showToast(`Added ${newCatType} category.`, 'success');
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

  const handleToggleCategoryVisibility = async (name: string) => {
    const isHidden = hiddenCategories.includes(name);
    const next = isHidden
      ? hiddenCategories.filter((c) => c !== name)
      : [...hiddenCategories, name];
    setCatBusy(true);
    try {
      await adminApiRequest('/api/admin/categories/visibility', {
        method: 'PUT',
        roleHint: session.role,
        onUnauthorized,
        body: { hiddenCategories: next },
      });
      await onRefresh();
      showToast(`${name} is now ${isHidden ? 'visible' : 'hidden'} on storefront.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update category visibility.', 'error');
    } finally {
      setCatBusy(false);
    }
  };

  const availableSubcats = form.category === 'blouse' ? categories.blouse || [] : categories.saree || [];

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
            {(search || focusProductId) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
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
                  </div>
                </div>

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
                          className="px-2 py-0.5 text-xs font-bold text-stone-700 hover:bg-sand cursor-pointer"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleQuickStockDelta(prod, 1)}
                          className="px-2 py-0.5 text-xs font-bold text-[#431067] hover:bg-sand border-l border-stonewarm cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                  {canWrite && (
                    <div className="flex items-center gap-1.5">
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
            <form onSubmit={handleAddCategory} className="flex flex-wrap items-end gap-3 pb-4 border-b border-stonewarm">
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
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-semibold text-stone-700 mb-1">New Category Name</label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g. Tissue Silk Sarees"
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={catBusy}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
              >
                Add Category
              </button>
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
                      const hidden = hiddenCategories.includes(name);
                      return (
                        <div
                          key={`${type}-${name}`}
                          className="flex items-center justify-between gap-2 bg-ivory border border-stonewarm rounded-lg px-3 py-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-semibold text-stone-900 truncate">{name}</span>
                            {hidden && (
                              <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-stone-200 text-stone-700">
                                Hidden
                              </span>
                            )}
                          </div>
                          {canWrite && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={catBusy}
                                onClick={() => void handleToggleCategoryVisibility(name)}
                                className="px-2 py-1 text-[10px] font-semibold text-[#431067] bg-white border border-stonewarm rounded cursor-pointer"
                              >
                                {hidden ? 'Show' : 'Hide'}
                              </button>
                              <button
                                type="button"
                                disabled={catBusy}
                                onClick={() => void handleDeleteCategory(type, name)}
                                className="px-2 py-1 text-[10px] text-rose-700 bg-white border border-rose-200 rounded cursor-pointer"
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
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg tabular-nums"
                />
              </div>
            </div>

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
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Stock Quantity</label>
                <input
                  type="number"
                  min="0"
                  value={form.stock_quantity}
                  onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                  className="w-36 px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg tabular-nums"
                />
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
