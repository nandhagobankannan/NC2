import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StoreLayout } from './components/StoreLayout';
import { AuthProvider } from './context/AuthContext';
import { BagWishlistProvider } from './context/BagWishlistContext';
import { StoreProvider } from './context/StoreContext';
import { ToastProvider } from './context/ToastContext';
import { AccountDeletionPage } from './pages/AccountDeletionPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminPortalPage } from './pages/admin/AdminPortalPage';
import { CatalogPage } from './pages/CatalogPage';
import { CategoryPage } from './pages/CategoryPage';
import { CustomerLoginPage } from './pages/CustomerLoginPage';
import { HomePage } from './pages/HomePage';
import { MyAccountPage } from './pages/MyAccountPage';
import { MyOrdersPage } from './pages/MyOrdersPage';
import { PlaceOrderPage } from './pages/PlaceOrderPage';
import { PoliciesPage } from './pages/PoliciesPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { ShortsPage } from './pages/ShortsPage';
import { StaffLoginPage } from './pages/StaffLoginPage';
import { StaffRedirectPage } from './pages/StaffRedirectPage';
import { TaxInvoicePage } from './pages/TaxInvoicePage';
import { WishlistPage } from './pages/WishlistPage';

const ScrollToTop: React.FC = () => {
  const { pathname, search } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname, search]);
  return null;
};

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <StoreProvider>
          <AuthProvider>
            <BagWishlistProvider>
              <BrowserRouter>
                <ScrollToTop />
                <Routes>
                  {/* Standalone Portal Entry Routes (no storefront header/footer) */}
                  <Route path="/admin" element={<AdminPortalPage />} />
                  <Route path="/admin.html" element={<AdminPortalPage />} />
                  <Route path="/admin-login" element={<AdminLoginPage />} />
                  <Route path="/admin-login.html" element={<AdminLoginPage />} />
                  <Route path="/staff-login" element={<StaffLoginPage />} />
                  <Route path="/staff-login.html" element={<StaffLoginPage />} />
                  <Route path="/staff" element={<StaffRedirectPage />} />
                  <Route path="/staff.html" element={<StaffRedirectPage />} />
                  <Route path="/tax-invoice" element={<TaxInvoicePage />} />
                  <Route path="/tax-invoice.html" element={<TaxInvoicePage />} />

                  <Route element={<StoreLayout />}>
                    {/* Home */}
                    <Route path="/" element={<HomePage />} />
                    <Route path="/index.html" element={<HomePage />} />

                    {/* Categories */}
                    <Route path="/category" element={<CategoryPage />} />
                    <Route path="/category.html" element={<CategoryPage />} />

                    {/* Products Catalog */}
                    <Route path="/products" element={<CatalogPage mode="products" />} />
                    <Route path="/products.html" element={<CatalogPage mode="products" />} />

                    {/* Search */}
                    <Route path="/search" element={<CatalogPage mode="search" />} />
                    <Route path="/search.html" element={<CatalogPage mode="search" />} />

                    {/* Offer Zone */}
                    <Route path="/offer-zone" element={<CatalogPage mode="offer-zone" />} />
                    <Route path="/offer-zone.html" element={<CatalogPage mode="offer-zone" />} />

                    {/* New Arrivals */}
                    <Route path="/new-arrivals" element={<CatalogPage mode="new-arrivals" />} />
                    <Route path="/new-arrivals.html" element={<CatalogPage mode="new-arrivals" />} />

                    {/* Best Sellers */}
                    <Route path="/best-sellers" element={<CatalogPage mode="best-sellers" />} />
                    <Route path="/best-sellers.html" element={<CatalogPage mode="best-sellers" />} />

                    {/* Banner Collection */}
                    <Route path="/banner" element={<CatalogPage mode="banner" />} />
                    <Route path="/banner.html" element={<CatalogPage mode="banner" />} />

                    {/* Styling Shorts */}
                    <Route path="/short" element={<ShortsPage />} />
                    <Route path="/shorts" element={<ShortsPage />} />
                    <Route path="/short.html" element={<ShortsPage />} />

                    {/* Product Detail */}
                    <Route path="/product" element={<ProductDetailPage />} />
                    <Route path="/product.html" element={<ProductDetailPage />} />
                    <Route path="/product/:idOrSku" element={<ProductDetailPage />} />

                    {/* Wishlist */}
                    <Route path="/wishlist" element={<WishlistPage />} />
                    <Route path="/wishlist.html" element={<WishlistPage />} />

                    {/* Policies */}
                    <Route path="/policies" element={<PoliciesPage />} />
                    <Route path="/policies.html" element={<PoliciesPage />} />

                    {/* Account & Data Deletion */}
                    <Route path="/account-deletion" element={<AccountDeletionPage />} />
                    <Route path="/account-deletion.html" element={<AccountDeletionPage />} />

                    {/* Customer Auth & Account */}
                    <Route path="/customer-login" element={<CustomerLoginPage />} />
                    <Route path="/customer-login.html" element={<CustomerLoginPage />} />
                    <Route path="/my-account" element={<MyAccountPage />} />
                    <Route path="/my-account.html" element={<MyAccountPage />} />
                    <Route path="/my-orders" element={<MyOrdersPage />} />
                    <Route path="/my-orders.html" element={<MyOrdersPage />} />
                    <Route path="/place-order" element={<PlaceOrderPage />} />
                    <Route path="/place-order.html" element={<PlaceOrderPage />} />

                    {/* Fallback */}
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </BrowserRouter>
            </BagWishlistProvider>
          </AuthProvider>
        </StoreProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
