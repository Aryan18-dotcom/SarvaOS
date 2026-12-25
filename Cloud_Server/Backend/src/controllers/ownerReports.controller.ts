import type { Request, Response } from "express";
import mongoose from "mongoose";
import { Restaurant } from "../models/Restaurant.model";
import { Branch } from "../models/Branch.model";
import { Order } from "../models/Order.model";
import { Menu } from "../models/menu.model";
import { Expense } from "../models/Expense.model";
import { Recipe } from "../models/Recipe.model";
import { InventoryItem } from "../models/Inventory.model";
import { PrepItem } from "../models/PrepItmes.model";

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

function parseDateRange(req: Request) {
    const rawTo = req.query.to ? new Date(String(req.query.to)) : new Date();
    const to = Number.isNaN(rawTo.getTime()) ? new Date() : rawTo;
    to.setHours(23, 59, 59, 999);

    const rawFrom = req.query.from
        ? new Date(String(req.query.from))
        : new Date(to.getTime() - 29 * 24 * 60 * 60 * 1000);
    const from = Number.isNaN(rawFrom.getTime())
        ? new Date(to.getTime() - 29 * 24 * 60 * 60 * 1000)
        : rawFrom;
    from.setHours(0, 0, 0, 0);

    return { from, to };
}

async function resolveScope(req: Request) {
    const ownerId = (req as any).auth?.subjectId || (req as any).user?.id;
    const requestedRestId = String(req.query.restaurantId || "").trim();
    const branchParam = String(req.query.branchId || "all").trim();

    const restaurants = await Restaurant.find(ownerId ? { ownerId } : {})
        .select("_id name")
        .lean();

    if (!restaurants.length) {
        return null;
    }

    const activeRestaurant =
        restaurants.find((r: any) => String(r._id) === requestedRestId) ?? restaurants[0];

    const branches = await Branch.find({ restaurantId: activeRestaurant._id })
        .select("_id name")
        .lean();

    const branchMap = new Map<string, string>();
    for (const b of branches as any[]) branchMap.set(String(b._id), b.name);

    const isCombined = !branchParam || branchParam === "all";
    const branchIds = isCombined
        ? branches.map((b: any) => b._id)
        : branches
            .filter((b: any) => String(b._id) === branchParam)
            .map((b: any) => b._id);

    return {
        restaurants,
        activeRestaurant,
        branches,
        branchMap,
        isCombined,
        branchIds,
        selectedBranchId: isCombined ? "all" : branchParam,
    };
}

function buildOrderMatch(
    branchIds: mongoose.Types.ObjectId[],
    from: Date,
    to: Date,
    includeDiscarded = false
) {
    const match: Record<string, any> = {
        branchId: { $in: branchIds },
        createdAt: { $gte: from, $lte: to },
    };
    if (!includeDiscarded) {
        match.status = { $ne: "DISCARDED" };
        match.isHidden = { $ne: true };
    }
    return match;
}

/**
 * Builds a lookup for Recipe estimatedCost keyed by:
 *   `${branchId}:${menuItemId}:${variantName}`
 * and calculates daily & total COGS across a set of orders.
 */
const REPORT_UNIT_FACTOR: Record<string, { family: string; factor: number }> = {
    gm: { family: "WEIGHT", factor: 1 },
    kg: { family: "WEIGHT", factor: 1000 },
    ml: { family: "VOLUME", factor: 1 },
    ltr: { family: "VOLUME", factor: 1000 },
};

function convertReportUnit(qty: number, from: string, to: string): number {
    const f = String(from || "").toLowerCase();
    const t = String(to || "").toLowerCase();
    if (f === t) return qty;
    const fm = REPORT_UNIT_FACTOR[f];
    const tm = REPORT_UNIT_FACTOR[t];
    if (!fm || !tm || fm.family !== tm.family) return qty;
    return (qty * fm.factor) / tm.factor;
}

