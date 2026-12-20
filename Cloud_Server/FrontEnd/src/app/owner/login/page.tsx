"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { SignInButton, SignUpButton, useAuth } from "@clerk/nextjs";

export default function OwnerLogin() {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
    if (isLoaded && isSignedIn) {
      router.replace("/owner");
    }
  }, [isLoaded, isSignedIn, router]);

  if (!isLoaded) {
    return <div style={{ padding: 40 }}>Loading...</div>;
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <div className="panel" style={{ maxWidth: 420, padding: 32 }}>
        <div className="brand" style={{ padding: 0 }}>
          sarva<span>OS</span>
        </div>
        <h1>Owner workspace</h1>
        <p className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
          Sign in or create your owner account to register a restaurant and
          manage your business.
        </p>
        <div className="row">
          <SignInButton mode="modal">
            <button className="btn">Sign in</button>
          </SignInButton>
          <SignUpButton mode="modal">
            <button className="btn secondary">Create account</button>
          </SignUpButton>
        </div>
      </div>
    </div>
  );
}