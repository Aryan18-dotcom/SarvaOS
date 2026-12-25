"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import PortalShell from "@/components/PortalShell";
import FeatureGuard from "@/components/FeatureGuard";
import {
  ReportsScopeBar,
  useDefaultReportScope,
} from "@/components/ReportsScopeBar";
import { api } from "@/lib/api";

const money = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(n) || 0);

function getRowCogs(row: any): number {
  return Number(row?.cogs ?? row?.ingredientCost ?? row?.recipeCost ?? 0) || 0;
}

interface IngredientUsage {
  name: string;
  quantity: number;
  unit: string;
  cost: number;
  isPrep?: boolean;
}

interface OrderItemBreakdown {
  name: string;
  variantName?: string;
  quantity: number;
  unitPrice: number;
  total: number;
  unitCost: number;
  cogs: number;
  profit: number;
  hasRecipe?: boolean;
  ingredientsUsed?: IngredientUsage[];
}

interface OrderDetail {
  id: string;
  tokenNumber: number;
  customerName: string;
  paymentMode: string;
  createdAt?: string;
  grandTotal: number;
  cogs: number;
  profit: number;
  items: OrderItemBreakdown[];
}

export default function SalesExpensesReportPage() {
  const [scope, setScope] = useState(useDefaultReportScope);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  // FAQ-style expanded date row & selected order modal
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<OrderDetail | null>(null);

  useEffect(() => {
    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;
    setLoading(true);
    setExpandedDate(null);
    setSelectedOrder(null);
    const qs = new URLSearchParams({
      branchId: scope.branchId,
      from: scope.from,
      to: scope.to,
    }).toString();

    api(`/owner/reports/sales-expenses?${qs}`, {}, token)
      .then((res: any) => setData(res?.data || res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [scope]);

  // Close modal on Escape
  useEffect(() => {
    if (!selectedOrder) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedOrder(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedOrder]);

  const timeline = data?.timeline || [];
  const totalOrders = timeline.reduce(
    (sum: number, row: any) => sum + (Number(row.orders) || 0),
    0
  );

  const totalSales = Number(data?.totals?.sales) || 0;
  const totalExpenses = Number(data?.totals?.expenses) || 0;
  const totalCogs =
    Number(
      data?.totals?.cogs ??
        data?.totals?.ingredientCost ??
        data?.totals?.recipeCost
    ) || timeline.reduce((sum: number, row: any) => sum + getRowCogs(row), 0);

  const totalCost = totalExpenses + totalCogs;
  const netProfit = totalSales - totalCost;
  const marginPct =
    totalSales > 0 ? Math.round((netProfit / totalSales) * 1000) / 10 : 0;

  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Sales vs Expenses">
        <div className="topbar">
          <div>
            <div className="eyebrow">
              <Link href="/owner/reports" style={{ textDecoration: "none" }}>
                ← REPORTS
              </Link>
            </div>
            <h1 className="page-title">Sales vs Expenses</h1>
          </div>
        </div>

        <ReportsScopeBar scope={scope} onChange={setScope} />

        {loading ? (
          <div className="panel" style={{ padding: 20 }}>
            Loading report…
          </div>
        ) : (
          <>
            <div
              className="grid-2"
              style={{
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: 16,
                marginBottom: 16,
              }}
            >
              <div className="panel">
                <div className="eyebrow">TOTAL SALES</div>
                <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                  {money(totalSales)}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {totalOrders} order(s)
                </div>
              </div>

              <div className="panel">
                <div className="eyebrow">INGREDIENT COST (COGS)</div>
                <div
                  style={{
                    fontSize: 24,
                    fontWeight: 800,
                    marginTop: 6,
                    color: "#0369a1",
                  }}
                >
                  {money(totalCogs)}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Recipe &amp; prep cost
                </div>
              </div>

              <div className="panel">
                <div className="eyebrow">OTHER EXPENSES</div>
                <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                  {money(totalExpenses)}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Manual entries
                </div>
              </div>

              <div className="panel">
                <div className="eyebrow">NET PROFIT</div>
                <div
                  style={{
                    fontSize: 24,
                    fontWeight: 800,
                    marginTop: 6,
                    color: netProfit < 0 ? "#b91c1c" : "#15803d",
                  }}
                >
                  {money(netProfit)}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Margin: {marginPct}%
                </div>
              </div>
            </div>

            <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
              {timeline.length === 0 ? (
                <p className="muted" style={{ padding: 20, margin: 0 }}>
                  No records in this date range.
                </p>
              ) : (
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: 13,
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        borderBottom: "1px solid #edf0ed",
                        textAlign: "left",
                      }}
                    >
                      <th style={{ padding: "12px 16px" }}>Date</th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Orders
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Sales
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Ingredient Cost
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Other Expenses
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Total Cost
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Net Profit
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {timeline.map((row: any) => {
                      const daySales = Number(row.sales) || 0;
                      const dayCogs = getRowCogs(row);
                      const dayExp = Number(row.expenses) || 0;
                      const dayTotalCost = dayCogs + dayExp;
                      const dayNet = daySales - dayTotalCost;
                      const isExpanded = expandedDate === row.date;
                      const dayOrders: OrderDetail[] = Array.isArray(row.orderDetails)
                        ? row.orderDetails
                        : [];

                      return (
                        <Fragment key={row.date}>
                          <tr
                            onClick={() =>
                              setExpandedDate((prev) =>
                                prev === row.date ? null : row.date
                              )
                            }
                            style={{
                              borderTop: "1px solid #edf0ed",
                              cursor: "pointer",
                              background: isExpanded ? "#f8fafc" : "transparent",
                              transition: "background 0.15s ease",
                            }}
                          >
                            <td style={{ padding: "12px 16px", fontWeight: 600 }}>
                              <span
                                style={{
                                  display: "inline-block",
                                  width: 16,
                                  fontSize: 10,
                                  color: "#64748b",
                                  marginRight: 6,
                                  transform: isExpanded
                                    ? "rotate(90deg)"
                                    : "rotate(0deg)",
                                  transition: "transform 0.15s ease",
                                }}
                              >
                                ▶
                              </span>
                              {row.date}
                            </td>
                            <td
                              style={{ padding: "12px 16px", textAlign: "right" }}
                            >
                              {row.orders}
                            </td>
                            <td
                              style={{ padding: "12px 16px", textAlign: "right" }}
                            >
                              {money(daySales)}
                            </td>
                            <td
                              style={{
                                padding: "12px 16px",
                                textAlign: "right",
                                color: "#0369a1",
                                fontWeight: 600,
                              }}
                            >
                              {money(dayCogs)}
                            </td>
                            <td
                              style={{ padding: "12px 16px", textAlign: "right" }}
                            >
                              {money(dayExp)}
                            </td>
                            <td
                              style={{
                                padding: "12px 16px",
                                textAlign: "right",
                                fontWeight: 600,
                              }}
                            >
                              {money(dayTotalCost)}
                            </td>
                            <td
                              style={{
                                padding: "12px 16px",
                                textAlign: "right",
                                fontWeight: 700,
                                color: dayNet < 0 ? "#b91c1c" : "#15803d",
                              }}
                            >
                              {money(dayNet)}
                            </td>
                          </tr>

                          {/* FAQ-style expandable orders dropdown */}
                          {isExpanded && (
                            <tr style={{ background: "#f8fafc" }}>
                              <td
                                colSpan={7}
                                style={{
                                  padding: "12px 24px 16px",
                                  borderTop: "1px dashed #cbd5e1",
                                }}
                              >
                                {dayOrders.length === 0 ? (
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    No order breakdown available for {row.date}.
                                  </div>
                                ) : (
                                  <div style={{ display: "grid", gap: 8 }}>
                                    <div
                                      style={{
                                        fontSize: 11,
                                        fontWeight: 700,
                                        letterSpacing: "0.06em",
                                        color: "#64748b",
                                        marginBottom: 2,
                                      }}
                                    >
                                      ORDERS ON {row.date} — CLICK ANY ORDER FOR
                                      INGREDIENT &amp; COST BREAKDOWN
                                    </div>
                                    {dayOrders.map((ord) => (
                                      <button
                                        key={ord.id}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedOrder(ord);
                                        }}
                                        style={{
                                          width: "100%",
                                          display: "grid",
                                          gridTemplateColumns:
                                            "110px 1.2fr 90px 120px 120px 120px",
                                          gap: 10,
                                          alignItems: "center",
                                          textAlign: "left",
                                          padding: "10px 14px",
                                          borderRadius: 10,
                                          border: "1px solid #e2e8f0",
                                          background: "#ffffff",
                                          cursor: "pointer",
                                          fontSize: 13,
                                        }}
                                      >
                                        <span style={{ fontWeight: 700 }}>
                                          #{String(ord.tokenNumber).padStart(3, "0")}
                                        </span>
                                        <span
                                          style={{
                                            overflow: "hidden",
                                            textOverflow: "ellipsis",
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          {ord.customerName} ·{" "}
                                          <span className="muted">
                                            {ord.items.length} item(s)
                                          </span>
                                        </span>
                                        <span
                                          className="muted"
                                          style={{ fontSize: 12 }}
                                        >
                                          {ord.paymentMode}
                                        </span>
                                        <span style={{ textAlign: "right" }}>
                                          {money(ord.grandTotal)}
                                        </span>
                                        <span
                                          style={{
                                            textAlign: "right",
                                            color: "#0369a1",
                                            fontWeight: 600,
                                          }}
                                        >
                                          COGS: {money(ord.cogs)}
                                        </span>
                                        <span
                                          style={{
                                            textAlign: "right",
                                            fontWeight: 700,
                                            color:
                                              ord.profit < 0
                                                ? "#b91c1c"
                                                : "#15803d",
                                          }}
                                        >
                                          {money(ord.profit)}
                                        </span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr
                      style={{
                        borderTop: "2px solid #edf0ed",
                        fontWeight: 800,
                      }}
                    >
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        Total ({timeline.length} days)
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {totalOrders}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {money(totalSales)}
                      </td>
                      <td
                        style={{
                          padding: "12px 16px",
                          textAlign: "right",
                          color: "#0369a1",
                        }}
                      >
                        {money(totalCogs)}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {money(totalExpenses)}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {money(totalCost)}
                      </td>
                      <td
                        style={{
                          padding: "12px 16px",
                          textAlign: "right",
                          color: netProfit < 0 ? "#b91c1c" : "#15803d",
                        }}
                      >
                        {money(netProfit)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
          </>
        )}

        {/* Blurred Center Modal: Per-Item & Ingredient Cost Breakdown */}
        {selectedOrder && (
          <div
            onClick={() => setSelectedOrder(null)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 1000,
              backgroundColor: "rgba(15, 23, 42, 0.35)",
              backdropFilter: "blur(6px)",
              WebkitBackdropFilter: "blur(6px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 16,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxWidth: 700,
                maxHeight: "88vh",
                overflowY: "auto",
                background: "#ffffff",
                borderRadius: 16,
                boxShadow: "0 20px 50px rgba(15, 23, 42, 0.18)",
                border: "1px solid #edf0ed",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "18px 22px",
                  borderBottom: "1px solid #edf0ed",
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: "0.06em",
                      color: "#64748b",
                    }}
                  >
                    ORDER COST BREAKDOWN
                  </div>
                  <h2
                    style={{
                      margin: "2px 0 0",
                      fontSize: 18,
                      fontWeight: 800,
                    }}
                  >
                    Token #{String(selectedOrder.tokenNumber).padStart(3, "0")} ·{" "}
                    {selectedOrder.customerName}
                  </h2>
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                    {selectedOrder.paymentMode}
                    {selectedOrder.createdAt
                      ? ` · ${new Date(selectedOrder.createdAt).toLocaleString(
                          "en-IN"
                        )}`
                      : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  aria-label="Close"
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    border: "1px solid #e2e8f0",
                    background: "#f8fafc",
                    color: "#475569",
                    fontSize: 18,
                    lineHeight: 1,
                    cursor: "pointer",
                  }}
                >
                  ×
                </button>
              </div>

              <div style={{ padding: 22, display: "grid", gap: 16 }}>
                {selectedOrder.items.map((item, idx) => {
                  const usedList = Array.isArray(item.ingredientsUsed)
                    ? item.ingredientsUsed
                    : [];

                  return (
                    <div
                      key={`${item.name}-${idx}`}
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: 12,
                        overflow: "hidden",
                        background: "#ffffff",
                      }}
                    >
                      {/* Menu Item Header */}
                      <div
                        style={{
                          padding: "12px 16px",
                          background: "#f8fafc",
                          borderBottom: "1px solid #e2e8f0",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 8,
                        }}
                      >
                        <div>
                          <span style={{ fontWeight: 700, fontSize: 14 }}>
                            {item.quantity} × {item.name}
                          </span>
                          {!item.hasRecipe && (
                            <span
                              style={{
                                marginLeft: 8,
                                fontSize: 10,
                                fontWeight: 700,
                                padding: "2px 7px",
                                borderRadius: 999,
                                background: "#fef3c7",
                                color: "#92400e",
                              }}
                            >
                              No Recipe
                            </span>
                          )}
                          <div
                            className="muted"
                            style={{ fontSize: 12, marginTop: 2 }}
                          >
                            Sale: <b>{money(item.total)}</b> ({money(item.unitPrice)}
                            /unit) · Unit COGS:{" "}
                            <b style={{ color: "#0369a1" }}>
                              {money(item.unitCost)}
                            </b>
                          </div>
                        </div>

                        <div style={{ textAlign: "right", fontSize: 12 }}>
                          <div>
                            Item COGS:{" "}
                            <b style={{ color: "#0369a1", fontSize: 13 }}>
                              {money(item.cogs)}
                            </b>
                          </div>
                          <div>
                            Profit:{" "}
                            <b
                              style={{
                                color: item.profit < 0 ? "#b91c1c" : "#15803d",
                                fontSize: 13,
                              }}
                            >
                              {money(item.profit)}
                            </b>
                          </div>
                        </div>
                      </div>

                      {/* Ingredients Used Breakdown Table */}
                      {usedList.length === 0 ? (
                        <div
                          className="muted"
                          style={{ padding: "10px 16px", fontSize: 12 }}
                        >
                          No ingredient recipe mapped for this item.
                        </div>
                      ) : (
                        <table
                          style={{
                            width: "100%",
                            borderCollapse: "collapse",
                            fontSize: 12,
                          }}
                        >
                          <thead>
                            <tr
                              style={{
                                borderBottom: "1px solid #edf0ed",
                                color: "#64748b",
                                textAlign: "left",
                              }}
                            >
                              <th style={{ padding: "8px 16px" }}>
                                Ingredient Used
                              </th>
                              <th
                                style={{
                                  padding: "8px 16px",
                                  textAlign: "right",
                                }}
                              >
                                Qty Used
                              </th>
                              <th
                                style={{
                                  padding: "8px 16px",
                                  textAlign: "right",
                                }}
                              >
                                Price for Qty
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {usedList.map((ing, iIdx) => (
                              <tr
                                key={`${ing.name}-${iIdx}`}
                                style={{ borderTop: "1px solid #f1f5f9" }}
                              >
                                <td
                                  style={{
                                    padding: "8px 16px",
                                    fontWeight: 600,
                                  }}
                                >
                                  {ing.name}
                                  {ing.isPrep && (
                                    <span
                                      style={{
                                        marginLeft: 6,
                                        fontSize: 10,
                                        fontWeight: 700,
                                        padding: "1px 6px",
                                        borderRadius: 999,
                                        background: "#e0f2fe",
                                        color: "#0369a1",
                                      }}
                                    >
                                      IN-HOUSE
                                    </span>
                                  )}
                                </td>
                                <td
                                  style={{
                                    padding: "8px 16px",
                                    textAlign: "right",
                                    color: "#334155",
                                  }}
                                >
                                  {ing.quantity} {ing.unit}
                                </td>
                                <td
                                  style={{
                                    padding: "8px 16px",
                                    textAlign: "right",
                                    fontWeight: 700,
                                    color: "#0369a1",
                                  }}
                                >
                                  {money(ing.cost)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  );
                })}

                {/* Order Summary Footer */}
                <div
                  style={{
                    marginTop: 4,
                    paddingTop: 14,
                    borderTop: "2px solid #edf0ed",
                    display: "grid",
                    gridTemplateColumns: "repeat(3, 1fr)",
                    gap: 12,
                  }}
                >
                  <div>
                    <div className="eyebrow">ORDER TOTAL</div>
                    <div style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
                      {money(selectedOrder.grandTotal)}
                    </div>
                  </div>
                  <div>
                    <div className="eyebrow">INGREDIENT COST</div>
                    <div
                      style={{
                        fontSize: 18,
                        fontWeight: 800,
                        marginTop: 4,
                        color: "#0369a1",
                      }}
                    >
                      {money(selectedOrder.cogs)}
                    </div>
                  </div>
                  <div>
                    <div className="eyebrow">NET PROFIT</div>
                    <div
                      style={{
                        fontSize: 18,
                        fontWeight: 800,
                        marginTop: 4,
                        color:
                          selectedOrder.profit < 0 ? "#b91c1c" : "#15803d",
                      }}
                    >
                      {money(selectedOrder.profit)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </FeatureGuard>
    </PortalShell>
  );
}