async function computeCogsForOrders(
    branchIds: mongoose.Types.ObjectId[],
    orders: any[]
): Promise<{
    totalCogs: number;
    cogsByDay: Map<string, number>;
    ordersByDay: Map<string, any[]>;
}> {
    const cogsByDay = new Map<string, number>();
    const ordersByDay = new Map<string, any[]>();
    if (!orders.length) {
        return { totalCogs: 0, cogsByDay, ordersByDay };
    }

    const [recipes, inventoryItems, prepItems] = await Promise.all([
        Recipe.find({ branchId: { $in: branchIds } })
            .select("branchId menuItemId variantName estimatedCost ingredients prepItems")
            .lean(),
        InventoryItem.find({ branchId: { $in: branchIds } })
            .select("_id name unit costPerUnit")
            .lean(),
        PrepItem.find({ branchId: { $in: branchIds } })
            .select("_id name yieldQty yieldUnit estimatedBatchCost")
            .lean(),
    ]);

    const invMap = new Map<string, any>();
    for (const inv of inventoryItems as any[]) {
        invMap.set(String(inv._id), inv);
    }

    const prepMap = new Map<string, any>();
    for (const prep of prepItems as any[]) {
        prepMap.set(String(prep._id), prep);
    }

    const recipeMap = new Map<string, any>();
    for (const r of recipes as any[]) {
        const bId = String(r.branchId);
        const mId = String(r.menuItemId);
        const vName = String(r.variantName || "").trim().toLowerCase();
        recipeMap.set(`${bId}:${mId}:${vName}`, r);
    }

    let totalCogs = 0;

    for (const order of orders) {
        const bId = String(order.branchId);
        const dateKey = new Date(order.createdAt).toISOString().slice(0, 10);
        let orderCogs = 0;
        const itemBreakdown: any[] = [];

        for (const item of Array.isArray(order.items) ? order.items : []) {
            const qty = Number(item.quantity) || 0;
            const mId = String(item.productId || "");
            const vName = String(item.variantName || "").trim().toLowerCase();
            const itemTotal = round2(
                Number(item.total) || (Number(item.unitPrice) || 0) * qty
            );

            // Exact variant recipe first, then fallback to base recipe
            let recipe = recipeMap.get(`${bId}:${mId}:${vName}`);
            if (!recipe && vName) {
                recipe = recipeMap.get(`${bId}:${mId}:`);
            }

            const hasRecipe = Boolean(recipe);
            const ingredientsUsed: any[] = [];
            let computedLineCogs = 0;

            if (recipe) {
                // 1. Raw inventory ingredients
                for (const ing of Array.isArray(recipe.ingredients) ? recipe.ingredients : []) {
                    const invDoc = invMap.get(String(ing.inventoryItemId));
                    const totalQty = Math.round((Number(ing.quantity) || 0) * qty * 1000) / 1000;
                    const unit = ing.unit || invDoc?.unit || "pcs";
                    let lineIngCost = 0;

                    if (invDoc) {
                        const qtyInStockUnit = convertReportUnit(
                            totalQty,
                            unit,
                            invDoc.unit || unit
                        );
                        lineIngCost = round2(qtyInStockUnit * (Number(invDoc.costPerUnit) || 0));
                    }

                    computedLineCogs += lineIngCost;
                    ingredientsUsed.push({
                        name: ing.name || invDoc?.name || "Ingredient",
                        quantity: totalQty,
                        unit,
                        cost: lineIngCost,
                        isPrep: false,
                    });
                }

                // 2. In-house prep items (sauces, mixes)
                for (const p of Array.isArray(recipe.prepItems) ? recipe.prepItems : []) {
                    const prepDoc = prepMap.get(String(p.prepItemId));
                    const totalQty = Math.round((Number(p.quantity) || 0) * qty * 1000) / 1000;
                    const unit = p.unit || prepDoc?.yieldUnit || "ml";
                    let linePrepCost = 0;

                    if (prepDoc && Number(prepDoc.yieldQty) > 0) {
                        const qtyInYieldUnit = convertReportUnit(
                            totalQty,
                            unit,
                            prepDoc.yieldUnit || unit
                        );
                        const costPerUnit =
                            (Number(prepDoc.estimatedBatchCost) || 0) / Number(prepDoc.yieldQty);
                        linePrepCost = round2(qtyInYieldUnit * costPerUnit);
                    }

                    computedLineCogs += linePrepCost;
                    ingredientsUsed.push({
                        name: p.name || prepDoc?.name || "In-House Prep",
                        quantity: totalQty,
                        unit,
                        cost: linePrepCost,
                        isPrep: true,
                    });
                }
            }

            const itemCogs = hasRecipe
                ? round2(computedLineCogs > 0 ? computedLineCogs : (Number(recipe.estimatedCost) || 0) * qty)
                : 0;
            const resolvedUnitCost = qty > 0 ? round2(itemCogs / qty) : round2(Number(recipe?.estimatedCost) || 0);
            const itemProfit = round2(itemTotal - itemCogs);

            orderCogs += itemCogs;
            itemBreakdown.push({
                name: item.name || "Item",
                variantName: item.variantName || "",
                quantity: qty,
                unitPrice: round2(Number(item.unitPrice) || 0),
                total: itemTotal,
                unitCost: resolvedUnitCost,
                cogs: itemCogs,
                profit: itemProfit,
                hasRecipe,
                ingredientsUsed,
            });
        }

        const orderTotal = round2(Number(order.grandTotal) || 0);
        const orderCogsRounded = round2(orderCogs);
        const orderProfit = round2(orderTotal - orderCogsRounded);

        totalCogs += orderCogsRounded;
        cogsByDay.set(dateKey, round2((cogsByDay.get(dateKey) ?? 0) + orderCogsRounded));

        const list = ordersByDay.get(dateKey) ?? [];
        list.push({
            id: String(order._id || order.localId),
            tokenNumber: Number(order.tokenNumber) || 0,
            customerName: order.customerName || "Walk-in",
            paymentMode: order.paymentMode || "CASH",
            createdAt: order.createdAt,
            grandTotal: orderTotal,
            cogs: orderCogsRounded,
            profit: orderProfit,
            items: itemBreakdown,
        });
        ordersByDay.set(dateKey, list);
    }

    return { totalCogs: round2(totalCogs), cogsByDay, ordersByDay };
}

