import type { ReactNode } from "react";

export const metadata = {
  title: "Digital Menu | SarvaOS",
  description: "Browse the restaurant or cafe menu.",
};

export default function MenuLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-[#f6f5f1] text-[#111827]">{children}</div>;
}