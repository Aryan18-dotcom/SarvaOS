"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserButton, useAuth, useUser } from "@clerk/nextjs";
import PortalShell from "@/components/PortalShell";
import StatCard from "@/components/StatCard";
import { api } from "@/lib/api";

function hasLocationCoords(doc: any): boolean {
  const coords = doc?.location?.coordinates;
  if (Array.isArray(coords) && coords.length === 2) {
    return Number.isFinite(Number(coords[0])) && Number.isFinite(Number(coords[1]));
  }
  const lat = Number(doc?.lat ?? doc?.latitude);
  const lng = Number(doc?.lng ?? doc?.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng);
}

function resolveQrBaseOrigin(): string {
  if (typeof window === "undefined") return "";
  const origin = window.location.origin;

  // In production builds, always use the current site origin
  if (process.env.NODE_ENV === "production") {
    return origin;
  }

  // In development, swap localhost/127.0.0.1 for LAN IPv4 so phones on Wi-Fi can open the QR
  const configuredHost = (
    process.env.NEXT_PUBLIC_QR_DEV_HOST ||
    process.env.NEXT_PUBLIC_LAN_IP ||
    ""
  ).trim();

  try {
    const parsed = new URL(origin);
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      if (configuredHost) {
        if (/^https?:\/\//i.test(configuredHost)) {
          return configuredHost.replace(/\/+$/, "");
        }
        const hostWithPort = configuredHost.includes(":")
          ? configuredHost
          : `${configuredHost}${parsed.port ? `:${parsed.port}` : ""}`;
        return `${parsed.protocol}//${hostWithPort}`;
      }
    }
  } catch {
    // Fallback to window origin
  }

  return origin;
}

function getMenuQrUrl(restaurantId: string, branchId?: string): string {
  const base = resolveQrBaseOrigin();
  const params = new URLSearchParams({ restaurantId });
  if (branchId) params.set("branchId", branchId);
  return `${base}/menu?${params.toString()}`;
}