/** GET /api/v1/owner/reports/meta */
export async function getReportMeta(req: Request, res: Response) {
    try {
        const scope = await resolveScope(req);
        if (!scope) {
            return res.status(200).json({
                success: true,
                data: { restaurants: [], branches: [] },
            });
        }
        return res.status(200).json({
            success: true,
            data: {
                activeRestaurantId: scope.activeRestaurant._id,
                restaurants: scope.restaurants,
                branches: scope.branches,
            },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err instanceof Error ? err.message : "Failed to load report metadata",
        });
    }
}

/** GET /api/v1/owner/reports/order-history */
export async function getOrderHistoryReport(req: Request, res: Response) {
    try {
        const scope = await resolveScope(req);
        if (!scope || !scope.branchIds.length) {
            return res.status(200).json({ success: true, data: { orders: [], total: 0 } });
        }
        const { from, to } = parseDateRange(req);
        const includeDiscarded = String(req.query.includeDiscarded) === "true";
        const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 50));

        const match = buildOrderMatch(scope.branchIds, from, to, includeDiscarded);
        const orders = await Order.find(match)
            .sort({ createdAt: -1 })
            .limit(limit)
            .lean();

        const enriched = orders.map((o: any) => ({
            ...o,
            branchName: scope.branchMap.get(String(o.branchId)) || "Branch",
        }));

        return res.status(200).json({
            success: true,
            data: { orders: enriched, total: enriched.length, isCombined: scope.isCombined },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err instanceof Error ? err.message : "Failed to load order history",
        });
    }
}

