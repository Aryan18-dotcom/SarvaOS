export const PERMISSIONS = {
  "platform.admin": ["SUPER_ADMIN"],
  "restaurant.manage": ["OWNER"],
  "branch.manage": ["OWNER", "GENERAL_MANAGER", "BRANCH_MANAGER"],
  "subscription.view": ["OWNER", "SUPER_ADMIN"]
} as const;
