"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserButton, useAuth, useUser } from "@clerk/nextjs";
import PortalShell from "@/components/PortalShell";
import StatCard from "@/components/StatCard";
import { api } from "@/lib/api";

export default function OwnerDashboard() {
  const router = useRouter();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");

  const loadOverview = useCallback(async (existingToken?: string) => {
    const token =
      existingToken || sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;
    const overview = await api("/owner/overview", {}, token);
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

      // Optimistically update UI right away with the SSE payload
      if (restaurant || branch || subscription) {
        setData((prev: any) => {
          if (!prev) return prev;

          const nextRestaurants =
            restaurant && !prev.restaurants?.some((r: any) => r._id === restaurant._id)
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

          // Mark the matching application as APPROVED in Application activity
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

      // Sync cleanly with backend in the background
      loadOverview().catch(() => {});
    };

    window.addEventListener("sarva:owner-data-updated", onLiveUpdate);
    return () => {
      window.removeEventListener("sarva:owner-data-updated", onLiveUpdate);
    };
  }, [loadOverview]);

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
            data.restaurants.map((r: any) => (
              <div
                key={r._id}
                style={{ padding: "13px 0", borderTop: "1px solid #edf0ed" }}
              >
                <b>{r.name}</b>
                <span className="pill" style={{ marginLeft: 10 }}>
                  {r.status}
                </span>
                <div className="muted" style={{ fontSize: 11, marginTop: 5 }}>
                  {r.slug}
                </div>
              </div>
            ))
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