/** GET /api/v1/owner/reports/payments */
export async function getOrderPaymentsReport(req: Request, res: Response) {
    try {
        const scope = await resolveScope(req);
        if (!scope || !scope.branchIds.length) {
            return res.status(200).json({ success: true, data: { summary: [], byBranch: [] } });
        }
        const { from, to } = parseDateRange(req);
        const match = buildOrderMatch(scope.branchIds, from, to);

        const [summary, byBranch] = await Promise.all([
            Order.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: "$paymentMode",
                        orders: { $sum: 1 },
                        amount: { $sum: "$grandTotal" },
                    },
                },
                { $sort: { amount: -1 } },
            ]),
            Order.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: { branchId: "$branchId", paymentMode: "$paymentMode" },
                        orders: { $sum: 1 },
                        amount: { $sum: "$grandTotal" },
                    },
                },
            ]),
        ]);

        return res.status(200).json({
            success: true,
            data: {
                isCombined: scope.isCombined,
                summary: summary.map((s: any) => ({
                    paymentMode: s._id || "UNKNOWN",
                    orders: s.orders,
                    amount: round2(s.amount),
                })),
                byBranch: byBranch.map((b: any) => ({
                    branchId: String(b._id.branchId),
                    branchName: scope.branchMap.get(String(b._id.branchId)) || "Branch",
                    paymentMode: b._id.paymentMode || "UNKNOWN",
                    orders: b.orders,
                    amount: round2(b.amount),
                })),
            },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err instanceof Error ? err.message : "Failed to load payments report",
        });
    }
}

/** GET /api/v1/owner/reports/best-sellers */
export async function getBestSellersReport(req: Request, res: Response) {
    try {
        const scope = await resolveScope(req);
        if (!scope || !scope.branchIds.length) {
            return res.status(200).json({ success: true, data: { items: [] } });
        }
        const { from, to } = parseDateRange(req);
        const match = buildOrderMatch(scope.branchIds, from, to);

        const rows = await Order.aggregate([
            { $match: match },
            { $unwind: "$items" },
            {
                $group: {
                    _id: scope.isCombined
                        ? { branchId: "$branchId", productId: "$items.productId" }
                        : { productId: "$items.productId" },
                    name: { $first: { $arrayElemAt: [{ $split: ["$items.name", " ("] }, 0] } },
                    quantitySold: { $sum: "$items.quantity" },
                    revenue: { $sum: "$items.total" },
                    ordersCount: { $sum: 1 },
                },
            },
            { $sort: { quantitySold: -1, revenue: -1 } },
            { $limit: 50 },
        ]);

        return res.status(200).json({
            success: true,
            data: {
                isCombined: scope.isCombined,
                items: rows.map((r: any) => ({
                    productId: String(r._id.productId || ""),
                    name: r.name || "Item",
                    branchId: r._id.branchId ? String(r._id.branchId) : scope.selectedBranchId,
                    branchName: r._id.branchId
                        ? scope.branchMap.get(String(r._id.branchId)) || "Branch"
                        : scope.branchMap.get(scope.selectedBranchId) || "Selected Branch",
                    quantitySold: r.quantitySold,
                    revenue: round2(r.revenue),
                    ordersCount: r.ordersCount,
                })),
            },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err instanceof Error ? err.message : "Failed to load best-sellers",
        });
    }
}

