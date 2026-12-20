"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";

type MeResponse = {
  subjectType?: string;
  role?: string;
  user?: {
    subjectType?: string;
    role?: string;
  };
  data?: {
    subjectType?: string;
    role?: string;
    user?: {
      subjectType?: string;
      role?: string;
    };
  };
};

function isAdminSession(res: MeResponse | null | undefined): boolean {
  if (!res) return false;
  const payload = res.data ?? res;
  const subjectType = (
    payload.subjectType ||
    payload.user?.subjectType ||
    ""
  ).toUpperCase();
  const role = (payload.role || payload.user?.role || "").toUpperCase();

  return subjectType === "ADMIN" || role === "ADMIN" || role === "SUPER_ADMIN";
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);

  const isLoginPage = pathname === "/admin/login";

  useEffect(() => {
    if (isLoginPage) {
      setAuthorized(true);
      return;
    }

    let cancelled = false;
    const token = sessionStorage.getItem("sarva_admin_access");

    if (!token) {
      setAuthorized(false);
      router.replace("/admin/login");
      return;
    }

    api<MeResponse>("/auth/me", {}, token)
      .then((res) => {
        if (cancelled) return;
        if (!isAdminSession(res)) {
          sessionStorage.removeItem("sarva_admin_access");
          setAuthorized(false);
          router.replace("/admin/login");
          return;
        }
        setAuthorized(true);
      })
      .catch(() => {
        if (cancelled) return;
        sessionStorage.removeItem("sarva_admin_access");
        setAuthorized(false);
        router.replace("/admin/login");
      });

    return () => {
      cancelled = true;
    };
  }, [pathname, isLoginPage, router]);

  // Prevent flashing protected admin pages before verification/redirect completes
  if (!isLoginPage && !authorized) {
    return null;
  }

  return <>{children}</>;
}