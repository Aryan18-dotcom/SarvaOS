"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";

type Owner = {
  _id: string;
  name?: string;
  email?: string;
  phone?: string;
  status: string;
  restaurant?: {
    _id: string;
    name: string;
    status: string;
  };
};

export default function Owners() {
  const router = useRouter();
  const [items, setItems] = useState<Owner[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    setError("");
    try {
      const data = await api<Owner[]>("/admin/owners", {}, t);
      console.log("owners", data);
      setItems(data);
    } catch (e) {
      const msg = (e as Error).message;
      if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
        sessionStorage.removeItem("sarva_admin_access");
        router.replace("/admin/login");
        return;
      }
      setError(msg);
    }
  }

  useEffect(() => {
    if (!sessionStorage.getItem("sarva_admin_access")) {
      router.replace("/admin/login");
      return;
    }
    load();
  }, [router]);

  async function toggle(x: Owner) {
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    setBusy(x._id);
    setError("");
    try {
      await api(
        `/admin/owners/${x._id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: x.status === "FROZEN" ? "ACTIVE" : "FROZEN",
          }),
        },
        t
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <PortalShell type="admin">
      <div className="topbar">
        <div>
          <div className="eyebrow">CUSTOMER ACCOUNTS</div>
          <h1 className="page-title">Restaurant owners</h1>
        </div>
        <span className="pill">{items.length} total</span>
      </div>

      {error && <div className="notice">{error}</div>}

      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Owner</th>
              <th>Email</th>
              <th>Restaurant</th>
              <th>Phone</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((x) => (
              <tr key={x._id}>
                <td>{x.name || "—"}</td>
                <td>{x.email || "—"}</td>
                <td>{x.restaurant?.name || "—"}</td>
                <td>{x.phone || "—"}</td>
                <td>
                  <span
                    className={`pill ${x.status === "FROZEN" ? "danger" : ""}`}
                  >
                    {x.status}
                  </span>
                </td>
                <td>
                  <button
                    className="btn secondary"
                    disabled={busy === x._id}
                    onClick={() => toggle(x)}
                  >
                    {x.status === "FROZEN" ? "Unfreeze" : "Freeze"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {!items.length && (
          <p className="muted" style={{ padding: 18, fontSize: 13 }}>
            No owner accounts found.
          </p>
        )}
      </div>
    </PortalShell>
  );
}