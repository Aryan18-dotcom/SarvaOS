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

export default function PaymentsReportPage() {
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

    api(`/owner/reports/payments?${qs}`, {}, token)
      .then((res: any) => setData(res?.data || res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [scope]);

  const summary = data?.summary || [];
  const byBranch = data?.byBranch || [];

  const totalAmount = summary.reduce(
    (sum: number, r: any) => sum + (Number(r.amount) || 0),
    0
  );
  const totalOrders = summary.reduce(
    (sum: number, r: any) => sum + (Number(r.orders) || 0),
    0
  );
  const topMode = summary[0] || null;

  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Order Payments">
        <div className="topbar">
          <div>
            <div className="eyebrow">
              <Link href="/owner/reports" style={{ textDecoration: "none" }}>
                ← REPORTS
              </Link>
            </div>
            <h1 className="page-title">Order Payments</h1>
          </div>
        </div>

        <ReportsScopeBar scope={scope} onChange={setScope} />

        {loading ? (
          <div className="panel" style={{ padding: 20 }}>
            Loading report…
          </div>
        ) : (
          <>
            {summary.length > 0 && (
              <div
                className="grid-2"
                style={{
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                  gap: 16,
                  marginBottom: 16,
                }}
              >
                <div className="panel">
                  <div className="eyebrow">TOTAL COLLECTED</div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                    {money(totalAmount)}
                  </div>
                </div>
                <div className="panel">
                  <div className="eyebrow">TOTAL ORDERS</div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                    {totalOrders}
                  </div>
                </div>
                <div className="panel">
                  <div className="eyebrow">TOP PAYMENT MODE</div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
                    {topMode?.paymentMode || "—"}
                  </div>
                  {topMode && totalAmount > 0 && (
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      {((topMode.amount / totalAmount) * 100).toFixed(1)}% of total
                    </div>
                  )}
                </div>
              </div>
            )}

            <div
              className="grid-2"
              style={{
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: 16,
              }}
            >
              {summary.map((row: any) => {
                const share =
                  totalAmount > 0 ? ((row.amount / totalAmount) * 100).toFixed(1) : "0.0";
                return (
                  <div className="panel" key={row.paymentMode}>
                    <div className="between">
                      <span className="eyebrow">{row.paymentMode}</span>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {share}%
                      </span>
                    </div>
                    <div style={{ fontSize: 24, fontWeight: 800, marginTop: 8 }}>
                      {money(row.amount)}
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                      {row.orders} order(s)
                    </div>
                  </div>
                );
              })}
              {!summary.length && (
                <div className="panel">
                  <p className="muted" style={{ margin: 0 }}>
                    No payment data found.
                  </p>
                </div>
              )}
            </div>

            {scope.mode === "combined" && byBranch.length > 0 && (
              <div
                className="panel"
                style={{ marginTop: 16, padding: 0, overflowX: "auto" }}
              >
                <div
                  style={{
                    padding: "14px 16px",
                    fontWeight: 700,
                    borderBottom: "1px solid #edf0ed",
                  }}
                >
                  Branch Breakdown
                </div>
                <table
                  style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
                >
                  <thead>
                    <tr
                      style={{ borderBottom: "1px solid #edf0ed", textAlign: "left" }}
                    >
                      <th style={{ padding: "12px 16px" }}>Branch</th>
                      <th style={{ padding: "12px 16px" }}>Payment Mode</th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Orders
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {byBranch.map((b: any, i: number) => (
                      <tr key={i} style={{ borderTop: "1px solid #edf0ed" }}>
                        <td style={{ padding: "12px 16px" }}>{b.branchName}</td>
                        <td style={{ padding: "12px 16px" }}>{b.paymentMode}</td>
                        <td style={{ padding: "12px 16px", textAlign: "right" }}>
                          {b.orders}
                        </td>
                        <td
                          style={{
                            padding: "12px 16px",
                            textAlign: "right",
                            fontWeight: 700,
                          }}
                        >
                          {money(b.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ borderTop: "2px solid #edf0ed", fontWeight: 800 }}>
                      <td colSpan={2} style={{ padding: "12px 16px", textAlign: "right" }}>
                        Total
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {totalOrders}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {money(totalAmount)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        )}
      </FeatureGuard>
    </PortalShell>
  );
}