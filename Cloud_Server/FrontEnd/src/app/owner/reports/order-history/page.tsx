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

export default function OrderHistoryReportPage() {
  const [scope, setScope] = useState(useDefaultReportScope);
  const [includeDiscarded, setIncludeDiscarded] = useState(false);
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
      ...(includeDiscarded ? { includeDiscarded: "true" } : {}),
    }).toString();

    api(`/owner/reports/order-history?${qs}`, {}, token)
      .then((res: any) => setData(res?.data || res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [scope, includeDiscarded]);

  const orders = data?.orders || [];

  const activeOrders = orders.filter(
    (o: any) => !o.isHidden && o.status !== "DISCARDED"
  );
  const discardedOrders = orders.filter(
    (o: any) => o.isHidden || o.status === "DISCARDED"
  );
  const activeTotal = activeOrders.reduce(
    (sum: number, o: any) => sum + (Number(o.grandTotal) || 0),
    0
  );
  const discardedTotal = discardedOrders.reduce(
    (sum: number, o: any) => sum + (Number(o.grandTotal) || 0),
    0
  );

  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Order History">
        <div className="topbar">
          <div>
            <div className="eyebrow">
              <Link href="/owner/reports" style={{ textDecoration: "none" }}>
                ← REPORTS
              </Link>
            </div>
            <h1 className="page-title">Order History</h1>
          </div>
        </div>

        <ReportsScopeBar scope={scope} onChange={setScope} />

        {!loading && orders.length > 0 && (
          <div
            className="grid-2"
            style={{
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: 16,
              marginBottom: 16,
            }}
          >
            <div className="panel">
              <div className="eyebrow">ACTIVE ORDERS</div>
              <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                {activeOrders.length}
              </div>
            </div>
            <div className="panel">
              <div className="eyebrow">TOTAL AMOUNT</div>
              <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                {money(activeTotal)}
              </div>
            </div>
            {includeDiscarded && (
              <div className="panel">
                <div className="eyebrow">DISCARDED / HIDDEN</div>
                <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                  {money(discardedTotal)}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {discardedOrders.length} order(s)
                </div>
              </div>
            )}
          </div>
        )}

        <div style={{ marginBottom: 12 }}>
          <label
            style={{
              fontSize: 13,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={includeDiscarded}
              onChange={(e) => setIncludeDiscarded(e.target.checked)}
            />
            Include discarded / hidden orders
          </label>
        </div>

        <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
          {loading ? (
            <div style={{ padding: 20 }}>Loading report…</div>
          ) : orders.length === 0 ? (
            <p className="muted" style={{ padding: 20, margin: 0 }}>
              No orders found for the selected range.
            </p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #edf0ed", textAlign: "left" }}>
                  <th style={{ padding: "12px 16px" }}>Token</th>
                  {scope.mode === "combined" && (
                    <th style={{ padding: "12px 16px" }}>Branch</th>
                  )}
                  <th style={{ padding: "12px 16px" }}>Customer</th>
                  <th style={{ padding: "12px 16px" }}>Payment</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px" }}>Items</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Total</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Date</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o: any) => (
                  <tr key={o._id || o.localId} style={{ borderTop: "1px solid #edf0ed" }}>
                    <td style={{ padding: "12px 16px", fontWeight: 700 }}>
                      #{String(o.tokenNumber || 0).padStart(3, "0")}
                    </td>
                    {scope.mode === "combined" && (
                      <td style={{ padding: "12px 16px" }}>{o.branchName || "Branch"}</td>
                    )}
                    <td style={{ padding: "12px 16px" }}>
                      {o.customerName || "Walk-in"}
                      {o.customerPhone ? ` · ${o.customerPhone}` : ""}
                    </td>
                    <td style={{ padding: "12px 16px" }}>{o.paymentMode || "—"}</td>
                    <td style={{ padding: "12px 16px" }}>
                      {o.status || "SETTLED"}
                      {o.isHidden ? " (Hidden)" : ""}
                    </td>
                    <td style={{ padding: "12px 16px" }}>{o.items?.length ?? 0}</td>
                    <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 700 }}>
                      {money(o.grandTotal)}
                    </td>
                    <td style={{ padding: "12px 16px", textAlign: "right" }}>
                      {o.createdAt ? new Date(o.createdAt).toLocaleString("en-IN") : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ borderTop: "2px solid #edf0ed", fontWeight: 800 }}>
                  <td
                    colSpan={scope.mode === "combined" ? 6 : 5}
                    style={{ padding: "12px 16px", textAlign: "right" }}
                  >
                    Total Active Amount ({activeOrders.length} orders)
                  </td>
                  <td style={{ padding: "12px 16px", textAlign: "right" }}>
                    {money(activeTotal)}
                  </td>
                  <td style={{ padding: "12px 16px" }} />
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </FeatureGuard>
    </PortalShell>
  );
}