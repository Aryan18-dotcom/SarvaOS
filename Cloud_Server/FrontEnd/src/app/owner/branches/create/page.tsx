"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import PortalShell from "@/components/PortalShell";
import FeatureGuard from "@/components/FeatureGuard";
import { api } from "@/lib/api";

export default function CreateBranchPage() {
  const router = useRouter();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [data, setData] = useState<any>(null);
  const [restaurantId, setRestaurantId] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [qrGeofenceEnabled, setQrGeofenceEnabled] = useState(true);
  const [qrRadiusMeters, setQrRadiusMeters] = useState<500 | 1000>(500);
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [geoBusy, setGeoBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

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
      }>("/owner/overview", {}, token);
      setData(overview);
      if (!restaurantId && overview.restaurants?.length) {
        setRestaurantId(overview.restaurants[0]._id);
      }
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

  function captureCurrentGps() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Geolocation is not supported in this browser.");
      return;
    }
    setGeoBusy(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setGeoBusy(false);
      },
      (err) => {
        setError(err.message || "Unable to fetch GPS location.");
        setGeoBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const token = sessionStorage.getItem("sarva_owner_access") || "";
      const created: any = await api(
        "/owner/branches",
        {
          method: "POST",
          body: JSON.stringify({
            restaurantId,
            name: name.trim(),
            code: code.trim().toUpperCase(),
          }),
        },
        token
      );

      const branchId = created?._id || created?.id || created?.data?._id;
      const latNum = Number(lat);
      const lngNum = Number(lng);
      if (branchId) {
        const qrPayload: Record<string, any> = {
          qrGeofenceEnabled,
          qrRadiusMeters,
        };
        if (
          lat.trim() !== "" &&
          lng.trim() !== "" &&
          Number.isFinite(latNum) &&
          Number.isFinite(lngNum)
        ) {
          qrPayload.lat = latNum;
          qrPayload.lng = lngNum;
        }
        await api(
          `/owner/branches/${branchId}/qr-settings`,
          { method: "PATCH", body: JSON.stringify(qrPayload) },
          token
        ).catch(() => {});
      }

      setName("");
      setCode("");
      setLat("");
      setLng("");
      setMessage("Branch and QR geofence settings created successfully.");
    } catch (e) {
      const msg = (e as Error).message;
      if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
        sessionStorage.removeItem("sarva_owner_access");
        router.replace("/owner/login");
        return;
      }
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  if (!isLoaded || !isSignedIn) {
    return <div style={{ padding: 40 }}>Loading...</div>;
  }

  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="multiBranch" title="Multi-Branch Creation">
        <div className="topbar">
          <div>
            <div className="eyebrow">MULTI-BRANCH</div>
            <h1 className="page-title">Create a new branch</h1>
          </div>
          <Link href="/owner/branches" className="btn secondary">
            View all branches
          </Link>
        </div>

        {error && <div className="notice" style={{ marginBottom: 14 }}>{error}</div>}
        {message && (
          <div className="notice" style={{ color: "#315c55", marginBottom: 14 }}>
            {message}
          </div>
        )}

        <div className="grid-2">
          <form className="panel" onSubmit={handleCreate}>
            <h3 style={{ marginTop: 0 }}>New outlet details</h3>

            <div className="field">
              <label>Restaurant</label>
              <select
                className="input"
                value={restaurantId}
                onChange={(e) => setRestaurantId(e.target.value)}
                required
              >
                <option value="">Select restaurant</option>
                {data?.restaurants?.map((r: any) => (
                  <option key={r._id} value={r._id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>Branch name</label>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="e.g. Satellite Road"
              />
            </div>

            <div className="field">
              <label>Branch code</label>
              <input
                className="input"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                required
                maxLength={14}
                placeholder="e.g. SAT01"
              />
            </div>

            <div className="field">
              <label>QR Menu Geofence Radius</label>
              <select
                className="input"
                value={qrRadiusMeters}
                onChange={(e) =>
                  setQrRadiusMeters(Number(e.target.value) === 1000 ? 1000 : 500)
                }
              >
                <option value={500}>500 meters</option>
                <option value={1000}>1 km (1000 meters)</option>
              </select>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Latitude (optional)</label>
                <input
                  className="input"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="23.022505"
                />
              </div>
              <div className="field">
                <label>Longitude (optional)</label>
                <input
                  className="input"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  placeholder="72.571362"
                />
              </div>
            </div>

            <div className="row" style={{ marginBottom: 12 }}>
              <button
                type="button"
                className="btn secondary"
                disabled={geoBusy || busy}
                onClick={captureCurrentGps}
              >
                {geoBusy ? "Fetching GPS..." : "Use Current GPS"}
              </button>
              <label
                style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}
              >
                <input
                  type="checkbox"
                  checked={qrGeofenceEnabled}
                  onChange={(e) => setQrGeofenceEnabled(e.target.checked)}
                />
                Enforce QR boundary
              </label>
            </div>

            <p className="muted" style={{ fontSize: 11 }}>
              Branch creation is validated against your active subscription&apos;s
              branch limit.
            </p>

            <button
              className="btn"
              disabled={busy || !data?.restaurants?.length}
            >
              {busy ? "Creating..." : "Create Branch"}
            </button>
          </form>

          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Multi-branch limits</h3>
            <p className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>
              Each approved restaurant starts with a default Main Branch.
              Additional outlets created here count toward your plan&apos;s
              branch allowance. Frozen restaurants and inactive subscriptions
              cannot create new branches.
            </p>
          </div>
        </div>
      </FeatureGuard>
    </PortalShell>
  );
}