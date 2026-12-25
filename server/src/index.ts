import "dotenv/config";
import path from "path";
import fs from "fs";
import express from "express";
import cors from "cors";
import { billsRouter } from "./routes/bills";
import { analyticsRouter } from "./routes/analytics";
import {
  financeCompaniesRouter,
  seedFinanceCompanies,
} from "./routes/financeCompanies";
import { duesRouter } from "./routes/dues";
import { dayBookRouter } from "./routes/dayBook";
import { settingsRouter } from "./routes/settings";
import { quickBuysRouter } from "./routes/quickBuys";
import { profitBonusesRouter } from "./routes/profitBonuses";
import { duePersonRouter } from "./routes/duePerson";
import { authRouter, seedUsers } from "./routes/auth";
import { runWithTenant } from "./lib/tenant";
import { tenantMiddleware } from "./middleware/tenant";
import { prepareDemoDatabase } from "./services/demoDatabase";
import { reportsRouter, reportsCronRouter } from "./routes/reports";
import { mobileCatalogRouter } from "./routes/mobileCatalog";
import { stockRouter } from "./routes/stock";
import { suppliersRouter } from "./routes/suppliers";
import { purchasesRouter } from "./routes/purchases";
import { phoneModelsRouter } from "./routes/phoneModels";
import { requireAuth, requireAdmin } from "./middleware/auth";
import { startDailyReportScheduler } from "./services/dailyReports";
import { startRecycleBinPurge } from "./services/recycleBin";
import { recycleBinRouter } from "./routes/recycleBin";
import { productReturnsRouter } from "./routes/productReturns";
import { exchangesRouter } from "./routes/exchanges";
import { moneyRouter } from "./routes/money";
import { salesRouter } from "./routes/sales";
import { photosRouter } from "./routes/photos";
import { shopRouter } from "./routes/shop";
import { shopPageHtml } from "./services/shopPage";
import { leasesRouter } from "./routes/leases";
import { startPhotoMaintenance } from "./services/photoStore";
import { prisma } from "./lib/prisma";
import { backfillSuppliersFromStock, upsertSupplierByName } from "./services/suppliers";
import { QUICK_BUY_SHOPS } from "./routes/quickBuys";
import { ensurePhoneModelsSeeded } from "./services/phoneModels";
import { ensurePasswordResetOtpTable } from "./services/passwordResetOtp";
import { backfillFinanceReceived2 } from "./services/backfillFinanceReceived2";
import { fixGurunanakSep10PurchaseToUsed } from "./services/fixPurchaseCondition";
import { repairOverwrittenReexchangeHistory } from "./services/repairOverwrittenReexchange";
import { repairSoldStockMarkedAvailable } from "./services/repairSoldStockMarkedAvailable";
import { repairPaidAfterCostEdit } from "./services/repairPaidAfterCostEdit";
import { releasePendingStock } from "./services/releasePendingStock";

const app = express();
const port = Number(process.env.PORT || 4000);
const isProduction = process.env.NODE_ENV === "production";
const clientDist = path.join(__dirname, "..", "public");
const serveClient = fs.existsSync(path.join(clientDist, "index.html"));

const allowedOrigins = (
  process.env.CLIENT_ORIGIN ||
  "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

function isLocalViteOrigin(origin: string) {
  return /^https?:\/\/(localhost|127\.0\.0\.1):(517\d|518\d)$/.test(origin);
}

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        allowedOrigins.includes(origin) ||
        allowedOrigins.includes("*") ||
        (isProduction && serveClient) ||
        (!isProduction && isLocalViteOrigin(origin))
      ) {
        callback(null, true);
        return;
      }
      callback(new Error(`CORS blocked for origin: ${origin}`));
    },
  }),
);
app.use(express.json({ limit: "1mb" }));
// Demo login → demo database; everyone else → the shop's real one.
app.use(tenantMiddleware);

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "suraj-billing-api",
    time: new Date().toISOString(),
  });
});

