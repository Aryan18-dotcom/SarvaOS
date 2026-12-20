"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";
import { computeEffectiveFeatures } from "@/lib/features";

type Branch = {
  _id: string;
  name: string;
  code: string;
  restaurantId: string;
  status: "ACTIVE" | "FROZEN" | "CLOSED";
};

export default function OwnerBranchesPage() {
  const router = useRouter();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [data, setData] = useState<any>(null);
  const [hasMultiBranch, setHasMultiBranch] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  // Edit modal state
  const [editing, setEditing] = useState<Branch | null>(null);
  const [editName, setEditName] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editStatus, setEditStatus] = useState<"ACTIVE" | "FROZEN" | "CLOSED">("ACTIVE");

  async function load() {
    try {
      let token = sessionStorage.getItem("sarva_owner_access") || "";
      if (!token) {
        const clerk = await getToken();
        const session: any = await api(
          "/auth/owner/exchange",
          { method: "POST", body: JSON.stringify({}) },
          clerk || undefined
        );
        token = session.accessToken;
        sessionStorage.setItem("sarva_owner_access", token);
      }
      const overview = await api<{
        restaurants?: Array<{ _id: string; name: string }>;
        branches?: Branch[];
        subscriptions?: any[];
      }>("/owner/overview", {}, token);

      setData(overview);
      const features = computeEffectiveFeatures(overview.subscriptions || []);
      setHasMultiBranch(features.includes("multiBranch"));
    } catch (e) {
      const msg = (e as Error).message;
      if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
        sessionStorage.removeItem("sarva_owner_access");
        router.replace("/owner/login");
        return;
      }
      setError(msg);
    }
  }

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      sessionStorage.removeItem("sarva_owner_access");
      router.replace("/owner/login");
      return;
    }
    load();
  }, [isLoaded, isSignedIn, router]);

  function openEdit(b: Branch) {
    setError("");
    setMessage("");
    setEditing(b);
    setEditName(b.name);
    setEditCode(b.code);
    setEditStatus(b.status);
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const token = sessionStorage.getItem("sarva_owner_access") || "";
      await api(
        `/owner/branches/${editing._id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: editName.trim(),
            code: editCode.trim().toUpperCase(),
            status: editStatus,
          }),
        },
        token
      );
      setEditing(null);
      setMessage("Branch updated successfully.");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(b: Branch) {
    if (!confirm(`Delete branch "${b.name}" (${b.code})?`)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const token = sessionStorage.getItem("sarva_owner_access") || "";
      await api(`/owner/branches/${b._id}`, { method: "DELETE" }, token);
      setMessage("Branch deleted.");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function canDeleteBranch(b: Branch): boolean {
    const isMain = b.name.toLowerCase() === "main branch";
    if (isMain) return false;

    const restaurantBranches = (data?.branches || []).filter(
      (br: Branch) => br.restaurantId === b.restaurantId
    );
    const activeSub = (data?.subscriptions || []).find(
      (s: any) =>
        s.restaurantId === b.restaurantId && s.status === "ACTIVE"
    );
    const maxBranches =
      activeSub?.maxBranches ?? activeSub?.limits?.branches ?? 1;

    if (restaurantBranches.length <= 1 && maxBranches === 1) {
      return false;
    }

    return true;
  }

  if (!isLoaded || !isSignedIn) {
    return <div style={{ padding: 40 }}>Loading...</div>;
  }

  return (
    <PortalShell type="owner">
      <div className="topbar">
        <div>
          <div className="eyebrow">LOCATIONS</div>
          <h1 className="page-title">Your branches</h1>
        </div>

        {hasMultiBranch ? (
          <Link href="/owner/branches/create" className="btn">
            + Create Branch
          </Link>
        ) : (
          <Link href="/owner/subscription" className="btn secondary">
            Upgrade for Multi-Branch
          </Link>
        )}
      </div>

      {error && <div className="notice" style={{ marginBottom: 14 }}>{error}</div>}
      {message && (
        <div className="notice" style={{ color: "#315c55", marginBottom: 14 }}>
          {message}
        </div>
      )}

      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Branch</th>
              <th>Code</th>
              <th>Restaurant</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {data?.branches?.map((b: Branch) => {
              const isMain = b.name.toLowerCase() === "main branch";
              const showDelete = canDeleteBranch(b);

              return (
                <tr key={b._id}>
                  <td>
                    <b>{b.name}</b>
                    {isMain && (
                      <div className="muted" style={{ fontSize: 11 }}>
                        Default branch
                      </div>
                    )}
                  </td>
                  <td style={{ fontFamily: "monospace" }}>{b.code}</td>
                  <td>
                    {data.restaurants?.find((r: any) => r._id === b.restaurantId)
                      ?.name || "—"}
                  </td>
                  <td>
                    <span
                      className={`pill ${
                        b.status === "FROZEN"
                          ? "warn"
                          : b.status === "CLOSED"
                          ? "danger"
                          : ""
                      }`}
                    >
                      {b.status}
                    </span>
                  </td>
                  <td>
                    <div className="row">
                      <button
                        className="btn secondary"
                        disabled={busy}
                        onClick={() => openEdit(b)}
                      >
                        Edit
                      </button>
                      {showDelete && (
                        <button
                          className="btn danger"
                          disabled={busy}
                          onClick={() => handleDelete(b)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!data?.branches?.length && (
          <p className="muted" style={{ padding: 14, fontSize: 13 }}>
            Approved branch locations will appear here.
          </p>
        )}
      </div>

      {/* Edit Branch Modal */}
      {editing && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(10, 14, 20, 0.55)",
            backdropFilter: "blur(10px)",
          }}
          onClick={() => !busy && setEditing(null)}
        >
          <form
            className="panel"
            style={{ width: "100%", maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleUpdate}
          >
            <h3 style={{ marginTop: 0 }}>Edit Branch</h3>

            <div className="field">
              <label>Branch name</label>
              <input
                className="input"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label>Branch code</label>
              <input
                className="input"
                value={editCode}
                onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                required
                maxLength={14}
              />
            </div>

            <div className="field">
              <label>Status</label>
              <select
                className="input"
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(
                    e.target.value as "ACTIVE" | "FROZEN" | "CLOSED"
                  )
                }
              >
                <option value="ACTIVE">Active</option>
                <option value="FROZEN">Frozen</option>
                <option value="CLOSED">Closed</option>
              </select>
            </div>

            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}
    </PortalShell>
  );
}