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

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const token = sessionStorage.getItem("sarva_owner_access") || "";
      await api(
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
      setName("");
      setCode("");
      setMessage("Branch created successfully.");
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