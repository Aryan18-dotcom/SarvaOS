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

export default function ItemVelocityReportPage() {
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

    api(`/owner/reports/item-velocity?${qs}`, {}, token)
      .then((res: any) => setData(res?.data || res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [scope]);

  const renderLabel = (item: any) =>
    scope.mode === "combined"
      ? `${item.name} (${item.branchName})`
      : item.name;

  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Hot, Slow & Unsold Items">
        <div className="topbar">
          <div>
            <div className="eyebrow">
              <Link href="/owner/reports" style={{ textDecoration: "none" }}>
                ← REPORTS
              </Link>
            </div>
            <h1 className="page-title">Hot, Slow & Unsold Items</h1>
          </div>
        </div>

        <ReportsScopeBar scope={scope} onChange={setScope} />

        {loading ? (
          <div className="panel" style={{ padding: 20 }}>Loading report…</div>
        ) : (
          <div className="grid-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
            <div className="panel">
              <h3 style={{ marginTop: 0 }}>Hot Selling</h3>
              {(data?.hot || []).map((item: any, idx: number) => (
                <div key={idx} className="between" style={{ padding: "8px 0", borderTop: "1px solid #edf0ed", fontSize: 13 }}>
                  <span>{renderLabel(item)}</span>
                  <b>{item.quantitySold} sold</b>
                </div>
              ))}
              {!data?.hot?.length && <p className="muted">No sales in this range.</p>}
            </div>

            <div className="panel">
              <h3 style={{ marginTop: 0 }}>Slow Moving</h3>
              {(data?.slow || []).map((item: any, idx: number) => (
                <div key={idx} className="between" style={{ padding: "8px 0", borderTop: "1px solid #edf0ed", fontSize: 13 }}>
                  <span>{renderLabel(item)}</span>
                  <b>{item.quantitySold} sold</b>
                </div>
              ))}
              {!data?.slow?.length && <p className="muted">No data.</p>}
            </div>

            <div className="panel">
              <h3 style={{ marginTop: 0 }}>Not Sold Recently</h3>
              {(data?.notSold || []).map((item: any, idx: number) => (
                <div key={idx} className="between" style={{ padding: "8px 0", borderTop: "1px solid #edf0ed", fontSize: 13 }}>
                  <span>{renderLabel(item)}</span>
                  <span className="muted">₹{item.price}</span>
                </div>
              ))}
              {!data?.notSold?.length && <p className="muted">Every active item has sold.</p>}
            </div>
          </div>
        )}
      </FeatureGuard>
    </PortalShell>
  );
}