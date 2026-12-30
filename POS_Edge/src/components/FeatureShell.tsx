"use client";

import { useState } from "react";
import type { AppSession } from "../lib/types";
import { LeaseCountdown } from "./LeaseCountdown";
import { SettingsPage } from "./SettingsPage";
import { UpdateBanner } from "./UpdateBanner";
import {
  InventoryPage,
  PlaceholderModulePage,
  ReportsPage
} from "./ModulePages";
import { PosScreen } from "./PosScreen";
import { MenuPage } from "./MenuPage";
import {
  localDb,
  syncBranchMenuToLocal,
  type LocalOrder,
  type LocalProduct,
} from "../lib/localDb";
import { OrdersPage } from "./OrdersPage";
import { SyncAgent } from "./SyncAgent";

type ModuleKey =
  | "dashboard"
  | "pos"
  | "menu"
  | "inventory"
  | "recipe"
  | "audit"
  | "reports"
  | "staff"
  | "settings"
  | "orders";

type ModuleDef = {
  key: Exclude<ModuleKey, "dashboard" | "settings" | "orders">;
  label: string;
  mark: string;
  featureKeys: string[];
  description: string;
};

const modules: ModuleDef[] = [
  { key: "pos", label: "POS", mark: "01", featureKeys: ["pos"], description: "Take orders and manage local-first billing." },
  { key: "menu", label: "Menu", mark: "10", featureKeys: ["pos", "menu"], description: "Toggle branch item availability for QR menus (requires online sync)." },
  { key: "inventory", label: "Inventory", mark: "02", featureKeys: ["inventory"], description: "Track branch stock and ingredients offline." },
  { key: "recipe", label: "Recipe", mark: "03", featureKeys: ["recipe"], description: "Manage dish recipes and ingredient consumption." },
  { key: "audit", label: "Audit", mark: "04", featureKeys: ["audit"], description: "Review operational logs and shift variance." },
  { key: "reports", label: "Reports", mark: "06", featureKeys: ["reports", "advancedReports"], description: "Inspect local sales, order counts, and sync queue." },
  { key: "staff", label: "Staff", mark: "07", featureKeys: ["staff"], description: "View branch staff access and shift roster." }
];

const SYNC_APP_URL =
  `${process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos"}/sync/push`;

const SYNC_PULL_URL =
  `${process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos"}/sync/pull`;

