import type { ShippingCalculationResult } from '../../lib/shippingPackaging';

export type AdminConsoleRole = 'admin' | 'staff';

export type AdminTabKey =
  | 'staff-buckets'
  | 'inventory'
  | 'offers'
  | 'analytics'
  | 'manual-invoices'
  | 'shipping-packaging'
  | 'settings'
  | 'notifications'
  | 'ledger';

export interface PermissionEntry {
  view?: boolean;
  write?: boolean;
}

export type AdminPermissionsMap = Record<string, PermissionEntry>;

export interface AdminConsoleSession {
  authenticated: boolean;
  role: AdminConsoleRole;
  isPermanent?: boolean;
  actorId?: string;
  username?: string;
  displayName?: string;
  permissions?: AdminPermissionsMap;
}

export interface StaffAccount {
  id: string;
  username: string;
  fullName?: string;
  googleEmail?: string;
  googleSub?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffBucketMember {
  id: string;
  username: string;
  fullName: string;
  isActive: boolean;
}

export interface AdminAccount {
  id: string;
  username: string;
  googleEmail?: string;
  googleSub?: string;
  isPermanent?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminAccountsResponse {
  admins?: AdminAccount[];
  permanentAdminId?: string | null;
  currentUsername?: string;
  hasResetPasscode?: boolean;
  resetPasscodeUpdatedAt?: string | null;
  envPasscodeActive?: boolean;
}

export interface AdminStaffsResponse {
  staffs?: StaffAccount[];
}

export interface AdminNotificationItem {
  id: string;
  category?: 'order' | 'restock' | string;
  severity?: 'primary' | 'amber' | 'emerald' | 'rose' | string;
  badge?: string;
  title: string;
  message: string;
  ctaLabel?: string;
  taskType?:
    | 'order_review'
    | 'order_mark_paid'
    | 'order_dispatch'
    | 'order_refund'
    | 'product_restock'
    | string;
  orderId?: string;
  productId?: string;
  read?: boolean;
  createdAt?: string;
}

export interface AdminOrderItem {
  productId?: string;
  id?: string;
  sku?: string;
  title?: string;
  category?: string;
  size?: string;
  color?: string;
  variant?: string;
  quantity?: number;
  price?: number;
  unitPrice?: number;
  mrp?: number;
  lineTotal?: number;
  image_url?: string;
  imageUrl?: string;
  image?: string;
  weight_grams?: number;
}

export interface AdminOrderDispatchDetails {
  courierId?: string;
  courierName?: string;
  courierCode?: string;
  trackingMode?: string;
  awbNumber?: string;
  trackingLink?: string;
  supportPhone?: string;
  supportEmail?: string;
  address?: string;
  dispatchedAt?: string;
}

export interface AdminOrderRefundDetails {
  refundedAt?: string;
  amount?: number;
  reason?: string;
  mode?: string;
  razorpayRefundId?: string;
  status?: string;
}

export interface AdminOrderActivityLogEntry {
  id?: string;
  timestamp?: string;
  action?: string;
  details?: string;
  detail?: string;
  note?: string;
  message?: string;
  actor?: string;
}

export interface AdminOrderCreditNote {
  number?: string;
  creditNoteNumber?: string;
  isPartialRefund?: boolean;
  reason?: string;
  date?: string;
}

export interface AdminOrderSummary {
  id: string;
  orderNumber?: string;
  invoiceNumber?: string;
  adminInvoiceToken?: string;
  customerName?: string;
  customerPhone?: string;
  customerPhoneWa?: string;
  customerEmail?: string;
  customerGstin?: string;
  customerBusinessName?: string;
  doorNumber?: string;
  streetName?: string;
  townVillage?: string;
  cityName?: string;
  deliveryState?: string;
  pincode?: string;
  deliveryAddress?: string;
  deliveryNotes?: string;
  subtotal?: number;
  itemsSubtotal?: number;
  deliveryCharge?: number;
  totalSavings?: number;
  totalUnits?: number;
  orderStatus?: string;
  paymentStatus?: string;
  paymentMode?: string;
  paymentUtr?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  paidAt?: string | null;
  toBePacked?: boolean;
  toBePackedAt?: string | null;
  packedReady?: boolean;
  packedReadyAt?: string | null;
  dispatchedAt?: string | null;
  cancelledAt?: string | null;
  refundedAt?: string | null;
  lastPaymentRequestedAt?: string | null;
  cancellationReason?: string;
  dispatchDetails?: AdminOrderDispatchDetails | null;
  refundDetails?: AdminOrderRefundDetails | null;
  creditNote?: AdminOrderCreditNote | null;
  assignedStaffId?: string;
  assignedStaffUsername?: string;
  assignedAt?: string | null;
  activityLog?: AdminOrderActivityLogEntry[];
  items?: AdminOrderItem[];
  gstBreakdown?: {
    totalWeightGrams?: number;
    shippingCalculation?: ShippingCalculationResult | null;
    [key: string]: unknown;
  } | null;
  createdAt?: string;
}

export interface AdminProductSummary {
  id: string;
  sku: string;
  title: string;
  category: string;
  subcategory: string;
  fabric?: string;
  description?: string;
  price?: number;
  mrp?: number;
  discount_price?: number | null;
  discount_percent?: number | null;
  cost_price?: number | null;
  cost_gst_mode?: string;
  gst_category_id?: string | null;
  offer_zone?: boolean;
  sizes?: string[];
  size_stock?: Record<string, number>;
  size_prices?: Record<string, number>;
  stock_quantity: number;
  out_of_stock?: boolean;
  image_url?: string;
  images?: string[];
  color_variants?: string[];
  weight_grams?: number;
  saree_length?: string;
  with_blouse?: boolean;
  hidden?: boolean;
  published?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface AdminCourier {
  id: string;
  name: string;
  trackingLink?: string;
  trackingUrlTemplate?: string;
  trackingUrl?: string;
  tracking_url?: string;
  address?: string;
  customerCarePhone?: string;
  supportPhone?: string;
  support_phone?: string;
  supportEmail?: string;
  support_email?: string;
  trackingMode?: string;
  courierCode?: string;
  createdAt?: string;
  updatedAt?: string;
}

export function getCourierTrackingUrl(courier?: AdminCourier | null): string {
  if (!courier) return '';
  return String(
    courier.trackingLink ||
      courier.trackingUrlTemplate ||
      courier.trackingUrl ||
      courier.tracking_url ||
      ''
  ).trim();
}

export function getCourierPhone(courier?: AdminCourier | null): string {
  if (!courier) return '';
  return String(
    courier.customerCarePhone || courier.supportPhone || courier.support_phone || ''
  ).trim();
}

export function getCourierEmail(courier?: AdminCourier | null): string {
  if (!courier) return '';
  return String(courier.supportEmail || courier.support_email || '').trim();
}

export function resolveCourierTrackingLink(template: string, awb: string): string {
  const raw = String(template || '').trim();
  const cleanAwb = String(awb || '').trim();
  if (!raw || !cleanAwb) return raw;
  return raw.replace(/\{\{?\s*(awb|awbNumber|tracking|trackingNumber)\s*\}?\}/gi, encodeURIComponent(cleanAwb));
}

export interface AdminNotice {
  id?: string;
  text: string;
  link?: string;
  active?: boolean;
}

export interface AdminBanner {
  id?: string;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  imageUrl?: string;
  image_url?: string;
  mobileImageUrl?: string;
  mobile_image_url?: string;
  linkUrl?: string;
  link_url?: string;
  ctaLabel?: string;
  productIds?: string[];
  createdAt?: string;
  active?: boolean;
}

export interface AdminYouTubeShort {
  id?: string;
  title?: string;
  url: string;
  videoId?: string;
  productIds?: string[];
  createdAt?: string;
}

export interface AdminSocialLinks {
  instagram?: string;
  facebook?: string;
  youtube?: string;
  gmail?: string;
  whatsapp?: string;
}

export interface AdminStoreFooterInfo {
  address?: string;
  phone?: string;
  supportEmail?: string;
  gstNumber?: string;
  googleMapsUrl?: string;
}

export interface AdminStorePolicies {
  lastUpdated?: string;
  termsAndConditions?: string;
  returnAndRefund?: string;
  shippingAndDelivery?: string;
  privacyPolicy?: string;
}

export interface AdminDeliveryCharges {
  defaultPrice: number;
  statePrices: Record<string, number>;
}

export interface AdminPackagingCharges {
  enabled: boolean;
  amount: number;
  label?: string;
  perOrder?: boolean;
}

export interface AdminSellerTaxProfile {
  legalName: string;
  tradeName: string;
  gstin: string;
  phone: string;
  email: string;
  address: string;
  shipFromAddress?: string;
  state: string;
  stateCode: string;
  signatureImageUrl?: string;
  termsAndConditions?: string;
}

export interface AdminShippingGstRule {
  mode: 'highest_item_rate' | 'custom';
  customRate: number;
}

export interface AdminGstCategory {
  id: string;
  name: string;
  rule_type?: 'fixed' | 'threshold';
  ruleType?: 'fixed' | 'threshold';
  hsn_code?: string;
  hsnCode?: string;
  fixed_rate?: number | null;
  fixedRate?: number | null;
  gstRate?: number;
  threshold_amount?: number | null;
  thresholdAmount?: number | null;
  applicablePriceThreshold?: number | null;
  low_rate?: number | null;
  lowRate?: number | null;
  high_rate?: number | null;
  highRate?: number | null;
  sort_order?: number;
  description?: string;
  isDefault?: boolean;
}

export interface AdminStoreSettings {
  whatsappNumber?: string;
  socialLinks?: AdminSocialLinks;
  storeFooterInfo?: AdminStoreFooterInfo;
  storePolicies?: AdminStorePolicies;
  youtubeShorts?: AdminYouTubeShort[];
  homeBanners?: AdminBanner[];
  hiddenCategories?: string[];
  orderDeletionLocked?: boolean;
  deliveryCharges?: AdminDeliveryCharges;
  packagingCharges?: AdminPackagingCharges;
  sellerTaxProfile?: AdminSellerTaxProfile;
  shippingGstRule?: AdminShippingGstRule;
}

export interface AdminBootstrapResponse {
  dbConfigured?: boolean;
  dbWarning?: string;
  version?: number;
  orders?: AdminOrderSummary[];
  products?: AdminProductSummary[];
  categories?: { saree?: string[]; blouse?: string[] };
  categoryImages?: Record<string, string>;
  hiddenCategories?: string[];
  notices?: AdminNotice[];
  couriers?: AdminCourier[];
  gstCategories?: AdminGstCategory[];
  notifications?: AdminNotificationItem[];
  settings?: AdminStoreSettings;
  staffBucketMembers?: StaffBucketMember[];
  staffPermissions?: Record<string, unknown>;
  adminPermissions?: Record<string, unknown>;
  actorRole?: AdminConsoleRole;
  actorId?: string;
  actorUsername?: string;
  actorDisplayName?: string;
  isPermanent?: boolean;
  actorPermissions?: AdminPermissionsMap;
}

export interface AdminCustomerRecord {
  id: string;
  fullName: string;
  email: string;
  whatsappNumber: string;
  bagItems: Array<{ productId?: string; title?: string; quantity?: number }>;
  savedAddressesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ManualInvoiceLineItem {
  title: string;
  sku: string;
  size: string;
  hsnCode: string;
  quantity: number;
  unitPrice: number;
  mrp?: number;
  gstRate: number;
  /** Admin-only reference weight in grams (never printed on customer invoices). */
  weightGrams?: number;
}

export interface ManualInvoiceRecord {
  id: string;
  docType: 'b2c' | 'b2b' | 'credit_note';
  pricingMode: 'inclusive' | 'exclusive';
  invoiceNumber: string;
  invoiceDate: string;
  orderReference?: string;
  customerName: string;
  customerBusinessName?: string;
  customerGstin?: string;
  customerPhone?: string;
  customerEmail?: string;
  billingAddress?: string;
  deliveryAddress?: string;
  deliveryState?: string;
  pincode?: string;
  shippingCharge?: number;
  shippingGstRate?: number;
  notes?: string;
  creditNoteMeta?: {
    originalInvoiceNumber?: string;
    originalInvoiceDate?: string;
    reason?: string;
  } | null;
  items: ManualInvoiceLineItem[];
  gstBreakdown?: {
    supplyType?: string;
    totals?: {
      itemsInclusive?: number;
      deliveryInclusive?: number;
      taxableTotal?: number;
      cgstTotal?: number;
      sgstTotal?: number;
      igstTotal?: number;
      totalGst?: number;
      grandTotal?: number;
    };
  };
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
}

export interface AdminTabMeta {
  key: AdminTabKey;
  label: string;
  shortLabel: string;
  icon: string;
  migrated: boolean;
  description: string;
}

export const ADMIN_TABS: readonly AdminTabMeta[] = [
  {
    key: 'staff-buckets',
    label: 'Staff Buckets',
    shortLabel: 'Orders',
    icon: 'fa-solid fa-layer-group',
    migrated: true,
    description: 'Order queue, staff bucket assignment, packing slips, 4×6 invoices, dispatch, cancellation, and refunds.',
  },
  {
    key: 'inventory',
    label: 'Inventory',
    shortLabel: 'Inventory',
    icon: 'fa-solid fa-boxes-stacked',
    migrated: true,
    description: 'Catalog overview, categories, product editor, per-size pricing/stock, and PDF/CSV export.',
  },
  {
    key: 'offers',
    label: 'Offer Zone',
    shortLabel: 'Offers',
    icon: 'fa-solid fa-tags',
    migrated: true,
    description: 'Discount pricing, offer zone curation, and promotional markdown controls.',
  },
  {
    key: 'analytics',
    label: 'Order Analytics',
    shortLabel: 'Analytics',
    icon: 'fa-solid fa-chart-column',
    migrated: true,
    description: 'Sales charts, top products, customer directory, GST/GSTR-1 reports, and Invoice Vault.',
  },
  {
    key: 'manual-invoices',
    label: 'GST Invoice',
    shortLabel: 'Invoices',
    icon: 'fa-solid fa-file-invoice-dollar',
    migrated: true,
    description: 'Manual B2C/B2B GST invoices, credit notes, A4 PDF downloads, and saved invoice history.',
  },
  {
    key: 'shipping-packaging',
    label: 'Shipping & Packaging',
    shortLabel: 'Shipping',
    icon: 'fa-solid fa-truck-ramp-box',
    migrated: true,
    description: 'Courier weight slabs, packaging fees, shared GST mode, free shipping threshold, and live calculator.',
  },
  {
    key: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    icon: 'fa-solid fa-sliders',
    migrated: true,
    description: 'Tax profile, couriers, banners, policies, permissions, and system health.',
  },
  {
    key: 'notifications',
    label: 'Notifications',
    shortLabel: 'Alerts',
    icon: 'fa-solid fa-bell',
    migrated: true,
    description: 'Live order action alerts, restock warnings, activity feed, sound chime, and Web Push control.',
  },
  {
    key: 'ledger',
    label: 'Ledger',
    shortLabel: 'Ledger',
    icon: 'fa-solid fa-book',
    migrated: true,
    description: 'Staff and admin access directory, Google Sign-In linking, and password reset passcode.',
  },
] as const;

export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
] as const;
