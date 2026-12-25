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

export default function BestSellersReportPage() {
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

    api(`/owner/reports/best-sellers?${qs}`, {}, token)
      .then((res: any) => setData(res?.data || res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [scope]);

  const items = data?.items || [];

  const totalQty = items.reduce(
    (sum: number, item: any) => sum + (Number(item.quantitySold) || 0),
    0
  );
  const totalRevenue = items.reduce(
    (sum: number, item: any) => sum + (Number(item.revenue) || 0),
    0
  );
  const topItem = items[0] || null;

  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Best Sellers">
        <div className="topbar">
          <div>
            <div className="eyebrow">
              <Link href="/owner/reports" style={{ textDecoration: "none" }}>
                ← REPORTS
              </Link>
            </div>
            <h1 className="page-title">Best Sellers</h1>
          </div>
        </div>

        <ReportsScopeBar scope={scope} onChange={setScope} />

        {loading ? (
          <div className="panel" style={{ padding: 20 }}>
            Loading report…
          </div>
        ) : (
          <>
            {items.length > 0 && (
              <div
                className="grid-2"
                style={{
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                  gap: 16,
                  marginBottom: 16,
                }}
              >
                <div className="panel">
                  <div className="eyebrow">TOP SELLING ITEM</div>
                  <div style={{ fontSize: 20, fontWeight: 800, marginTop: 6 }}>
                    {topItem?.name || "—"}
                  </div>
                  {topItem && (
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      {topItem.quantitySold} sold · {money(topItem.revenue)}
                    </div>
                  )}
                </div>
                <div className="panel">
                  <div className="eyebrow">TOTAL UNITS SOLD</div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                    {totalQty}
                  </div>
                </div>
                <div className="panel">
                  <div className="eyebrow">TOTAL ITEM REVENUE</div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                    {money(totalRevenue)}
                  </div>
                </div>
              </div>
            )}

            <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
              {items.length === 0 ? (
                <p className="muted" style={{ padding: 20, margin: 0 }}>
                  No items sold in this period.
                </p>
              ) : (
                <table
                  style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
                >
                  <thead>
                    <tr
                      style={{ borderBottom: "1px solid #edf0ed", textAlign: "left" }}
                    >
                      <th style={{ padding: "12px 16px" }}>#</th>
                      <th style={{ padding: "12px 16px" }}>Item</th>
                      {scope.mode === "combined" && (
                        <th style={{ padding: "12px 16px" }}>Branch</th>
                      )}
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Qty Sold
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Orders
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Share
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Revenue
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item: any, idx: number) => {
                      const share =
                        totalRevenue > 0
                          ? ((item.revenue / totalRevenue) * 100).toFixed(1)
                          : "0.0";
                      return (
                        <tr
                          key={`${item.branchId}:${item.productId || item.name}`}
                          style={{ borderTop: "1px solid #edf0ed" }}
                        >
                          <td style={{ padding: "12px 16px", fontWeight: 700 }}>
                            {idx + 1}
                          </td>
                          <td style={{ padding: "12px 16px", fontWeight: 600 }}>
                            {item.name}
                          </td>
                          {scope.mode === "combined" && (
                            <td style={{ padding: "12px 16px" }}>
                              {item.branchName}
                            </td>
                          )}
                          <td
                            style={{
                              padding: "12px 16px",
                              textAlign: "right",
                              fontWeight: 700,
                            }}
                          >
                            {item.quantitySold}
                          </td>
                          <td style={{ padding: "12px 16px", textAlign: "right" }}>
                            {item.ordersCount}
                          </td>
                          <td
                            className="muted"
                            style={{ padding: "12px 16px", textAlign: "right" }}
                          >
                            {share}%
                          </td>
                          <td
                            style={{
                              padding: "12px 16px",
                              textAlign: "right",
                              fontWeight: 700,
                            }}
                          >
                            {money(item.revenue)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr style={{ borderTop: "2px solid #edf0ed", fontWeight: 800 }}>
                      <td
                        colSpan={scope.mode === "combined" ? 3 : 2}
                        style={{ padding: "12px 16px", textAlign: "right" }}
                      >
                        Total ({items.length} items)
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {totalQty}
                      </td>
                      <td style={{ padding: "12px 16px" }} />
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        100%
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {money(totalRevenue)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
          </>
        )}
      </FeatureGuard>
    </PortalShell>
  );
}