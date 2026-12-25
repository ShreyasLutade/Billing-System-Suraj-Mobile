import { Router } from "express";
import { z } from "zod";
import type { ShopOrder } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { shopCatalog, wholesaleCatalog } from "../services/shopCatalog";
import { isWholesaleCode } from "../services/shopLink";

type Line = { kind: "m" | "a"; id: string; name: string; detail: string; qty: number; price: number | null };

const gb = (v: string) => (/^\d+$/.test(v) ? `${v} GB` : v);
const orderNo = (id: number) => `BM-${1000 + id}`;

/** 9876543210 from "+91 98765 43210", "098765…"; empty when it isn't an Indian mobile number. */
function mobileNumber(raw: string) {
  const digits = raw.replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : "";
}

const text = (max: number) => z.string().trim().max(max);
const orderSchema = z.object({
  token: z.string().regex(/^[\w-]{16,64}$/),
  name: text(80).min(2, "Enter your name"),
  phone: text(20).refine((v) => mobileNumber(v) !== "", "Enter a 10-digit mobile number").transform(mobileNumber),
  address: text(600).min(8, "Enter your full address"),
  note: text(300).default(""),
  wholesaleCode: text(64).optional(),
  /** What the customer saw; if our prices have moved since, they check again first. */
  total: z.number().finite(),
  lines: z
    .array(z.object({ kind: z.enum(["m", "a"]), id: text(40), qty: z.number().int().min(1).max(9999) }))
    .min(1, "Your cart is empty")
    .max(60, "That's too many different items for one order. Please call us."),
});

/**
 * Open to anyone, so it is limited: per phone number from the database, and
 * overall in memory. (The visitor's address is not trusted: it can be faked.)
 */
const PER_PHONE_HOUR = 6;
const ALL_PER_MINUTE = 30;
let recent: number[] = [];

/** Public: place an order. */
export const publicOrdersRouter = Router();

publicOrdersRouter.post("/", async (req, res, next) => {
  try {
    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      res.status(400).json({ error: issue.message, field: String(issue.path[0] ?? "") });
      return;
    }
    const { wholesaleCode, lines: wanted, total: seen, ...who } = parsed.data;

    const done = await prisma.shopOrder.findUnique({ where: { token: who.token }, select: { id: true } });
    if (done) {
      res.json({ data: { number: orderNo(done.id) } });
      return;
    }

    const now = Date.now();
    recent = recent.filter((t) => now - t < 60_000);
    const fromPhone = await prisma.shopOrder.count({ where: { phone: who.phone, createdAt: { gt: new Date(now - 3_600_000) } } });
    if (recent.length >= ALL_PER_MINUTE || fromPhone >= PER_PHONE_HOUR) {
      const error =
        fromPhone >= PER_PHONE_HOUR
          ? "We already have your orders. Please call the shop to add more."
          : "We're getting a lot of orders right now. Try again in a minute, or call the shop.";
      res.status(429).json({ error });
      return;
    }
    recent.push(now);

    const wholesale = wholesaleCode !== undefined;
    if (wholesale && !(await isWholesaleCode(wholesaleCode))) {
      res.status(403).json({ error: "This wholesale link is no longer active. Ask us for the new one." });
      return;
    }

    // Names and prices always come from our stock, never from the request.
    const catalog = wholesale ? await wholesaleCatalog() : await shopCatalog();
    const lines: Line[] = [];
    const gone: string[] = [];
    for (const { kind, id, qty } of wanted) {
      if (lines.some((l) => l.id === id)) continue;
      if (kind === "m") {
        const p = catalog.phones.find((x) => x.id === id);
        if (!p) gone.push(id);
        else
          lines.push({
            kind,
            id,
            name: p.name,
            detail: [p.condition === "new" ? "New" : "Old", p.ram && `${gb(p.ram)} RAM`, gb(p.storage), p.color].filter(Boolean).join(" · "),
            qty: p.lastOne ? 1 : qty,
            price: null,
          });
      } else {
        const i = catalog.items.find((x) => x.id === id);
        if (!i) gone.push(id);
        else lines.push({ kind, id, name: i.name, detail: [i.brand, i.type, i.color].filter(Boolean).join(" · "), qty, price: i.price });
      }
    }
    if (gone.length) {
      res.status(409).json({ error: "Something in your order was just sold. Please check the list and order again.", gone });
      return;
    }

    const total = lines.reduce((sum, l) => sum + (l.price ?? 0) * l.qty, 0);
    if (Math.abs(total - seen) > 0.5) {
      res.status(409).json({ error: "A price in your order changed just now. Please check the new total and order again." });
      return;
    }

    const order = await prisma.shopOrder.create({
      data: {
        ...who,
        wholesale,
        lines: JSON.stringify(lines),
        total,
      },
      select: { id: true },
    }).catch(async (error) => {
      // Two taps landed together: the other one saved it.
      const twin = await prisma.shopOrder.findUnique({ where: { token: who.token }, select: { id: true } });
      if (twin) return twin;
      throw error;
    });
    res.status(201).json({ data: { number: orderNo(order.id) } });
  } catch (error) {
    next(error);
  }
});

