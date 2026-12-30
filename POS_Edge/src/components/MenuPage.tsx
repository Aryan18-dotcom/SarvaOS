"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, Search, WifiOff } from "lucide-react";
import { localDb, type LocalProduct } from "../lib/localDb";
import { checkCloudHealth, pullBranchMenu } from "../lib/sync";
import type { AppSession } from "../lib/types";

const CLOUD =
  process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos";

type Props = {
  session: AppSession;
  isOnline: boolean;
};

export function MenuPage({ session, isOnline }: Props) {
  const [items, setItems] = useState<LocalProduct[]>([]);
  const [search, setSearch] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [cloudReachable, setCloudReachable] = useState<boolean>(
    isOnline && !session.offlineMode
  );
  const [statusMsg, setStatusMsg] = useState("");

  const canToggleOnline =
    isOnline && !session.offlineMode && cloudReachable && Boolean(session.accessToken);

  const loadLocalMenu = useCallback(async () => {
    const rows = await localDb.products.toArray();
    rows.sort(
      (a, b) =>
        (a.categorySortOrder ?? 0) - (b.categorySortOrder ?? 0) ||
        a.name.localeCompare(b.name)
    );
    setItems(rows);
  }, []);

  const verifyCloud = useCallback(async () => {
    if (!isOnline || session.offlineMode || !session.accessToken) {
      setCloudReachable(false);
      return false;
    }
    const ok = await checkCloudHealth(2500);
    setCloudReachable(ok);
    return ok;
  }, [isOnline, session.offlineMode, session.accessToken]);

  useEffect(() => {
    void loadLocalMenu();
    void verifyCloud();
  }, [loadLocalMenu, verifyCloud]);

  useEffect(() => {
    const onSynced = () => void loadLocalMenu();
    window.addEventListener("sarva:menu-synced", onSynced);
    return () => window.removeEventListener("sarva:menu-synced", onSynced);
  }, [loadLocalMenu]);

  async function handleRefreshFromCloud() {
    setPulling(true);
    setStatusMsg("");
    try {
      const ok = await verifyCloud();
      if (!ok) {
        setStatusMsg("Offline: cannot pull latest menu from Cloud_Server.");
        return;
      }
      const res = await pullBranchMenu({
        accessToken: session.accessToken,
        branchId: session.branch.id,
        entitlementsVersion: (session.subscription as any)?.entitlementsVersion ?? 0,
        forceFull: true,
      });
      await loadLocalMenu();
      setStatusMsg(
        res.ok
          ? `Pulled ${res.count} branch menu item(s).`
          : "Could not refresh branch menu."
      );
    } finally {
      setPulling(false);
    }
  }

  async function handleToggleAvailability(item: LocalProduct) {
    if (savingId) return;
    setStatusMsg("");

    const reachable = await verifyCloud();
    if (!reachable || !session.accessToken) {
      setStatusMsg(
        "POS is offline / cannot sync with Cloud_Server. Menu availability toggles are locked until cloud sync is available."
      );
      return;
    }

    const nextAvailable = !item.available;
    setSavingId(item.id);
    try {
      const res = await fetch(
        `${CLOUD}/menu/${encodeURIComponent(item.id)}/availability`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.accessToken}`,
          },
          body: JSON.stringify({
            branchId: session.branch.id,
            isAvailable: nextAvailable,
          }),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) {
        throw new Error(body?.message || `HTTP ${res.status}`);
      }

      const updated: LocalProduct = {
        ...item,
        available: nextAvailable,
        updatedAt: new Date().toISOString(),
      };
      await localDb.products.put(updated);
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? updated : row))
      );
      window.dispatchEvent(new CustomEvent("sarva:menu-synced"));

      setStatusMsg(
        `${item.name} is now ${
          nextAvailable ? "AVAILABLE" : "UNAVAILABLE"
        } for ${session.branch.name} only.`
      );
    } catch (err) {
      setStatusMsg(
        err instanceof Error
          ? `Sync failed: ${err.message}. Availability was not changed.`
          : "Sync failed. Availability was not changed."
      );
    } finally {
      setSavingId(null);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.categoryName || "").toLowerCase().includes(q) ||
        (i.shortCode || "").toLowerCase().includes(q)
    );
  }, [items, search]);

  return (
    <div className="page-stack">
      <div className="page-panel">
        <div className="panel-head" style={{ flexWrap: "wrap" }}>
          <div>
            <span className="eyebrow">BRANCH MENU AVAILABILITY</span>
            <h3>{session.branch.name} Menu</h3>
            <p className="muted-note">
              Changes apply only to this branch&apos;s copy of the restaurant menu
              and require live Cloud_Server sync.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label className="pos-search-box" style={{ maxWidth: 260 }}>
              <Search size={15} style={{ opacity: 0.45 }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item or code…"
              />
            </label>
            <button
              type="button"
              className="btn-secondary"
              disabled={pulling}
              onClick={() => void handleRefreshFromCloud()}
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              {pulling ? <Loader2 size={14} /> : <RefreshCw size={14} />}
              Pull Menu
            </button>
          </div>
        </div>

        {!canToggleOnline && (
          <div className="warning danger" style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <WifiOff size={15} />
            <span>
              Offline / Cloud sync unavailable — toggling menu availability is
              disabled so customers don&apos;t see stale stock states.
            </span>
          </div>
        )}

        {statusMsg && (
          <p className="muted-note" role="status" style={{ marginBottom: 12 }}>
            <strong>{statusMsg}</strong>
          </p>
        )}

        <div style={{ display: "grid", gap: 8 }}>
          {filtered.map((item) => {
            const isSaving = savingId === item.id;
            return (
              <div
                key={item.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: "1px solid var(--line)",
                  background: item.available ? "#fff" : "#f3f4f6",
                  opacity: item.available ? 1 : 0.65,
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {item.name}{" "}
                    <span className="badge" style={{ marginLeft: 6 }}>
                      {item.categoryName}
                    </span>
                  </div>
                  <div className="muted-note" style={{ marginTop: 2 }}>
                    ₹{item.price}
                    {item.servingInfo ? ` · ${item.servingInfo}` : ""}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!canToggleOnline || isSaving}
                  onClick={() => void handleToggleAvailability(item)}
                  className={item.available ? "btn-secondary" : "btn-primary"}
                  style={{
                    opacity: !canToggleOnline ? 0.5 : 1,
                    cursor: !canToggleOnline ? "not-allowed" : "pointer",
                  }}
                >
                  {isSaving
                    ? "Syncing…"
                    : item.available
                    ? "Available · Turn Off"
                    : "Unavailable · Turn On"}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}