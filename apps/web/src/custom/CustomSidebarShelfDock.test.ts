import { describe, expect, it } from "vite-plus/test";

import { allocateShelfBodyHeights } from "./CustomSidebarShelfDock";

describe("allocateShelfBodyHeights (water-filling 1:1 dock allocation)", () => {
  it("gives a short shelf its exact natural height and all remaining space to the overflowing shelf", () => {
    const first = allocateShelfBodyHeights({
      availableBodyPx: 400,
      naturalHeights: [
        { id: "working", height: 90 },
        { id: "settled", height: 1200 },
      ],
      minBodyPx: 56,
    });
    expect(first.get("working")).toBe(90);
    expect(first.get("settled")).toBe(310);

    // Growing available height by +50px grows the overflowing shelf by the full +50px (1:1).
    const grown = allocateShelfBodyHeights({
      availableBodyPx: 450,
      naturalHeights: [
        { id: "working", height: 90 },
        { id: "settled", height: 1200 },
      ],
      minBodyPx: 56,
    });
    expect(grown.get("working")).toBe(90);
    expect(grown.get("settled")).toBe(360);
  });

  it("splits evenly with exact pixel conservation when multiple shelves overflow", () => {
    const result = allocateShelfBodyHeights({
      availableBodyPx: 393,
      naturalHeights: [
        { id: "working", height: 600 },
        { id: "settled", height: 1200 },
      ],
      minBodyPx: 56,
    });
    expect((result.get("working") ?? 0) + (result.get("settled") ?? 0)).toBe(393);
    expect(
      Math.abs((result.get("working") ?? 0) - (result.get("settled") ?? 0)),
    ).toBeLessThanOrEqual(1);
  });

  it("shrinks to fit when all open shelves fit within available budget", () => {
    const result = allocateShelfBodyHeights({
      availableBodyPx: 500,
      naturalHeights: [
        { id: "working", height: 80 },
        { id: "snoozed", height: 110 },
      ],
      minBodyPx: 56,
    });
    expect(result.get("working")).toBe(80);
    expect(result.get("snoozed")).toBe(110);
  });
});
