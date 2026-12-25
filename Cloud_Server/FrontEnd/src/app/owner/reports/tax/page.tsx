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

export default function TaxReportPage() {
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

    api(`/owner/reports/tax?${qs}`, {}, token)
      .then((res: any) => setData(res?.data || res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [scope]);

  const totals = data?.totals || {
    subtotal: 0,
    discountAmount: 0,
    taxAmount: 0,
    grandTotal: 0,
  };
  const items = data?.items || [];

  const totalQty = items.reduce(
    (sum: number, item: any) => sum + (Number(item.quantitySold) || 0),
    0
  );
  const totalTaxable = items.reduce(
    (sum: number, item: any) => sum + (Number(item.taxableValue) || 0),
    0
  );
  const totalItemTax = items.reduce(
    (sum: number, item: any) => sum + (Number(item.taxAmount) || 0),
    0
  );

  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Tax Collection">
        <div className="topbar">
          <div>
            <div className="eyebrow">
              <Link href="/owner/reports" style={{ textDecoration: "none" }}>
                ← REPORTS
              </Link>
            </div>
            <h1 className="page-title">Tax Collection</h1>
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
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: 16,
                marginBottom: 16,
              }}
            >
              <div className="panel">
                <div className="eyebrow">SUBTOTAL</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>
                  {money(totals.subtotal)}
                </div>
              </div>
              <div className="panel">
                <div className="eyebrow">DISCOUNTS</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>
                  {money(totals.discountAmount)}
                </div>
              </div>
              <div className="panel">
                <div className="eyebrow">TAX COLLECTED</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>
                  {money(totals.taxAmount)}
                </div>
              </div>
              <div className="panel">
                <div className="eyebrow">GRAND TOTAL</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>
                  {money(totals.grandTotal)}
                </div>
              </div>
            </div>

            <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
              {items.length === 0 ? (
                <p className="muted" style={{ padding: 20, margin: 0 }}>
                  No item tax records found.
                </p>
              ) : (
                <table
                  style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
                >
                  <thead>
                    <tr
                      style={{ borderBottom: "1px solid #edf0ed", textAlign: "left" }}
                    >
                      <th style={{ padding: "12px 16px" }}>Item</th>
                      {scope.mode === "combined" && (
                        <th style={{ padding: "12px 16px" }}>Branch</th>
                      )}
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Qty Sold
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Per/P Price
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Taxable Value
                      </th>
                      <th style={{ padding: "12px 16px", textAlign: "right" }}>
                        Tax Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item: any, i: number) => {
                      const qty = Number(item.quantitySold) || 0;
                      const taxable = Number(item.taxableValue) || 0;
                      const perPiecePrice =
                        Number(item.unitPrice ?? item.price) ||
                        (qty > 0 ? taxable / qty : 0);

                      return (
                        <tr
                          key={`${item.productId || item.name}-${i}`}
                          style={{ borderTop: "1px solid #edf0ed" }}
                        >
                          <td style={{ padding: "12px 16px", fontWeight: 600 }}>
                            {item.name}
                          </td>
                          {scope.mode === "combined" && (
                            <td style={{ padding: "12px 16px" }}>
                              {item.branchName}
                            </td>
                          )}
                          <td style={{ padding: "12px 16px", textAlign: "right" }}>
                            {qty}
                          </td>
                          <td style={{ padding: "12px 16px", textAlign: "right" }}>
                            {money(perPiecePrice)}
                          </td>
                          <td style={{ padding: "12px 16px", textAlign: "right" }}>
                            {money(taxable)}
                          </td>
                          <td
                            style={{
                              padding: "12px 16px",
                              textAlign: "right",
                              fontWeight: 700,
                            }}
                          >
                            {money(item.taxAmount)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr style={{ borderTop: "2px solid #edf0ed", fontWeight: 800 }}>
                      <td
                        colSpan={scope.mode === "combined" ? 2 : 1}
                        style={{ padding: "12px 16px", textAlign: "right" }}
                      >
                        Total ({items.length} items)
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {totalQty}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        —
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {money(totalTaxable)}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {money(totalItemTax)}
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