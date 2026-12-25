import { billLinkOk } from "./lib/billLink";
import { accSalePdf } from "./routes/acc/sales";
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
import { AUTO_PRESENT_HOUR, runAutoPresent, staffRouter } from "./routes/staff";
import { authRouter, seedUsers } from "./routes/auth";
import { reportsRouter, reportsCronRouter } from "./routes/reports";
import { mobileCatalogRouter } from "./routes/mobileCatalog";
import { stockRouter } from "./routes/stock";
import { suppliersRouter } from "./routes/suppliers";
import { productReturnsRouter } from "./routes/productReturns";
import { purchasesRouter } from "./routes/purchases";
import { phoneModelsRouter } from "./routes/phoneModels";
import { repairsRouter } from "./routes/repairs";
import { accRouter } from "./routes/acc";
import { shopPhotosRouter, shopRouter } from "./routes/shop";
import { publicOrdersRouter, shopOrdersRouter } from "./routes/shopOrders";
import { shopPageHtml } from "./services/shopPage";
import { requireAccessories } from "./lib/accShop";
import { requireAuth, requireAdmin, requireFullAccess } from "./middleware/auth";
import { startDailyReportScheduler } from "./services/dailyReports";
import { startRecycleBinPurge } from "./services/recycleBin";
import { recycleBinRouter } from "./routes/recycleBin";
import { prisma } from "./lib/prisma";
import { migrateRepairJobNumbers } from "./lib/repairShops";
import { backfillSuppliersFromStock } from "./services/suppliers";
import { ensurePhoneModelsSeeded } from "./services/phoneModels";
import { ensurePasswordResetOtpTable } from "./services/passwordResetOtp";
import { backfillFinanceReceived2 } from "./services/backfillFinanceReceived2";
import { fixGurunanakSep10PurchaseToUsed } from "./services/fixPurchaseCondition";
import { repairOverwrittenReexchangeHistory } from "./services/repairOverwrittenReexchange";
import { repairSoldStockMarkedAvailable } from "./services/repairSoldStockMarkedAvailable";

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
app.use(express.json({ limit: "10mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "babu-billing-api",
    time: new Date().toISOString(),
  });
});

// Railway Cron Jobs can hit this without a user JWT (uses REPORT_CRON_SECRET).
app.use("/api/reports/cron", reportsCronRouter);

// Public website (/shop): no login, safe fields only.
app.use("/api/shop/orders", publicOrdersRouter);
app.use("/api/shop", shopRouter);
app.use("/api/shop-orders", requireAuth, requireFullAccess, requireAdmin, shopOrdersRouter);
app.use("/api/shop-photos", requireAuth, shopPhotosRouter);

app.use("/api/auth", authRouter);
app.use("/api/bills", requireAuth, requireFullAccess, billsRouter);
app.use("/api/analytics", requireAuth, requireFullAccess, requireAdmin, analyticsRouter);
app.use("/api/finance-companies", requireAuth, requireFullAccess, financeCompaniesRouter);
app.use("/api/mobile-catalog", requireAuth, requireFullAccess, mobileCatalogRouter);
app.use("/api/stock", requireAuth, requireFullAccess, stockRouter);
app.use("/api/suppliers", requireAuth, requireFullAccess, suppliersRouter);
app.use("/api/returns", requireAuth, requireFullAccess, productReturnsRouter);
app.use("/api/purchases", requireAuth, requireFullAccess, purchasesRouter);
app.use("/api/phone-models", requireAuth, phoneModelsRouter);
app.use("/api/dues", requireAuth, requireFullAccess, duesRouter);
app.use("/api/repairs", requireAuth, repairsRouter);
app.use("/api/acc", requireAuth, requireAccessories, accRouter);
app.use("/api/staff", requireAuth, staffRouter);
app.use("/api/reports", requireAuth, requireFullAccess, requireAdmin, reportsRouter);
app.use("/api/recycle-bin", requireAuth, requireFullAccess, requireAdmin, recycleBinRouter);

if (!serveClient) {
  app.get("/", (_req, res) => {
    res.json({
      service: "Babu Billing API",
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
  app.use(express.static(clientDist, { index: false }));
}

/** Public bill link sent on WhatsApp: opens the bill PDF, no login. */
app.get("/b/:id", async (req, res, next) => {
  try {
    if (!billLinkOk(req.params.id, req.query.k)) {
      res.status(404).send("This bill link is not valid.");
      return;
    }
    const made = await accSalePdf(req.params.id);
    if (!made) {
      res.status(404).send("This bill was not found.");
      return;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${made.number}.pdf"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    res.send(made.pdf);
  } catch (error) {
    next(error);
  }
});

if (serveClient) {
  /** Customer website: its own page, separate from the billing app. */
  app.get(["/shop", "/shop/*"], async (req, res, next) => {
    try {
      const page = await shopPageHtml(req, clientDist);
      res.status(page.status).setHeader("Cache-Control", "no-cache").type("html").send(page.html);
    } catch (error) {
      next(error);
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

/**
 * Staff are marked present every day at 9 AM (India time). On start it also
 * fills any day missed while the server was down (a restart cancels the timer).
 */
function scheduleStaffAutoPresent() {
  const run = () => void runAutoPresent().catch((err) => console.error("[staff] auto present failed", err));
  run();
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const next = new Date(istNow);
  next.setUTCHours(AUTO_PRESENT_HOUR, 0, 5, 0);
  if (next <= istNow) next.setUTCDate(next.getUTCDate() + 1);
  setTimeout(() => {
    run();
    setInterval(run, 24 * 3600 * 1000).unref();
  }, next.getTime() - istNow.getTime()).unref();
}

async function start() {
  scheduleStaffAutoPresent();
  await seedFinanceCompanies();
  await seedUsers();
  // Main repair desk numbers become BMR-NX-…; must run before any new job is saved.
  const renamedJobs = await migrateRepairJobNumbers(prisma);
  if (renamedJobs > 0) {
    console.log(`[repairs] Renamed ${renamedJobs} job number(s) to the BMR-NX- series`);
  }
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
  startDailyReportScheduler();
  startRecycleBinPurge();
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`Babu Billing API running on http://localhost:${port}`);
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
