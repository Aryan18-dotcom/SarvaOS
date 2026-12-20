import type { Metadata } from "next";
import "./globals.css";
import { SyncAgent } from "../components/SyncAgent";
import { DevStorageLogger } from "../components/DevStorageLogger";

export const metadata: Metadata = {
  title: "SarvaOS POS",
  description: "Local-first restaurant operating workspace",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <DevStorageLogger />
        <SyncAgent />
        {children}
      </body>
    </html>
  );
}