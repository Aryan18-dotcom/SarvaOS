"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export type ReportScope = {
  mode: "combined" | "single";
  branchId: string; // "all" or actual branch _id
  from: string;
  to: string;
};

type BranchOption = { _id: string; name: string };

type Props = {
  scope: ReportScope;
  onChange: (next: ReportScope) => void;
};

export function useDefaultReportScope(): ReportScope {
  const to = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return { mode: "combined", branchId: "all", from, to };
}

export function ReportsScopeBar({ scope, onChange }: Props) {
  const [branches, setBranches] = useState<BranchOption[]>([]);

  useEffect(() => {
    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;
    api("/owner/reports/meta", {}, token)
      .then((res: any) => {
        const list: BranchOption[] = res?.data?.branches || res?.branches || [];
        setBranches(list);
      })
      .catch(() => {});
  }, []);

  return (
    <div
      className="panel"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: 14,
        marginBottom: 16,
      }}
    >
      {/* Combined vs Single Branch Toggle */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => onChange({ ...scope, mode: "combined", branchId: "all" })}
          style={{
            padding: "8px 14px",
            borderRadius: 8,
            border: "1px solid #163029",
            background: scope.mode === "combined" ? "#163029" : "#fff",
            color: scope.mode === "combined" ? "#fff" : "#163029",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Combined (All Branches)
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...scope,
              mode: "single",
              branchId: branches[0]?._id || "all",
            })
          }
          style={{
            padding: "8px 14px",
            borderRadius: 8,
            border: "1px solid #163029",
            background: scope.mode === "single" ? "#163029" : "#fff",
            color: scope.mode === "single" ? "#fff" : "#163029",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Single Branch
        </button>

        {scope.mode === "single" && (
          <select
            value={scope.branchId}
            onChange={(e) => onChange({ ...scope, branchId: e.target.value })}
            style={{
              padding: "8px 12px",
              borderRadius: 8,
              border: "1px solid #d1d5db",
              fontSize: 13,
              background: "#fff",
            }}
          >
            {branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Date Range */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <input
          type="date"
          value={scope.from}
          onChange={(e) => onChange({ ...scope, from: e.target.value })}
          style={{
            padding: "7px 10px",
            borderRadius: 8,
            border: "1px solid #d1d5db",
            fontSize: 12,
          }}
        />
        <span style={{ fontSize: 12, opacity: 0.6 }}>to</span>
        <input
          type="date"
          value={scope.to}
          onChange={(e) => onChange({ ...scope, to: e.target.value })}
          style={{
            padding: "7px 10px",
            borderRadius: 8,
            border: "1px solid #d1d5db",
            fontSize: 12,
          }}
        />
      </div>
    </div>
  );
}