export default function FeatureShell({
  session,
  isOnline,
  onLogout,
  onSyncFeatures
}: {
  session: AppSession;
  isOnline: boolean;
  onLogout: () => void;
  onSyncFeatures: () => Promise<{ ok: boolean; message: string }>;
}) {
  const [activePage, setActivePage] = useState<ModuleKey>("dashboard");
  const [editingOrder, setEditingOrder] = useState<LocalOrder | null>(null);
  const [syncingDev, setSyncingDev] = useState(false);
  const [syncDevMsg, setSyncDevMsg] = useState("");

  async function handleManualPosSync() {
    if (syncingDev) return;
    setSyncingDev(true);
    setSyncDevMsg("");
    try {
      const [allOrders, allQueue] = await Promise.all([
        localDb.orders.toArray(),
        localDb.syncQueue.toArray(),
      ]);

      // Send all orders (active, DISCARDED, CANCELLED) regardless of syncStatus
      const orderEvents = allOrders.map((o) => ({
        eventId: `full-order:${o.id}:${o.updatedAt}`,
        entity: "ORDER",
        action: "UPSERT",
        createdAt: o.createdAt,
        data: o,
      }));

      // Also include any non-ORDER queued events (products, customers, settings, etc.)
      const otherEvents = allQueue
        .filter((e) => e.entity !== "ORDER")
        .map((e) => ({
          eventId: `full-${e.eventId}`,
          entity: e.entity,
          action: e.action,
          createdAt: e.createdAt,
          data: e.payload,
        }));

      const events = [...orderEvents, ...otherEvents];
      const entitlementsVersion = String(
        (session.subscription as any)?.entitlementsVersion ?? 0
      );

      // 1. Push local events to Cloud (with auth + scoping + version headers)
      const res = await fetch(SYNC_APP_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.accessToken}`,
          "x-entitlements-version": entitlementsVersion,
        },
        body: JSON.stringify({
          reason: "manual_full_sync",
          restaurantId: session.restaurant.id,
          branchId: session.branch.id,
          entitlementsVersion: Number(entitlementsVersion),
          syncedAt: new Date().toISOString(),
          pendingCount: events.length,
          events,
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) {
        throw new Error(body?.message || `HTTP ${res.status}`);
      }

      const acceptedIds: string[] =
        body?.data?.acceptedEventIds ?? events.map((ev) => ev.eventId);

      // Mark any pending queue items & orders as SYNCED locally
      const now = new Date().toISOString();
      await localDb.transaction("rw", localDb.syncQueue, localDb.orders, async () => {
        for (const ev of allQueue) {
          if (ev.status === "PENDING") {
            await localDb.syncQueue.put({ ...ev, status: "SYNCED", updatedAt: now });
          }
        }
        for (const o of allOrders) {
          if (o.syncStatus !== "SYNCED") {
            await localDb.orders.put({ ...o, syncStatus: "SYNCED" });
          }
        }
      });

      // 2. Pull latest branch menu from Cloud and save into Dexie
      let pulledMenuCount = 0;
      const pullUrl = `${SYNC_PULL_URL}?branchId=${encodeURIComponent(session.branch.id)}`;
      const pullRes = await fetch(pullUrl, {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          "x-entitlements-version": String(entitlementsVersion ?? 0),
        },
        cache: "no-store",
      });
      const pullBody = await pullRes.json().catch(() => ({}));
      if (!pullRes.ok || !pullBody?.success) {
        throw new Error(pullBody?.message || `Pull HTTP ${pullRes.status}`);
      }

      if (Array.isArray(pullBody.data?.menu)) {
        const menuItems = pullBody.data.menu as LocalProduct[];
        pulledMenuCount = menuItems.length;
        await syncBranchMenuToLocal(menuItems);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("sarva:menu-synced"));
        }
      }

      setSyncDevMsg(`Pushed ${acceptedIds.length} · Pulled ${pulledMenuCount} menu item(s)`);
    } catch (err) {
      setSyncDevMsg(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncingDev(false);
    }
  }

  const effective = session.subscription.effectiveFeatures;
  const visible = modules.filter((item) => item.featureKeys.some((k) => effective.includes(k)));
  const greeting = session.user.name || session.user.loginId || "Owner";

  const activeModule = visible.find((m) => m.key === activePage);
  const pageTitle =
    activePage === "dashboard"
      ? "Good to have you back."
      : activePage === "orders"
        ? "Orders"
        : activePage === "settings"
          ? "Settings"
          : activeModule?.label ?? "Workspace";

  const pageEyebrow =
    activePage === "dashboard"
      ? "BRANCH OVERVIEW"
      : activePage === "orders"
        ? "ORDER HISTORY"
        : activePage === "settings"
          ? "SYSTEM & UPDATES"
          : `MODULE ${activeModule?.mark ?? ""}`;

  const showOffline = !isOnline || session.offlineMode;

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-symbol">S</span>
          <span>
            SarvaOS<small>RESTAURANT OPERATING SYSTEM</small>
          </span>
        </div>

        <div className="workspace-label">WORKSPACE</div>
        <div className="branch-card">
          <span className="branch-dot" />
          <div>
            <strong>{session.branch.name}</strong>
            <small>{session.restaurant.name}</small>
          </div>
        </div>

        <nav className="nav-list">
          <div className="nav-caption">OPERATIONS</div>
          <button
            type="button"
            className={`nav-item ${activePage === "dashboard" ? "active" : ""}`}
            onClick={() => setActivePage("dashboard")}
          >
            <span className="nav-mark">00</span>
            Dashboard
            <span className="nav-arrow">↗</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activePage === "orders" ? "active" : ""}`}
            onClick={() => setActivePage("orders")}
          >
            <span className="nav-mark">09</span>
            Orders
            <span className="nav-arrow">↗</span>
          </button>

          {visible.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-item ${activePage === item.key ? "active" : ""}`}
              onClick={() => setActivePage(item.key)}
            >
              <span className="nav-mark">{item.mark}</span>
              {item.label}
              <span className="nav-arrow">↗</span>
            </button>
          ))}
          {visible.length === 0 && (
            <p className="muted-note" style={{ padding: "0 10px" }}>
              No modules are enabled for this subscription.
            </p>
          )}

          <div className="nav-caption" style={{ marginTop: 18 }}>
            SYSTEM
          </div>
          <button
            type="button"
            className={`nav-item ${activePage === "settings" ? "active" : ""}`}
            onClick={() => setActivePage("settings")}
          >
            <span className="nav-mark">08</span>
            Settings
            <span className="nav-arrow">↗</span>
          </button>
        </nav>

        <div className="sidebar-bottom">
          <div className="avatar">{greeting.slice(0, 1).toUpperCase()}</div>
          <div className="profile-copy">
            <strong>{greeting}</strong>
            <small>{session.user.role}</small>
          </div>
          <button className="logout" type="button" onClick={onLogout} title="Sign out">
            ↗
          </button>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div>
            <span className="eyebrow">{pageEyebrow}</span>
            <h1>{pageTitle}</h1>
          </div>
          <div className="top-actions">
            <button
              type="button"
              onClick={handleManualPosSync}
              disabled={syncingDev}
              className="btn-secondary"
              style={{ padding: "6px 12px", fontSize: 12, fontWeight: 700 }}
            >
              {syncingDev ? "Syncing…" : "Sync POS (Dev)"}
            </button>
            {syncDevMsg && (
              <span style={{ fontSize: 11, opacity: 0.75 }}>{syncDevMsg}</span>
            )}
            <LeaseCountdown session={session} isOnline={isOnline} compact />
            <span className={`connection ${showOffline ? "offline" : ""}`}>
              <i />
              {showOffline ? "Offline mode" : "Cloud connected"}
            </span>
            <span className="plan-pill">{session.subscription.planCode}</span>
          </div>
        </header>

        {session.leaseState === "GRACE" && (
          <div className="warning">
            Offline lease is in its grace period. Connect to the internet to renew access and sync.
          </div>
        )}
        {session.leaseState === "EXPIRED" && (
          <div className="warning danger">
            Offline lease has expired. Reconnect to the cloud to renew access.
          </div>
        )}

        {activePage === "dashboard" && (
          <>
            <section className="welcome-grid">
              <div className="welcome-card">
                <span className="eyebrow">YOUR OPERATING SPACE</span>
                <h2>
                  Everything your
                  <br />
                  restaurant needs.
                </h2>
                <p>
                  Run daily operations locally. Cloud connectivity is used for identity, entitlement renewal and synchronization.
                </p>
                <div className="welcome-meta">
                  <span>
                    BRANCH <b>{session.branch.code}</b>
                  </span>
                  <span>
                    PLAN <b>{session.subscription.planCode}</b>
                  </span>
                </div>
              </div>

              <div className="status-card">
                <span className="eyebrow">SYSTEM STATUS</span>
                <div className="status-row">
                  <span>Local workspace</span>
                  <b className="status-ok">Ready</b>
                </div>
                <div className="status-row">
                  <span>Offline lease</span>
                  <b>{session.leaseState}</b>
                </div>
                <div className="status-row" style={{ alignItems: "center" }}>
                  <span>Lease remaining</span>
                  <LeaseCountdown session={session} isOnline={isOnline} />
                </div>
                <div className="status-row">
                  <span>Enabled modules</span>
                  <b>{visible.length}</b>
                </div>
                <div className="status-foot">
                  Your subscription controls which modules appear in the navigation.
                </div>
              </div>
            </section>

            <section className="section-head">
              <div>
                <span className="eyebrow">AVAILABLE MODULES</span>
                <h2>Workspace</h2>
              </div>
              <span className="module-count">{visible.length.toString().padStart(2, "0")} ENABLED</span>
            </section>

            <section className="module-grid">
              {visible.map((item, index) => (
                <button
                  type="button"
                  className="module-card"
                  key={item.key}
                  onClick={() => setActivePage(item.key)}
                >
                  <div className="module-top">
                    <span>{item.mark}</span>
                    <span>↗</span>
                  </div>
                  <h3>{item.label}</h3>
                  <p>{item.description}</p>
                  <div className="module-bottom">
                    <span>OPEN MODULE</span>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                  </div>
                </button>
              ))}
            </section>
          </>
        )}

        {activePage === "pos" && (
          <PosScreen
            session={session}
            onSyncFeatures={onSyncFeatures}
            editingOrder={editingOrder}
            onClearEditing={() => setEditingOrder(null)}
          />
        )}
        {activePage === "menu" && (
          <MenuPage session={session} isOnline={isOnline} />
        )}
        {activePage === "orders" && (
          <OrdersPage
            session={session}
            onEditOrder={(order) => {
              setEditingOrder(order);
              setActivePage("pos");
            }}
          />
        )}
        {activePage === "inventory" && <InventoryPage session={session} />}
        {activePage === "reports" && <ReportsPage session={session} />}
        {activePage === "recipe" && (
          <PlaceholderModulePage
            title="Recipe Management"
            description="Define dish recipes and auto-deduct stock from local inventory."
          />
        )}
        {activePage === "audit" && (
          <PlaceholderModulePage
            title="Audit & Logs"
            description="Inspect branch operations, cancellations, and sync audit history."
          />
        )}
        {activePage === "staff" && (
          <PlaceholderModulePage
            title="Staff Access"
            description="Manage branch staff accounts, roles, and local shift PINs."
          />
        )}
        {activePage === "settings" && (
          <SettingsPage session={session} onSyncFeatures={onSyncFeatures} />
        )}
      </section>

      <SyncAgent
        session={session}
        onNeedsLeaseRefresh={() => {
          void onSyncFeatures();
        }}
      />
      <UpdateBanner />
    </main>
  );
}