"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth, useUser } from "@clerk/nextjs";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";

const INITIAL_RESTAURANT_FIELDS = {
  restaurantName: "",
  businessType: "RESTAURANT",
  requestedBranches: 1,
  address: { line1: "", city: "", state: "", postalCode: "", country: "India" },
};

export default function RegisterRestaurant() {
  const router = useRouter();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const [form, setForm] = useState({
    ownerName: "",
    ownerEmail: "",
    ownerPhone: "",
    ...INITIAL_RESTAURANT_FIELDS,
  });
  const [qrGeofenceEnabled, setQrGeofenceEnabled] = useState(true);
  const [qrRadiusMeters, setQrRadiusMeters] = useState<500 | 1000>(500);
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [geoBusy, setGeoBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      sessionStorage.removeItem("sarva_owner_access");
      router.replace("/owner/login");
      return;
    }
    if (!user) return;
    setForm((prev) => ({
      ...prev,
      ownerName: prev.ownerName || user.fullName || "",
      ownerEmail: prev.ownerEmail || user.primaryEmailAddress?.emailAddress || "",
      ownerPhone: prev.ownerPhone || user.primaryPhoneNumber?.phoneNumber || "",
    }));
  }, [isLoaded, isSignedIn, user, router]);

  function change(key: string, value: any) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function addr(key: string, value: string) {
    setForm((f) => ({ ...f, address: { ...f.address, [key]: value } }));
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const clerk = await getToken();
      const profile = {
        email: user?.primaryEmailAddress?.emailAddress,
        phone: user?.primaryPhoneNumber?.phoneNumber,
        name: user?.fullName || "",
        imageUrl: user?.imageUrl,
      };
      const session: any = await api(
        "/auth/owner/exchange",
        { method: "POST", body: JSON.stringify(profile) },
        clerk || undefined
      );
      sessionStorage.setItem("sarva_owner_access", session.accessToken);
      const createdApp: any = await api(
        "/owner/applications",
        { method: "POST", body: JSON.stringify(form) },
        session.accessToken
      );

      const restaurantId =
        createdApp?.restaurantId || createdApp?.data?.restaurantId;
      const latNum = Number(lat);
      const lngNum = Number(lng);
      if (restaurantId) {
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
          `/owner/restaurants/${restaurantId}/qr-settings`,
          { method: "PATCH", body: JSON.stringify(qrPayload) },
          session.accessToken
        ).catch(() => {});
      }

      // Clear restaurant fields after successful submit, keep Clerk owner details
      setForm({
        ownerName: user?.fullName || "",
        ownerEmail: user?.primaryEmailAddress?.emailAddress || "",
        ownerPhone: user?.primaryPhoneNumber?.phoneNumber || "",
        ...INITIAL_RESTAURANT_FIELDS,
      });

      setMessage(
        "Your restaurant application has been submitted. The Sarva admin team will review it."
      );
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
    return <p style={{ padding: 30 }}>Loading...</p>;
  }

  return (
    <PortalShell type="owner">
      <div className="topbar">
        <div>
          <div className="eyebrow">NEW BUSINESS</div>
          <h1 className="page-title">Register your restaurant</h1>
        </div>
      </div>

      <form className="panel" onSubmit={submit} style={{ maxWidth: 850 }}>
        <h3 style={{ marginTop: 0 }}>Owner details</h3>
        <div className="grid-2">
          <div className="field">
            <label>Full name</label>
            <input
              className="input"
              required
              value={form.ownerName}
              disabled
              placeholder={user?.fullName || "Your name"}
            />
          </div>
          <div className="field">
            <label>Email</label>
            <input
              className="input"
              type="email"
              required
              value={form.ownerEmail}
              disabled
              placeholder={
                user?.primaryEmailAddress?.emailAddress || "you@example.com"
              }
            />
          </div>
          <div className="field">
            <label>Phone number</label>
            <input
              className="input"
              required
              value={form.ownerPhone}
              disabled={Boolean(user?.primaryPhoneNumber?.phoneNumber)}
              onChange={(e) => change("ownerPhone", e.target.value)}
              placeholder="+91..."
            />
          </div>
        </div>

        <h3>Restaurant details</h3>
        <div className="grid-2">
          <div className="field">
            <label>Restaurant name</label>
            <input
              className="input"
              required
              value={form.restaurantName}
              onChange={(e) => change("restaurantName", e.target.value)}
            />
          </div>
          <div className="field">
            <label>Business type</label>
            <select
              className="input"
              value={form.businessType}
              onChange={(e) => change("businessType", e.target.value)}
            >
              {[
                "RESTAURANT",
                "CAFE",
                "QSR",
                "FOOD_TRUCK",
                "CLOUD_KITCHEN",
                "FOOD_COURT",
                "OTHER",
              ].map((v) => (
                <option key={v} value={v}>
                  {v.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Expected branches</label>
            <input
              className="input"
              type="number"
              min={1}
              max={100}
              value={form.requestedBranches}
              onChange={(e) => change("requestedBranches", Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>Address</label>
            <input
              className="input"
              required
              value={form.address.line1}
              onChange={(e) => addr("line1", e.target.value)}
            />
          </div>
          <div className="field">
            <label>City</label>
            <input
              className="input"
              required
              value={form.address.city}
              onChange={(e) => addr("city", e.target.value)}
            />
          </div>
          <div className="field">
            <label>State</label>
            <input
              className="input"
              required
              value={form.address.state}
              onChange={(e) => addr("state", e.target.value)}
            />
          </div>
          <div className="field">
            <label>Postal code</label>
            <input
              className="input"
              required
              value={form.address.postalCode}
              onChange={(e) => addr("postalCode", e.target.value)}
            />
          </div>
        </div>

        <h3>QR Menu Geofence Fallback</h3>
        <div className="grid-2">
          <div className="field">
            <label>Boundary Radius</label>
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

        <div className="notice">
          Your application will be reviewed by Sarva administrators. Your
          restaurant workspace and branch access will be activated after
          approval and plan assignment.
        </div>

        {error && <p style={{ color: "#b54e4e", fontSize: 12 }}>{error}</p>}
        {message && (
          <p style={{ color: "#315c55", fontSize: 12 }}>{message}</p>
        )}

        <button className="btn" disabled={busy} style={{ marginTop: 18 }}>
          {busy ? "Submitting..." : "Submit for approval"}
        </button>
      </form>
    </PortalShell>
  );
}