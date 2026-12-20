export function getInitials(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((word) => word[0] || "")
    .join("")
    .toLowerCase();
}

export function matchesMenuQuery(
  item: {
    name: string;
    shortCode?: string;
    keywords?: string[];
    categoryName?: string;
    parentCategoryName?: string;
  },
  rawQuery: string
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const name = item.name.toLowerCase();
  const initials = getInitials(item.name);
  const shortCode = (item.shortCode || "").toLowerCase();
  const keywords = (item.keywords || []).map((k) => k.toLowerCase());
  const category = (item.categoryName || "").toLowerCase();
  const parent = (item.parentCategoryName || "").toLowerCase();

  if (
    name.includes(q) ||
    initials.startsWith(q) ||
    shortCode.startsWith(q) ||
    category.includes(q) ||
    parent.includes(q) ||
    keywords.some((k) => k.includes(q))
  ) {
    return true;
  }

  const tokens = q.split(/\s+/);
  return tokens.every(
    (t) => name.includes(t) || initials.includes(t) || shortCode.includes(t)
  );
}