// Railway Cron Jobs can hit this without a user JWT (uses REPORT_CRON_SECRET).
app.use("/api/reports/cron", reportsCronRouter);

// Customer website: public, read-only (see services/shopfront).
app.use("/api/shop", shopRouter);

app.use("/api/auth", authRouter);
app.use("/api/bills", requireAuth, billsRouter);
app.use("/api/settings", requireAuth, settingsRouter);
app.use("/api/day-book", requireAuth, requireAdmin, dayBookRouter);
app.use("/api/analytics", requireAuth, requireAdmin, analyticsRouter);
app.use("/api/finance-companies", requireAuth, financeCompaniesRouter);
app.use("/api/mobile-catalog", requireAuth, mobileCatalogRouter);
app.use("/api/photos", requireAuth, photosRouter);
app.use("/api/leases", requireAuth, leasesRouter);
app.use("/api/stock", requireAuth, stockRouter);
app.use("/api/quick-buys", requireAuth, quickBuysRouter);
app.use("/api/profit-bonuses", requireAuth, requireAdmin, profitBonusesRouter);
app.use("/api/suppliers", requireAuth, suppliersRouter);
app.use("/api/purchases", requireAuth, purchasesRouter);
app.use("/api/phone-models", requireAuth, phoneModelsRouter);
app.use("/api/dues", requireAuth, duePersonRouter);
app.use("/api/dues", requireAuth, duesRouter);
app.use("/api/reports", requireAuth, requireAdmin, reportsRouter);
app.use("/api/recycle-bin", requireAuth, requireAdmin, recycleBinRouter);
app.use("/api/returns", requireAuth, productReturnsRouter);
app.use("/api/exchanges", requireAuth, exchangesRouter);
app.use("/api/sales", requireAuth, salesRouter);
app.use("/api/money", requireAuth, requireAdmin, moneyRouter);

if (!serveClient) {
  app.get("/", (_req, res) => {
    res.json({
      service: "Suraj Billing API",
      message:
        "Open the website at http://localhost:5173 — this port is the API only.",
      health: "/api/health",
    });
  });
}

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error(err);
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Internal server error";
    const known =
      message === "FINANCE_COMPANY_NOT_FOUND"
        ? "Selected finance company was not found"
        : // Only a missing column / argument means the database is behind
          // the code; other Prisma errors are not about the schema.
          message.startsWith("Unknown argument") ||
            /column .* does not exist|Unknown (field|arg)/i.test(message)
          ? "Database is out of date. Restart the API after schema changes."
          : message.includes("Invalid `prisma")
            ? "Something went wrong loading this. Please try again."
            : null;
    res.status(500).json({
      error: known || "Internal server error",
      ...(process.env.NODE_ENV !== "production" && !known
        ? { detail: message }
        : {}),
    });
  },
);

if (serveClient) {
  // Built files carry a hash in their name, so browsers can keep them for good.
  app.use("/assets", express.static(path.join(clientDist, "assets"), { immutable: true, maxAge: "1y" }));
  app.use(express.static(clientDist, { index: false }));
  // Customer website: same app, with its own title and link preview.
  app.get(["/shop", "/shop/*"], async (req, res) => {
    const file = path.join(clientDist, "index.html");
    try {
      res.type("html").set("Cache-Control", "no-cache").send(await runWithTenant(false, () => shopPageHtml(req, file)));
    } catch (error) {
      console.warn("[shop] Page preview skipped:", error);
      res.sendFile(file);
    }
  });
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) {
      next();
      return;
    }
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