/** Admin: see orders and move them along. */
export const shopOrdersRouter = Router();

const STATUSES = ["NEW", "CONFIRMED", "DONE", "CANCELLED"] as const;
const PAGE = 40;

/** Orders as the admin sees them, each product with its photo if it has one. */
async function present(rows: ShopOrder[]) {
  const orders = rows.map(({ token: _token, lines, ...order }) => ({ ...order, number: orderNo(order.id), lines: JSON.parse(lines) as Line[] }));
  const refIds = [...new Set(orders.flatMap((o) => o.lines.map((l) => l.id)))];
  const photos = await prisma.shopPhoto.findMany({ where: { refId: { in: refIds } }, orderBy: { slot: "desc" }, select: { id: true, refId: true } });
  const first = new Map(photos.map((p) => [p.refId, p.id]));
  return orders.map((o) => ({ ...o, lines: o.lines.map((l) => ({ ...l, photo: first.get(l.id) ?? null })) }));
}

shopOrdersRouter.get("/new-count", async (_req, res, next) => {
  try {
    res.json({ data: { count: await prisma.shopOrder.count({ where: { status: "NEW" } }) } });
  } catch (error) {
    next(error);
  }
});

shopOrdersRouter.get("/", async (req, res, next) => {
  try {
    const status = STATUSES.find((s) => s === req.query.status);
    const before = Number(req.query.before) || undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 60) : "";
    const digits = q.replace(/\D/g, "");
    const asOrder = /^(bm\s*-?\s*)?\d{4,7}$/i.test(q) ? Number(digits) - 1000 : 0;
    const search = q
      ? {
          OR: [
            { name: { contains: q } },
            { address: { contains: q } },
            { lines: { contains: q } },
            ...(digits.length >= 4 ? [{ phone: { contains: digits.replace(/^91(?=\d{10}$)/, "") } }] : []),
            ...(asOrder > 0 ? [{ id: asOrder }] : []),
          ],
        }
      : {};
    const [rows, counts] = await Promise.all([
      prisma.shopOrder.findMany({
        where: { ...search, ...(status ? { status } : {}), ...(before ? { id: { lt: before } } : {}) },
        orderBy: { id: "desc" },
        take: PAGE + 1,
      }),
      prisma.shopOrder.groupBy({ by: ["status"], where: search, _count: true }),
    ]);
    res.json({
      data: {
        orders: await present(rows.slice(0, PAGE)),
        counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
        more: rows.length > PAGE,
      },
    });
  } catch (error) {
    next(error);
  }
});

shopOrdersRouter.get("/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const order = Number.isInteger(id) ? await prisma.shopOrder.findUnique({ where: { id } }) : null;
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const before = await prisma.shopOrder.count({ where: { phone: order.phone, id: { lt: id } } });
    res.json({ data: { ...(await present([order]))[0], ordersBefore: before } });
  } catch (error) {
    next(error);
  }
});

shopOrdersRouter.patch("/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = STATUSES.find((s) => s === req.body?.status);
    if (!Number.isInteger(id) || !status) {
      res.status(400).json({ error: "Unknown order or status" });
      return;
    }
    const { count } = await prisma.shopOrder.updateMany({ where: { id }, data: { status, updatedByName: req.user?.name ?? null } });
    if (!count) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    res.json({ data: { ok: true } });
  } catch (error) {
    next(error);
  }
});
