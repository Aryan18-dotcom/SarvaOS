# SarvaOS-Restro
##########Login Creds##############
id - TRAIMA-BRA-5DCD
pass - C7D6FApXc5DX
###################################

Phase 1 cloud foundation for SarvaOS-Restro.

## Stack
- Next.js App Router + TypeScript frontend
- Express + TypeScript backend
- MongoDB + Mongoose
- Clerk for owner authentication (Google, email, phone, Facebook providers configured in Clerk)
- Argon2id for the initial internal administrator credential
- JWT access/refresh tokens for application sessions
- Zod, Helmet, CORS, rate limiting, Pino

## Repository layout
- `Cloud_Server/FrontEnd`: Admin and Owner portal UI
- `Cloud_Server/Backend`: API, models, services, middleware and migrations
- `Shared`: shared contracts, constants, permissions and utilities
- `POS_Edge`: Electron desktop POS client with local-first storage and Cloud Server integration
- `Admins`, `Owners`: domain ownership notes for future extraction
- `Cloud_Main_Backend`: backend boundary note; implementation lives in `Cloud_Server/Backend`

## Requirements
Node.js 20 LTS or newer and MongoDB 7+.

## Setup
1. Copy `Cloud_Server/Backend/.env.example` to `Cloud_Server/Backend/.env`.
2. Copy `Cloud_Server/FrontEnd/.env.example` to `Cloud_Server/FrontEnd/.env.local`.
3. Set MongoDB, Clerk and token secrets. Generate an Ed25519 lease key pair; put the private key in the backend environment and its public key in `POS_Edge/.env.local`.
4. Install from the repository root: `npm install` (the root postinstall installs all three cloud packages).
5. Start both cloud applications: `npm run dev:cloud`.

Frontend: http://localhost:3000  
Backend: http://localhost:4300  
Health: http://localhost:4300/health  
API base: http://localhost:4300/api/v1

## Initial administrator
For local development, the example bootstrap is ID `Admin` and password `Admin@123` (change these in your local `.env` if desired). Set `ADMIN_BOOTSTRAP_ID`, `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` in the backend environment. On first database connection, the server creates the administrator only if no bootstrap administrator exists. The password is Argon2id-hashed. The admin must change it after first login. The bootstrap password is never reset on restart.

The example credentials are development-only and must be changed immediately after first login. For production, set `ALLOW_PRODUCTION_BOOTSTRAP=false` and create the first administrator through a controlled deployment procedure; never use a shared default password.

## Clerk configuration
Create a Clerk application and enable Google, Facebook, email and phone sign-in methods in the Clerk dashboard. Set the same Clerk publishable/secret keys in the frontend/backend. The backend verifies Clerk session tokens; it does not trust frontend-supplied user IDs.

## Phase 1 scope
Implemented foundation: Clerk owner identity, internal admin bootstrap/login/password change, owner profile sync, restaurant application submission, admin review/approval/rejection, restaurant + initial branch creation, plans/entitlements, owner branch creation within plan limits, account/restaurant suspension, audit events and dashboard summaries.

This phase covers the cloud onboarding foundation. The separate `POS_Edge` desktop client is an in-progress POS workspace; see [its integration and production-build notes](./POS_Edge/INTEGRATION_NOTES.md) for required production API configuration and desktop build artifacts.

## Important production checklist
- Configure Clerk providers, allowed origins and production domains.
- Use HTTPS and secure cookies behind a trusted proxy.
- Set strong unique secrets; rotate them periodically.
- Configure MongoDB authentication, TLS, backups and least-privilege database users.
- Add email notifications and payment-provider integration before enabling paid self-service subscriptions.
- Review legal/GST invoice requirements with a qualified professional.
- Run integration and security tests against staging before onboarding real restaurants.
