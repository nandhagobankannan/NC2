export type AdminConsoleRole = 'admin' | 'staff';

export type AdminTabKey =
  | 'staff-buckets'
  | 'inventory'
  | 'offers'
  | 'analytics'
  | 'manual-invoices'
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
  taskType?: 'order_review' | 'order_mark_paid' | 'order_dispatch' | 'order_refund' | 'product_restock' | string;
  orderId?: string;
  productId?: string;
  read?: boolean;
  createdAt?: string;
}

export interface AdminOrderSummary {
  id: string;
  orderNumber?: string;
  customerName?: string;
  deliveryState?: string;
  subtotal?: number;
  orderStatus?: string;
  paymentStatus?: string;
  paidAt?: string;
  cancelledAt?: string;
  lastPaymentRequestedAt?: string;
  cancellationReason?: string;
  refundDetails?: { refundedAt?: string } | null;
  items?: Array<{
    sku?: string;
    title?: string;
    category?: string;
    size?: string;
    quantity?: number;
  }>;
  createdAt?: string;
}

export interface AdminProductSummary {
  id: string;
  sku: string;
  title: string;
  category: string;
  subcategory: string;
  sizes?: string[];
  size_stock?: Record<string, number>;
  stock_quantity: number;
  out_of_stock?: boolean;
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
    migrated: false,
    description: 'Order queue, staff bucket assignment, packing slips, dispatch, cancellation, and refund modals.',
  },
  {
    key: 'inventory',
    label: 'Inventory',
    shortLabel: 'Inventory',
    icon: 'fa-solid fa-boxes-stacked',
    migrated: false,
    description: 'Catalog overview, categories, product editor, per-size pricing/stock, and Google Sheets export.',
  },
  {
    key: 'offers',
    label: 'Offer Zone',
    shortLabel: 'Offers',
    icon: 'fa-solid fa-tags',
    migrated: false,
    description: 'Discount campaigns, offer zone curation, banners, and promotional scheduling.',
  },
  {
    key: 'analytics',
    label: 'Order Analytics',
    shortLabel: 'Analytics',
    icon: 'fa-solid fa-chart-column',
    migrated: false,
    description: 'Ranked product sales, customer repeat buyers, GST/GSTR-1 reports, and HSN summary tables.',
  },
  {
    key: 'manual-invoices',
    label: 'GST Invoice',
    shortLabel: 'Invoices',
    icon: 'fa-solid fa-file-invoice-dollar',
    migrated: false,
    description: 'Manual GST invoice studio, credit notes, A4 preview, signature stamp editor, and history.',
  },
  {
    key: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    icon: 'fa-solid fa-sliders',
    migrated: false,
    description: 'Delivery & packaging charges, couriers, Razorpay, policies, banners, and role permissions.',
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
