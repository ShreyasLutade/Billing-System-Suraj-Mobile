import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { GuestOnly, RequireAccessories, RequireAdmin, RequireAuth } from "./auth/guards";
import { AppShell } from "./components/AppShell";
import { SectionGate } from "./components/SectionGate";
import { ThemeProvider } from "./theme/ThemeContext";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { AnalyticsPaymentsPage } from "./pages/AnalyticsPaymentsPage";
import { AnalyticsExchangesPage } from "./pages/AnalyticsExchangesPage";
import { AnalyticsPurchasesPage } from "./pages/AnalyticsPurchasesPage";
import { AnalyticsPendingItemsPage } from "./pages/AnalyticsPendingItemsPage";
import { AnalyticsTrendPage } from "./pages/AnalyticsTrendPage";
import { AnalyticsCustomerPayoutsPage } from "./pages/AnalyticsCustomerPayoutsPage";
import { AnalyticsMotionLayout } from "./components/AnalyticsMotionLayout";
import { BackupPage } from "./pages/BackupPage";
import { RecycleBinPage } from "./pages/RecycleBinPage";
import { ManageUsersPage } from "./pages/ManageUsersPage";
import { AddAccessoriesPage } from "./pages/AddAccessoriesPage";
import { AddStockPage } from "./pages/AddStockPage";
import { BillDetailPage } from "./pages/BillDetailPage";
import { BillsPage } from "./pages/BillsPage";
import { CreateBillPage } from "./pages/CreateBillPage";
import { StaffMoneyPage, StaffPage } from "./pages/StaffPage";
import { AccCoverBoxesPage, AccSegregatePage } from "./acc/AccCovers";
import { DuesPage } from "./pages/DuesPage";
import { LoginPage } from "./pages/LoginPage";
import { StockPage } from "./pages/StockPage";
import { ShopOrdersPage } from "./pages/ShopOrdersPage";
import { ShopPhotosPage } from "./pages/ShopPhotosPage";
import { SupplierDetailPage } from "./pages/SupplierDetailPage";
import { SupplierDuePage } from "./pages/SupplierDuePage";
import { PurchaseDetailPage } from "./pages/PurchaseDetailPage";
import { ReplaceProductPage } from "./pages/ReplaceProductPage";
import { RepairAnalyticsPage } from "./pages/RepairAnalyticsPage";
import { RepairHistoryPage } from "./pages/RepairHistoryPage";
import { RepairHomePage } from "./pages/RepairHomePage";
import { RepairJobPage } from "./pages/RepairJobPage";
import { SuppliersPage } from "./pages/SuppliersPage";
import { SupplierStatementPage } from "./pages/SupplierStatementPage";
import { AccLayout } from "./acc/shared";
import { AccCounterPage } from "./acc/AccCounterPage";
import { AccSaleEditPage, AccWholesalePage } from "./acc/AccWholesalePage";
import { AccStockPage } from "./acc/AccStockPage";
import { AccProductPage } from "./acc/AccProductPage";
import { AccProductFormPage } from "./acc/AccProductFormPage";
import { AccSaleDetailPage } from "./acc/AccSaleDetailPage";
import { AccSupplierPage } from "./acc/AccSupplierPage";
import { AccSuppliersPage, AccStockInPage } from "./acc/AccSuppliersPage";
import { AccSalesPage } from "./acc/AccSalesPage";
import { AccDuesPage, AccCustomerPage } from "./acc/AccDuesPage";
import { AccAnalyticsPage } from "./acc/AccAnalyticsPage";
import { AccAnalyticsDetailPage } from "./acc/AccAnalyticsDetailPage";
import { AccOldDuePage } from "./acc/AccOldDuePage";
import { AccPendingCostPage } from "./acc/AccPendingCostPage";
import { AccCustomerStatsPage } from "./acc/AccCustomerStatsPage";
import { AccLoanDetailPage, AccLoansPage } from "./acc/AccLoansPage";
import { AccCategoriesPage, AccGroupsSettingsPage, AccSettingsPage } from "./acc/AccSettingsPage";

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
              <Route element={<SectionGate />}>
                {/* Repair desk: same layout as the shop, its own links and data. */}
                <Route path="repair" element={<AppShell section="repair" />}>
                  <Route index element={<RepairHomePage key="new-repair" />} />
                  <Route path="history" element={<RepairHistoryPage />} />
                  <Route element={<RequireAdmin />}>
                    <Route path="analytics" element={<RepairAnalyticsPage />} />
                  </Route>
                  <Route path=":id/edit" element={<RepairHomePage key="edit-repair" />} />
                  <Route path=":id" element={<RepairJobPage />} />
                </Route>

                {/* Accessories shop: separate counter, one tester login for now. */}
                <Route path="acc" element={<RequireAccessories />}>
                  <Route element={<AppShell section="acc" />}>
                    <Route element={<AccLayout />}>
                      <Route index element={<AccCounterPage />} />
                      <Route path="wholesale" element={<AccWholesalePage />} />
                      <Route path="sales" element={<AccSalesPage />} />
                      <Route path="sales/:id" element={<AccSaleDetailPage />} />
                      <Route path="sales/:id/edit" element={<AccSaleEditPage />} />
                      <Route path="stock" element={<AccStockPage />} />
                      {/* New products are added with their stock on Add stock. */}
                      <Route path="stock/new" element={<Navigate to="/acc/stock/in" replace />} />
                      <Route path="stock/in" element={<AccStockInPage />} />
                      <Route path="stock/photos" element={<ShopPhotosPage kind="ACC" />} />
                      <Route path="purchases/:purchaseId/edit" element={<AccStockInPage />} />
                      <Route path="stock/:id" element={<AccProductPage />} />
                      <Route path="stock/:id/edit" element={<AccProductFormPage key="edit-product" />} />
                      <Route path="stock/:id/segregate" element={<AccSegregatePage />} />
                      <Route path="covers" element={<AccCoverBoxesPage />} />
                      <Route path="suppliers" element={<AccSuppliersPage />} />
                      <Route path="pending-cost" element={<AccPendingCostPage />} />
                      <Route path="loans" element={<AccLoansPage />} />
                      <Route path="loans/:id" element={<AccLoanDetailPage />} />
                      <Route path="suppliers/:id" element={<AccSupplierPage />} />
                      <Route path="dues" element={<AccDuesPage />} />
                      <Route path="dues/old" element={<AccOldDuePage />} />
                      <Route path="settings" element={<AccSettingsPage />} />
                      <Route path="settings/groups" element={<AccGroupsSettingsPage />} />
                      <Route path="settings/categories" element={<AccCategoriesPage />} />
                      <Route path="staff" element={<StaffPage />} />
                      <Route path="staff/:id/money" element={<StaffMoneyPage />} />
                      <Route path="dues/:id" element={<AccCustomerPage />} />
                      <Route element={<RequireAdmin />}>
                        <Route path="online-shop" element={<ShopOrdersPage />} />
                        <Route path="analytics" element={<AccAnalyticsPage />} />
                        <Route path="analytics/customers" element={<AccCustomerStatsPage />} />
                        <Route path="analytics/view/:kind" element={<AccAnalyticsDetailPage />} />
                      </Route>
                      <Route path="*" element={<Navigate to="/acc" replace />} />
                    </Route>
                  </Route>
                </Route>

                <Route element={<AppShell />}>
                  <Route index element={<CreateBillPage key="new-bill" />} />
                  <Route path="bills" element={<BillsPage />} />
                  <Route
                    path="bills/:id/edit"
                    element={<CreateBillPage key="edit-bill" />}
                  />
                  <Route path="bills/:id" element={<BillDetailPage />} />
                  <Route path="dues" element={<DuesPage />} />
                  <Route path="stock" element={<StockPage />} />
                  <Route path="stock/add" element={<AddStockPage />} />
                  <Route path="stock/photos" element={<ShopPhotosPage kind="MOBILE" />} />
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
                  <Route path="staff" element={<StaffPage />} />
                  <Route path="staff/:id/money" element={<StaffMoneyPage />} />
                  <Route element={<RequireAdmin />}>
                    <Route path="online-shop" element={<ShopOrdersPage />} />
                    <Route path="suppliers/:id/statement" element={<SupplierStatementPage />} />
                    <Route path="dues/suppliers/:id" element={<SupplierDuePage />} />
                    <Route path="bills/replace" element={<ReplaceProductPage />} />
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
                    </Route>
                    <Route path="backup" element={<BackupPage />} />
                    <Route path="recycle-bin" element={<RecycleBinPage />} />
                    <Route path="users" element={<ManageUsersPage />} />
                  </Route>
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Route>
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
