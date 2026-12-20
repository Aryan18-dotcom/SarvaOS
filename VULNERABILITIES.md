# Production Security Findings

This report covers `Cloud_Server` and `POS_Edge_NEW`. `POS_Edge` is excluded because it is development-only.

## Findings

### 1. Public POS sync endpoints expose and accept event data

- **Severity:** High
- **Confidence:** 10/10
- **Location:** [`posApp.routes.ts`](Cloud_Server/Backend/src/routes/posApp.routes.ts#L5-L11), [`posApp.controller.ts`](Cloud_Server/Backend/src/controllers/posApp.controller.ts#L180-L189)
- **Risk:** Unauthenticated callers can submit arbitrary POS events and retrieve stored events. Payloads may contain customer, order, and inventory information, creating risks of data disclosure, forged records, and service resource exhaustion.
- **Recommended solution:** Remove temporary endpoints from production if they are not required. Otherwise, require authenticated POS clients, authorize every request against the restaurant/branch tenant, validate payload schemas and size limits, and persist/read records with tenant-scoped queries. Add retention limits and audit logging that excludes sensitive payload contents.

### 2. POS login credentials are written to application logs

- **Severity:** High
- **Confidence:** 10/10
- **Location:** [`posAuth.controller.ts`](Cloud_Server/Backend/src/controllers/posAuth.controller.ts#L11), [`posAuth.service.ts`](Cloud_Server/Backend/src/services/posAuth.service.ts#L185-L186)
- **Risk:** The login response object includes access and refresh tokens. Logging it may expose credentials to anyone with access to application, container, or centralized logging systems.
- **Recommended solution:** Remove the response-object log. Use structured security-event logging with an allowlist of non-sensitive fields, and configure redaction for access/refresh tokens, authorization headers, cookies, and offline lease secrets. Review and restrict access/retention for existing logs; rotate any credentials that may already have been exposed.

### 3. Admin login has insufficient brute-force protection

- **Severity:** Medium
- **Confidence:** 9/10
- **Location:** [`auth.routes.ts`](Cloud_Server/Backend/src/routes/auth.routes.ts#L6), [`app.ts`](Cloud_Server/Backend/src/app.ts#L32-L35)
- **Risk:** Admin login relies on the broad API limiter, which allows up to 250 requests per IP per 15-minute window. This provides limited protection against password guessing, especially when attempts are distributed across IP addresses.
- **Recommended solution:** Apply a dedicated, stricter login limiter backed by shared storage such as Redis so limits work across multiple server instances. Combine per-IP limits with account-aware throttling, progressive delays or temporary lockouts, MFA for administrators, monitoring/alerts, and generic authentication error responses. Avoid permanent account lockouts that attackers could abuse for denial of service.

## Validation status and scope

- Static review only; no deployed host was attacked or load-tested.
- The security review reports that backend unit tests passed (2) and the `POS_Edge_NEW` TypeScript check passed.
- Backend `tsc --noEmit` could not run successfully because `Cloud_Server/Backend/tsconfig.json` contains an unsupported `--ignoreDeprecations` value.
- Before production, add bounded loopback-only tests for unauthenticated sync access, tenant isolation, payload validation/size limits, and login rate limits (including `429` and `Retry-After`). Perform any staging load or penetration testing only against explicitly authorized, isolated infrastructure with agreed limits and monitoring.
