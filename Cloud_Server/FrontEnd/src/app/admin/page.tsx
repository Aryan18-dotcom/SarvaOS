"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PortalShell from "@/components/PortalShell";
import StatCard from "@/components/StatCard";
import { api } from "@/lib/api";

export default function AdminDashboard() {
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = sessionStorage.getItem("sarva_admin_access");
    if (!token) {
      router.replace("/admin/login");
      return;
    }

    api("/admin/overview", {}, token)
      .then(setData)
      .catch((e: Error) => {
        if (/invalid or expired|unauthorized|jwt expired/i.test(e.message)) {
          sessionStorage.removeItem("sarva_admin_access");
          router.replace("/admin/login");
          return;
        }
        setError(e.message);
      });
  }, [router]);

  return (
    <PortalShell type="admin">
      <div className="topbar">
        <div>
          <div className="eyebrow">SARVA OPERATIONS</div>
          <h1 className="page-title">Platform overview</h1>
        </div>
        <span className="pill">SUPER ADMIN</span>
      </div>

      {error && <div className="notice">{error}</div>}

      <div className="stat-grid">
        <StatCard label="Restaurants" value={data?.restaurants ?? "—"} />
        <StatCard label="Branches" value={data?.branches ?? "—"} />
        <StatCard label="Owners" value={data?.owners ?? "—"} />
        <StatCard
          label="Pending applications"
          value={data?.pendingApplications ?? "—"}
        />
        <StatCard
          label="Active subscriptions"
          value={data?.activeSubscriptions ?? "—"}
        />
        <StatCard label="Available plans" value={data?.activePlans ?? "—"} />
        <StatCard
          label="Frozen restaurants"
          value={data?.frozenRestaurants ?? "—"}
        />
      </div>

      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Administration workspace</h3>
        <p className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>
          Review incoming restaurant applications, activate subscriptions,
          manage restaurant access and control feature entitlements. Financial
          analytics and infrastructure monitoring are planned for later phases.
        </p>
      </div>
    </PortalShell>
  );
}