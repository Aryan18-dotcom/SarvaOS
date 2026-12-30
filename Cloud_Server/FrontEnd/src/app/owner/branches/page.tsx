"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";
import { computeEffectiveFeatures } from "@/lib/features";

type GeoLocation = {
  type?: "Point";
  coordinates?: [number, number]; // [lng, lat]
};

type Branch = {
  _id: string;
  name: string;
  code: string;
  restaurantId: string;
  status: "ACTIVE" | "FROZEN" | "CLOSED";
  location?: GeoLocation;
  qrGeofenceEnabled?: boolean;
  qrRadiusMeters?: number;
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

  // QR & Geofence modal state
  const [qrBranch, setQrBranch] = useState<Branch | null>(null);
  const [qrEnabled, setQrEnabled] = useState(true);
  const [qrRadius, setQrRadius] = useState<500 | 1000>(500);
  const [qrLat, setQrLat] = useState("");
  const [qrLng, setQrLng] = useState("");
  const [geoBusy, setGeoBusy] = useState(false);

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

  function openQrModal(b: Branch) {
    setError("");
    setMessage("");
    setQrBranch(b);
    setQrEnabled(b.qrGeofenceEnabled ?? true);
    setQrRadius(b.qrRadiusMeters === 1000 ? 1000 : 500);
    const coords = b.location?.coordinates;
    if (Array.isArray(coords) && coords.length === 2) {
      setQrLng(String(coords[0]));
      setQrLat(String(coords[1]));
    } else {
      setQrLat("");
      setQrLng("");
    }
  }

  function captureCurrentGps() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Geolocation is not supported in this browser.");
      return;
    }
    setGeoBusy(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setQrLat(pos.coords.latitude.toFixed(6));
        setQrLng(pos.coords.longitude.toFixed(6));
        setGeoBusy(false);
      },
      (err) => {
        setError(err.message || "Unable to fetch current GPS location.");
        setGeoBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleSaveQrSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!qrBranch) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const token = sessionStorage.getItem("sarva_owner_access") || "";
      const payload: Record<string, any> = {
        qrGeofenceEnabled: qrEnabled,
        qrRadiusMeters: qrRadius,
      };
      const latNum = Number(qrLat);
      const lngNum = Number(qrLng);
      if (
        qrLat.trim() !== "" &&
        qrLng.trim() !== "" &&
        Number.isFinite(latNum) &&
        Number.isFinite(lngNum)
      ) {
        payload.lat = latNum;
        payload.lng = lngNum;
      }

      await api(
        `/owner/branches/${qrBranch._id}/qr-settings`,
        { method: "PATCH", body: JSON.stringify(payload) },
        token
      );
      setQrBranch(null);
      setMessage("Branch QR menu & geofence settings saved.");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function getBranchQrUrl(b: Branch): string {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/menu?restaurantId=${encodeURIComponent(
      b.restaurantId
    )}&branchId=${encodeURIComponent(b._id)}`;
  }

  async function copyBranchQr(b: Branch) {
    const url = getBranchQrUrl(b);
    try {
      await navigator.clipboard.writeText(url);
      setMessage(`Copied QR menu link for ${b.name}.`);
    } catch {
      setMessage(url);
    }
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
              <th>QR Geofence</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {data?.branches?.map((b: Branch) => {
              const isMain = b.name.toLowerCase() === "main branch";
              const showDelete = canDeleteBranch(b);
              const hasCoords =
                Array.isArray(b.location?.coordinates) &&
                b.location.coordinates.length === 2;
              const radiusLabel = `${b.qrRadiusMeters || 500}m`;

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
                        b.qrGeofenceEnabled === false ? "warn" : ""
                      }`}
                    >
                      {b.qrGeofenceEnabled === false
                        ? "OFF"
                        : `${radiusLabel}${hasCoords ? " · GPS" : " · No GPS"}`}
                    </span>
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
                        onClick={() => openQrModal(b)}
                      >
                        QR &amp; Geofence
                      </button>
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

      {/* QR Menu & Geofence Modal */}
      {qrBranch && (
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
          onClick={() => !busy && setQrBranch(null)}
        >
          <form
            className="panel"
            style={{ width: "100%", maxWidth: 500 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveQrSettings}
          >
            <h3 style={{ marginTop: 0 }}>QR Menu &amp; Geofence · {qrBranch.name}</h3>

            <div className="field">
              <label
                style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
              >
                <input
                  type="checkbox"
                  checked={qrEnabled}
                  onChange={(e) => setQrEnabled(e.target.checked)}
                />
                Enable location boundary check (blocks remote QR scans)
              </label>
            </div>

            <div className="field">
              <label>Boundary Radius</label>
              <select
                className="input"
                value={qrRadius}
                onChange={(e) =>
                  setQrRadius(Number(e.target.value) === 1000 ? 1000 : 500)
                }
              >
                <option value={500}>500 meters (Recommended)</option>
                <option value={1000}>1 km (1000 meters)</option>
              </select>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Latitude</label>
                <input
                  className="input"
                  value={qrLat}
                  onChange={(e) => setQrLat(e.target.value)}
                  placeholder="e.g. 23.022505"
                />
              </div>
              <div className="field">
                <label>Longitude</label>
                <input
                  className="input"
                  value={qrLng}
                  onChange={(e) => setQrLng(e.target.value)}
                  placeholder="e.g. 72.571362"
                />
              </div>
            </div>

            <div className="row" style={{ marginBottom: 14 }}>
              <button
                type="button"
                className="btn secondary"
                disabled={geoBusy || busy}
                onClick={captureCurrentGps}
              >
                {geoBusy ? "Fetching GPS..." : "Use Current GPS"}
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => copyBranchQr(qrBranch)}
              >
                Copy QR Link
              </button>
            </div>

            <div className="notice" style={{ marginBottom: 14, wordBreak: "break-all" }}>
              QR URL: <code>{getBranchQrUrl(qrBranch)}</code>
            </div>

            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => setQrBranch(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? "Saving..." : "Save QR Settings"}
              </button>
            </div>
          </form>
        </div>
      )}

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