/** GET /api/v1/owner/reports/item-velocity  (Hot / Slow / Not Sold Recently) */
export async function getItemVelocityReport(req: Request, res: Response) {
    try {
        const scope = await resolveScope(req);
        if (!scope || !scope.branchIds.length) {
            return res.status(200).json({
                success: true,
                data: { hot: [], slow: [], notSold: [] },
            });
        }
        const { from, to } = parseDateRange(req);
        const match = buildOrderMatch(scope.branchIds, from, to);

        const [soldAgg, menuRows] = await Promise.all([
            Order.aggregate([
                { $match: match },
                { $unwind: "$items" },
                {
                    $group: {
                        _id: {
                            branchId: "$branchId",
                            productId: "$items.productId",
                        },
                        name: { $first: { $arrayElemAt: [{ $split: ["$items.name", " ("] }, 0] } },
                        quantitySold: { $sum: "$items.quantity" },
                        revenue: { $sum: "$items.total" },
                        lastSoldAt: { $max: "$createdAt" },
                    },
                },
                { $sort: { quantitySold: -1, revenue: -1 } },
            ]),
            Menu.find({
                branchId: { $in: scope.branchIds },
                isAvailable: true,
            })
                .populate({ path: "itemId", match: { isActive: true }, select: "name price" })
                .lean(),
        ]);

        const soldKeys = new Set<string>();
        const soldList = soldAgg.map((r: any) => {
            const bId = String(r._id.branchId);
            const pId = String(r._id.productId || "");
            const baseName = String(r.name || "Item");
            if (pId) soldKeys.add(`${bId}:${pId}`);
            soldKeys.add(`${bId}:${baseName.toLowerCase()}`);

            return {
                productId: pId,
                name: baseName,
                branchId: bId,
                branchName: scope.branchMap.get(bId) || "Branch",
                quantitySold: r.quantitySold,
                revenue: round2(r.revenue),
                lastSoldAt: r.lastSoldAt,
            };
        });

        const half = Math.ceil(soldList.length / 2);
        const hot = soldList.slice(0, Math.min(15, half));
        const hotIds = new Set(hot.map((h: any) => `${h.branchId}:${h.productId || h.name}`));
        const slow = [...soldList]
            .filter((item: any) => !hotIds.has(`${item.branchId}:${item.productId || item.name}`))
            .sort((a: any, b: any) => a.quantitySold - b.quantitySold)
            .slice(0, 15);

        const notSold = menuRows
            .filter((row: any) => {
                if (!row.itemId) return false;
                const bId = String(row.branchId);
                const item = row.itemId;
                return (
                    !soldKeys.has(`${bId}:${String(item._id)}`) &&
                    !soldKeys.has(`${bId}:${String(item.name || "").toLowerCase()}`)
                );
            })
            .map((row: any) => ({
                productId: String(row.itemId._id),
                name: row.itemId.name,
                branchId: String(row.branchId),
                branchName: scope.branchMap.get(String(row.branchId)) || "Branch",
                price: Number(row.itemId.price) || 0,
            }));

        return res.status(200).json({
            success: true,
            data: {
                isCombined: scope.isCombined,
                hot,
                slow,
                notSold,
            },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err instanceof Error ? err.message : "Failed to load item velocity",
        });
    }
}

