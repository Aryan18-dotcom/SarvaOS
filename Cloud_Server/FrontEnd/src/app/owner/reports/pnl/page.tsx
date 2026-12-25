"use client";

import { useEffect, useState } from "react";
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

export default function PnlReportPage() {
  const [scope, setScope] = useState(useDefaultReportScope);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;
    setLoading(true);
    const qs = new URLSearchParams({
      branchId: scope.branchId,
      from: scope.from,
      to: scope.to,
    }).toString();

    api(`/owner/reports/pnl?${qs}`, {}, token)
      .then((res: any) => setData(res?.data || res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [scope]);

  const orders = Number(data?.orders ?? 0);
  const grossSales = Number(data?.grossSales ?? 0);
  const discounts = Number(data?.discounts ?? 0);
  const tax = Number(data?.tax ?? 0);
  const netRevenue = Number(data?.netRevenue ?? 0);
  const cogs = Number(data?.cogs ?? 0);
  const expenses = Number(data?.expenses ?? 0);
  const totalCost =
    data?.totalCost !== undefined ? Number(data.totalCost) : cogs + expenses;
  const netProfit =
    data?.netProfit !== undefined
      ? Number(data.netProfit)
      : netRevenue - tax - totalCost;
  const margin =
    netRevenue > 0 ? ((netProfit / netRevenue) * 100).toFixed(1) : "0.0";

  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Profit & Loss">
        <div className="topbar">
          <div>
            <div className="eyebrow">
              <Link href="/owner/reports" style={{ textDecoration: "none" }}>
                ← REPORTS
              </Link>
            </div>
            <h1 className="page-title">Profit &amp; Loss (P&amp;L)</h1>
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
                <div className="eyebrow">NET REVENUE</div>
                <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                  {money(netRevenue)}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {orders} settled order(s)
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
                  {money(cogs)}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Recipe &amp; prep cost
                </div>
              </div>
              <div className="panel">
                <div className="eyebrow">OTHER EXPENSES</div>
                <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                  {money(expenses)}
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
                  Margin: {margin}%
                </div>
              </div>
            </div>

            <div className="panel" style={{ maxWidth: 640 }}>
              <div style={{ display: "grid", gap: 10, fontSize: 14 }}>
                <div className="between" style={{ padding: "6px 0" }}>
                  <span className="muted">Total Settled Orders</span>
                  <b>{orders}</b>
                </div>
                <div
                  className="between"
                  style={{ padding: "6px 0", borderTop: "1px solid #edf0ed" }}
                >
                  <span className="muted">Gross Sales (Subtotal)</span>
                  <b>{money(grossSales)}</b>
                </div>
                <div
                  className="between"
                  style={{ padding: "6px 0", borderTop: "1px solid #edf0ed" }}
                >
                  <span className="muted">Discounts</span>
                  <span>−{money(discounts)}</span>
                </div>
                <div
                  className="between"
                  style={{ padding: "6px 0", borderTop: "1px solid #edf0ed" }}
                >
                  <span className="muted">Tax Collected</span>
                  <span>{money(tax)}</span>
                </div>
                <div
                  className="between"
                  style={{ padding: "6px 0", borderTop: "1px solid #edf0ed" }}
                >
                  <span className="muted">Net Revenue (Grand Total)</span>
                  <b>{money(netRevenue)}</b>
                </div>
                <div
                  className="between"
                  style={{ padding: "6px 0", borderTop: "1px solid #edf0ed" }}
                >
                  <span className="muted">Ingredient Cost (COGS)</span>
                  <span style={{ color: "#0369a1", fontWeight: 600 }}>
                    −{money(cogs)}
                  </span>
                </div>
                <div
                  className="between"
                  style={{ padding: "6px 0", borderTop: "1px solid #edf0ed" }}
                >
                  <span className="muted">Other Expenses</span>
                  <span>−{money(expenses)}</span>
                </div>
                <div
                  className="between"
                  style={{ padding: "6px 0", borderTop: "1px solid #edf0ed" }}
                >
                  <span className="muted">Total Cost (COGS + Expenses)</span>
                  <b>−{money(totalCost)}</b>
                </div>
                <div
                  className="between"
                  style={{
                    paddingTop: 12,
                    borderTop: "2px solid #edf0ed",
                    fontSize: 18,
                    fontWeight: 800,
                    color: netProfit < 0 ? "#b91c1c" : "#15803d",
                  }}
                >
                  <span>Net Profit</span>
                  <span>{money(netProfit)}</span>
                </div>
              </div>
            </div>
          </>
        )}
      </FeatureGuard>
    </PortalShell>
  );
}