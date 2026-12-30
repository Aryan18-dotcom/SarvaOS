"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

interface MenuVariant {
  _id?: string;
  name: string;
  servingInfo?: string;
  price: number;
  isDefault?: boolean;
}

interface ModifierOption {
  _id?: string;
  name: string;
  price: number;
  foodType?: "VEG" | "NON_VEG" | "EGG" | "VEGAN" | "";
  isDefault?: boolean;
}

interface ModifierGroup {
  _id?: string;
  name: string;
  selectionType?: "SINGLE" | "MULTI";
  required?: boolean;
  minSelect?: number;
  maxSelect?: number;
  options: ModifierOption[];
}

interface PublicMenuItem {
  id: string;
  name: string;
  description?: string;
  categoryName: string;
  price: number;
  foodType?: "VEG" | "NON_VEG" | "EGG" | "VEGAN" | "";
  servingInfo?: string;
  sku?: string;
  taxPercent?: number;
  imageUrl?: string;
  variants?: MenuVariant[];
  modifierGroups?: ModifierGroup[];
  available?: boolean;
}

interface VenueCoords {
  lat: number;
  lng: number;
}

interface GeofenceInfo {
  enabled: boolean;
  radiusMeters: number;
  maxAllowedRadiusMeters?: number;
  venueLocation: VenueCoords | null;
  distanceMeters: number | null;
  withinBoundary: boolean;
  reason: string;
}

interface CachedMenuSession {
  scopeKey: string;
  restaurantName: string;
  branchName: string;
  address: string;
  geofence: GeofenceInfo;
  items: PublicMenuItem[];
  fetchedAt: number;
}

const CONFIGURED_API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4300/api/v1";

function getApiBase(): string {
  if (typeof window === "undefined") return CONFIGURED_API_BASE;

  try {
    const parsed = new URL(CONFIGURED_API_BASE);
    const currentHost = window.location.hostname;
    const isLocalConfig =
      parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    const isCurrentLocal =
      currentHost === "localhost" || currentHost === "127.0.0.1";

    if (isLocalConfig && !isCurrentLocal) {
      parsed.hostname = currentHost;
      return parsed.toString().replace(/\/+$/, "");
    }
  } catch {
    // Fallback to configured URL
  }

  return CONFIGURED_API_BASE.replace(/\/+$/, "");
}

const money = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);

const FOOD_BADGE: Record<string, { label: string; color: string; bg: string }> = {
  VEG: { label: "Veg", color: "#15803d", bg: "#dcfce7" },
  NON_VEG: { label: "Non-Veg", color: "#b91c1c", bg: "#fee2e2" },
  EGG: { label: "Egg", color: "#b45309", bg: "#fef3c7" },
  VEGAN: { label: "Vegan", color: "#0f766e", bg: "#ccfbf1" },
};