/** GET /api/v1/owner/reports/sales-expenses */
export async function getSalesExpensesReport(req: Request, res: Response) {
    try {
        const scope = await resolveScope(req);
        if (!scope || !scope.branchIds.length) {
            return res.status(200).json({
                success: true,
                data: {
                    totals: { sales: 0, cogs: 0, expenses: 0, totalCost: 0, net: 0 },
                    timeline: [],
                },
            });
        }
        const { from, to } = parseDateRange(req);
        const match = buildOrderMatch(scope.branchIds, from, to);

        const [salesByDay, rawOrders] = await Promise.all([
            Order.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
                        sales: { $sum: "$grandTotal" },
                        orders: { $sum: 1 },
                    },
                },
                { $sort: { _id: 1 } },
            ]),
            Order.find(match)
                .select("branchId localId tokenNumber customerName paymentMode grandTotal createdAt items")
                .sort({ createdAt: -1 })
                .lean(),
        ]);

        const { totalCogs, cogsByDay, ordersByDay } = await computeCogsForOrders(
            scope.branchIds,
            rawOrders
        );

        let expensesByDay: Array<{ _id: string; expenses: number }> = [];
        try {
            expensesByDay = await Expense.aggregate([
                {
                    $match: {
                        branchId: { $in: scope.branchIds },
                        date: { $gte: from, $lte: to },
                    },
                },
                {
                    $group: {
                        _id: { $dateToString: { format: "%Y-%m-%d", date: "$date" } },
                        expenses: { $sum: "$amount" },
                    },
                },
            ]);
        } catch {
            expensesByDay = [];
        }

        const dayMap = new Map<
            string,
            {
                date: string;
                sales: number;
                cogs: number;
                expenses: number;
                orders: number;
                orderDetails: any[];
            }
        >();

        for (const s of salesByDay as any[]) {
            dayMap.set(s._id, {
                date: s._id,
                sales: round2(s.sales),
                cogs: round2(cogsByDay.get(s._id) ?? 0),
                expenses: 0,
                orders: s.orders,
                orderDetails: ordersByDay.get(s._id) ?? [],
            });
        }
        for (const [dateKey, dayCogs] of cogsByDay.entries()) {
            const existing = dayMap.get(dateKey) ?? {
                date: dateKey,
                sales: 0,
                cogs: 0,
                expenses: 0,
                orders: 0,
                orderDetails: ordersByDay.get(dateKey) ?? [],
            };
            existing.cogs = round2(dayCogs);
            existing.orderDetails = ordersByDay.get(dateKey) ?? [];
            dayMap.set(dateKey, existing);
        }
        for (const e of expensesByDay as any[]) {
            const existing = dayMap.get(e._id) ?? {
                date: e._id,
                sales: 0,
                cogs: 0,
                expenses: 0,
                orders: 0,
                orderDetails: [],
            };
            existing.expenses = round2(e.expenses);
            dayMap.set(e._id, existing);
        }

        const timeline = Array.from(dayMap.values()).sort((a: any, b: any) =>
            a.date.localeCompare(b.date)
        );
        const totalSales = round2(timeline.reduce((s: number, d: any) => s + d.sales, 0));
        const totalExpenses = round2(timeline.reduce((s: number, d: any) => s + d.expenses, 0));
        const totalCost = round2(totalCogs + totalExpenses);

        return res.status(200).json({
            success: true,
            data: {
                isCombined: scope.isCombined,
                totals: {
                    sales: totalSales,
                    cogs: totalCogs,
                    expenses: totalExpenses,
                    totalCost,
                    net: round2(totalSales - totalCost),
                },
                timeline,
            },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err instanceof Error ? err.message : "Failed to load sales vs expenses",
        });
    }
}

/** GET /api/v1/owner/reports/tax  (Item-wise & Total Tax) */
export async function getTaxReport(req: Request, res: Response) {
    try {
        const scope = await resolveScope(req);
        if (!scope || !scope.branchIds.length) {
            return res.status(200).json({
                success: true,
                data: {
                    totals: { subtotal: 0, discountAmount: 0, taxAmount: 0, grandTotal: 0 },
                    items: [],
                },
            });
        }
        const { from, to } = parseDateRange(req);
        const match = buildOrderMatch(scope.branchIds, from, to);

        const [totalsAgg, itemTaxAgg] = await Promise.all([
            Order.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: null,
                        subtotal: { $sum: "$subtotal" },
                        taxAmount: { $sum: "$taxAmount" },
                        grandTotal: { $sum: "$grandTotal" },
                        discountAmount: { $sum: "$discountAmount" },
                    },
                },
            ]),
            Order.aggregate([
                { $match: match },
                { $unwind: "$items" },
                {
                    $group: {
                        _id: scope.isCombined
                            ? { branchId: "$branchId", productId: "$items.productId", name: "$items.name" }
                            : { productId: "$items.productId", name: "$items.name" },
                        name: { $first: "$items.name" },
                        quantitySold: { $sum: "$items.quantity" },
                        taxableValue: { $sum: "$items.total" },
                        orderTaxSum: { $sum: { $ifNull: ["$items.taxAmount", 0] } },
                        taxPercent: { $first: { $ifNull: ["$items.taxPercent", 5] } },
                    },
                },
                { $sort: { taxableValue: -1 } },
            ]),
        ]);

        const items = itemTaxAgg.map((i: any) => {
            const taxableValue = round2(i.taxableValue);
            const rawTax = round2(i.orderTaxSum);
            const fallbackTax = round2((taxableValue * (Number(i.taxPercent) || 0)) / 100);
            const taxAmount = rawTax > 0 ? rawTax : fallbackTax;

            return {
                productId: String(i._id.productId || ""),
                name: i.name || "Item",
                branchName: i._id.branchId
                    ? scope.branchMap.get(String(i._id.branchId)) || "Branch"
                    : scope.branchMap.get(scope.selectedBranchId) || "Selected Branch",
                quantitySold: i.quantitySold,
                taxableValue,
                taxAmount,
            };
        });

        const t = totalsAgg[0] ?? {
            subtotal: 0,
            taxAmount: 0,
            grandTotal: 0,
            discountAmount: 0,
        };

        const computedTaxTotal = round2(
            items.reduce((sum: number, item: any) => sum + item.taxAmount, 0)
        );
        const finalTaxAmount = t.taxAmount > 0 ? round2(t.taxAmount) : computedTaxTotal;
        const finalGrandTotal =
            t.taxAmount > 0 ? round2(t.grandTotal) : round2(t.subtotal - t.discountAmount + finalTaxAmount);

        return res.status(200).json({
            success: true,
            data: {
                isCombined: scope.isCombined,
                totals: {
                    subtotal: round2(t.subtotal),
                    discountAmount: round2(t.discountAmount),
                    taxAmount: finalTaxAmount,
                    grandTotal: finalGrandTotal,
                },
                items,
            },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err instanceof Error ? err.message : "Failed to load tax report",
        });
    }
}

