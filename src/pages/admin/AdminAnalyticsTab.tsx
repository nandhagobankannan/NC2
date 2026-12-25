import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import {
  adminApiRequest,
  adminDownloadFile,
  downloadCsvFile,
  formatAdminTimestamp,
  formatInrPlain,
  getOrderEffectiveStage,
  hasAdminPerm,
} from './adminApi';
import type {
  AdminConsoleSession,
  AdminCustomerRecord,
  AdminOrderSummary,
  AdminProductSummary,
} from './adminTypes';

interface AdminAnalyticsTabProps {
  session: AdminConsoleSession;
  orders: AdminOrderSummary[];
  products: AdminProductSummary[];
  onUnauthorized: () => void;
}

type AnalyticsSubTab = 'sales' | 'customers' | 'gst' | 'vault';
type DatePreset = 'today' | '7d' | '30d' | 'month' | 'all';

interface GstReportSummary {
  filters?: { fromDate?: string | null; toDate?: string | null; scope?: string; supplyType?: string };
  totals?: {
    invoiceCount?: number;
    b2bCount?: number;
    b2cCount?: number;
    unitsSold?: number;
    itemsInclusive?: number;
    deliveryInclusive?: number;
    taxableTotal?: number;
    cgstTotal?: number;
    sgstTotal?: number;
    igstTotal?: number;
    totalGst?: number;
    grandTotal?: number;
    creditNoteCount?: number;
    creditNoteGrandTotal?: number;
    netTaxableTotal?: number;
    netGstTotal?: number;
    netGrandTotal?: number;
  };
  hsnSummary?: Array<{
    hsnCode: string;
    description: string;
    uqc: string;
    gstRate: number;
    quantity: number;
    taxableValue: number;
    cgst: number;
    sgst: number;
    igst: number;
    totalTax: number;
    totalInclusive: number;
  }>;
  monthlySummary?: Array<{
    monthKey: string;
    monthLabel: string;
    invoiceCount: number;
    unitsSold: number;
    taxableTotal: number;
    cgstTotal: number;
    sgstTotal: number;
    igstTotal: number;
    totalGst: number;
    grandTotal: number;
  }>;
  invoices?: Array<{
    orderId: string;
    orderNumber: string;
    invoiceNumber: string;
    taxDateIst: string;
    customerName: string;
    customerGstin?: string;
    supplyClass?: string;
    placeOfSupplyState?: string;
    supplyTypeLabel?: string;
    units?: number;
    taxableTotal?: number;
    cgstTotal?: number;
    sgstTotal?: number;
    igstTotal?: number;
    totalGst?: number;
    grandTotal?: number;
  }>;
}

interface InvoiceVaultRecord {
  id: string;
  orderNumber: string;
  invoiceNumber: string;
  docType: string;
  financialYear: string;
  monthKey: string;
  fileName: string;
  fileSizeBytes: number;
  totalAmount: number;
  totalGst: number;
  archivedAt: string;
}

interface InvoiceVaultResponse {
  vaultConfigured?: boolean;
  bucketName?: string;
  schemaReady?: boolean;
  summary?: {
    totalFiles?: number;
    totalBytes?: number;
    missingEligibleCount?: number;
    financialYears?: string[];
    months?: string[];
  };
  records?: InvoiceVaultRecord[];
}

function toIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPresetBounds(preset: DatePreset): { from: string; to: string } {
  const now = new Date();
  const today = toIsoDate(now);
  if (preset === 'today') return { from: today, to: today };
  if (preset === '7d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: toIsoDate(start), to: today };
  }
  if (preset === '30d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { from: toIsoDate(start), to: today };
  }
  if (preset === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: toIsoDate(start), to: today };
  }
  return { from: '', to: '' };
}

function formatBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const AdminAnalyticsTab: React.FC<AdminAnalyticsTabProps> = ({
  session,
  orders,
  products,
  onUnauthorized,
}) => {
  const { showToast } = useToast();
  const canWrite = hasAdminPerm(session, 'analytics', 'write');

  const [subTab, setSubTab] = useState<AnalyticsSubTab>('sales');
  const [preset, setPreset] = useState<DatePreset>('30d');
  const [fromDate, setFromDate] = useState(() => getPresetBounds('30d').from);
  const [toDate, setToDate] = useState(() => getPresetBounds('30d').to);
  const [pdfBusy, setPdfBusy] = useState(false);

  // Customers state
  const [customers, setCustomers] = useState<AdminCustomerRecord[]>([]);
  const [customersLoaded, setCustomersLoaded] = useState(false);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');

  // GST state
  const [gstScope, setGstScope] = useState<'paid_active' | 'all' | 'dispatched'>('paid_active');
  const [gstSupplyType, setGstSupplyType] = useState<'ALL' | 'B2B' | 'B2C'>('ALL');
  const [gstReport, setGstReport] = useState<GstReportSummary | null>(null);
  const [gstLoading, setGstLoading] = useState(false);
  const [gstError, setGstError] = useState('');

  // Invoice Vault state
  const [vaultData, setVaultData] = useState<InvoiceVaultResponse | null>(null);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [vaultSyncBusy, setVaultSyncBusy] = useState(false);
  const [vaultFy, setVaultFy] = useState('ALL');
  const [vaultMonth, setVaultMonth] = useState('ALL');
  const [vaultSearch, setVaultSearch] = useState('');

  const applyPreset = (p: DatePreset) => {
    setPreset(p);
    const bounds = getPresetBounds(p);
    setFromDate(bounds.from);
    setToDate(bounds.to);
  };

  // Filtered active orders for Sales & Products
  const productById = useMemo(() => {
    const map = new Map<string, AdminProductSummary>();
    products.forEach((p) => {
      map.set(p.id, p);
      if (p.sku) map.set(`sku:${p.sku.toLowerCase()}`, p);
    });
    return map;
  }, [products]);

  const activeOrdersInRange = useMemo(() => {
    return orders.filter((ord) => {
      const stage = getOrderEffectiveStage(ord);
      if (stage === 'Cancelled') return false;
      const dateStr = (ord.paidAt || ord.createdAt || '').slice(0, 10);
      if (fromDate && dateStr && dateStr < fromDate) return false;
      if (toDate && dateStr && dateStr > toDate) return false;
      return true;
    });
  }, [orders, fromDate, toDate]);

  const salesMetrics = useMemo(() => {
    let totalRevenue = 0;
    let totalUnits = 0;
    let sareeUnits = 0;
    let blouseUnits = 0;
    const stateRevenue = new Map<string, { state: string; orders: number; revenue: number }>();
    const blouseSizeCounts = new Map<string, number>();
    const categoryStats = new Map<
      string,
      { label: string; units: number; revenue: number; productIds: Set<string> }
    >();
    const prodAgg = new Map<
      string,
      {
        key: string;
        sku: string;
        title: string;
        categoryLabel: string;
        subcategory: string;
        units: number;
        revenue: number;
        orderIds: Set<string>;
        sizes: Map<string, number>;
        lastSold: string;
        stockLeft: string;
        restockLabel: string;
        restockPriority: number;
        imageUrl: string;
      }
    >();

    activeOrdersInRange.forEach((ord) => {
      const ordRev = Number(ord.subtotal) || 0;
      totalRevenue += ordRev;
      const st = (ord.deliveryState || 'Unspecified').trim() || 'Unspecified';
      const stEntry = stateRevenue.get(st) || { state: st, orders: 0, revenue: 0 };
      stEntry.orders += 1;
      stEntry.revenue += ordRev;
      stateRevenue.set(st, stEntry);

      const dateKey = (ord.paidAt || ord.createdAt || '').slice(0, 10);
      const items = Array.isArray(ord.items) ? ord.items : [];
      items.forEach((it) => {
        const qty = Math.max(1, Number(it.quantity) || 1);
        const unitPrice = Number(it.unitPrice ?? it.price) || 0;
        const lineRev = Number(it.lineTotal) || unitPrice * qty;
        totalUnits += qty;

        const pid = String(it.productId || it.id || '');
        const sku = String(it.sku || '').trim();
        const catObj =
          productById.get(pid) || (sku ? productById.get(`sku:${sku.toLowerCase()}`) : undefined);
        const catKey = (it.category || catObj?.category || 'saree').toLowerCase();
        const isBlouse = catKey === 'blouse';
        if (isBlouse) {
          blouseUnits += qty;
          const sz = (it.size || 'Std').trim();
          blouseSizeCounts.set(sz, (blouseSizeCounts.get(sz) || 0) + qty);
        } else {
          sareeUnits += qty;
        }

        const catLabel = `${isBlouse ? 'Blouse' : 'Saree'} · ${catObj?.subcategory || 'General'}`;
        const cEntry = categoryStats.get(catLabel) || {
          label: catLabel,
          units: 0,
          revenue: 0,
          productIds: new Set<string>(),
        };
        cEntry.units += qty;
        cEntry.revenue += lineRev;
        if (pid || sku) cEntry.productIds.add(pid || sku);
        categoryStats.set(catLabel, cEntry);

        const aggKey = pid || sku || it.title || 'item';
        const stockNum = catObj ? Number(catObj.stock_quantity) || 0 : 0;
        const isOos = catObj ? Boolean(catObj.out_of_stock) || stockNum <= 0 : false;
        const prev = prodAgg.get(aggKey) || {
          key: aggKey,
          sku: sku || catObj?.sku || '—',
          title: it.title || catObj?.title || 'Item',
          categoryLabel: isBlouse ? 'Blouse' : 'Saree',
          subcategory: catObj?.subcategory || 'General',
          units: 0,
          revenue: 0,
          orderIds: new Set<string>(),
          sizes: new Map<string, number>(),
          lastSold: dateKey,
          stockLeft: catObj ? (isOos ? '0 (OOS)' : String(stockNum)) : '—',
          restockLabel: catObj ? (isOos ? 'Restock Now' : stockNum <= 2 ? 'Low Stock' : 'Healthy') : '—',
          restockPriority: catObj ? (isOos ? 1 : stockNum <= 2 ? 2 : 4) : 4,
          imageUrl: it.image_url || it.imageUrl || it.image || catObj?.image_url || '',
        };
        prev.units += qty;
        prev.revenue += lineRev;
        prev.orderIds.add(ord.id);
        if (dateKey && dateKey > prev.lastSold) prev.lastSold = dateKey;
        const szLabel = isBlouse ? (it.size || 'Std').trim() : 'Free';
        prev.sizes.set(szLabel, (prev.sizes.get(szLabel) || 0) + qty);
        prodAgg.set(aggKey, prev);
      });
    });

    const topProducts = Array.from(prodAgg.values())
      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
      .map((p, idx) => ({
        rank: idx + 1,
        ...p,
        orderCount: p.orderIds.size,
        sharePct: totalUnits > 0 ? Math.round((p.units / totalUnits) * 100) : 0,
        sizeMix: Array.from(p.sizes.entries())
          .map(([sz, cnt]) => `${sz}: ${cnt}`)
          .join(', '),
      }));

    const byState = Array.from(stateRevenue.values()).sort((a, b) => b.revenue - a.revenue);
    const categories = Array.from(categoryStats.values())
      .map((c) => ({
        label: c.label,
        units: c.units,
        revenue: c.revenue,
        products: c.productIds.size,
      }))
      .sort((a, b) => b.revenue - a.revenue);
    const blouseSizes = Array.from(blouseSizeCounts.entries())
      .map(([size, units]) => ({ size, units }))
      .sort((a, b) => b.units - a.units);

    const restockCount = topProducts.filter((p) => p.restockPriority <= 2).length;
    const avgOrderValue = activeOrdersInRange.length > 0 ? totalRevenue / activeOrdersInRange.length : 0;

    return {
      totalRevenue,
      totalUnits,
      sareeUnits,
      blouseUnits,
      avgOrderValue,
      orderCount: activeOrdersInRange.length,
      restockCount,
      topProducts,
      byState,
      categories,
      blouseSizes,
    };
  }, [activeOrdersInRange, productById]);

  const loadCustomers = useCallback(async () => {
    setCustomersLoading(true);
    try {
      const res = await adminApiRequest<{ customers?: AdminCustomerRecord[] }>(
        '/api/admin/customers',
        { roleHint: session.role, onUnauthorized }
      );
      setCustomers(Array.isArray(res.customers) ? res.customers : []);
      setCustomersLoaded(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load customers.', 'error');
    } finally {
      setCustomersLoading(false);
    }
  }, [session.role, onUnauthorized, showToast]);

  const loadGstReport = useCallback(async () => {
    setGstLoading(true);
    setGstError('');
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      params.set('scope', gstScope);
      params.set('supplyType', gstSupplyType);
      const res = await adminApiRequest<{ report?: GstReportSummary }>(
        `/api/admin/gst-report?${params.toString()}`,
        { roleHint: session.role, onUnauthorized }
      );
      setGstReport(res.report || null);
    } catch (err) {
      setGstError(err instanceof Error ? err.message : 'Could not load GST report.');
    } finally {
      setGstLoading(false);
    }
  }, [fromDate, toDate, gstScope, gstSupplyType, session.role, onUnauthorized]);

  const loadVault = useCallback(async () => {
    setVaultLoading(true);
    try {
      const params = new URLSearchParams();
      if (vaultFy !== 'ALL') params.set('fy', vaultFy);
      if (vaultMonth !== 'ALL') params.set('month', vaultMonth);
      if (vaultSearch.trim()) params.set('q', vaultSearch.trim());
      const res = await adminApiRequest<InvoiceVaultResponse>(
        `/api/admin/invoice-vault?${params.toString()}`,
        { roleHint: session.role, onUnauthorized }
      );
      setVaultData(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load Invoice Vault.', 'error');
    } finally {
      setVaultLoading(false);
    }
  }, [vaultFy, vaultMonth, vaultSearch, session.role, onUnauthorized, showToast]);

  useEffect(() => {
    if (subTab === 'customers' && !customersLoaded) void loadCustomers();
    if (subTab === 'gst') void loadGstReport();
    if (subTab === 'vault') void loadVault();
  }, [subTab, customersLoaded, loadCustomers, loadGstReport, loadVault]);

  // Customer spend map from all non-cancelled orders
  const enrichedCustomers = useMemo(() => {
    const spendByPhone = new Map<string, { orders: number; spend: number; lastDate: string }>();
    const spendByEmail = new Map<string, { orders: number; spend: number; lastDate: string }>();

    orders.forEach((ord) => {
      if (getOrderEffectiveStage(ord) === 'Cancelled') return;
      const rev = Number(ord.subtotal) || 0;
      const dt = (ord.paidAt || ord.createdAt || '').slice(0, 10);
      const phone = String(ord.customerPhone || '').replace(/\D/g, '').slice(-10);
      const email = String(ord.customerEmail || '').trim().toLowerCase();
      if (phone) {
        const cur = spendByPhone.get(phone) || { orders: 0, spend: 0, lastDate: '' };
        cur.orders += 1;
        cur.spend += rev;
        if (dt > cur.lastDate) cur.lastDate = dt;
        spendByPhone.set(phone, cur);
      }
      if (email) {
        const cur = spendByEmail.get(email) || { orders: 0, spend: 0, lastDate: '' };
        cur.orders += 1;
        cur.spend += rev;
        if (dt > cur.lastDate) cur.lastDate = dt;
        spendByEmail.set(email, cur);
      }
    });

    const q = customerSearch.trim().toLowerCase();
    return customers
      .map((c) => {
        const phone = String(c.whatsappNumber || '').replace(/\D/g, '').slice(-10);
        const email = String(c.email || '').trim().toLowerCase();
        const stats =
          (phone && spendByPhone.get(phone)) ||
          (email && spendByEmail.get(email)) || { orders: 0, spend: 0, lastDate: '' };
        return { ...c, ...stats };
      })
      .filter((c) => {
        if (!q) return true;
        return `${c.fullName} ${c.email} ${c.whatsappNumber}`.toLowerCase().includes(q);
      })
      .sort((a, b) => b.spend - a.spend || b.orders - a.orders);
  }, [customers, orders, customerSearch]);

  const handleDownloadAnalyticsPdf = async () => {
    if (salesMetrics.topProducts.length === 0) {
      showToast('No product sales in this date range to export.', 'error');
      return;
    }
    setPdfBusy(true);
    try {
      const top = salesMetrics.topProducts[0];
      await adminDownloadFile('/api/admin/analytics/pdf', {
        method: 'POST',
        fallbackFileName: `neydhal-order-analytics-${toIsoDate(new Date())}.pdf`,
        roleHint: session.role,
        onUnauthorized,
        body: {
          reportType: 'orders',
          filterSummary: fromDate || toDate ? `${fromDate || 'Start'} to ${toDate || 'Today'}` : 'All Time',
          kpis: {
            topProductTitle: top ? top.title : '—',
            topProductMeta: top ? `${top.units} sold · ₹${formatInrPlain(top.revenue)}` : '',
            totalUnits: salesMetrics.totalUnits,
            sareeUnits: salesMetrics.sareeUnits,
            blouseUnits: salesMetrics.blouseUnits,
            totalRevenue: salesMetrics.totalRevenue,
            orderCount: salesMetrics.orderCount,
            restockCount: salesMetrics.restockCount,
          },
          categories: salesMetrics.categories.slice(0, 10),
          blouseSizes: salesMetrics.blouseSizes.slice(0, 10),
          orderRows: salesMetrics.topProducts.slice(0, 120).map((p) => ({
            rank: p.rank,
            sku: p.sku,
            title: p.title,
            categoryLabel: p.categoryLabel,
            subcategory: p.subcategory,
            unitsSold: p.units,
            sharePct: p.sharePct,
            sizeMix: p.sizeMix,
            orderCount: p.orderCount,
            revenue: p.revenue,
            stockLeft: p.stockLeft,
            restockLabel: p.restockLabel,
            restockPriority: p.restockPriority,
            lastSold: p.lastSold,
            imageKey: p.imageUrl ? p.sku : '',
            imageUrl: p.imageUrl || '',
          })),
        },
      });
      showToast('Order analytics PDF downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF download failed.', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleDownloadGstPdf = async (reportType: 'summary' | 'register') => {
    setPdfBusy(true);
    try {
      await adminDownloadFile('/api/admin/gst-report/pdf', {
        method: 'POST',
        fallbackFileName: `neydhal-gst-${reportType}.pdf`,
        roleHint: session.role,
        onUnauthorized,
        body: {
          reportType,
          fromDate,
          toDate,
          scope: gstScope,
          supplyType: gstSupplyType,
        },
      });
      showToast(`GST ${reportType} PDF downloaded.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'GST PDF download failed.', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportCustomersCsv = () => {
    downloadCsvFile(
      `neydhal-customers-${toIsoDate(new Date())}.csv`,
      ['Name', 'Email', 'WhatsApp', 'Orders', 'Total Spend (INR)', 'Last Order', 'Bag Items', 'Saved Addresses'],
      enrichedCustomers.map((c) => [
        c.fullName,
        c.email,
        c.whatsappNumber,
        c.orders,
        Math.round(c.spend),
        c.lastDate,
        c.bagItems?.length || 0,
        c.savedAddressesCount || 0,
      ])
    );
    showToast('Customers CSV exported.', 'success');
  };

  const handleExportGstCsv = () => {
    const rows = gstReport?.invoices || [];
    if (rows.length === 0) {
      showToast('No GST invoices to export.', 'error');
      return;
    }
    downloadCsvFile(
      `neydhal-gst-invoices-${fromDate || 'all'}-${toDate || 'today'}.csv`,
      ['Invoice No', 'Order No', 'Date (IST)', 'Customer', 'GSTIN', 'Class', 'Place of Supply', 'Type', 'Units', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total GST', 'Grand Total'],
      rows.map((r) => [
        r.invoiceNumber,
        r.orderNumber,
        r.taxDateIst,
        r.customerName,
        r.customerGstin || '',
        r.supplyClass || 'B2C',
        r.placeOfSupplyState || '',
        r.supplyTypeLabel || '',
        r.units || 0,
        r.taxableTotal || 0,
        r.cgstTotal || 0,
        r.sgstTotal || 0,
        r.igstTotal || 0,
        r.totalGst || 0,
        r.grandTotal || 0,
      ])
    );
    showToast('GST register CSV exported.', 'success');
  };

  const handleSyncVault = async () => {
    setVaultSyncBusy(true);
    try {
      const res = await adminApiRequest<{ archivedCount?: number; cachedCount?: number; failedCount?: number }>(
        '/api/admin/invoice-vault/sync',
        { method: 'POST', body: { limit: 40 }, roleHint: session.role, onUnauthorized }
      );
      showToast(
        `Vault synced: ${res.archivedCount || 0} archived, ${res.cachedCount || 0} already stored${res.failedCount ? `, ${res.failedCount} failed` : ''}.`,
        'success'
      );
      await loadVault();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Vault sync failed.', 'error');
    } finally {
      setVaultSyncBusy(false);
    }
  };

  const handleVaultBulkZip = async () => {
    setPdfBusy(true);
    try {
      await adminDownloadFile('/api/admin/invoice-vault/bulk-zip', {
        method: 'POST',
        fallbackFileName: `neydhal-invoices-${fromDate || 'all'}-${toDate || 'today'}.zip`,
        roleHint: session.role,
        onUnauthorized,
        body: {
          fromDate,
          toDate,
          scope: gstScope,
          supplyType: gstSupplyType,
          includeCumulative: true,
          includeInvoices: true,
          includeCreditNotes: true,
        },
      });
      showToast('Bulk invoice ZIP downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk ZIP download failed.', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const maxStateRev = Math.max(1, ...salesMetrics.byState.map((s) => s.revenue));
  const maxProdRev = Math.max(1, ...salesMetrics.topProducts.slice(0, 8).map((p) => p.revenue));

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Business Intelligence &amp; Tax Compliance
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              Order Analytics &amp; GST
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Sales performance, state revenue breakdown, customer spend directory, GSTR-1 tax summaries, and archived invoice vault.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-sand border border-stonewarm p-1 rounded-xl shrink-0">
            {(
              [
                { key: 'sales', label: 'Sales & Products', icon: 'fa-chart-column' },
                { key: 'customers', label: 'Customers', icon: 'fa-users' },
                { key: 'gst', label: 'GST & GSTR-1', icon: 'fa-file-invoice' },
                { key: 'vault', label: 'Invoice Vault', icon: 'fa-vault' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSubTab(tab.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === tab.key
                    ? 'font-semibold bg-[#431067] text-white shadow-sm'
                    : 'font-medium text-stone-700 hover:text-[#431067]'
                }`}
              >
                <i className={`fa-solid ${tab.icon} text-[11px]`} aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Date Range Toolbar (used by Sales, GST, and Bulk Vault ZIP) */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-stonewarm/70">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'today', label: 'Today' },
                { key: '7d', label: '7D' },
                { key: '30d', label: '30D' },
                { key: 'month', label: 'This Month' },
                { key: 'all', label: 'All Time' },
              ] as const
            ).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => applyPreset(p.key)}
                className={`px-3 py-1.5 text-xs rounded-lg transition-colors cursor-pointer ${
                  preset === p.key
                    ? 'font-semibold bg-[#431067] text-white'
                    : 'font-medium bg-ivory text-stone-700 border border-stonewarm hover:border-[#431067]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-stone-600">
              <span>From</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPreset('all');
                }}
                className="px-2.5 py-1.5 bg-ivory border border-stonewarm rounded-lg text-xs"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-stone-600">
              <span>To</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPreset('all');
                }}
                className="px-2.5 py-1.5 bg-ivory border border-stonewarm rounded-lg text-xs"
              />
            </label>
          </div>
        </div>
      </section>

      {/* SALES & PRODUCTS */}
      {subTab === 'sales' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white border border-stonewarm rounded-2xl p-4 shadow-sm">
              <p className="text-[11px] font-medium text-stone-500">Gross Order Revenue</p>
              <p className="mt-1 text-2xl font-bold text-[#431067] tabular-nums">
                ₹{formatInrPlain(salesMetrics.totalRevenue)}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                {salesMetrics.orderCount} active orders
              </p>
            </div>
            <div className="bg-white border border-stonewarm rounded-2xl p-4 shadow-sm">
              <p className="text-[11px] font-medium text-stone-500">Units Sold</p>
              <p className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
                {salesMetrics.totalUnits}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                {salesMetrics.sareeUnits} sarees · {salesMetrics.blouseUnits} blouses
              </p>
            </div>
            <div className="bg-white border border-stonewarm rounded-2xl p-4 shadow-sm">
              <p className="text-[11px] font-medium text-stone-500">Avg. Order Value</p>
              <p className="mt-1 text-2xl font-bold text-[#B8863B] tabular-nums">
                ₹{formatInrPlain(salesMetrics.avgOrderValue)}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">Excludes cancelled/refunded</p>
            </div>
            <div className="bg-white border border-stonewarm rounded-2xl p-4 shadow-sm flex flex-col justify-between">
              <div>
                <p className="text-[11px] font-medium text-stone-500">Restock Signals</p>
                <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">
                  {salesMetrics.restockCount}
                </p>
              </div>
              <button
                type="button"
                disabled={pdfBusy || salesMetrics.topProducts.length === 0}
                onClick={() => void handleDownloadAnalyticsPdf()}
                className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <i className={`fa-solid ${pdfBusy ? 'fa-spinner fa-spin' : 'fa-file-pdf'} text-[11px]`} aria-hidden="true" />
                <span>Analytics PDF</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Revenue by State */}
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Revenue by State
              </h2>
              {salesMetrics.byState.length === 0 ? (
                <p className="text-xs text-stone-500 py-6 text-center">No order data in this range.</p>
              ) : (
                <div className="space-y-3">
                  {salesMetrics.byState.slice(0, 8).map((st) => (
                    <div key={st.state} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-stone-800">{st.state}</span>
                        <span className="font-semibold text-[#431067] tabular-nums">
                          ₹{formatInrPlain(st.revenue)} · {st.orders} ord
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-sand rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#431067] to-[#B8863B]"
                          style={{ width: `${Math.max(4, Math.round((st.revenue / maxStateRev) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Top Products Bar Chart */}
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Top Selling Products
              </h2>
              {salesMetrics.topProducts.length === 0 ? (
                <p className="text-xs text-stone-500 py-6 text-center">No product sales in this range.</p>
              ) : (
                <div className="space-y-3">
                  {salesMetrics.topProducts.slice(0, 8).map((prod) => (
                    <div key={prod.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-stone-800 truncate">
                          <span className="font-mono text-[10px] text-[#431067] mr-1.5">{prod.sku}</span>
                          {prod.title}
                        </span>
                        <span className="font-semibold text-stone-900 tabular-nums shrink-0">
                          ₹{formatInrPlain(prod.revenue)} · {prod.units}u
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-sand rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#431067]"
                          style={{ width: `${Math.max(4, Math.round((prod.revenue / maxProdRev) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Ranked Product Table */}
          <section className="bg-white border border-stonewarm rounded-2xl shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-stonewarm flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-stone-900">Product Ranking Table</h2>
              <span className="text-xs text-stone-500 tabular-nums">
                {salesMetrics.topProducts.length} SKUs
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[720px] text-xs">
                <thead>
                  <tr className="bg-sand/60 border-b border-stonewarm text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-3">Product</th>
                    <th className="py-3 px-3">Sizes</th>
                    <th className="py-3 px-3 text-right">Units</th>
                    <th className="py-3 px-3 text-right">Revenue</th>
                    <th className="py-3 px-3">Stock</th>
                    <th className="py-3 px-4">Last Sold</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stonewarm/70">
                  {salesMetrics.topProducts.slice(0, 50).map((p) => (
                    <tr key={p.key} className="hover:bg-ivory/70">
                      <td className="py-2.5 px-4 font-semibold text-stone-500 tabular-nums">{p.rank}</td>
                      <td className="py-2.5 px-3">
                        <p className="font-mono text-[10px] font-semibold text-[#431067]">{p.sku}</p>
                        <p className="font-medium text-stone-900">{p.title}</p>
                      </td>
                      <td className="py-2.5 px-3 text-stone-600">{p.sizeMix || '—'}</td>
                      <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{p.units}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-[#431067] tabular-nums">
                        ₹{formatInrPlain(p.revenue)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            p.restockPriority === 1
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : p.restockPriority === 2
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {p.stockLeft}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-stone-500 font-mono">{p.lastSold || '—'}</td>
                    </tr>
                  ))}
                  {salesMetrics.topProducts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-stone-500">
                        No sales recorded for the selected period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* CUSTOMERS */}
      {subTab === 'customers' && (
        <section className="bg-white border border-stonewarm rounded-2xl shadow-sm overflow-hidden">
          <div className="p-5 border-b border-stonewarm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Customer Directory ({enrichedCustomers.length})
              </h2>
              <p className="text-xs text-stone-500">
                Matched with non-cancelled order spend and repeat purchase frequency.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search name, email, phone…"
                className="px-3 py-1.5 text-xs bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30"
              />
              <button
                type="button"
                onClick={handleExportCustomersCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg cursor-pointer"
              >
                <i className="fa-solid fa-file-csv text-[11px]" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => void loadCustomers()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-ivory hover:bg-sand border border-stonewarm rounded-lg cursor-pointer"
              >
                <i className={`fa-solid ${customersLoading ? 'fa-spinner fa-spin' : 'fa-rotate'} text-[11px]`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px] text-xs">
              <thead>
                <tr className="bg-sand/60 border-b border-stonewarm text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-3">WhatsApp</th>
                  <th className="py-3 px-3 text-right">Orders</th>
                  <th className="py-3 px-3 text-right">Lifetime Spend</th>
                  <th className="py-3 px-3 text-center">Bag</th>
                  <th className="py-3 px-4">Last Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stonewarm/70">
                {customersLoading && customers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-stone-500">
                      <i className="fa-solid fa-spinner fa-spin mr-2" aria-hidden="true" />
                      Loading customer directory…
                    </td>
                  </tr>
                ) : enrichedCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-stone-500">
                      No matching customers found.
                    </td>
                  </tr>
                ) : (
                  enrichedCustomers.map((c) => (
                    <tr key={c.id} className="hover:bg-ivory/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-stone-900">{c.fullName || 'Customer'}</p>
                        <p className="text-[11px] text-stone-500">{c.email || '—'}</p>
                      </td>
                      <td className="py-3 px-3 font-mono text-stone-700">{c.whatsappNumber || '—'}</td>
                      <td className="py-3 px-3 text-right tabular-nums">
                        {c.orders > 1 ? (
                          <span className="px-2 py-0.5 rounded-full bg-gold-soft/40 text-[#2F094B] font-semibold text-[10px]">
                            {c.orders} repeat
                          </span>
                        ) : (
                          <span>{c.orders}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-[#431067] tabular-nums">
                        ₹{formatInrPlain(c.spend)}
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums text-stone-600">
                        {c.bagItems?.length || 0}
                      </td>
                      <td className="py-3 px-4 font-mono text-stone-500">{c.lastDate || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* GST & GSTR-1 */}
      {subTab === 'gst' && (
        <div className="space-y-6">
          <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={gstScope}
                onChange={(e) => setGstScope(e.target.value as 'paid_active' | 'all' | 'dispatched')}
                aria-label="GST order scope"
                className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
              >
                <option value="paid_active">Paid Active Orders</option>
                <option value="dispatched">Dispatched Orders</option>
                <option value="all">All (incl. Credit Notes)</option>
              </select>
              <select
                value={gstSupplyType}
                onChange={(e) => setGstSupplyType(e.target.value as 'ALL' | 'B2B' | 'B2C')}
                aria-label="Supply type filter"
                className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
              >
                <option value="ALL">B2B + B2C</option>
                <option value="B2B">B2B Only</option>
                <option value="B2C">B2C Only</option>
              </select>
              <button
                type="button"
                onClick={() => void loadGstReport()}
                className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
              >
                <i className={`fa-solid ${gstLoading ? 'fa-spinner fa-spin' : 'fa-rotate'} text-[11px]`} aria-hidden="true" />
                <span>Generate</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={pdfBusy || !gstReport?.invoices?.length}
                onClick={() => void handleDownloadGstPdf('summary')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <i className="fa-solid fa-file-pdf text-[11px]" aria-hidden="true" />
                <span>Summary PDF</span>
              </button>
              <button
                type="button"
                disabled={pdfBusy || !gstReport?.invoices?.length}
                onClick={() => void handleDownloadGstPdf('register')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <i className="fa-solid fa-file-lines text-[11px]" aria-hidden="true" />
                <span>Register PDF</span>
              </button>
              <button
                type="button"
                disabled={!gstReport?.invoices?.length}
                onClick={handleExportGstCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-ivory hover:bg-sand border border-stonewarm disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <i className="fa-solid fa-file-csv text-[11px]" aria-hidden="true" />
                <span>CSV</span>
              </button>
            </div>
          </section>

          {gstError && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs text-rose-800">
              {gstError}
            </div>
          )}

          {gstReport?.totals && (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="bg-white border border-stonewarm rounded-xl p-4">
                <p className="text-[11px] text-stone-500">Invoices</p>
                <p className="mt-1 text-xl font-bold text-[#431067] tabular-nums">
                  {gstReport.totals.invoiceCount || 0}
                </p>
                <p className="text-[10px] text-stone-500">
                  {gstReport.totals.b2bCount || 0} B2B · {gstReport.totals.b2cCount || 0} B2C
                </p>
              </div>
              <div className="bg-white border border-stonewarm rounded-xl p-4">
                <p className="text-[11px] text-stone-500">Taxable Value</p>
                <p className="mt-1 text-xl font-bold text-stone-900 tabular-nums">
                  ₹{formatInrPlain(gstReport.totals.taxableTotal)}
                </p>
              </div>
              <div className="bg-white border border-stonewarm rounded-xl p-4">
                <p className="text-[11px] text-stone-500">CGST + SGST</p>
                <p className="mt-1 text-xl font-bold text-stone-900 tabular-nums">
                  ₹{formatInrPlain((gstReport.totals.cgstTotal || 0) + (gstReport.totals.sgstTotal || 0))}
                </p>
              </div>
              <div className="bg-white border border-stonewarm rounded-xl p-4">
                <p className="text-[11px] text-stone-500">IGST</p>
                <p className="mt-1 text-xl font-bold text-stone-900 tabular-nums">
                  ₹{formatInrPlain(gstReport.totals.igstTotal)}
                </p>
              </div>
              <div className="bg-white border border-stonewarm rounded-xl p-4">
                <p className="text-[11px] text-stone-500">Total GST</p>
                <p className="mt-1 text-xl font-bold text-[#B8863B] tabular-nums">
                  ₹{formatInrPlain(gstReport.totals.totalGst)}
                </p>
                <p className="text-[10px] text-stone-500 tabular-nums">
                  Gross: ₹{formatInrPlain(gstReport.totals.grandTotal)}
                </p>
              </div>
            </div>
          )}

          <section className="bg-white border border-stonewarm rounded-2xl shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-stonewarm">
              <h2 className="font-display text-lg font-semibold text-stone-900">HSN Summary</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px] text-xs">
                <thead>
                  <tr className="bg-sand/60 border-b border-stonewarm text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                    <th className="py-3 px-4">HSN</th>
                    <th className="py-3 px-3">Rate</th>
                    <th className="py-3 px-3 text-right">Qty</th>
                    <th className="py-3 px-3 text-right">Taxable</th>
                    <th className="py-3 px-3 text-right">CGST</th>
                    <th className="py-3 px-3 text-right">SGST</th>
                    <th className="py-3 px-3 text-right">IGST</th>
                    <th className="py-3 px-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stonewarm/70 tabular-nums">
                  {(gstReport?.hsnSummary || []).map((row) => (
                    <tr key={`${row.hsnCode}-${row.gstRate}`} className="hover:bg-ivory/70">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#431067]">{row.hsnCode}</td>
                      <td className="py-2.5 px-3">{row.gstRate}%</td>
                      <td className="py-2.5 px-3 text-right">{row.quantity}</td>
                      <td className="py-2.5 px-3 text-right">₹{formatInrPlain(row.taxableValue)}</td>
                      <td className="py-2.5 px-3 text-right">₹{formatInrPlain(row.cgst)}</td>
                      <td className="py-2.5 px-3 text-right">₹{formatInrPlain(row.sgst)}</td>
                      <td className="py-2.5 px-3 text-right">₹{formatInrPlain(row.igst)}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">₹{formatInrPlain(row.totalInclusive)}</td>
                    </tr>
                  ))}
                  {!gstLoading && (!gstReport?.hsnSummary || gstReport.hsnSummary.length === 0) && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-stone-500">
                        No HSN data for the selected period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* INVOICE VAULT */}
      {subTab === 'vault' && (
        <div className="space-y-6">
          <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  Private Invoice Archive Vault
                </h2>
                <p className="text-xs text-stone-500">
                  {vaultData?.vaultConfigured
                    ? `Connected to bucket ${vaultData.bucketName || 'R2 Vault'} · ${vaultData.summary?.totalFiles || 0} files (${formatBytes(vaultData.summary?.totalBytes || 0)})`
                    : 'Archive storage status unavailable — check R2 credentials in Settings.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canWrite && (
                  <button
                    type="button"
                    disabled={vaultSyncBusy || !vaultData?.vaultConfigured}
                    onClick={() => void handleSyncVault()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <i className={`fa-solid ${vaultSyncBusy ? 'fa-spinner fa-spin' : 'fa-cloud-arrow-up'} text-[11px]`} aria-hidden="true" />
                    <span>Sync Dispatched</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={() => void handleVaultBulkZip()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <i className="fa-solid fa-file-zipper text-[11px]" aria-hidden="true" />
                  <span>Bulk ZIP</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={vaultFy}
                onChange={(e) => setVaultFy(e.target.value)}
                aria-label="Filter by financial year"
                className="px-3 py-1.5 bg-ivory border border-stonewarm rounded-lg"
              >
                <option value="ALL">All Financial Years</option>
                {(vaultData?.summary?.financialYears || []).map((fy) => (
                  <option key={fy} value={fy}>
                    FY {fy}
                  </option>
                ))}
              </select>
              <select
                value={vaultMonth}
                onChange={(e) => setVaultMonth(e.target.value)}
                aria-label="Filter by month"
                className="px-3 py-1.5 bg-ivory border border-stonewarm rounded-lg"
              >
                <option value="ALL">All Months</option>
                {(vaultData?.summary?.months || []).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={vaultSearch}
                onChange={(e) => setVaultSearch(e.target.value)}
                placeholder="Search invoice, order, file…"
                className="px-3 py-1.5 bg-ivory border border-stonewarm rounded-lg flex-1 min-w-[180px]"
              />
              <button
                type="button"
                onClick={() => void loadVault()}
                className="px-3 py-1.5 font-medium bg-ivory hover:bg-sand border border-stonewarm rounded-lg cursor-pointer"
              >
                Apply
              </button>
            </div>
          </section>

          <section className="bg-white border border-stonewarm rounded-2xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px] text-xs">
                <thead>
                  <tr className="bg-sand/60 border-b border-stonewarm text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                    <th className="py-3 px-4">Invoice / File</th>
                    <th className="py-3 px-3">Type</th>
                    <th className="py-3 px-3">FY / Month</th>
                    <th className="py-3 px-3 text-right">Amount</th>
                    <th className="py-3 px-3 text-right">Size</th>
                    <th className="py-3 px-4 text-right">Download</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stonewarm/70">
                  {vaultLoading ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-stone-500">
                        <i className="fa-solid fa-spinner fa-spin mr-2" aria-hidden="true" />
                        Loading vault records…
                      </td>
                    </tr>
                  ) : (vaultData?.records || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-stone-500">
                        No archived invoices match the current filter.
                      </td>
                    </tr>
                  ) : (
                    (vaultData?.records || []).map((rec) => (
                      <tr key={rec.id} className="hover:bg-ivory/70">
                        <td className="py-2.5 px-4">
                          <p className="font-mono text-[11px] font-semibold text-[#431067]">
                            {rec.invoiceNumber || rec.orderNumber}
                          </p>
                          <p className="text-[11px] text-stone-500 truncate max-w-[260px]">{rec.fileName}</p>
                        </td>
                        <td className="py-2.5 px-3 capitalize text-stone-700">
                          {rec.docType.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 px-3 text-stone-600 font-mono text-[11px]">
                          {rec.financialYear} · {rec.monthKey}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                          ₹{formatInrPlain(rec.totalAmount)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-stone-500 tabular-nums">
                          {formatBytes(rec.fileSizeBytes)}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void adminDownloadFile(
                                `/api/admin/invoice-vault/download/${encodeURIComponent(rec.id)}`,
                                {
                                  method: 'GET',
                                  fallbackFileName: rec.fileName,
                                  roleHint: session.role,
                                  onUnauthorized,
                                }
                              ).catch((err) =>
                                showToast(err instanceof Error ? err.message : 'Download failed.', 'error')
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg cursor-pointer"
                          >
                            <i className="fa-solid fa-download text-[10px]" aria-hidden="true" />
                            <span>Get</span>
                          </button>
                          <p className="text-[10px] text-stone-400 mt-0.5">{formatAdminTimestamp(rec.archivedAt)}</p>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
