"use client";

import { useEffect } from "react";

export function DevStorageLogger() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;

    const data: Record<string, unknown> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const raw = localStorage.getItem(key);
      try {
        data[key] = raw ? JSON.parse(raw) : raw;
      } catch {
        data[key] = raw;
      }
    }

    console.log(
      "[Dev localStorage dump]:\n" + JSON.stringify(data, null, 2)
    );
  }, []);

  return null;
}