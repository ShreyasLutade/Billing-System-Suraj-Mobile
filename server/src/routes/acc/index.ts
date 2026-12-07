import { Router } from "express";
import { requireAdmin } from "../../middleware/auth";
import { accCatalogRouter } from "./catalog";
import { accSalesRouter } from "./sales";
import { accCustomersRouter } from "./customers";
import { accSuppliersRouter } from "./suppliers";
import { accAnalyticsRouter } from "./analytics";
import { accBoxesRouter } from "./boxes";
import { accLoansRouter } from "./loans";

/** Accessories shop API (/api/acc). Mounted behind requireAccessories. */
export const accRouter = Router();

accRouter.use(accCatalogRouter);
accRouter.use(accSalesRouter);
accRouter.use(accCustomersRouter);
accRouter.use(accSuppliersRouter);
accRouter.use(accBoxesRouter);
accRouter.use("/analytics", requireAdmin);
// Loans are the owner's own: admin only.
accRouter.use("/loans", requireAdmin);
accRouter.use(accLoansRouter);
accRouter.use(accAnalyticsRouter);