/** GET /api/v1/owner/reports/pnl */
export async function getPnlReport(req: Request, res: Response) {
    try {
        const scope = await resolveScope(req);
        if (!scope || !scope.branchIds.length) {
            return res.status(200).json({
                success: true,
                data: {
                    orders: 0,
                    grossSales: 0,
                    discounts: 0,
                    tax: 0,
                    netRevenue: 0,
                    cogs: 0,
                    expenses: 0,
                    totalCost: 0,
                    netProfit: 0,
                },
            });
        }
        const { from, to } = parseDateRange(req);
        const match = buildOrderMatch(scope.branchIds, from, to);

        const [salesAgg, rawOrders] = await Promise.all([
            Order.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: null,
                        grossSales: { $sum: "$subtotal" },
                        discounts: { $sum: "$discountAmount" },
                        tax: { $sum: "$taxAmount" },
                        netRevenue: { $sum: "$grandTotal" },
                        orders: { $sum: 1 },
                    },
                },
            ]),
            Order.find(match).select("branchId createdAt items").lean(),
        ]);

        const { totalCogs } = await computeCogsForOrders(scope.branchIds, rawOrders);

        let totalExpenses = 0;
        try {
            const expAgg = await Expense.aggregate([
                {
                    $match: {
                        branchId: { $in: scope.branchIds },
                        date: { $gte: from, $lte: to },
                    },
                },
                { $group: { _id: null, total: { $sum: "$amount" } } },
            ]);
            totalExpenses = expAgg[0]?.total ?? 0;
        } catch {
            totalExpenses = 0;
        }

        const s = salesAgg[0] ?? {
            grossSales: 0,
            discounts: 0,
            tax: 0,
            netRevenue: 0,
            orders: 0,
        };
        const totalCost = round2(totalCogs + totalExpenses);
        const netProfit = round2(s.netRevenue - s.tax - totalCost);

        return res.status(200).json({
            success: true,
            data: {
                isCombined: scope.isCombined,
                orders: s.orders,
                grossSales: round2(s.grossSales),
                discounts: round2(s.discounts),
                tax: round2(s.tax),
                netRevenue: round2(s.netRevenue),
                cogs: totalCogs,
                expenses: round2(totalExpenses),
                totalCost,
                netProfit,
            },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err instanceof Error ? err.message : "Failed to load P&L report",
        });
    }
}