"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { UserButton, useAuth, useUser } from "@clerk/nextjs";
import { api } from "@/lib/api";
import { OWNER_NAV_ITEMS, computeEffectiveFeatures } from "@/lib/features";
import {
  LayoutDashboard,
  Store,
  GitBranch,
  CreditCard,
  ClipboardList,
  ShieldCheck,
  User,
  RefreshCw,
} from "lucide-react";

const ACCESS_TOKEN_KEY = "sarva_owner_access";
const FEATURES_CACHE_KEY = "sarva_owner_features";

const adminLinks = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/applications", label: "Applications", icon: ClipboardList },
  { href: "/admin/restaurants", label: "Restaurants", icon: Store },
  { href: "/admin/users", label: "Users", icon: User },
  { href: "/admin/owners", label: "Owners", icon: ShieldCheck },
  { href: "/admin/branches", label: "Branches", icon: GitBranch },
  { href: "/admin/subscriptions", label: "Subscriptions", icon: CreditCard },
  { href: "/admin/sync-app", label: "Sync Monitor", icon: RefreshCw },
];

export default function PortalShell({
  type,
  children,
  enabledFeatures: propFeatures,
}: {
  type: "admin" | "owner";
  children: React.ReactNode;
  enabledFeatures?: string[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoaded } = useUser();
  const { isSignedIn, getToken } = useAuth();

  // Initialize from sessionStorage cache so dynamic links stay visible on hard reload
  const [ownerFeatures, setOwnerFeatures] = useState<string[]>(() => {
    if (propFeatures) return propFeatures;
    if (typeof window === "undefined") return [];
    try {
      const cached = sessionStorage.getItem(FEATURES_CACHE_KEY);
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const clearSessionAndRedirect = useCallback(() => {
    try {
      sessionStorage.removeItem(ACCESS_TOKEN_KEY);
      sessionStorage.removeItem(FEATURES_CACHE_KEY);
    } catch {
      // ignore storage errors
    }
    setOwnerFeatures([]);
    router.replace("/owner/login");
  }, [router]);

  useEffect(() => {
    if (propFeatures) {
      setOwnerFeatures(propFeatures);
    }
  }, [propFeatures]);

  useEffect(() => {
    if (type !== "owner" || !isLoaded) return;

    // 1. No Clerk session -> clear local session & redirect to login
    if (!isSignedIn) {
      clearSessionAndRedirect();
      return;
    }

    let cancelled = false;
    let stream: EventSource | null = null;

    const persistFeatures = (features: string[]) => {
      if (cancelled) return;
      setOwnerFeatures(features);
      try {
        sessionStorage.setItem(FEATURES_CACHE_KEY, JSON.stringify(features));
      } catch {
        // ignore storage errors
      }
      window.dispatchEvent(new CustomEvent("sarva:features-updated", { detail: features }));
    };

    const loadFeatures = (token: string) => {
      api<{ subscriptions?: any[] }>("/owner/overview", {}, token)
        .then((res) => {
          const computed = computeEffectiveFeatures(res?.subscriptions || []);
          persistFeatures(computed);
        })
        .catch(() => {
          if (cancelled) return;
          stream?.close();
          clearSessionAndRedirect();
        });
    };

    (async () => {
      let token = sessionStorage.getItem(ACCESS_TOKEN_KEY) || "";

      // If missing after a hard reload on a sub-page, exchange the Clerk token
      if (!token) {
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
          if (!session?.accessToken) {
            throw new Error("Missing access token");
          }
          token = session.accessToken;
          sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
        } catch {
          if (!cancelled) {
            clearSessionAndRedirect();
          }
          return;
        }
      }

      if (cancelled || !token) return;

      // 2. Refresh entitlements on mount unless explicitly passed as props
      if (!propFeatures) {
        loadFeatures(token);
      }

      // 3. Subscribe to owner's live SSE stream
      const apiBase =
        process.env.NEXT_PUBLIC_API_URL || "http://localhost:4300/api/v1";
      stream = new EventSource(
        `${apiBase}/owner/events/stream?token=${encodeURIComponent(token)}`
      );

      const handleEntitlementChange = (e: Event) => {
        loadFeatures(token);
        window.dispatchEvent(
          new CustomEvent("sarva:owner-data-updated", {
            detail: JSON.parse((e as MessageEvent).data || "{}"),
          })
        );
      };

      stream.addEventListener("restaurant:approved", handleEntitlementChange);
      stream.addEventListener("subscription:updated", handleEntitlementChange);

      // 4. Stream error -> close, clear session, redirect to login
      stream.onerror = () => {
        if (cancelled) return;
        stream?.close();
        clearSessionAndRedirect();
      };
    })();

    return () => {
      cancelled = true;
      stream?.close();
    };
  }, [type, propFeatures, isLoaded, isSignedIn, getToken, user, clearSessionAndRedirect]);

  const ownerLinks = OWNER_NAV_ITEMS.filter(
    (item) => !item.featureKey || ownerFeatures.includes(item.featureKey)
  );

  const fullName = user?.fullName || user?.firstName || "Owner";
  const email = user?.primaryEmailAddress?.emailAddress || "";

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          sarva<span>OS</span>
        </div>

        <nav style={{ flex: 1 }}>
          <div className="nav-label">
            {type === "owner" ? "OWNER WORKSPACE" : "ADMIN PORTAL"}
          </div>

          {type === "owner" &&
            ownerLinks.map((item) => {
              const isActive =
                pathname === item.href ||
                (item.href !== "/owner" && pathname.startsWith(`${item.href}/`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-link ${isActive ? "active" : ""}`}
                >
                  {item.label}
                </Link>
              );
            })}

          {type === "admin" &&
            adminLinks.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-link ${isActive ? "active" : ""}`}
                >
                  <Icon size={16} strokeWidth={2} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
        </nav>

        {type === "owner" && isLoaded && user && (
          <div
            style={{
              marginTop: "auto",
              paddingTop: 16,
              borderTop: "1px solid var(--line)",
              display: "flex",
              alignItems: "center",
              gap: 10,
              minWidth: 0,
            }}
          >
            <div style={{ flexShrink: 0, display: "flex" }}>
              <UserButton
                appearance={{
                  elements: {
                    avatarBox: { width: 36, height: 36 },
                  },
                }}
              />
            </div>

            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: "var(--ink)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={fullName}
              >
                {fullName}
              </div>
              {email && (
                <div
                  style={{
                    fontSize: 11,
                    color: "var(--muted)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    marginTop: 1,
                  }}
                  title={email}
                >
                  {email}
                </div>
              )}
            </div>
          </div>
        )}
      </aside>

      <main className="main">{children}</main>
    </div>
  );
}