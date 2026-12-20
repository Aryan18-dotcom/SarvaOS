# POS Edge integration notes

- Login requires internet and calls the Cloud Server.
- Refresh token is stored only through Electron `safeStorage` IPC. Browser-only mode does not persist it.
- Access token is held in React memory and is not written to localStorage.
- Offline lease is verified locally using the Cloud Server's Ed25519 public key.
- `effectiveFeatures` drives navigation. The app does not hardcode plan-specific menus.
- `Dexie` provides local IndexedDB storage for order/inventory workspaces in this Phase 2 starter.
- `saveOrderOffline` persists locally before any cloud sync attempt.
- The Phase 2 UI shell is a feature-aware dashboard; module cards are navigation scaffolding, not complete POS, inventory or recipe implementations.
- To make offline data durable across desktop upgrades and share one source of truth with the Phase 1 Edge Server, migrate repository calls to the existing local SQLite API and add an outbox table in the Edge Server.
