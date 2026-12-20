"use client";

import { useEffect, useState, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth, useClerk } from "@clerk/nextjs";
import { api } from "@/lib/api";
import { Lock, ShieldAlert, LogOut } from "lucide-react";

type GuardState = {
  ownerBlocked: boolean;
  ownerBlockReason?: string;
  restaurantFrozen: boolean;
  frozenRestaurantNames: string[];
  checked: boolean;
};

export default function OwnerAccessGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();

  const [state, setState] = useState<GuardState>({
    ownerBlocked: false,
    restaurantFrozen: false,
    frozenRestaurantNames: [],
    checked: false,
  });

  const isLoginPage = pathname === "/owner/login";
  const isDashboardPage = pathname === "/owner";

  const checkStatus = useCallback(async () => {
    const token = sessionStorage.getItem("sarva_owner_access");
    if (!token) {
      setState((prev) => ({ ...prev, checked: true }));
      return;
    }

    try {
      const overview = await api<{
        user?: { status?: string };
        restaurants?: Array<{ _id: string; name: string; status: string }>;
      }>("/owner/overview", {}, token);

      const userStatus = overview?.user?.status;
      const isUserBlocked =
        userStatus === "BLOCKED" ||
        userStatus === "FROZEN" ||
        userStatus === "SUSPENDED";

      const restaurants = overview?.restaurants || [];
      const frozenRestaurants = restaurants.filter(
        (r) => r.status === "FROZEN" || r.status === "SUSPENDED"
      );

      // If all restaurants (or any restaurant when there's only 1) are frozen
      const restaurantFrozen =
        restaurants.length > 0 &&
        frozenRestaurants.length === restaurants.length;

      setState({
        ownerBlocked: isUserBlocked,
        ownerBlockReason: isUserBlocked
          ? "Your account has been frozen by the SarvaOS administrator."
          : undefined,
        restaurantFrozen,
        frozenRestaurantNames: frozenRestaurants.map((r) => r.name),
        checked: true,
      });
    } catch (e) {
      const msg = (e as Error).message || "";
      if (/account_blocked|account is unavailable|frozen|blocked/i.test(msg)) {
        setState({
          ownerBlocked: true,
          ownerBlockReason: msg,
          restaurantFrozen: false,
          frozenRestaurantNames: [],
          checked: true,
        });
      } else {
        setState((prev) => ({ ...prev, checked: true }));
      }
    }
  }, []);

  // Initial check on mount / route change
  useEffect(() => {
    if (!isLoaded || !isSignedIn || isLoginPage) return;
    checkStatus();
  }, [isLoaded, isSignedIn, isLoginPage, pathname, checkStatus]);

  // Live SSE listener for instant freeze/unfreeze
  useEffect(() => {
    if (!isLoaded || !isSignedIn || isLoginPage) return;

    const token = sessionStorage.getItem("sarva_owner_access");
    if (!token) return;

    const apiBase =
      process.env.NEXT_PUBLIC_API_URL || "http://localhost:4300/api/v1";
    const stream = new EventSource(
      `${apiBase}/owner/events/stream?token=${encodeURIComponent(token)}`
    );

    const handleOwnerBlocked = (e: Event) => {
      let reason = "Your account has been frozen by the SarvaOS administrator.";
      try {
        const data = JSON.parse((e as MessageEvent).data || "{}");
        if (data?.message) reason = data.message;
      } catch {
        // ignore parse error
      }
      setState((prev) => ({
        ...prev,
        ownerBlocked: true,
        ownerBlockReason: reason,
        checked: true,
      }));
    };

    const handleRestaurantOrSubChange = () => {
      checkStatus();
    };

    stream.addEventListener("owner:blocked", handleOwnerBlocked);
    stream.addEventListener("owner:unblocked", handleRestaurantOrSubChange);
    stream.addEventListener(
      "restaurant:status_updated",
      handleRestaurantOrSubChange
    );
    stream.addEventListener("restaurant:approved", handleRestaurantOrSubChange);

    // Also react if PortalShell dispatches a global update
    window.addEventListener(
      "sarva:owner-data-updated",
      handleRestaurantOrSubChange
    );

    return () => {
      stream.close();
      window.removeEventListener(
        "sarva:owner-data-updated",
        handleRestaurantOrSubChange
      );
    };
  }, [isLoaded, isSignedIn, isLoginPage, checkStatus]);

  // Disable right-click and common DevTools shortcuts while locked
  const isHardLocked =
    state.ownerBlocked || (state.restaurantFrozen && !isDashboardPage);

  useEffect(() => {
    if (!isHardLocked) return;

    const blockContextMenu = (e: MouseEvent) => e.preventDefault();
    const blockKeys = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      if (
        e.key === "F12" ||
        (e.ctrlKey && e.shiftKey && ["I", "J", "C"].includes(key)) ||
        (e.ctrlKey && key === "U")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    document.addEventListener("contextmenu", blockContextMenu);
    document.addEventListener("keydown", blockKeys, true);

    return () => {
      document.removeEventListener("contextmenu", blockContextMenu);
      document.removeEventListener("keydown", blockKeys, true);
    };
  }, [isHardLocked]);

  const handleLogout = async () => {
    sessionStorage.removeItem("sarva_owner_access");
    await signOut();
    router.replace("/owner/login");
  };

  if (isLoginPage) {
    return <>{children}</>;
  }

  // 1. OWNER ACCOUNT FROZEN / BLOCKED — unmount children completely
  if (state.ownerBlocked) {
    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 99999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: "rgba(15, 23, 21, 0.72)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          userSelect: "none",
        }}
      >
        <div
          className="panel"
          style={{
            maxWidth: 460,
            width: "100%",
            textAlign: "center",
            padding: "36px 28px",
            boxShadow: "0 24px 60px rgba(0,0,0,0.35)",
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: "50%",
              background: "rgba(220, 38, 38, 0.12)",
              color: "#dc2626",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 18px",
            }}
          >
            <ShieldAlert size={28} />
          </div>
          <h2 style={{ margin: "0 0 10px" }}>Your Account is Frozen</h2>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            {state.ownerBlockReason ||
              "Your account has been frozen. Please contact SarvaOS Restro's Admin to restore access."}
          </p>
          <p
            className="muted"
            style={{ fontSize: 12, marginTop: 14, marginBottom: 22 }}
          >
            All dashboard features are locked until your account is reactivated.
          </p>
          <button
            className="btn secondary"
            onClick={handleLogout}
            style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
          >
            <LogOut size={15} />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // 2. RESTAURANT FROZEN on any page OTHER than /owner Dashboard — unmount children completely
  if (state.restaurantFrozen && !isDashboardPage) {
    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 99999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: "rgba(15, 23, 21, 0.72)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          userSelect: "none",
        }}
      >
        <div
          className="panel"
          style={{
            maxWidth: 460,
            width: "100%",
            textAlign: "center",
            padding: "36px 28px",
            boxShadow: "0 24px 60px rgba(0,0,0,0.35)",
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: "50%",
              background: "rgba(217, 119, 6, 0.14)",
              color: "#d97706",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 18px",
            }}
          >
            <Lock size={26} />
          </div>
          <h2 style={{ margin: "0 0 10px" }}>Restaurant Frozen</h2>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            {state.frozenRestaurantNames.length
              ? `${state.frozenRestaurantNames.join(", ")} is currently frozen. `
              : "Your restaurant is currently frozen. "}
            All actions and management pages are temporarily locked. Please
            contact SarvaOS Restro&apos;s Admin.
          </p>
          <div
            className="row"
            style={{
              justifyContent: "center",
              gap: 10,
              marginTop: 22,
            }}
          >
            <button className="btn" onClick={() => router.replace("/owner")}>
              Go to Dashboard
            </button>
            <button className="btn secondary" onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. RESTAURANT FROZEN on /owner Dashboard — keep Dashboard visible with an alert banner
  return (
    <>
      {state.restaurantFrozen && isDashboardPage && (
        <div
          style={{
            background: "rgba(217, 119, 6, 0.12)",
            borderBottom: "1px solid rgba(217, 119, 6, 0.3)",
            color: "#92400e",
            padding: "10px 20px",
            fontSize: 13,
            fontWeight: 600,
            textAlign: "center",
          }}
        >
          Alert: Your restaurant (
          {state.frozenRestaurantNames.join(", ") || "Restro"}) is frozen. Only
          the Dashboard is accessible—all other pages and actions are locked.
          Contact SarvaOS Restro&apos;s Admin.
        </div>
      )}
      {children}
    </>
  );
}