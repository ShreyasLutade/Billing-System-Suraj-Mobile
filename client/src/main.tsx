import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// The customer website and the billing app are separate downloads.
const page = /^\/shop(\/|$)/.test(window.location.pathname)
  ? import("./shop/ShopApp")
  : import("./billing");

void page.then(({ default: Page }) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Page />
    </StrictMode>,
  );
});