function formatAddress(addr: unknown): string {
  if (!addr) return "";
  if (typeof addr === "string") return addr.trim();
  if (typeof addr === "object") {
    const a = addr as {
      line1?: string;
      city?: string;
      state?: string;
      postalCode?: string;
      country?: string;
    };
    return [a.line1, a.city, a.state, a.postalCode]
      .map((part) => (typeof part === "string" ? part.trim() : ""))
      .filter(Boolean)
      .join(", ");
  }
  return "";
}

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function MenuSkeletonGrid() {
  return (
    <div style={{ display: "grid", gap: 22 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <div className="qr-skel" style={{ flex: "1 1 240px", height: 42, borderRadius: 10 }} />
        <div className="qr-skel" style={{ width: 92, height: 36, borderRadius: 999 }} />
        <div className="qr-skel" style={{ width: 84, height: 36, borderRadius: 999 }} />
        <div className="qr-skel" style={{ width: 96, height: 36, borderRadius: 999 }} />
      </div>
      <div>
        <div className="qr-skel" style={{ width: 150, height: 22, marginBottom: 12 }} />
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
            gap: 12,
          }}
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                background: "#ffffff",
                border: "1px solid #e5e7eb",
                borderRadius: 14,
                padding: 16,
                display: "grid",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <div className="qr-skel" style={{ width: "62%", height: 18 }} />
                <div className="qr-skel" style={{ width: 46, height: 18, borderRadius: 999 }} />
              </div>
              <div className="qr-skel" style={{ width: "90%", height: 12 }} />
              <div className="qr-skel" style={{ width: "70%", height: 12 }} />
              <div className="qr-skel" style={{ width: "38%", height: 20, marginTop: 4 }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function QrMenuContent() {
  const searchParams = useSearchParams();
  const restaurantId = (
    searchParams.get("restaurantId") ||
    searchParams.get("restroId") ||
    searchParams.get("r") ||
    ""
  ).trim();
  const branchId = (searchParams.get("branchId") || "").trim();
  const tableNo = (searchParams.get("table") || "").trim();
  const scopeKey = `${restaurantId}::${branchId || "default"}`;

  const [menuSession, setMenuSession] = useState<CachedMenuSession | null>(null);
  const [coords, setCoords] = useState<VenueCoords | null>(null);
  const [geoError, setGeoError] = useState("");
  const [geoStatus, setGeoStatus] = useState<
    "PROMPT" | "CHECKING" | "GRANTED" | "DENIED" | "UNSUPPORTED"
  >("PROMPT");
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [liveStatus, setLiveStatus] = useState<"connecting" | "live" | "offline">("connecting");

  const [loading, setLoading] = useState(false);
  const [syncingLive, setSyncingLive] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");

  const [activeItem, setActiveItem] = useState<PublicMenuItem | null>(null);
  const [selectedVariantIdx, setSelectedVariantIdx] = useState<number>(0);
  const [selectedAddonKeys, setSelectedAddonKeys] = useState<string[]>([]);

  const watchIdRef = useRef<number | null>(null);
  const sessionRef = useRef<CachedMenuSession | null>(null);
  const coordsRef = useRef<VenueCoords | null>(null);
  const fetchedScopeRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    sessionRef.current = menuSession;
  }, [menuSession]);

  useEffect(() => {
    coordsRef.current = coords;
  }, [coords]);

  useEffect(() => {
    if (!activeItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveItem(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeItem]);

  function openItemModal(item: PublicMenuItem) {
    if (item.available === false) return;
    setActiveItem(item);
    const variants = item.variants || [];
    const defaultIdx = Math.max(0, variants.findIndex((v) => v.isDefault));
    setSelectedVariantIdx(defaultIdx);

    const defaults: string[] = [];
    (item.modifierGroups || []).forEach((g, gi) => {
      const gKey = g._id || g.name || String(gi);
      (g.options || []).forEach((opt, oi) => {
        if (opt.isDefault) {
          defaults.push(`${gKey}::${opt._id || opt.name || oi}`);
        }
      });
    });
    setSelectedAddonKeys(defaults);
  }

  function toggleAddonOption(
    group: ModifierGroup,
    gi: number,
    option: ModifierOption,
    oi: number
  ) {
    const gKey = group._id || group.name || String(gi);
    const optKey = `${gKey}::${option._id || option.name || oi}`;

    setSelectedAddonKeys((prev) => {
      if (group.selectionType === "SINGLE") {
        const withoutGroup = prev.filter((k) => !k.startsWith(`${gKey}::`));
        return prev.includes(optKey) ? withoutGroup : [...withoutGroup, optKey];
      }
      return prev.includes(optKey)
        ? prev.filter((k) => k !== optKey)
        : [...prev, optKey];
    });
  }

  const applyClientGeofence = useCallback((userCoords: VenueCoords) => {
    const current = sessionRef.current;
    if (!current?.geofence?.enabled || !current.geofence.venueLocation) {
      return;
    }

    const dist = haversineMeters(
      userCoords.lat,
      userCoords.lng,
      current.geofence.venueLocation.lat,
      current.geofence.venueLocation.lng
    );
    const withinBoundary = dist <= current.geofence.radiusMeters;

    const updated: CachedMenuSession = {
      ...current,
      geofence: {
        ...current.geofence,
        distanceMeters: dist,
        withinBoundary,
        reason: withinBoundary ? "OK" : "OUT_OF_BOUNDS",
      },
    };
    sessionRef.current = updated;
    setMenuSession(updated);
  }, []);

  const fetchMenuOnce = useCallback(
    async (
      userCoords: VenueCoords | null,
      force = false,
      options?: { silent?: boolean }
    ) => {
      if (!restaurantId) return;
      const silent = Boolean(options?.silent);

      if (!force && fetchedScopeRef.current === scopeKey && sessionRef.current) {
        if (userCoords) applyClientGeofence(userCoords);
        return;
      }
      if (inFlightRef.current) return;

      inFlightRef.current = true;
      if (silent) {
        setSyncingLive(true);
      } else {
        setLoading(true);
        setError("");
      }

      try {
        const qs = new URLSearchParams({ restaurantId });
        if (branchId) qs.set("branchId", branchId);
        if (userCoords) {
          qs.set("lat", String(userCoords.lat));
          qs.set("lng", String(userCoords.lng));
        }

        const apiBase = getApiBase();
        const res = await fetch(`${apiBase}/public/menu?${qs.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        const data = json?.data ?? json;

        const fence: GeofenceInfo = data?.geofence ?? {
          enabled: true,
          radiusMeters: 500,
          venueLocation: null,
          distanceMeters: null,
          withinBoundary: res.ok && json?.success !== false,
          reason: res.ok ? "OK" : "OUT_OF_BOUNDS",
        };

        if (!res.ok || json?.success === false) {
          if (res.status === 403 && data?.geofence) {
            const lockedSession: CachedMenuSession = {
              scopeKey,
              restaurantName:
                data?.restaurantName ||
                sessionRef.current?.restaurantName ||
                "Restaurant Menu",
              branchName: data?.branchName ?? "",
              address: formatAddress(data?.address ?? data?.branch?.address ?? ""),
              geofence: fence,
              items: [],
              fetchedAt: Date.now(),
            };
            fetchedScopeRef.current = scopeKey;
            sessionRef.current = lockedSession;
            setMenuSession(lockedSession);
            setActiveItem(null);
            setError("");
            return;
          }
          throw new Error(
            json?.message || "This QR menu is not available right now."
          );
        }

        const rawItems = Array.isArray(data?.items)
          ? data.items
          : Array.isArray(data?.menu)
          ? data.menu
          : [];

        const items: PublicMenuItem[] = rawItems.map((item: any, idx: number) => ({
          id: String(item.id || item._id || idx),
          name: String(item.name || "").trim(),
          description: String(item.description || "").trim(),
          categoryName: String(item.categoryName || item.category || "").trim(),
          price: Number(item.price) || 0,
          foodType: item.foodType || "",
          servingInfo: String(item.servingInfo || "").trim(),
          sku: String(item.sku || "").trim(),
          taxPercent:
            typeof item.taxPercent === "number" ? item.taxPercent : undefined,
          imageUrl: String(item.imageUrl || "").trim(),
          variants: Array.isArray(item.variants) ? item.variants : [],
          modifierGroups: Array.isArray(item.modifierGroups)
            ? item.modifierGroups
            : [],
          available: item.available !== false && item.isAvailable !== false,
        }));

        const nextSession: CachedMenuSession = {
          scopeKey,
          restaurantName:
            data?.restaurantName || data?.restaurant?.name || "Restaurant Menu",
          branchName: data?.branchName || data?.branch?.name || "",
          address: formatAddress(data?.address ?? data?.branch?.address ?? ""),
          geofence: fence,
          items,
          fetchedAt: Date.now(),
        };

        fetchedScopeRef.current = scopeKey;
        sessionRef.current = nextSession;
        setMenuSession(nextSession);

        setActiveItem((prev) => {
          if (!prev) return null;
          const updated = items.find((i) => i.id === prev.id);
          return updated && updated.available !== false ? updated : null;
        });

        if (userCoords && fence.venueLocation) {
          applyClientGeofence(userCoords);
        }
      } catch (err: unknown) {
        if (!silent) {
          setMenuSession(null);
          const msg =
            err instanceof Error
              ? err.message
              : "QR Link / QR menu is not available right now.";
          const isNetworkError = /failed to fetch|networkerror|load failed/i.test(msg);
          setError(
            isNetworkError
              ? `Cannot reach backend API (${getApiBase()}). Ensure the server is running and allows this host in CORS.`
              : `${msg} Please contact the restaurant/cafe ASAP.`
          );
        }
      } finally {
        inFlightRef.current = false;
        setLoading(false);
        setSyncingLive(false);
      }
    },
    [restaurantId, branchId, scopeKey, applyClientGeofence]
  );

  // SSE stream (same push pattern as Admin Applications) + tab-focus catch-up
  useEffect(() => {
    if (!restaurantId) return;

    const apiBase = getApiBase();
    const qs = new URLSearchParams({ restaurantId });
    if (branchId) qs.set("branchId", branchId);

    const stream = new EventSource(`${apiBase}/public/menu/stream?${qs.toString()}`);

    stream.addEventListener("connected", () => {
      setLiveStatus("live");
    });

    stream.addEventListener("menu:availability", (e) => {
      try {
        const payload = JSON.parse((e as MessageEvent).data) as {
          branchId?: string;
          itemId?: string;
          isAvailable?: boolean;
        };
        if (!payload?.itemId || typeof payload.isAvailable !== "boolean") return;
        if (branchId && payload.branchId && String(payload.branchId) !== branchId) {
          return;
        }

        setMenuSession((prev) => {
          if (!prev) return prev;
          const nextItems = prev.items.map((item) =>
            item.id === String(payload.itemId)
              ? { ...item, available: payload.isAvailable }
              : item
          );
          const updated: CachedMenuSession = {
            ...prev,
            items: nextItems,
            fetchedAt: Date.now(),
          };
          sessionRef.current = updated;
          return updated;
        });

        if (payload.isAvailable === false) {
          setActiveItem((prev) =>
            prev && prev.id === String(payload.itemId) ? null : prev
          );
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    stream.addEventListener("menu:refresh", () => {
      if (sessionRef.current) {
        void fetchMenuOnce(coordsRef.current, true, { silent: true });
      }
    });

    stream.onerror = () => {
      setLiveStatus("offline");
    };

    const onVisibilityOrFocus = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      if (sessionRef.current) {
        void fetchMenuOnce(coordsRef.current, true, { silent: true });
      }
    };

    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);

    return () => {
      stream.close();
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
    };
  }, [restaurantId, branchId, fetchMenuOnce]);

  const runActualLocationCheck = useCallback(
    async (forceServerSync = false) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setGeoStatus("UNSUPPORTED");
        setGeoError("Geolocation is not supported in this browser.");
        setShowLocationModal(false);
        await fetchMenuOnce(null, forceServerSync);
        return;
      }

      if (
        typeof window !== "undefined" &&
        !window.isSecureContext &&
        window.location.hostname !== "localhost" &&
        window.location.hostname !== "127.0.0.1"
      ) {
        setGeoStatus("DENIED");
        setGeoError(
          "Browser blocks GPS on non-HTTPS LAN URLs (use HTTPS or localhost for real GPS)."
        );
        setShowLocationModal(false);
        await fetchMenuOnce(null, forceServerSync);
        return;
      }

      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      setGeoStatus("CHECKING");
      setGeoError("");
      setShowLocationModal(false);

      const getFreshPosition = () =>
        new Promise<VenueCoords>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
              }),
            (err) => reject(err),
            { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
          );
        });

      let initialCoords: VenueCoords | null = null;
      try {
        initialCoords = await getFreshPosition();
        setCoords(initialCoords);
        coordsRef.current = initialCoords;
        setGeoStatus("GRANTED");
        await fetchMenuOnce(initialCoords, forceServerSync);
      } catch (err: any) {
        setGeoStatus("DENIED");
        setGeoError(
          err?.message || "Location permission denied or unavailable."
        );
        await fetchMenuOnce(null, forceServerSync);
      }

      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const next = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          };
          setCoords(next);
          coordsRef.current = next;
          setGeoStatus("GRANTED");
          setGeoError("");

          if (fetchedScopeRef.current !== scopeKey) {
            void fetchMenuOnce(next, forceServerSync);
            return;
          }
          applyClientGeofence(next);
        },
        (err) => {
          setGeoStatus("DENIED");
          setGeoError(err?.message || "Location tracking interrupted.");
        },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
      );

      watchIdRef.current = watchId;
    },
    [scopeKey, fetchMenuOnce, applyClientGeofence]
  );

  useEffect(() => {
    fetchedScopeRef.current = null;
    sessionRef.current = null;
    setMenuSession(null);
    setActiveItem(null);
    setError("");
    setGeoError("");
    setGeoStatus("PROMPT");
    if (!restaurantId) return;
    setShowLocationModal(true);

    return () => {
      if (watchIdRef.current !== null && typeof navigator !== "undefined") {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [restaurantId, scopeKey]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of menuSession?.items ?? []) {
      if (item.categoryName) set.add(item.categoryName);
    }
    return ["ALL", ...Array.from(set)];
  }, [menuSession]);

  const groupedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = (menuSession?.items ?? []).filter((item) => {
      const matchesCat =
        selectedCategory === "ALL" || item.categoryName === selectedCategory;
      const addonText = (item.modifierGroups || [])
        .flatMap((g) => [g.name, ...(g.options || []).map((o) => o.name)])
        .join(" ")
        .toLowerCase();
      const matchesQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.description || "").toLowerCase().includes(q) ||
        item.categoryName.toLowerCase().includes(q) ||
        addonText.includes(q);
      return matchesCat && matchesQuery;
    });

    const groups = new Map<string, PublicMenuItem[]>();
    for (const item of filtered) {
      const cat = item.categoryName || "Menu";
      const list = groups.get(cat) ?? [];
      list.push(item);
      groups.set(cat, list);
    }
    return Array.from(groups.entries());
  }, [menuSession, search, selectedCategory]);

  if (!restaurantId) {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
        <section
          role="alert"
          style={{
            maxWidth: 460,
            width: "100%",
            background: "#ffffff",
            border: "1px solid #fecaca",
            borderRadius: 16,
            padding: 28,
          }}
        >
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>
            Invalid or Missing Restaurant QR Link
          </h1>
        </section>
      </main>
    );
  }

  const geofence = menuSession?.geofence ?? null;
  const isInitialLoading =
    (loading || geoStatus === "CHECKING") && !menuSession && !error;
  const isLockedByGeofence =
    !isInitialLoading &&
    (Boolean(geofence?.enabled && !geofence.withinBoundary) ||
      (geoStatus === "DENIED" && (geofence?.enabled ?? true)));

  if (isLockedByGeofence && activeItem) {
    setActiveItem(null);
  }

  const headerSubtitle = [
    menuSession?.branchName,
    tableNo ? `Table ${tableNo}` : "",
    formatAddress(menuSession?.address),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <main style={{ maxWidth: 920, margin: "0 auto", padding: "28px 18px 56px" }}>

      {showLocationModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 18,
          }}
        >
          <section
            style={{
              width: "100%",
              maxWidth: 430,
              background: "#ffffff",
              borderRadius: 18,
              padding: 24,
              border: "1px solid #e5e7eb",
            }}
          >
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
              Allow Location to View Menu
            </h2>
            <p style={{ margin: "10px 0 0", fontSize: 14, color: "#475569" }}>
              We verify your boundary locally as you move (500 m – 1 km).
            </p>
            <div style={{ display: "flex", gap: 10, marginTop: 20, justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => {
                  setGeoStatus("DENIED");
                  setShowLocationModal(false);
                  void fetchMenuOnce(null, false);
                }}
                style={{
                  padding: "10px 14px",
                  borderRadius: 10,
                  border: "1px solid #d1d5db",
                  background: "#ffffff",
                  cursor: "pointer",
                }}
              >
                Not Now
              </button>
              <button
                type="button"
                onClick={() => void runActualLocationCheck(false)}
                style={{
                  padding: "10px 18px",
                  borderRadius: 10,
                  border: "none",
                  background: "#0f3d2e",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Allow Current Location
              </button>
            </div>
          </section>
        </div>
      )}

      <header
        style={{
          background: "#ffffff",
          border: "1px solid #e5e7eb",
          borderRadius: 16,
          padding: "22px 24px",
          marginBottom: 18,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.08em", color: "#15803d" }}>
            VIEW-ONLY DIGITAL MENU · ORDER AT COUNTER
          </div>
          <h1 style={{ margin: "6px 0 0", fontSize: 26, fontWeight: 800 }}>
            {menuSession?.restaurantName || "Menu"}
          </h1>
          {headerSubtitle && (
            <p style={{ margin: "6px 0 0", fontSize: 13, color: "#64748b" }}>
              {headerSubtitle}
            </p>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span
            style={{
              padding: "6px 10px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 800,
              background: liveStatus === "live" ? "#dcfce7" : "#fef3c7",
              color: liveStatus === "live" ? "#15803d" : "#92400e",
            }}
          >
            {liveStatus === "live" ? "LIVE" : liveStatus === "offline" ? "RECONNECTING" : "CONNECTING"}
          </span>

          {menuSession && (
            <button
              type="button"
              disabled={syncingLive}
              onClick={() => void fetchMenuOnce(coordsRef.current, true, { silent: true })}
              style={{
                padding: "8px 12px",
                borderRadius: 9,
                border: "1px solid #d1d5db",
                background: "#ffffff",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {syncingLive ? "Syncing…" : "Live Sync"}
            </button>
          )}

          <button
            type="button"
            disabled={geoStatus === "CHECKING" || loading}
            onClick={() => void runActualLocationCheck(true)}
            style={{
              padding: "8px 12px",
              borderRadius: 9,
              border: "1px solid #d1d5db",
              background: "#f9fafb",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {geoStatus === "CHECKING" || loading
              ? "Checking GPS…"
              : coords
              ? `GPS Live${
                  geofence?.distanceMeters != null
                    ? ` · ${geofence.distanceMeters}m / ${geofence.radiusMeters}m`
                    : ""
                }`
              : "Verify Location"}
          </button>
        </div>
      </header>

      {isInitialLoading ? (
        <MenuSkeletonGrid />
      ) : error ? (
        <section
          role="alert"
          style={{
            background: "#fef2f2",
            border: "1px solid #fecaca",
            borderRadius: 14,
            padding: 24,
            color: "#991b1b",
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
            QR Menu Not Available Right Now
          </h2>
          <p style={{ margin: "8px 0 0", fontSize: 14 }}>{error}</p>
        </section>
      ) : isLockedByGeofence ? (
        <section
          role="alert"
          style={{
            background: "#ffffff",
            border: "1px solid #fecaca",
            borderRadius: 16,
            padding: 28,
            textAlign: "center",
          }}
        >
          <div
            style={{
              display: "inline-block",
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: "0.08em",
              color: "#b91c1c",
              background: "#fef2f2",
              padding: "4px 10px",
              borderRadius: 999,
              marginBottom: 10,
            }}
          >
            ACCESS RESTRICTED
          </div>
          <h2 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>
            Menu Cannot Be Accessed Outside Boundary
          </h2>
          <p style={{ margin: "10px auto 0", maxWidth: 480, fontSize: 14, color: "#475569" }}>
            {geofence?.distanceMeters != null
              ? `You are ${geofence.distanceMeters} m away. Menu access is only allowed within ${geofence.radiusMeters} m of the venue.`
              : geoError ||
                "Location access is required to verify you are inside the restaurant/cafe boundary."}
          </p>

          <div
            style={{
              margin: "14px auto 0",
              maxWidth: 480,
              padding: "10px 14px",
              borderRadius: 10,
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              fontSize: 12,
              color: "#334155",
              fontFamily: "monospace",
            }}
          >
            <div>
              Current Coords:{" "}
              {coords
                ? `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`
                : "Unavailable (permission/HTTPS required)"}
            </div>
            {geofence?.venueLocation && (
              <div style={{ marginTop: 4 }}>
                Venue Coords: {geofence.venueLocation.lat.toFixed(6)},{" "}
                {geofence.venueLocation.lng.toFixed(6)} (Radius:{" "}
                {geofence.radiusMeters}m)
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={geoStatus === "CHECKING" || loading}
            onClick={() => void runActualLocationCheck(true)}
            style={{
              marginTop: 18,
              padding: "10px 18px",
              borderRadius: 10,
              border: "none",
              background: "#0f3d2e",
              color: "#ffffff",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {geoStatus === "CHECKING" || loading
              ? "Checking GPS…"
              : "Retry Location Check"}
          </button>
        </section>
      ) : (
        <>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 18 }}>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes, serving info, or add-ons…"
              style={{
                flex: "1 1 240px",
                padding: "10px 14px",
                borderRadius: 10,
                border: "1px solid #d1d5db",
                background: "#ffffff",
                fontSize: 14,
              }}
            />
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    style={{
                      padding: "9px 14px",
                      borderRadius: 999,
                      border: active ? "1px solid #111827" : "1px solid #d1d5db",
                      background: active ? "#111827" : "#ffffff",
                      color: active ? "#ffffff" : "#334155",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {cat === "ALL" ? "All Items" : cat}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: "grid", gap: 22 }}>
            {groupedItems.map(([category, items]) => (
              <section key={category}>
                <h2 style={{ margin: "0 0 10px", fontSize: 18, fontWeight: 800 }}>
                  {category}
                </h2>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                    gap: 12,
                  }}
                >
                  {items.map((item) => {
                    const isUnavailable = item.available === false;
                    const badge = item.foodType ? FOOD_BADGE[item.foodType] : undefined;
                    const validVariants = (item.variants || []).filter((v) => v?.name?.trim());
                    const startingPrice =
                      validVariants.length > 0
                        ? Math.min(...validVariants.map((v) => Number(v.price) || 0))
                        : item.price;

                    return (
                      <article
                        key={item.id}
                        aria-disabled={isUnavailable}
                        className={`qr-item-card ${isUnavailable ? "is-unavailable" : ""}`}
                        onClick={() => openItemModal(item)}
                      >
                        <div className="qr-oos-overlay" aria-hidden="true">
                          <span className="qr-oos-bubble">Out of Stock</span>
                        </div>

                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{item.name}</h3>
                          {badge && (
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: "2px 8px",
                                borderRadius: 999,
                                color: badge.color,
                                background: badge.bg,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {badge.label}
                            </span>
                          )}
                        </div>
                        {item.servingInfo && (
                          <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>
                            {item.servingInfo}
                          </div>
                        )}
                        {item.description && (
                          <p style={{ margin: "6px 0 0", fontSize: 12, color: "#475569" }}>
                            {item.description}
                          </p>
                        )}
                        <div style={{ fontWeight: 800, fontSize: 15, marginTop: 10 }}>
                          {validVariants.length > 0 ? `From ${money(startingPrice)}` : money(item.price)}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      {activeItem && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setActiveItem(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 18,
          }}
        >
          <section
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 520,
              maxHeight: "88vh",
              overflowY: "auto",
              background: "#ffffff",
              borderRadius: 18,
              padding: 24,
              display: "grid",
              gap: 14,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{activeItem.name}</h2>
              <button type="button" onClick={() => setActiveItem(null)}>
                ×
              </button>
            </div>
            {activeItem.description && <p style={{ margin: 0, fontSize: 13 }}>{activeItem.description}</p>}
            {(activeItem.modifierGroups || []).map((group, gi) => (
              <div key={group._id || group.name || gi}>
                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>{group.name}</div>
                {(group.options || []).map((opt, oi) => {
                  const gKey = group._id || group.name || String(gi);
                  const optKey = `${gKey}::${opt._id || opt.name || oi}`;
                  const checked = selectedAddonKeys.includes(optKey);
                  return (
                    <button
                      key={optKey}
                      type="button"
                      onClick={() => toggleAddonOption(group, gi, opt, oi)}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        width: "100%",
                        padding: "8px 12px",
                        marginBottom: 6,
                        borderRadius: 8,
                        border: checked ? "1.5px solid #0f3d2e" : "1px solid #e5e7eb",
                        background: checked ? "#f0fdf4" : "#fff",
                      }}
                    >
                      <span>{opt.name}</span>
                      <span>{opt.price > 0 ? `+${money(opt.price)}` : "Free"}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </section>
        </div>
      )}
    </main>
  );
}

export default function MenuPage() {
  return (
    <Suspense fallback={<MenuSkeletonGrid />}>
      <QrMenuContent />
    </Suspense>
  );
}