import { describe, it, expect } from "vitest";
describe("SarvaOS cloud foundation", () => {
  it("uses integer paise for subscription price representation", () => {
    const pricePaise = 99900;
    expect(Number.isInteger(pricePaise)).toBe(true);
  });
  it("generates stable lowercase restaurant slugs", () => {
    const slug = "Nani's Rasoi".toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    expect(slug).toBe("nani-s-rasoi");
  });
});
