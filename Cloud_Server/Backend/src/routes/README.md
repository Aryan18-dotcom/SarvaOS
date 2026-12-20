# API route map
- `/api/v1/auth`: administrator login, Clerk owner exchange, refresh, logout, password change, current identity
- `/api/v1/owner`: owner overview, restaurant application submission, branch creation
- `/api/v1/admin`: platform overview, application review, restaurants, branches, subscriptions, account status

All owner/admin routes require server-verified application access. Admin routes additionally require the Super Admin subject type and completed bootstrap password rotation.
