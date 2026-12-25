"use client";

import { useEffect, useState } from "react";
import type { UpdateStatus } from "../types/desktop";

const CLOUD =
  process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos";

export function UpdateBanner({ forceUpdate = false }: { forceUpdate?: boolean }) {
  const [state, setState] = useState<UpdateStatus>({ status: "idle" });
  const [dismissed, setDismissed] = useState(false);
  const [serverForce, setServerForce] = useState(false);
  const [serverNotes, setServerNotes] = useState("");
  const [serverLatest, setServerLatest] = useState("");

  // 1. Listen to electron-updater IPC events (background download progress & ready state)
  useEffect(() => {
    if (typeof window === "undefined" || !window.sarvaDesktop?.onUpdateStatus) {
      return;
    }
    return window.sarvaDesktop.onUpdateStatus((data) => {
      setState(data);
      if (data.status === "available" || data.status === "downloaded") {
        setDismissed(false);
      }
    });
  }, []);

  // 2. Check Cloud_Server minimum supported version / forceUpdate flag
  useEffect(() => {
    let active = true;

    async function checkServerVersion() {
      if (typeof window === "undefined" || !navigator.onLine) return;
      try {
        const currentVersion =
          (await window.sarvaDesktop?.getAppVersion?.()) ?? "0.0.0";
        const res = await fetch(
          `${CLOUD}/app-version?currentVersion=${encodeURIComponent(currentVersion)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const body = await res.json().catch(() => ({}));
        const data = body?.data;
        if (!active || !data) return;

        if (data.forceUpdate) {
          setServerForce(true);
          setServerLatest(data.latestVersion || "");
          setServerNotes(
            data.notes ||
              "A critical security update is required to continue using SarvaOS POS."
          );
          setDismissed(false);
        }
      } catch {
        // Offline or unreachable — keep POS running locally
      }
    }

    checkServerVersion();
    window.addEventListener("online", checkServerVersion);
    return () => {
      active = false;
      window.removeEventListener("online", checkServerVersion);
    };
  }, []);

  const isForced =
    forceUpdate ||
    serverForce ||
    ("forceUpdate" in state && Boolean(state.forceUpdate));

  // If neither forced by server nor showing an active electron-updater state, render nothing
  if (
    !isForced &&
    (state.status === "idle" ||
      state.status === "checking" ||
      state.status === "up-to-date" ||
      state.status === "dev" ||
      state.status === "error")
  ) {
    return null;
  }

  if (dismissed && !isForced) return null;

  const content = (
    <div className={isForced ? "update-modal" : "update-toast"}>
      <span className="eyebrow">
        {isForced ? "SECURITY UPDATE REQUIRED" : "APP UPDATE"}
      </span>

      {state.status === "available" && (
        <>
          <h3>Version {state.version} available</h3>
          <p>
            Downloading update in the background. You can keep billing while it
            downloads.
          </p>
        </>
      )}

      {state.status === "downloading" && (
        <>
          <h3>Downloading update…</h3>
          <p>{state.percent}% complete</p>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${state.percent}%` }}
            />
          </div>
        </>
      )}

      {state.status === "downloaded" && (
        <>
          <h3>Version {state.version} is ready</h3>
          <p>
            {state.releaseNotes ||
              serverNotes ||
              "Restart SarvaOS POS to apply the latest updates and security fixes."}
          </p>
        </>
      )}

      {isForced &&
        state.status !== "available" &&
        state.status !== "downloading" &&
        state.status !== "downloaded" && (
          <>
            <h3>
              Update required{serverLatest ? ` (v${serverLatest})` : ""}
            </h3>
            <p>
              {serverNotes ||
                "Your installed version is no longer supported. Check for updates to continue."}
            </p>
          </>
        )}

      <div className="update-actions">
        {state.status === "downloaded" ? (
          <button
            type="button"
            className="btn-primary"
            onClick={() => window.sarvaDesktop?.installUpdate()}
          >
            Restart & Update
          </button>
        ) : isForced ? (
          <button
            type="button"
            className="btn-primary"
            onClick={() => window.sarvaDesktop?.checkForUpdates()}
          >
            Check & Download Update
          </button>
        ) : null}

        {!isForced && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setDismissed(true)}
          >
            Later
          </button>
        )}
      </div>
    </div>
  );

  if (isForced) {
    return <div className="update-backdrop">{content}</div>;
  }

  return content;
}