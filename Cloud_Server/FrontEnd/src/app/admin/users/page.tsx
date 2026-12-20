"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";

type Restaurant = {
  _id: string;
  name: string;
  slug?: string;
};

type Branch = {
  _id: string;
  name: string;
  code: string;
  restaurantId: string | { _id: string };
};

type CreatedCredentials = {
  user: {
    _id: string;
    name: string;
    role: string;
    restaurantName: string;
    branchName: string;
    branchCode: string;
    mustChangePassword: boolean;
  };
  credentials: {
    loginId: string;
    tempPassword: string;
  };
};

const ROLES = [
  { value: "BRANCH_MANAGER", label: "Branch Manager" },
  { value: "CAPTAIN", label: "Captain" },
  { value: "CASHIER", label: "Cashier" },
  { value: "CHEF", label: "Chef" },
  { value: "KDS", label: "Kitchen Display (KDS)" },
  { value: "WAITER", label: "Waiter" },
];

const REQUEST_TIMEOUT_MS = 15000;

export default function AdminUsersPage() {
  const router = useRouter();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [error, setError] = useState("");
  const [debugStatus, setDebugStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const [restaurantId, setRestaurantId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [role, setRole] = useState("");
  const [name, setName] = useState("");

  const [created, setCreated] = useState<CreatedCredentials | null>(null);
  const [copiedField, setCopiedField] = useState<"" | "id" | "pass" | "all">("");

  async function load() {
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    console.log("[AdminUsers] Loading restaurants and branches...");

    const [restroRes, branchRes] = await Promise.allSettled([
      api<Restaurant[]>("/admin/restaurants", {}, t),
      api<Branch[]>("/admin/branches", {}, t),
    ]);

    const errors: string[] = [];

    if (restroRes.status === "fulfilled") {
      console.log("[AdminUsers] Restaurants loaded:", restroRes.value.length);
      setRestaurants(Array.isArray(restroRes.value) ? restroRes.value : []);
    } else {
      const msg = restroRes.reason?.message || "failed";
      console.error("[AdminUsers] Restaurants load failed:", restroRes.reason);
      if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
        sessionStorage.removeItem("sarva_admin_access");
        router.replace("/admin/login");
        return;
      }
      errors.push(`Restaurants: ${msg}`);
    }

    if (branchRes.status === "fulfilled") {
      console.log("[AdminUsers] Branches loaded:", branchRes.value.length);
      setBranches(Array.isArray(branchRes.value) ? branchRes.value : []);
    } else {
      console.error("[AdminUsers] Branches load failed:", branchRes.reason);
      errors.push(`Branches: ${branchRes.reason?.message || "failed"}`);
    }

    setError(errors.join(" | "));
  }

  useEffect(() => {
    if (!sessionStorage.getItem("sarva_admin_access")) {
      console.warn("[AdminUsers] No admin token found, redirecting...");
      router.replace("/admin/login");
      return;
    }
    load();
  }, [router]);

  const filteredBranches = useMemo(() => {
    if (!restaurantId) return [];
    return branches.filter((b) => {
      const id =
        typeof b.restaurantId === "object" && b.restaurantId
          ? b.restaurantId._id
          : b.restaurantId;
      return id === restaurantId;
    });
  }, [branches, restaurantId]);

  const canCreate = Boolean(restaurantId && branchId && role) && !busy;

  function handleRestaurantChange(value: string) {
    setRestaurantId(value);
    setBranchId("");
    setRole("");
    setCreated(null);
    setError("");
    setDebugStatus("");
  }

  function handleBranchChange(value: string) {
    setBranchId(value);
    setRole("");
    setCreated(null);
    setError("");
    setDebugStatus("");
  }

  async function handleCopy(text: string, field: "id" | "pass" | "all") {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedField(field);
      setTimeout(() => setCopiedField(""), 1800);
    } catch {
      setError("Could not copy to clipboard.");
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreate) return;

    const t = sessionStorage.getItem("sarva_admin_access") || "";
    const payload = {
      restaurantId,
      branchId,
      role,
      name: name.trim() || undefined,
    };

    console.log("[AdminUsers] Submitting POST /admin/users", payload);
    setBusy(true);
    setError("");
    setCreated(null);
    setDebugStatus("Sending request to /admin/users...");

    const controller = new AbortController();
    const timer = setTimeout(() => {
      console.error(
        `[AdminUsers] Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`
      );
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const startTime = performance.now();
      const raw = await api<any>(
        "/admin/users",
        {
          method: "POST",
          body: JSON.stringify(payload),
          signal: controller.signal,
        },
        t
      );
      const elapsed = Math.round(performance.now() - startTime);
      console.log(`[AdminUsers] Response received in ${elapsed}ms:`, raw);

      const normalized: CreatedCredentials =
        raw?.user && raw?.credentials ? raw : raw?.data ?? raw;

      if (!normalized?.credentials?.loginId || !normalized?.credentials?.tempPassword) {
        console.error("[AdminUsers] Unexpected response shape:", raw);
        throw new Error(
          "User API returned an unexpected response shape (missing credentials)."
        );
      }

      setCreated(normalized);
      setDebugStatus(`Created successfully in ${elapsed}ms.`);
      setName("");
      setRole("");
    } catch (e: any) {
      console.error("[AdminUsers] Create user error:", e);
      if (e?.name === "AbortError") {
        setError(
          `Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s. The backend did not respond on POST /admin/users—check your backend terminal logs.`
        );
        setDebugStatus("Timed out waiting for backend response.");
        return;
      }

      const msg = e?.message || "Failed to create user";
      if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
        sessionStorage.removeItem("sarva_admin_access");
        router.replace("/admin/login");
        return;
      }
      setError(msg);
      setDebugStatus("Request failed.");
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  const combinedText = created
    ? `Restaurant: ${created.user.restaurantName}\nBranch: ${created.user.branchName} (${created.user.branchCode})\nRole: ${created.user.role}\nLogin ID: ${created.credentials.loginId}\nTemp Password: ${created.credentials.tempPassword}\nNote: Password must be changed on first login.`
    : "";

  return (
    <PortalShell type="admin">
      <div className="topbar">
        <div>
          <div className="eyebrow">ACCESS MANAGEMENT</div>
          <h1 className="page-title">Create branch user</h1>
        </div>
      </div>

      {error && <div className="notice">{error}</div>}
      {debugStatus && !error && (
        <div
          className="muted"
          style={{ fontSize: 12, marginBottom: 12, fontFamily: "monospace" }}
        >
          Status: {debugStatus}
        </div>
      )}

      <div className="grid-2" style={{ alignItems: "start" }}>
        {/* Form Card */}
        <form className="panel" onSubmit={handleCreateUser}>
          <h3 style={{ marginTop: 0 }}>Assign user to branch</h3>

          <div className="field">
            <label>1. Select restaurant</label>
            <select
              className="input"
              value={restaurantId}
              onChange={(e) => handleRestaurantChange(e.target.value)}
              required
            >
              <option value="">Choose a restaurant</option>
              {restaurants.map((r) => (
                <option key={r._id} value={r._id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>2. Select branch</label>
            <select
              className="input"
              value={branchId}
              onChange={(e) => handleBranchChange(e.target.value)}
              disabled={!restaurantId || filteredBranches.length === 0}
              required
            >
              <option value="">
                {!restaurantId
                  ? "Select a restaurant first"
                  : filteredBranches.length === 0
                  ? "No branches found"
                  : "Choose a branch"}
              </option>
              {filteredBranches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>3. Select user role</label>
            <select
              className="input"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              disabled={!branchId}
              required
            >
              <option value="">
                {branchId ? "Choose a role" : "Select a branch first"}
              </option>
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Display name (optional)</label>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rahul Patel"
              disabled={!role}
            />
          </div>

          <p className="muted" style={{ fontSize: 12 }}>
            A temporary Login ID and Password will be generated. The user must
            change the password on their first login.
          </p>

          <button className="btn" type="submit" disabled={!canCreate}>
            {busy ? "Creating user..." : "Create User"}
          </button>
        </form>

        {/* Credentials Card */}
        {created ? (
          <div
            className="panel"
            style={{ display: "flex", flexDirection: "column", gap: 16 }}
          >
            <div className="between">
              <div>
                <div className="eyebrow">CREDENTIALS READY</div>
                <h3 style={{ margin: "4px 0 0" }}>{created.user.name}</h3>
              </div>
              <span className="pill">{created.user.role}</span>
            </div>

            <div className="muted" style={{ fontSize: 12 }}>
              {created.user.restaurantName} · {created.user.branchName} (
              {created.user.branchCode})
            </div>

            {/* Login ID Box */}
            <div
              style={{
                border: "1px solid rgba(128,128,128,0.25)",
                borderRadius: 10,
                padding: 12,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div>
                <div className="muted" style={{ fontSize: 11 }}>
                  TEMP LOGIN ID
                </div>
                <div
                  style={{
                    fontFamily: "monospace",
                    fontSize: 16,
                    fontWeight: 600,
                    marginTop: 2,
                  }}
                >
                  {created.credentials.loginId}
                </div>
              </div>
              <button
                type="button"
                className="btn secondary"
                onClick={() => handleCopy(created.credentials.loginId, "id")}
              >
                {copiedField === "id" ? "Copied!" : "Copy ID"}
              </button>
            </div>

            {/* Password Box */}
            <div
              style={{
                border: "1px solid rgba(128,128,128,0.25)",
                borderRadius: 10,
                padding: 12,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div>
                <div className="muted" style={{ fontSize: 11 }}>
                  TEMP PASSWORD
                </div>
                <div
                  style={{
                    fontFamily: "monospace",
                    fontSize: 16,
                    fontWeight: 600,
                    marginTop: 2,
                  }}
                >
                  {created.credentials.tempPassword}
                </div>
              </div>
              <button
                type="button"
                className="btn secondary"
                onClick={() =>
                  handleCopy(created.credentials.tempPassword, "pass")
                }
              >
                {copiedField === "pass" ? "Copied!" : "Copy Pass"}
              </button>
            </div>

            <div className="notice" style={{ fontSize: 12 }}>
              Save or share these credentials now. For security, the temporary
              password is not shown again and must be changed on first login.
            </div>

            <button
              type="button"
              className="btn"
              style={{ width: "100%" }}
              onClick={() => handleCopy(combinedText, "all")}
            >
              {copiedField === "all"
                ? "Copied All Credentials!"
                : "Copy All Credentials (ID & Pass)"}
            </button>
          </div>
        ) : (
          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Temporary credentials</h3>
            <p className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>
              Select a restaurant, choose one of its branches, and pick a role
              to generate one-time login credentials. They will appear here with
              quick copy actions immediately after creation.
            </p>
          </div>
        )}
      </div>
    </PortalShell>
  );
}