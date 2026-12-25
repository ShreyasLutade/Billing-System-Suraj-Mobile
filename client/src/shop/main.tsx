import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Navigate, RouterProvider, createBrowserRouter } from "react-router-dom";
import "@fontsource-variable/public-sans/wght.css";
import "./shop.css";
import { BASE, loadCatalog } from "./data";
import { Layout } from "./Layout";
import { CartPage, CheckoutPage, PlacedPage, SavedPage } from "./orderPages";
import { AccessoriesPage, CategoryPage, HomePage, ItemPage, MobilesPage, PhonePage, SearchPage } from "./pages";

void loadCatalog();

const router = createBrowserRouter(
  [
    {
      element: <Layout />,
      children: [
        { index: true, element: <HomePage /> },
        { path: "mobiles", element: <MobilesPage /> },
        { path: "accessories", element: <AccessoriesPage /> },
        { path: "accessories/:id", element: <CategoryPage /> },
        { path: "m/:id", element: <PhonePage /> },
        { path: "a/:id", element: <ItemPage /> },
        { path: "search", element: <SearchPage /> },
        { path: "saved", element: <SavedPage /> },
        { path: "cart", element: <CartPage /> },
        { path: "checkout", element: <CheckoutPage /> },
        { path: "placed", element: <PlacedPage /> },
        { path: "*", element: <Navigate to="/" replace /> },
      ],
    },
  ],
  { basename: BASE },
);

createRoot(document.getElementById("shop")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
