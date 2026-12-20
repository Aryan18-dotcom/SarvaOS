"use client";

import { useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
import { usePathname, useRouter } from "next/navigation";
import OwnerAccessGuard from "@/components/OwnerAccessGuard";

export default function OwnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isLoaded, isSignedIn } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const isLoginPage = pathname === "/owner/login";

  useEffect(() => {
    if (!isLoaded || isLoginPage) return;

    if (!isSignedIn) {
      sessionStorage.removeItem("sarva_owner_access");
      router.replace("/owner/login");
    }
  }, [isLoaded, isSignedIn, isLoginPage, router]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (!isLoaded || !isSignedIn) {
    return <div style={{ padding: 40 }}>Loading...</div>;
  }

  return <OwnerAccessGuard>{children}</OwnerAccessGuard>;
}