function getQrImageUrl(targetUrl: string, size = 240): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=12&data=${encodeURIComponent(
    targetUrl
  )}`;
}

export default function OwnerDashboard() {
  const router = useRouter();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");

  // Inline single-UPI editor state
  const [editingRestId, setEditingRestId] = useState<string | null>(null);
  const [upiDraft, setUpiDraft] = useState("");
  const [payerDraft, setPayerDraft] = useState("");
  const [savingUpi, setSavingUpi] = useState(false);
  const [upiFeedback, setUpiFeedback] = useState<{
    restaurantId: string;
    message: string;
    isError?: boolean;
  } | null>(null);

  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const loadOverview = useCallback(async (existingToken?: string) => {
    const token =
      existingToken || sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;
    const overview = await api("/owner/overview", {}, token);
    console.log(overview);
    setData(overview);
  }, []);

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      sessionStorage.removeItem("sarva_owner_access");
      router.replace("/owner/login");
      return;
    }

    (async () => {
      try {
        const clerkToken = await getToken();
        const profile = {
          email: user?.primaryEmailAddress?.emailAddress,
          phone: user?.primaryPhoneNumber?.phoneNumber,
          name: user?.fullName || user?.username || "",
          imageUrl: user?.imageUrl,
        };
        const session: any = await api(
          "/auth/owner/exchange",
          { method: "POST", body: JSON.stringify(profile) },
          clerkToken || undefined
        );
        sessionStorage.setItem("sarva_owner_access", session.accessToken);
        await loadOverview(session.accessToken);
      } catch (e) {
        const msg = (e as Error).message;
        if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
          sessionStorage.removeItem("sarva_owner_access");
          router.replace("/owner/login");
          return;
        }
        setError(msg);
      }
    })();
  }, [isLoaded, isSignedIn, getToken, user, router, loadOverview]);

  // Listen for live SSE updates relayed by PortalShell
  useEffect(() => {
    const onLiveUpdate = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      const { restaurant, branch, subscription } = detail;

      if (restaurant || branch || subscription) {
        setData((prev: any) => {
          if (!prev) return prev;

          const nextRestaurants =
            restaurant &&
            !prev.restaurants?.some((r: any) => r._id === restaurant._id)
              ? [restaurant, ...(prev.restaurants || [])]
              : prev.restaurants || [];

          const nextBranches =
            branch && !prev.branches?.some((b: any) => b._id === branch._id)
              ? [branch, ...(prev.branches || [])]
              : prev.branches || [];

          const nextSubscriptions = subscription
            ? [
                subscription,
                ...(prev.subscriptions || []).filter(
                  (s: any) =>
                    s._id !== subscription._id &&
                    s.restaurantId !== subscription.restaurantId
                ),
              ]
            : prev.subscriptions || [];

          const nextApplications = (prev.applications || []).map((a: any) => {
            const matchesAppId =
              restaurant?.applicationId && a._id === restaurant.applicationId;
            const matchesName =
              restaurant?.name &&
              a.restaurantName?.toLowerCase() === restaurant.name.toLowerCase();

            if (matchesAppId || matchesName) {
              return { ...a, status: "APPROVED" };
            }
            return a;
          });

          return {
            ...prev,
            restaurants: nextRestaurants,
            branches: nextBranches,
            subscriptions: nextSubscriptions,
            applications: nextApplications,
          };
        });
      }

      loadOverview().catch(() => {});
    };

    window.addEventListener("sarva:owner-data-updated", onLiveUpdate);
    return () => {
      window.removeEventListener("sarva:owner-data-updated", onLiveUpdate);
    };
  }, [loadOverview]);

  const openUpiEditor = (restaurant: any) => {
    setEditingRestId(restaurant._id);
    setUpiDraft(restaurant.upiId || "");
    setPayerDraft(restaurant.upiPayerName || restaurant.name || "");
    setUpiFeedback(null);
  };

  const cancelUpiEditor = () => {
    setEditingRestId(null);
    setUpiDraft("");
    setPayerDraft("");
  };

  const saveUpiId = async (restaurant: any) => {
    const trimmedUpi = upiDraft.trim();
    if (!/^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/.test(trimmedUpi)) {
      setUpiFeedback({
        restaurantId: restaurant._id,
        message: "Enter a valid UPI ID (e.g. restaurant@okicici).",
        isError: true,
      });
      return;
    }

    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;

    setSavingUpi(true);
    setUpiFeedback(null);
    try {
      await api(
        `/owner/restaurants/${restaurant._id}/upi`,
        {
          method: "PATCH",
          body: JSON.stringify({
            upiId: trimmedUpi,
            upiPayerName: payerDraft.trim() || restaurant.name,
          }),
        },
        token
      );

      setData((prev: any) => {
        if (!prev) return prev;
        return {
          ...prev,
          restaurants: (prev.restaurants || []).map((r: any) =>
            r._id === restaurant._id
              ? {
                  ...r,
                  upiId: trimmedUpi,
                  upiPayerName: payerDraft.trim() || restaurant.name,
                }
              : r
          ),
        };
      });

      setEditingRestId(null);
      setUpiFeedback({
        restaurantId: restaurant._id,
        message: "UPI ID saved. All branches will use this ID after sync.",
      });
    } catch (err) {
      setUpiFeedback({
        restaurantId: restaurant._id,
        message:
          err instanceof Error ? err.message : "Failed to save UPI ID.",
        isError: true,
      });
    } finally {
      setSavingUpi(false);
    }
  };

  const handleDownloadQr = async (
    dlKey: string,
    fileBase: string,
    qrUrl: string
  ) => {
    const imgUrl = getQrImageUrl(qrUrl, 512);
    setDownloadingKey(dlKey);
    try {
      const res = await fetch(imgUrl);
      if (!res.ok) throw new Error("Failed to download QR image.");
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeSlug = String(fileBase || "menu")
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, "-");
      link.href = objectUrl;
      link.download = `${safeSlug}-qr-menu.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      window.open(imgUrl, "_blank", "noopener,noreferrer");
    } finally {
      setDownloadingKey(null);
    }
  };

  const handlePrintQr = (
    displayTitle: string,
    qrUrl: string,
    radiusMeters: number
  ) => {
    const imgUrl = getQrImageUrl(qrUrl, 400);
    const printWin = window.open("", "_blank", "width=480,height=640");
    if (!printWin) return;

    const title = String(displayTitle || "Restaurant Menu").replace(
      /[<>&"]/g,
      ""
    );

    printWin.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${title} - QR Menu</title>
          <style>
            body {
              font-family: system-ui, -apple-system, sans-serif;
              display: grid;
              place-items: center;
              min-height: 100vh;
              margin: 0;
              color: #111827;
            }
            .card {
              text-align: center;
              border: 1px solid #e5e7eb;
              border-radius: 18px;
              padding: 28px;
              max-width: 340px;
            }
            .eyebrow {
              font-size: 11px;
              font-weight: 800;
              letter-spacing: 0.08em;
              color: #15803d;
            }
            h1 { margin: 8px 0 4px; font-size: 24px; }
            p { margin: 6px 0 0; font-size: 12px; color: #64748b; word-break: break-all; }
            img { width: 240px; height: 240px; margin-top: 16px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="eyebrow">SCAN TO VIEW MENU</div>
            <h1>${title}</h1>
            <img src="${imgUrl}" alt="QR Menu for ${title}" onload="window.print(); window.close();" />
            <p>Geofence: ${radiusMeters}m radius</p>
            <p>${qrUrl}</p>
          </div>
        </body>
      </html>
    `);
    printWin.document.close();
  };

  if (!isLoaded || !isSignedIn) {
    return <div style={{ padding: 40 }}>Loading...</div>;
  }

  return (
    <PortalShell type="owner">
      <div className="topbar">
        <div>
          <div className="eyebrow">OWNER WORKSPACE</div>
          <h1 className="page-title">
            Good to see you, {user?.firstName || "Owner"}
          </h1>
        </div>
        <div className="row" style={{ alignItems: "center", gap: 12 }}>
          <span className="pill">OWNER</span>
          <UserButton
            appearance={{
              elements: {
                avatarBox: { width: 34, height: 34 },
              },
            }}
          />
        </div>
      </div>

      {error && <div className="notice">{error}</div>}

      <div className="stat-grid">
        <StatCard label="Restaurants" value={data?.restaurants?.length ?? "—"} />
        <StatCard label="Branches" value={data?.branches?.length ?? "—"} />
        <StatCard
          label="Applications"
          value={data?.applications?.length ?? "—"}
        />
        <StatCard
          label="Subscriptions"
          value={data?.subscriptions?.length ?? "—"}
        />
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="between">
            <h3 style={{ marginTop: 0 }}>Your restaurants</h3>
            <a className="btn" href="/owner/register">
              Register restaurant
            </a>
          </div>
          {data?.restaurants?.length ? (
            data.restaurants.map((r: any) => {
              const isEditing = editingRestId === r._id;
              const hasUpi = Boolean(r.upiId);
              const restaurantBranches = (data?.branches || []).filter(
                (b: any) => String(b.restaurantId) === String(r._id)
              );

              return (
                <div
                  key={r._id}
                  style={{ padding: "13px 0", borderTop: "1px solid #edf0ed" }}
                >
                  <div className="between" style={{ alignItems: "flex-start" }}>
                    <div>
                      <b>{r.name}</b>
                      <span className="pill" style={{ marginLeft: 10 }}>
                        {r.status}
                      </span>
                      <div
                        className="muted"
                        style={{ fontSize: 11, marginTop: 5 }}
                      >
                        {r.slug}
                      </div>
                    </div>

                    {!isEditing && (
                      <button
                        type="button"
                        className="btn"
                        style={{ fontSize: 12, padding: "6px 12px" }}
                        onClick={() => openUpiEditor(r)}
                      >
                        {hasUpi ? "Edit UPI ID" : "Add UPI ID"}
                      </button>
                    )}
                  </div>

                  {/* Single Restaurant UPI ID display or inline editor */}
                  {!isEditing ? (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: 12,
                        color: hasUpi ? "#163029" : "#6b7280",
                      }}
                    >
                      <b>UPI ID:</b>{" "}
                      {hasUpi ? (
                        <span>
                          {r.upiId}
                          {r.upiPayerName ? ` (${r.upiPayerName})` : ""}
                        </span>
                      ) : (
                        <span>Not added yet</span>
                      )}
                    </div>
                  ) : (
                    <div
                      style={{
                        marginTop: 10,
                        padding: 12,
                        borderRadius: 10,
                        border: "1px solid #e5e7eb",
                        background: "#f9fafb",
                        display: "grid",
                        gap: 8,
                      }}
                    >
                      <label style={{ fontSize: 11, fontWeight: 700 }}>
                        UPI ID (shared across all branches)
                        <input
                          value={upiDraft}
                          onChange={(e) => setUpiDraft(e.target.value)}
                          placeholder="e.g. restaurant@okicici"
                          style={{
                            width: "100%",
                            marginTop: 4,
                            padding: "8px 10px",
                            borderRadius: 6,
                            border: "1px solid #d1d5db",
                            fontSize: 13,
                            boxSizing: "border-box",
                          }}
                        />
                      </label>
                      <label style={{ fontSize: 11, fontWeight: 700 }}>
                        PAYEE NAME (OPTIONAL)
                        <input
                          value={payerDraft}
                          onChange={(e) => setPayerDraft(e.target.value)}
                          placeholder={r.name}
                          style={{
                            width: "100%",
                            marginTop: 4,
                            padding: "8px 10px",
                            borderRadius: 6,
                            border: "1px solid #d1d5db",
                            fontSize: 13,
                            boxSizing: "border-box",
                          }}
                        />
                      </label>
                      <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          className="btn"
                          disabled={savingUpi}
                          onClick={() => void saveUpiId(r)}
                          style={{ fontSize: 12, padding: "6px 14px" }}
                        >
                          {savingUpi ? "Saving…" : "Save UPI ID"}
                        </button>
                        <button
                          type="button"
                          disabled={savingUpi}
                          onClick={cancelUpiEditor}
                          style={{
                            fontSize: 12,
                            padding: "6px 12px",
                            borderRadius: 6,
                            border: "1px solid #d1d5db",
                            background: "#fff",
                            cursor: "pointer",
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {upiFeedback && upiFeedback.restaurantId === r._id && (
                    <div
                      style={{
                        marginTop: 6,
                        fontSize: 12,
                        color: upiFeedback.isError ? "#b91c1c" : "#15803d",
                      }}
                    >
                      {upiFeedback.message}
                    </div>
                  )}

                  {/* Per-Branch Menu QR Previews */}
                  <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                    {restaurantBranches.length > 0 ? (
                      restaurantBranches.map((branch: any) => {
                        const branchReady =
                          hasLocationCoords(branch) || hasLocationCoords(r);
                        const qrUrl = getMenuQrUrl(r._id, branch._id);
                        const qrImgUrl = getQrImageUrl(qrUrl, 190);
                        const radiusMeters = Number(
                          branch.qrRadiusMeters ?? r.qrRadiusMeters ?? 500
                        );
                        const geofenceEnabled =
                          branch.qrGeofenceEnabled ??
                          r.qrGeofenceEnabled ??
                          true;
                        const dlKey = `${r._id}-${branch._id}`;

                        return (
                          <div
                            key={branch._id}
                            style={{
                              padding: 12,
                              borderRadius: 12,
                              border: "1px solid #e5e7eb",
                              background: "#fafaf9",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 8,
                                marginBottom: 10,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 800,
                                  letterSpacing: "0.06em",
                                  color: "#0f3d2e",
                                }}
                              >
                                MENU QR ·{" "}
                                {String(branch.name || "BRANCH").toUpperCase()}
                              </span>
                              <span className="pill">
                                {geofenceEnabled === false
                                  ? "GEOFENCE OFF"
                                  : `${radiusMeters}m RADIUS`}
                              </span>
                            </div>

                            {branchReady ? (
                              <div style={{ display: "grid", gap: 10 }}>
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 14,
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <img
                                    src={qrImgUrl}
                                    alt={`QR Menu for ${r.name} - ${branch.name}`}
                                    width={124}
                                    height={124}
                                    style={{
                                      borderRadius: 10,
                                      border: "1px solid #e5e7eb",
                                      background: "#fff",
                                      padding: 6,
                                    }}
                                  />
                                  <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                                    <div
                                      style={{
                                        fontSize: 12,
                                        fontWeight: 700,
                                        color: "#111827",
                                      }}
                                    >
                                      {branch.name}
                                      {branch.code ? ` (${branch.code})` : ""}
                                    </div>
                                    <div
                                      className="muted"
                                      style={{
                                        fontSize: 11,
                                        marginTop: 4,
                                        wordBreak: "break-all",
                                      }}
                                    >
                                      {qrUrl}
                                    </div>
                                  </div>
                                </div>

                                <div className="row" style={{ gap: 8 }}>
                                  <button
                                    type="button"
                                    className="btn"
                                    disabled={downloadingKey === dlKey}
                                    onClick={() =>
                                      void handleDownloadQr(
                                        dlKey,
                                        `${r.slug || r.name}-${branch.name}`,
                                        qrUrl
                                      )
                                    }
                                    style={{ fontSize: 12, padding: "7px 12px" }}
                                  >
                                    {downloadingKey === dlKey
                                      ? "Downloading…"
                                      : "Download QR"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn secondary"
                                    onClick={() =>
                                      handlePrintQr(
                                        `${r.name} — ${branch.name}`,
                                        qrUrl,
                                        radiusMeters
                                      )
                                    }
                                    style={{ fontSize: 12, padding: "7px 12px" }}
                                  >
                                    Print QR
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div
                                role="alert"
                                style={{
                                  padding: 12,
                                  borderRadius: 10,
                                  background: "#fef2f2",
                                  border: "1px solid #fecaca",
                                  color: "#991b1b",
                                  display: "grid",
                                  gap: 8,
                                }}
                              >
                                <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                                  Location setting is not configured for{" "}
                                  {branch.name}.
                                </div>
                                <div style={{ fontSize: 12, lineHeight: 1.5 }}>
                                  Set GPS coordinates and your 500m / 1km QR
                                  geofence in Branches before printing or
                                  sharing this branch&apos;s Menu QR.
                                </div>
                                <div>
                                  <button
                                    type="button"
                                    className="btn"
                                    onClick={() =>
                                      router.push("/owner/branches")
                                    }
                                    style={{ fontSize: 12, padding: "7px 14px" }}
                                  >
                                    Set Location &amp; QR Geofence
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div
                        role="alert"
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          background: "#fef2f2",
                          border: "1px solid #fecaca",
                          color: "#991b1b",
                          display: "grid",
                          gap: 8,
                        }}
                      >
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                          No branches configured for this restaurant yet.
                        </div>
                        <div>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => router.push("/owner/branches")}
                            style={{ fontSize: 12, padding: "7px 14px" }}
                          >
                            Create Branch &amp; Set QR Geofence
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <p className="muted" style={{ fontSize: 13 }}>
              No approved restaurant yet. Submit your first application to get
              started.
            </p>
          )}
        </div>

        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Application activity</h3>
          {data?.applications?.length ? (
            data.applications.map((a: any) => (
              <div
                key={a._id}
                style={{ padding: "12px 0", borderTop: "1px solid #edf0ed" }}
              >
                <div className="between">
                  <b style={{ fontSize: 13 }}>{a.restaurantName}</b>
                  <span
                    className={`pill ${
                      a.status === "PENDING"
                        ? "warn"
                        : a.status === "REJECTED"
                        ? "danger"
                        : ""
                    }`}
                  >
                    {a.status}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 11, marginTop: 5 }}>
                  {new Date(a.createdAt).toLocaleDateString()}
                </div>
              </div>
            ))
          ) : (
            <p className="muted" style={{ fontSize: 13 }}>
              Your application updates will appear here.
            </p>
          )}
        </div>
      </div>
    </PortalShell>
  );
}