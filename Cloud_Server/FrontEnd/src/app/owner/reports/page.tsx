"use client";

import Link from "next/link";
import PortalShell from "@/components/PortalShell";
import FeatureGuard from "@/components/FeatureGuard";

const REPORT_CARDS = [
  {
    href: "/owner/reports/order-history",
    title: "Order History",
    desc: "All settled and discarded bills across branches or per outlet.",
  },
  {
    href: "/owner/reports/payments",
    title: "Order Payments",
    desc: "Cash vs UPI breakdown by total and per branch.",
  },
  {
    href: "/owner/reports/best-sellers",
    title: "Best-Selling Items",
    desc: "Top dishes ranked by quantity sold and revenue.",
  },
  {
    href: "/owner/reports/item-velocity",
    title: "Hot, Slow & Unsold Items",
    desc: "Spot fast movers, slow movers, and items not sold recently.",
  },
  {
    href: "/owner/reports/sales-expenses",
    title: "Dynamic Sales & Expenses",
    desc: "Daily sales vs expense timeline and net cashflow.",
  },
  {
    href: "/owner/reports/tax",
    title: "Tax Collection (GST)",
    desc: "Item-wise taxable value and total tax collected.",
  },
  {
    href: "/owner/reports/pnl",
    title: "P&L Report",
    desc: "Gross sales, discounts, tax, expenses, and net profit.",
  },
];

export default function OwnerReportsPage() {
  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Advanced Reports">
        <div className="topbar">
          <div>
            <div className="eyebrow">ANALYTICS</div>
            <h1 className="page-title">Advanced Reports</h1>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
            gap: 16,
            marginTop: 12,
          }}
        >
          {REPORT_CARDS.map((card) => (
            <Link
              key={card.href}
              href={card.href}
              className="panel"
              style={{
                display: "block",
                textDecoration: "none",
                color: "inherit",
                padding: 18,
              }}
            >
              <h3 style={{ margin: "0 0 6px", fontSize: 16 }}>{card.title}</h3>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {card.desc}
              </p>
            </Link>
          ))}
        </div>
      </FeatureGuard>
    </PortalShell>
  );
}