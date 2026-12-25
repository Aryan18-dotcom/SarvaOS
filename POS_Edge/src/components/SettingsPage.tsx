"use client";

import { useEffect, useState } from "react";
import type { AppSession } from "../lib/types";
import { syncAllFromCloud } from "../lib/sync";
import { LeaseCountdown } from "./LeaseCountdown";
import { PrinterSettingsPage } from "./PrinterSettingsPage";

const CLOUD =
  process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos";

type Props = {
  session: AppSession;
  onSyncFeatures: () => Promise<{ ok: boolean; message: string }>;
};

export function SettingsPage({ session, onSyncFeatures }: Props) {
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");
  const [version, setVersion] = useState("0.2.0");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState("");

  useEffect(() => {
    window.sarvaDesktop?.getAppVersion?.().then(setVersion).catch(() => {});
  }, []);

  async function handleSync() {
    setSyncing(true);
    setSyncMsg("");
    try {
      const result = await onSyncFeatures();
      const fullPull = await syncAllFromCloud({
        accessToken: session.accessToken,
        branchId: session.branch.id,
        entitlementsVersion: (session as any).entitlementsVersion ?? 0,
      });

      if (result.ok && fullPull.ok) {
        setSyncMsg(
          `${result.message} Full data sync complete (${fullPull.count} menu items & UPI settings refreshed).`
        );
      } else if (fullPull.ok) {
        setSyncMsg(
          `Synced ${fullPull.count} menu items & UPI settings. ${result.message}`
        );
      } else {
        setSyncMsg(result.message);
      }
    } catch (err) {
      setSyncMsg(
        err instanceof Error ? err.message : "Sync failed. Check connection."
      );
    } finally {
      setSyncing(false);
    }
  }

  async function handleCheckUpdate() {
    setCheckingUpdate(true);
    setUpdateMsg("");
    try {
      if (!navigator.onLine) {
        setUpdateMsg("You are offline. Connect to the internet to check for updates.");
        return;
      }

      const currentVersion =
        (await window.sarvaDesktop?.getAppVersion?.()) ?? version ?? "0.2.0";

      // 1. Always call Cloud_Server /app-version API (works in dev & production)
      const res = await fetch(
        `${CLOUD}/app-version?currentVersion=${encodeURIComponent(currentVersion)}`,
        { cache: "no-store" }
      );
      const body = await res.json().catch(() => ({}));
      const data = body?.data;

      if (!res.ok || !data) {
        setUpdateMsg(body?.message || `Update check failed (HTTP ${res.status}).`);
        return;
      }

      if (data.forceUpdate) {
        setUpdateMsg(
          `Security update required (v${data.latestVersion}). ${data.notes || ""}`
        );
      } else if (data.updateAvailable) {
        setUpdateMsg(
          `Update available: v${data.latestVersion}. ${data.notes || ""}`
        );
      } else {
        setUpdateMsg(`You are on the latest version (v${currentVersion}).`);
      }

      // 2. Also trigger electron-updater when running the packaged .exe
      if (window.sarvaDesktop?.checkForUpdates) {
        const updaterRes = await window.sarvaDesktop.checkForUpdates();
        if (updaterRes.status === "dev") {
          setUpdateMsg((prev) => `${prev} (Dev mode: binary download disabled.)`);
        }
      }
    } catch (err) {
      setUpdateMsg(
        err instanceof Error ? err.message : "Could not check for updates."
      );
    } finally {
      setCheckingUpdate(false);
    }
  }

  return (
    <div className="page-stack">
      <div className="page-panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">SUBSCRIPTION & ENTITLEMENTS</span>
            <h3>Plan & Enabled Features</h3>
            <p className="muted-note">
              Refresh your offline lease, menu, and restaurant UPI ID immediately after an Owner makes changes.
            </p>
          </div>
          <button
            className="btn-primary"
            type="button"
            disabled={syncing}
            onClick={handleSync}
          >
            {syncing ? "Syncing…" : "Sync Features & Plan"}
          </button>
        </div>

        {syncMsg && (
          <p className="muted-note" style={{ marginBottom: 12 }}>
            <strong>{syncMsg}</strong>
          </p>
        )}

        <div className="status-row">
          <span>Active plan</span>
          <b>{session.subscription.planCode}</b>
        </div>
        <div className="status-row" style={{ alignItems: "center" }}>
          <span>Offline lease</span>
          <LeaseCountdown session={session} isOnline={navigator.onLine} />
        </div>
        <div className="status-row">
          <span>Enabled features</span>
          <b>{session.subscription.effectiveFeatures.join(", ") || "None"}</b>
        </div>
      </div>

      <div className="page-panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">APPLICATION & SECURITY</span>
            <h3>Software Updates</h3>
            <p className="muted-note">
              Current installed version: <b>v{version}</b>
            </p>
          </div>
          <button
            className="btn-secondary"
            type="button"
            disabled={checkingUpdate}
            onClick={handleCheckUpdate}
          >
            {checkingUpdate ? "Checking…" : "Check for Updates"}
          </button>
        </div>
        {updateMsg && (
          <p className="muted-note">
            <strong>{updateMsg}</strong>
          </p>
        )}
      </div>
      <PrinterSettingsPage />
    </div>
  );
}