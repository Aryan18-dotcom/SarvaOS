"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ClipboardList,
  Clock,
  CreditCard,
  Database,
  GitBranch,
  LayoutDashboard,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Store,
  User,
  X,
} from "lucide-react";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4300/api/v1";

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

type SyncOrderItem = {
  productId?: string;
  name: string;
  quantity: number;
  unitPrice?: number;
  total: number;
  specialNote?: string;
};

type SyncOrderData = {
  id?: string;
  tokenNumber?: number;
  branchId?: string;
  customerName?: string;
  customerPhone?: string;
  whatsappOptIn?: boolean;
  subtotal?: number;
  discountPercent?: number;
  discountAmount?: number;
  taxAmount?: number;
  grandTotal?: number;
  paymentMode?: string;
  status?: string;
  isHidden?: boolean;
  deletedAt?: string;
  deletedReason?: string;
  replacesOrderId?: string;
  replacedByOrderId?: string;
  discardedAt?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  items?: SyncOrderItem[];
};

type SyncEvent = {
  eventId: string;
  entity?: string;
  action?: string;
  createdAt?: string;
  receivedAt?: string;
  reason?: string;
  data?: SyncOrderData & Record<string, unknown>;
};

const money = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

export default function AdminSyncAppPage() {
  const [events, setEvents] = useState<SyncEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState("ALL");
  const [selectedEvent, setSelectedEvent] = useState<SyncEvent | null>(null);
  const [lastFetched, setLastFetched] = useState<Date | null>(null);

  const fetchSyncedData = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/pos/sync-app`, {
        cache: "no-store",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) {
        throw new Error(body?.message || `HTTP ${res.status}`);
      }
      const list: SyncEvent[] = Array.isArray(body?.data?.events)
        ? body.data.events
        : [];
      setEvents([...list].reverse());
      setLastFetched(new Date());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load synced data"
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchSyncedData();
  }, [fetchSyncedData]);

  const entityOptions = useMemo(() => {
    const set = new Set<string>();
    for (const ev of events) {
      if (ev.entity) set.add(ev.entity);
    }
    return ["ALL", ...Array.from(set)];
  }, [events]);

  const orderById = useMemo(() => {
    const map = new Map<string, SyncEvent>();
    for (const ev of events) {
      if (ev.entity === "ORDER" && ev.data?.id) {
        map.set(ev.data.id, ev);
      }
    }
    return map;
  }, [events]);

  const previousOrderEvent = selectedEvent?.data?.replacesOrderId
    ? orderById.get(selectedEvent.data.replacesOrderId)
    : undefined;

  const nextOrderEvent = selectedEvent?.data?.replacedByOrderId
    ? orderById.get(selectedEvent.data.replacedByOrderId)
    : undefined;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (entityFilter !== "ALL" && ev.entity !== entityFilter) return false;
      if (!q) return true;
      return (
        ev.eventId.toLowerCase().includes(q) ||
        (ev.entity || "").toLowerCase().includes(q) ||
        (ev.action || "").toLowerCase().includes(q) ||
        (ev.reason || "").toLowerCase().includes(q) ||
        (ev.data?.customerName || "").toLowerCase().includes(q) ||
        (ev.data?.customerPhone || "").toLowerCase().includes(q) ||
        String(ev.data?.tokenNumber ?? "").includes(q) ||
        (ev.data?.status || "").toLowerCase().includes(q)
      );
    });
  }, [events, search, entityFilter]);

  const stats = useMemo(() => {
    let orders = 0;
    let discarded = 0;
    let cancelled = 0;
    let totalAmount = 0;
    for (const ev of events) {
      if (ev.entity === "ORDER" && ev.data) {
        orders += 1;
        if (ev.data.status === "DISCARDED") discarded += 1;
        if (ev.data.status === "CANCELLED" || ev.data.isHidden) cancelled += 1;
        if (ev.data.status === "SETTLED" && !ev.data.isHidden) {
          totalAmount += Number(ev.data.grandTotal || 0);
        }
      }
    }
    return { total: events.length, orders, discarded, cancelled, totalAmount };
  }, [events]);

  const badgeColors = (status?: string, isHidden?: boolean) => {
    if (status === "SETTLED" && !isHidden) {
      return { bg: "rgba(16,185,129,0.16)", color: "#34d399" };
    }
    if (status === "DISCARDED") {
      return { bg: "rgba(245,158,11,0.16)", color: "#fbbf24" };
    }
    return { bg: "rgba(239,68,68,0.16)", color: "#f87171" };
  };

  return (
    <div
      style={{
        display: "flex",
        minHeight: "100vh",
        background: "#09090b",
        color: "#f4f4f5",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Sidebar */}
      <aside
        style={{
          width: 240,
          flexShrink: 0,
          background: "#0f0f12",
          borderRight: "1px solid #27272a",
          padding: "20px 14px",
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <div
          style={{
            padding: "0 10px 16px",
            borderBottom: "1px solid #27272a",
            marginBottom: 8,
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 800, color: "#34d399" }}>
            SarvaOS
          </div>
          <div
            style={{
              fontSize: 11,
              letterSpacing: "0.14em",
              color: "#71717a",
              marginTop: 2,
            }}
          >
            ADMIN CONSOLE
          </div>
        </div>

        {adminLinks.map((link) => {
          const Icon = link.icon;
          const isActive = link.href === "/admin/sync-app";
          return (
            <Link
              key={link.href}
              href={link.href}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 12px",
                borderRadius: 10,
                textDecoration: "none",
                fontSize: 14,
                fontWeight: isActive ? 700 : 500,
                background: isActive ? "rgba(16,185,129,0.14)" : "transparent",
                color: isActive ? "#34d399" : "#a1a1aa",
              }}
            >
              <Icon size={17} />
              <span>{link.label}</span>
            </Link>
          );
        })}
      </aside>

      {/* Main Content */}
      <main style={{ flex: 1, minWidth: 0, padding: "28px 32px" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto" }}>
          {/* Header */}
          <header
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              paddingBottom: 20,
              borderBottom: "1px solid #27272a",
              marginBottom: 24,
            }}
          >
            <div>
              <p
                style={{
                  margin: 0,
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.18em",
                  color: "#34d399",
                  textTransform: "uppercase",
                }}
              >
                Admin · Cloud Sync Monitor
              </p>
              <h1 style={{ margin: "4px 0 0", fontSize: 28, fontWeight: 800 }}>
                Synced POS Data
              </h1>
              <p style={{ margin: "6px 0 0", fontSize: 13, color: "#a1a1aa" }}>
                Live feed from{" "}
                <code
                  style={{
                    background: "#18181b",
                    padding: "2px 6px",
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                >
                  GET /api/v1/pos/sync-app
                </code>
                {lastFetched && (
                  <span style={{ color: "#71717a", marginLeft: 8 }}>
                    · Updated {lastFetched.toLocaleTimeString("en-IN")}
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => fetchSyncedData(true)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                padding: "10px 16px",
                borderRadius: 10,
                border: "1px solid #3f3f46",
                background: "#18181b",
                color: "#f4f4f5",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <RefreshCw size={15} />
              {refreshing ? "Refreshing…" : "Refresh Data"}
            </button>
          </header>

          {/* Stats Grid */}
          <section
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 14,
              marginBottom: 20,
            }}
          >
            {[
              {
                label: "Total Events",
                value: String(stats.total),
                icon: Database,
                color: "#34d399",
              },
              {
                label: "Order Events",
                value: String(stats.orders),
                icon: Activity,
                color: "#38bdf8",
              },
              {
                label: "Active Order Value",
                value: money(stats.totalAmount),
                icon: Server,
                color: "#34d399",
              },
              {
                label: "Audit (Discarded / Hidden)",
                value: `${stats.discarded} / ${stats.cancelled}`,
                icon: Clock,
                color: "#fbbf24",
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  style={{
                    background: "#121215",
                    border: "1px solid #27272a",
                    borderRadius: 14,
                    padding: 18,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 12,
                      color: "#a1a1aa",
                    }}
                  >
                    <span>{card.label}</span>
                    <Icon size={16} color={card.color} />
                  </div>
                  <div
                    style={{ fontSize: 26, fontWeight: 800, marginTop: 10 }}
                  >
                    {card.value}
                  </div>
                </div>
              );
            })}
          </section>

          {/* Filters */}
          <section
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 12,
              marginBottom: 16,
            }}
          >
            <label
              style={{
                flex: 1,
                minWidth: 240,
                display: "flex",
                alignItems: "center",
                gap: 8,
                background: "#121215",
                border: "1px solid #27272a",
                borderRadius: 10,
                padding: "9px 12px",
              }}
            >
              <Search size={16} color="#71717a" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search event ID, token, customer, phone, status…"
                style={{
                  width: "100%",
                  border: "none",
                  outline: "none",
                  background: "transparent",
                  color: "#f4f4f5",
                  fontSize: 13,
                }}
              />
            </label>
            <select
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              style={{
                background: "#121215",
                border: "1px solid #27272a",
                borderRadius: 10,
                padding: "9px 14px",
                color: "#f4f4f5",
                fontSize: 13,
              }}
            >
              {entityOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === "ALL" ? "All Entities" : opt}
                </option>
              ))}
            </select>
          </section>

          {error && (
            <div
              style={{
                background: "rgba(127,29,29,0.35)",
                border: "1px solid #7f1d1d",
                color: "#fca5a5",
                padding: 14,
                borderRadius: 10,
                marginBottom: 16,
                fontSize: 13,
              }}
            >
              Could not load synced data: {error}
            </div>
          )}

          {/* Table */}
          <section
            style={{
              background: "#121215",
              border: "1px solid #27272a",
              borderRadius: 14,
              overflow: "hidden",
            }}
          >
            {loading ? (
              <div
                style={{
                  padding: 40,
                  textAlign: "center",
                  color: "#a1a1aa",
                  fontSize: 14,
                }}
              >
                Loading synced events…
              </div>
            ) : filtered.length === 0 ? (
              <div
                style={{
                  padding: 40,
                  textAlign: "center",
                  color: "#71717a",
                  fontSize: 14,
                }}
              >
                No synced events found.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    textAlign: "left",
                    fontSize: 13,
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        borderBottom: "1px solid #27272a",
                        background: "#18181b",
                        color: "#a1a1aa",
                        fontSize: 11,
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                      }}
                    >
                      <th style={{ padding: "12px 16px" }}>Entity / Action</th>
                      <th style={{ padding: "12px 16px" }}>Summary</th>
                      <th style={{ padding: "12px 16px" }}>Status</th>
                      <th style={{ padding: "12px 16px" }}>Sync Reason</th>
                      <th
                        style={{ padding: "12px 16px", textAlign: "right" }}
                      >
                        Received
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((ev) => {
                      const order =
                        ev.entity === "ORDER" ? ev.data : undefined;
                      const badge = badgeColors(order?.status, order?.isHidden);
                      return (
                        <tr
                          key={ev.eventId}
                          onClick={() => setSelectedEvent(ev)}
                          style={{
                            borderBottom: "1px solid #27272a",
                            cursor: "pointer",
                          }}
                        >
                          <td style={{ padding: "14px 16px" }}>
                            <span style={{ fontWeight: 700 }}>
                              {ev.entity || "UNKNOWN"}
                            </span>
                            <span
                              style={{
                                marginLeft: 8,
                                padding: "2px 6px",
                                borderRadius: 6,
                                background: "#27272a",
                                fontSize: 10,
                                fontWeight: 700,
                              }}
                            >
                              {ev.action || "UPSERT"}
                            </span>
                            <div
                              style={{
                                fontFamily: "monospace",
                                fontSize: 11,
                                color: "#71717a",
                                marginTop: 4,
                              }}
                            >
                              {ev.eventId}
                            </div>
                          </td>
                          <td style={{ padding: "14px 16px" }}>
                            {order ? (
                              <>
                                <div style={{ fontWeight: 600 }}>
                                  Token #
                                  {String(order.tokenNumber ?? 0).padStart(
                                    3,
                                    "0"
                                  )}{" "}
                                  · {money(Number(order.grandTotal || 0))}
                                  {order.replacesOrderId && (
                                    <span
                                      style={{
                                        marginLeft: 8,
                                        padding: "2px 6px",
                                        borderRadius: 6,
                                        background: "rgba(245,158,11,0.16)",
                                        color: "#fbbf24",
                                        fontSize: 10,
                                        fontWeight: 700,
                                      }}
                                    >
                                      REVISED
                                    </span>
                                  )}
                                </div>
                                <div
                                  style={{
                                    fontSize: 12,
                                    color: "#a1a1aa",
                                    marginTop: 2,
                                  }}
                                >
                                  {order.customerName || "Walk-in"}
                                  {order.customerPhone
                                    ? ` · ${order.customerPhone}`
                                    : ""}{" "}
                                  · {order.paymentMode || "—"}
                                </div>
                              </>
                            ) : (
                              <span style={{ color: "#a1a1aa" }}>
                                Click to view details
                              </span>
                            )}
                          </td>
                          <td style={{ padding: "14px 16px" }}>
                            {order?.status ? (
                              <span
                                style={{
                                  display: "inline-block",
                                  padding: "3px 10px",
                                  borderRadius: 999,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  background: badge.bg,
                                  color: badge.color,
                                }}
                              >
                                {order.status}
                                {order.isHidden ? " (Hidden)" : ""}
                              </span>
                            ) : (
                              <span style={{ color: "#71717a" }}>—</span>
                            )}
                          </td>
                          <td
                            style={{ padding: "14px 16px", color: "#a1a1aa" }}
                          >
                            {ev.reason || "—"}
                          </td>
                          <td
                            style={{
                              padding: "14px 16px",
                              textAlign: "right",
                              color: "#a1a1aa",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {ev.receivedAt
                              ? new Date(ev.receivedAt).toLocaleString("en-IN")
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Detailed Order / Event Card Modal */}
      {selectedEvent && (
        <div
          onMouseDown={(e) =>
            e.target === e.currentTarget && setSelectedEvent(null)
          }
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.72)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            zIndex: 50,
          }}
        >
          <section
            style={{
              width: "100%",
              maxWidth: 640,
              maxHeight: "90vh",
              overflowY: "auto",
              background: "#121215",
              border: "1px solid #27272a",
              borderRadius: 18,
              padding: 24,
              color: "#f4f4f5",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
                paddingBottom: 14,
                borderBottom: "1px solid #27272a",
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: "0.14em",
                    color: "#34d399",
                  }}
                >
                  {selectedEvent.entity} · {selectedEvent.action}
                </div>
                <h2 style={{ margin: "4px 0 0", fontSize: 22 }}>
                  {selectedEvent.entity === "ORDER" && selectedEvent.data
                    ? `Token #${String(
                        selectedEvent.data.tokenNumber ?? 0
                      ).padStart(3, "0")}`
                    : "Synced Event Details"}
                </h2>
                <div
                  style={{
                    fontFamily: "monospace",
                    fontSize: 11,
                    color: "#71717a",
                    marginTop: 4,
                  }}
                >
                  {selectedEvent.eventId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                style={{
                  background: "#18181b",
                  border: "1px solid #3f3f46",
                  color: "#f4f4f5",
                  borderRadius: 8,
                  padding: 6,
                  cursor: "pointer",
                }}
              >
                <X size={16} />
              </button>
            </div>

            {selectedEvent.entity === "ORDER" && selectedEvent.data && (
              <>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 10,
                    marginTop: 16,
                    fontSize: 13,
                    background: "#18181b",
                    padding: 14,
                    borderRadius: 12,
                  }}
                >
                  <div>
                    <span style={{ color: "#71717a", fontSize: 11 }}>
                      Customer
                    </span>
                    <div style={{ fontWeight: 600 }}>
                      {selectedEvent.data.customerName || "Walk-in"}
                      {selectedEvent.data.customerPhone
                        ? ` · ${selectedEvent.data.customerPhone}`
                        : ""}
                    </div>
                  </div>
                  <div>
                    <span style={{ color: "#71717a", fontSize: 11 }}>
                      Payment / Status
                    </span>
                    <div style={{ fontWeight: 600 }}>
                      {selectedEvent.data.paymentMode || "—"} ·{" "}
                      {selectedEvent.data.status}
                      {selectedEvent.data.isHidden ? " (Hidden)" : ""}
                    </div>
                  </div>
                  <div>
                    <span style={{ color: "#71717a", fontSize: 11 }}>
                      Created At
                    </span>
                    <div>
                      {selectedEvent.data.createdAt
                        ? new Date(
                            selectedEvent.data.createdAt
                          ).toLocaleString("en-IN")
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <span style={{ color: "#71717a", fontSize: 11 }}>
                      Received At
                    </span>
                    <div>
                      {selectedEvent.receivedAt
                        ? new Date(selectedEvent.receivedAt).toLocaleString(
                            "en-IN"
                          )
                        : "—"}
                    </div>
                  </div>
                </div>

                {/* Audit Trail with clickable Old / New Order cross-links */}
                {(selectedEvent.data.replacesOrderId ||
                  selectedEvent.data.replacedByOrderId ||
                  selectedEvent.data.deletedAt ||
                  selectedEvent.data.discardedAt) && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 12,
                      borderRadius: 10,
                      background: "rgba(245,158,11,0.1)",
                      border: "1px solid rgba(245,158,11,0.3)",
                      fontSize: 12,
                      color: "#fcd34d",
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    <strong>Audit Trail</strong>

                    {selectedEvent.data.replacesOrderId && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span>
                          Replaces Old Order:{" "}
                          <code>{selectedEvent.data.replacesOrderId}</code>
                          {previousOrderEvent?.data && (
                            <>
                              {" "}
                              (Token #
                              {String(
                                previousOrderEvent.data.tokenNumber ?? 0
                              ).padStart(3, "0")}{" "}
                              ·{" "}
                              {money(
                                Number(previousOrderEvent.data.grandTotal || 0)
                              )}
                              )
                            </>
                          )}
                        </span>
                        {previousOrderEvent && (
                          <button
                            type="button"
                            onClick={() => setSelectedEvent(previousOrderEvent)}
                            style={{
                              padding: "4px 10px",
                              borderRadius: 6,
                              border: "1px solid rgba(245,158,11,0.5)",
                              background: "rgba(245,158,11,0.2)",
                              color: "#fef3c7",
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            View Old Order →
                          </button>
                        )}
                      </div>
                    )}

                    {selectedEvent.data.replacedByOrderId && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span>
                          Replaced By New Order:{" "}
                          <code>{selectedEvent.data.replacedByOrderId}</code>
                          {nextOrderEvent?.data && (
                            <>
                              {" "}
                              (Token #
                              {String(
                                nextOrderEvent.data.tokenNumber ?? 0
                              ).padStart(3, "0")}{" "}
                              ·{" "}
                              {money(
                                Number(nextOrderEvent.data.grandTotal || 0)
                              )}
                              )
                            </>
                          )}
                        </span>
                        {nextOrderEvent && (
                          <button
                            type="button"
                            onClick={() => setSelectedEvent(nextOrderEvent)}
                            style={{
                              padding: "4px 10px",
                              borderRadius: 6,
                              border: "1px solid rgba(52,211,153,0.5)",
                              background: "rgba(16,185,129,0.2)",
                              color: "#d1fae5",
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            View New Order →
                          </button>
                        )}
                      </div>
                    )}

                    {selectedEvent.data.discardedAt && (
                      <div>
                        Discarded At:{" "}
                        {new Date(
                          selectedEvent.data.discardedAt
                        ).toLocaleString("en-IN")}
                      </div>
                    )}
                    {selectedEvent.data.deletedAt && (
                      <div>
                        Deleted At:{" "}
                        {new Date(selectedEvent.data.deletedAt).toLocaleString(
                          "en-IN"
                        )}{" "}
                        ({selectedEvent.data.deletedReason || "Operator"})
                      </div>
                    )}
                  </div>
                )}

                {/* Items */}
                <div style={{ marginTop: 16 }}>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#a1a1aa",
                      textTransform: "uppercase",
                      letterSpacing: "0.08em",
                      marginBottom: 8,
                    }}
                  >
                    Order Items ({selectedEvent.data.items?.length ?? 0})
                  </div>
                  <div
                    style={{
                      border: "1px solid #27272a",
                      borderRadius: 12,
                      overflow: "hidden",
                    }}
                  >
                    {(selectedEvent.data.items ?? []).map((item, i) => (
                      <div
                        key={i}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          padding: "10px 14px",
                          borderBottom:
                            i === (selectedEvent.data?.items?.length ?? 0) - 1
                              ? "none"
                              : "1px solid #27272a",
                          fontSize: 13,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600 }}>
                            {item.quantity} × {item.name}
                          </div>
                          {item.specialNote && (
                            <div style={{ fontSize: 11, color: "#fbbf24" }}>
                              Note: {item.specialNote}
                            </div>
                          )}
                        </div>
                        <div style={{ fontWeight: 700 }}>
                          {money(Number(item.total || 0))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Totals */}
                <div
                  style={{
                    marginTop: 14,
                    padding: 14,
                    background: "#18181b",
                    borderRadius: 12,
                    fontSize: 13,
                    display: "grid",
                    gap: 6,
                  }}
                >
                  <div
                    style={{ display: "flex", justifyContent: "space-between" }}
                  >
                    <span style={{ color: "#a1a1aa" }}>Subtotal</span>
                    <span>
                      {money(Number(selectedEvent.data.subtotal || 0))}
                    </span>
                  </div>
                  {Number(selectedEvent.data.discountAmount || 0) > 0 && (
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        color: "#34d399",
                      }}
                    >
                      <span>
                        Discount ({selectedEvent.data.discountPercent ?? 0}%)
                      </span>
                      <span>
                        −{money(Number(selectedEvent.data.discountAmount || 0))}
                      </span>
                    </div>
                  )}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 18,
                      fontWeight: 800,
                      paddingTop: 8,
                      borderTop: "1px solid #27272a",
                    }}
                  >
                    <span>Grand Total</span>
                    <span>
                      {money(Number(selectedEvent.data.grandTotal || 0))}
                    </span>
                  </div>
                </div>
              </>
            )}

            {/* Raw JSON */}
            <div style={{ marginTop: 16 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: "#a1a1aa",
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  marginBottom: 6,
                }}
              >
                Raw Event JSON
              </div>
              <pre
                style={{
                  maxHeight: 220,
                  overflow: "auto",
                  background: "#09090b",
                  border: "1px solid #27272a",
                  borderRadius: 10,
                  padding: 12,
                  fontSize: 11,
                  color: "#34d399",
                }}
              >
                {JSON.stringify(selectedEvent, null, 2)}
              </pre>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}