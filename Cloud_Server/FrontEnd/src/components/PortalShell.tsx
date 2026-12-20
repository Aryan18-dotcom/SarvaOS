"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton, useUser } from "@clerk/nextjs";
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
  const { user, isLoaded } = useUser();
  const [ownerFeatures, setOwnerFeatures] = useState<string[]>(propFeatures || []);

  useEffect(() => {
    if (type !== "owner") return;

    const token = sessionStorage.getItem("sarva_owner_access");
    if (!token) return;

    const loadFeatures = () => {
      api<{ subscriptions?: any[] }>("/owner/overview", {}, token)
        .then((res) => {
          setOwnerFeatures(computeEffectiveFeatures(res?.subscriptions || []));
        })
        .catch(() => {
          setOwnerFeatures([]);
        });
    };

    // 1. Initial load once
    if (!propFeatures) {
      loadFeatures();
    }

    // 2. Subscribe to owner's live SSE stream
    const apiBase =
      process.env.NEXT_PUBLIC_API_URL || "http://localhost:4300/api/v1";
    const stream = new EventSource(
      `${apiBase}/owner/events/stream?token=${encodeURIComponent(token)}`
    );

    const handleEntitlementChange = (e: Event) => {
      // Re-fetch features so base plan + add-ons are always in sync
      loadFeatures();

      // Notify active page (Dashboard, Branches, etc.) to refresh its data
      window.dispatchEvent(
        new CustomEvent("sarva:owner-data-updated", {
          detail: JSON.parse((e as MessageEvent).data || "{}"),
        })
      );
    };

    stream.addEventListener("restaurant:approved", handleEntitlementChange);
    stream.addEventListener("subscription:updated", handleEntitlementChange);

    return () => {
      stream.close();
    };
  }, [type, propFeatures]);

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
              const isActive = pathname === item.href;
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