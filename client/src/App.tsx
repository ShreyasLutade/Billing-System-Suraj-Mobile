import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { GuestOnly, RequireAdmin, RequireAuth } from "./auth/guards";
import { AppShell } from "./components/AppShell";
import { ThemeProvider } from "./theme/ThemeContext";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { AnalyticsPaymentsPage } from "./pages/AnalyticsPaymentsPage";
import { AnalyticsExchangesPage } from "./pages/AnalyticsExchangesPage";
import { AnalyticsPurchasesPage } from "./pages/AnalyticsPurchasesPage";
import { AnalyticsCustomerPayoutsPage } from "./pages/AnalyticsCustomerPayoutsPage";
import { ExchangesPage } from "./pages/ExchangesPage";
import { AnalyticsTrendPage } from "./pages/AnalyticsTrendPage";
import { StaffAnalyticsPage } from "./pages/StaffAnalyticsPage";
import { AnalyticsMotionLayout } from "./components/AnalyticsMotionLayout";
import { AnalyticsPendingItemsPage } from "./pages/AnalyticsPendingItemsPage";
import { BackupPage } from "./pages/BackupPage";
import { RecycleBinPage } from "./pages/RecycleBinPage";
import { StockApprovalsPage } from "./pages/StockApprovalsPage";
import { LeaseDetailPage, LeasesPage } from "./pages/LeasesPage";
import { NaPaymentsPage } from "./pages/NaPaymentsPage";
import { ManageUsersPage } from "./pages/ManageUsersPage";
import { ReplaceProductPage } from "./pages/ReplaceProductPage";
import { AddAccessoriesPage } from "./pages/AddAccessoriesPage";
import { AddStockPage } from "./pages/AddStockPage";
import { BillDetailPage } from "./pages/BillDetailPage";
import { BillsPage } from "./pages/BillsPage";
import { CreateBillPage } from "./pages/CreateBillPage";
import { DuesPage } from "./pages/DuesPage";
import { DueDetailPage } from "./pages/DueDetailPage";
import { DuePersonPage } from "./pages/DuePersonPage";
import { AddDuePersonPage } from "./pages/AddDuePersonPage";
import { SupplierDuePage } from "./pages/SupplierDuePage";
import { MoneyBookPage } from "./pages/MoneyBookPage";
import { ExpensesPage } from "./pages/ExpensesPage";
import { LoginPage } from "./pages/LoginPage";
import { StockPage } from "./pages/StockPage";
import { SupplierDetailPage } from "./pages/SupplierDetailPage";
import { PurchaseDetailPage } from "./pages/PurchaseDetailPage";
import { SuppliersPage } from "./pages/SuppliersPage";

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<GuestOnly />}>
              <Route path="login" element={<LoginPage />} />
            </Route>

            <Route element={<RequireAuth />}>
              <Route element={<AppShell />}>
                <Route index element={<CreateBillPage key="new-bill" />} />
                <Route path="bills" element={<BillsPage />} />
                <Route
                  path="bills/:id/edit"
                  element={<CreateBillPage key="edit-bill" />}
                />
                <Route path="bills/:id" element={<BillDetailPage />} />
                <Route path="dues" element={<DuesPage />} />
                <Route path="dues/new" element={<AddDuePersonPage />} />
                <Route path="dues/suppliers/:id" element={<SupplierDuePage />} />
                <Route path="dues/person/:phone" element={<DuePersonPage />} />
                <Route path="dues/:id" element={<DueDetailPage />} />
                <Route path="stock" element={<StockPage />} />
                <Route path="stock/add" element={<AddStockPage />} />
                <Route path="leases/:id" element={<LeaseDetailPage />} />
                <Route
                  path="stock/accessories/add"
                  element={<AddAccessoriesPage />}
                />
                <Route path="suppliers" element={<SuppliersPage />} />
                <Route
                  path="suppliers/:id/purchases/:purchaseId"
                  element={<PurchaseDetailPage />}
                />
                <Route path="suppliers/:id" element={<SupplierDetailPage />} />
                {/* Staff Analytics: exchange, pending items, phones sold (no cost / profit). */}
                <Route path="staff-analytics" element={<AnalyticsMotionLayout />}>
                  <Route index element={<StaffAnalyticsPage />} />
                  <Route path="exchanges" element={<ExchangesPage />} />
                  <Route path="pending-items" element={<AnalyticsPendingItemsPage />} />
                </Route>
                <Route path="exchanges" element={<Navigate to="/staff-analytics/exchanges" replace />} />
                <Route element={<RequireAdmin />}>
                  {/* Analytics pages zoom in / out of each other. */}
                  <Route path="analytics" element={<AnalyticsMotionLayout />}>
                    <Route index element={<AnalyticsPage />} />
                    <Route path="trend" element={<AnalyticsTrendPage />} />
                    <Route path="payments" element={<AnalyticsPaymentsPage />} />
                    <Route path="exchanges" element={<AnalyticsExchangesPage />} />
                    <Route path="purchases" element={<AnalyticsPurchasesPage />} />
                    <Route
                      path="customer-payouts"
                      element={<AnalyticsCustomerPayoutsPage />}
                    />
                    <Route
                      path="pending-items"
                      element={<AnalyticsPendingItemsPage />}
                    />
                    <Route path="cash" element={<MoneyBookPage book="cash" />} />
                    <Route path="online" element={<MoneyBookPage book="online" />} />
                    <Route path="expenses" element={<ExpensesPage />} />
                    <Route path="leases" element={<LeasesPage />} />
                    <Route path="na-payments" element={<NaPaymentsPage />} />
                  </Route>
                  <Route path="backup" element={<BackupPage />} />
                  <Route path="recycle-bin" element={<RecycleBinPage />} />
                  <Route path="approvals" element={<StockApprovalsPage />} />
                  <Route path="users" element={<ManageUsersPage />} />
                  <Route path="bills/replace" element={<ReplaceProductPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
