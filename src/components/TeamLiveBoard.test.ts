import { describe, expect, it } from "vitest";

import { liveOrder, liveState } from "./TeamLiveBoard";
import { layoutGraph } from "./KnowledgeMap";

describe("the live board", () => {
  it("puts working bots first, then those waiting on the person, then the free ones, keeping the map's order", () => {
    const bots = [
      { id: "a" }, { id: "b", activity: "waiting-on-you" as const }, { id: "c", busy: true },
      { id: "d", tasks: [{ busy: true }] as never }, { id: "e", activity: "working" as const },
    ];
    expect(bots.map(liveState)).toEqual(["idle", "waiting", "working", "working", "working"]);
    expect(liveOrder(bots).map((bot) => bot.id)).toEqual(["c", "d", "e", "b", "a"]);
  });
});

describe("the knowledge map layout", () => {
  it("places every node at a finite point, with linked notes nearer each other than unlinked ones", () => {
    const nodes = ["a", "b", "c"].map((id) => ({ id, kind: "note" as const, label: id }));
    const points = layoutGraph({ nodes, edges: [{ source: "a", target: "b", kind: "link" }], vault: true, truncated: false });
    expect(points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    const gap = (i: number, j: number) => Math.hypot(points[i]!.x - points[j]!.x, points[i]!.y - points[j]!.y);
    expect(gap(0, 1)).toBeLessThan(gap(0, 2));
    expect(points.map((p) => p.degree)).toEqual([1, 1, 0]);
  });
});