async function start() {
  await seedFinanceCompanies();
  await seedUsers();
  // Demo database (separate file) in the background; demo logins wait for it.
  void prepareDemoDatabase(async () => {
    await seedFinanceCompanies();
    try {
      await ensurePasswordResetOtpTable();
    } catch {
      // not needed for the demo
    }
    await ensurePhoneModelsSeeded(prisma);
  });
  try {
    await ensurePasswordResetOtpTable();
  } catch (error) {
    console.warn("[auth] Password reset table skipped:", error);
  }
  try {
    await ensurePhoneModelsSeeded(prisma);
  } catch (error) {
    console.warn("[phone-models] Seed skipped:", error);
  }
  try {
    // The two shops staff buy from are normal suppliers (ledger, dues).
    for (const shopName of QUICK_BUY_SHOPS) await upsertSupplierByName(prisma, shopName);
  } catch (error) {
    console.warn("[suppliers] Shop suppliers skipped:", error);
  }
  try {
    const result = await backfillSuppliersFromStock(prisma);
    if (result.linked || result.created) {
      console.log(
        `[suppliers] Backfill: linked ${result.linked} stock rows, created ${result.created} suppliers`,
      );
    }
  } catch (error) {
    console.warn("[suppliers] Backfill skipped:", error);
  }
  try {
    const count = await backfillFinanceReceived2(prisma);
    if (count > 0) {
      console.log(
        `[finance] Backfill: set financeReceived2 on ${count} dual-finance bill(s)`,
      );
    }
  } catch (error) {
    console.warn("[finance] Received2 backfill skipped:", error);
  }
  try {
    const fix = await fixGurunanakSep10PurchaseToUsed(prisma);
    if (!fix.skipped) {
      console.log(
        `[stock] Moved Gurunanak 10 Sep purchase ${fix.purchaseId} ${fix.from}→${fix.to} (${fix.stockCount} phones)`,
      );
    }
  } catch (error) {
    console.warn("[stock] Gurunanak condition fix skipped:", error);
  }
  try {
    const repair = await repairOverwrittenReexchangeHistory(prisma);
    if (repair.repaired > 0) {
      console.log(
        `[stock] Restored ${repair.repaired} overwritten exchange history row(s)`,
      );
      for (const row of repair.details) {
        console.log(
          `[stock]   ${row.imei}: ${row.originalInvoice} → sold ${row.saleInvoice} → re-exchanged ${row.laterInvoice}`,
        );
      }
    }
  } catch (error) {
    console.warn("[stock] Re-exchange history repair skipped:", error);
  }
  try {
    const repair = await repairSoldStockMarkedAvailable(prisma);
    if (repair.repaired > 0) {
      console.log(
        `[stock] Marked ${repair.repaired} sold unit(s) back to SOLD (were wrongly AVAILABLE)`,
      );
      for (const row of repair.details) {
        console.log(
          `[stock]   ${row.imei || row.stockId}: ${row.mobileName} → ${row.invoiceNumber} (${row.customerName})`,
        );
      }
    }
  } catch (error) {
    console.warn("[stock] Sold-as-available repair skipped:", error);
  }
  try {
    const repair = await repairPaidAfterCostEdit(prisma);
    for (const row of repair.details) {
      console.log(
        `[suppliers] ${row.supplier}: purchase of ${row.purchaseDate.toISOString().slice(0, 10)} was marked paid after a cost edit; total ${row.total}, really paid ${row.paid}. Difference is due again.`,
      );
    }
  } catch (error) {
    console.warn("[suppliers] Paid-after-cost-edit repair skipped:", error);
  }
  try {
    const released = await releasePendingStock(prisma);
    if (released.units || released.purchases) {
      console.log(`[stock] Approvals removed: ${released.units} waiting unit(s) moved into stock.`);
    }
  } catch (error) {
    console.warn("[stock] Release of waiting stock skipped:", error);
  }
  startDailyReportScheduler();
  startRecycleBinPurge();
  startPhotoMaintenance();
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`Suraj Billing API running on http://localhost:${port}`);
    if (serveClient) {
      console.log("Serving web app from /public");
    }
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      console.error(
        `Port ${port} is already in use. Stop the other process and restart.`,
      );
      process.exit(1);
    }
    throw error;
  });
}

start().catch((error) => {
  console.error("Failed to start server", error);
  process.exit(1);
});
