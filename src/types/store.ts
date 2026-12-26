import type { ShippingPackagingRules } from '../lib/shippingPackaging';

export type ProductCategory = 'saree' | 'blouse';

export interface StoreProduct {
  id: string;
  sku: string;
  category: ProductCategory;
  subcategory: string;
  title: string;
  fabric: string;
  description?: string;
  price: number;
  discount_price: number | null;
  discount_percent: number;
  stock_quantity: number;
  sizes: string[];
  size_stock: Record<string, number>;
  size_prices: Record<string, number>;
  image_url: string;
  images: string[];
  color_variants: string[];
  offer_zone: boolean;
  saree_length: string;
  with_blouse: boolean;
  gst_category_id: string;
  hsn_code: string;
  weight_grams?: number;
  review_average: number;
  review_count: number;
  out_of_stock: boolean;
  hidden?: boolean;
  restocked_at?: string | null;
  restockedAt?: string | null;
  createdAt?: string;
}

export interface StoreCategories {
  saree: string[];
  blouse: string[];
}

export interface StoreSocialLinks {
  facebook: string;
  instagram: string;
  youtube: string;
  gmail: string;
  whatsapp: string;
}

export interface StoreFooterInfo {
  address: string;
  phone: string;
  supportEmail: string;
  gstNumber: string;
  googleMapsUrl: string;
}

export interface StoreYoutubeShort {
  id: string;
  url: string;
  videoId: string;
  title: string;
  productIds: string[];
  createdAt: string;
}

export interface StoreHomeBanner {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  imageUrl: string;
  mobileImageUrl?: string;
  linkUrl?: string;
  productIds: string[];
  createdAt: string;
}

export interface CustomerNotificationItem {
  id: string;
  type?: string;
  category?: string;
  title: string;
  message: string;
  productId?: string;
  productSku?: string;
  imageUrl?: string;
  productImage?: string | null;
  targetUrl?: string;
  createdAt?: string;
  expiresAt?: string;
}

export interface StoreSettings {
  whatsappNumber: string;
  socialLinks: StoreSocialLinks;
  storeFooterInfo: StoreFooterInfo;
  youtubeShorts: StoreYoutubeShort[];
  homeBanners: StoreHomeBanner[];
  hiddenCategories: string[];
  deliveryCharges: {
    defaultPrice: number;
    statePrices: Record<string, number>;
  };
  packagingCharges?: {
    enabled: boolean;
    amount: number;
    mode: 'per_order' | 'per_item';
  };
  sellerTaxProfile?: {
    state?: string;
    legalName?: string;
    gstin?: string;
    [key: string]: unknown;
  };
  shippingGstRule?: Record<string, unknown>;
  shippingPackagingRules?: ShippingPackagingRules;
}

export interface StoreBootstrapResponse {
  supabaseConfigured: boolean;
  version: number;
  products: StoreProduct[];
  pagination?: {
    products?: {
      page: number;
      limit: number;
      total: number;
      hasMore: boolean;
    };
  };
  categories: StoreCategories;
  categoryImages: Record<string, string>;
  hiddenCategories: string[];
  bestSellerIds: string[];
  notices: string[];
  customerNotifications: CustomerNotificationItem[];
  settings: StoreSettings;
}

export interface StoreProductsResponse {
  supabaseConfigured: boolean;
  version: number;
  products: StoreProduct[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    hasMore: boolean;
  };
}

export interface ProductReview {
  id: string;
  product_id: string;
  reviewer_name: string;
  rating: number;
  title: string;
  comment: string;
  verified_purchase: boolean;
  created_at: string;
}

export interface ProductReviewSummary {
  average: number;
  count: number;
  distribution: Record<string, number>;
}

export interface BagItem {
  productId: string;
  size: string;
  quantity: number;
}

export interface WishlistSnapshot {
  id: string;
  sku: string;
  category: string;
  subcategory: string;
  title: string;
  fabric: string;
  price: number;
  discount_price: number | null;
  discount_percent: number;
  sizes: string[];
  size_stock: Record<string, number>;
  size_prices: Record<string, number>;
  stock_quantity: number;
  out_of_stock: boolean;
  restocked_at: string | null;
  image_url: string;
  preferredSize: string;
  addedAt: string;
}

export interface CustomerSavedAddress {
  id: string;
  label?: string;
  recipientName?: string;
  phone?: string;
  doorNumber: string;
  streetName: string;
  streetName2?: string;
  landmark?: string;
  townVillage: string;
  cityName: string;
  deliveryState: string;
  pincode: string;
  isDefault?: boolean;
}

export interface CustomerProfile {
  id: string;
  customerCode: string;
  fullName: string;
  email: string;
  whatsappNumber: string;
  upiNumber: string;
  useBothForCheckout: boolean;
  googleLinked: boolean;
  googleEmail: string;
  avatarUrl: string;
  hasRecoveryPin: boolean;
  bagItems: BagItem[];
  savedAddresses?: CustomerSavedAddress[];
}
