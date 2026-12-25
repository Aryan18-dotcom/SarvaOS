export type UnitFamily = "WEIGHT" | "VOLUME" | "COUNT";

export const UNIT_META: Record<
  string,
  { family: UnitFamily; baseUnit: string; factor: number }
> = {
  gm: { family: "WEIGHT", baseUnit: "gm", factor: 1 },
  kg: { family: "WEIGHT", baseUnit: "gm", factor: 1000 },
  ml: { family: "VOLUME", baseUnit: "ml", factor: 1 },
  ltr: { family: "VOLUME", baseUnit: "ml", factor: 1000 },
  pcs: { family: "COUNT", baseUnit: "pcs", factor: 1 },
  packet: { family: "COUNT", baseUnit: "packet", factor: 1 },
  cube: { family: "COUNT", baseUnit: "cube", factor: 1 },
  bottle: { family: "COUNT", baseUnit: "bottle", factor: 1 },
  box: { family: "COUNT", baseUnit: "box", factor: 1 },
};

export function getUnitFamily(unit: string): UnitFamily {
  const meta = UNIT_META[(unit || "").toLowerCase()];
  return meta ? meta.family : "COUNT";
}

export function getSmallestUnit(unit: string): string {
  const key = (unit || "").toLowerCase();
  const meta = UNIT_META[key];
  return meta ? meta.baseUnit : key || "pcs";
}

export function getAllowedUnits(unit: string): string[] {
  const key = (unit || "").toLowerCase();
  const meta = UNIT_META[key];
  if (!meta) return key ? [key] : ["pcs"];

  // For COUNT units (cube, packet, bottle, box, pcs), only allow the exact same unit
  if (meta.family === "COUNT") {
    return [key];
  }

  return Object.entries(UNIT_META)
    .filter(([, m]) => m.family === meta.family)
    .sort((a, b) => a[1].factor - b[1].factor) // smallest first: gm, kg | ml, ltr
    .map(([k]) => k);
}

export function areUnitsCompatible(unitA: string, unitB: string): boolean {
  const aKey = (unitA || "").toLowerCase();
  const bKey = (unitB || "").toLowerCase();
  if (aKey === bKey) return true;

  const a = UNIT_META[aKey];
  const b = UNIT_META[bKey];
  if (!a || !b) return false;

  // COUNT units are only compatible with themselves
  if (a.family === "COUNT" || b.family === "COUNT") {
    return false;
  }

  return a.family === b.family;
}

export function convertUnit(qty: number, fromUnit: string, toUnit: string): number {
  const f = (fromUnit || "").toLowerCase();
  const t = (toUnit || "").toLowerCase();
  if (f === t) return qty;

  if (!areUnitsCompatible(f, t)) {
    throw new Error(`Incompatible units: cannot convert "${fromUnit}" to "${toUnit}".`);
  }

  const from = UNIT_META[f];
  const to = UNIT_META[t];
  return (qty * from.factor) / to.factor;
}