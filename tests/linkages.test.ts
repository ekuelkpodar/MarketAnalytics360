import { describe, expect, it } from "vitest";
import { chooseMatch, formatMillions } from "../lib/linkages";

const l = (code: string, relation: string) => ({ code, relation });

describe("chooseMatch", () => {
  it("prefers the BEA industry that equals the category", () => {
    expect(chooseMatch([l("5620", "equivalent"), l("562A", "narrower")])).toEqual({ match: "equivalent", codes: ["5620"] });
  });
  it("adds up BEA industries that sit wholly inside the category", () => {
    expect(chooseMatch([l("336111", "narrower"), l("336112", "narrower"), l("336120", "narrower")])).toEqual({ match: "sum", codes: ["336111", "336112", "336120"] });
  });
  it("does not add them up when another BEA industry also cuts into the category", () => {
    expect(chooseMatch([l("a", "narrower"), l("b", "overlap")]).match).toBe("none");
    expect(chooseMatch([l("a", "narrower"), l("b", "broader")])).toEqual({ match: "broader", codes: ["b"] });
  });
  it("falls back to one containing industry, and never to a partial overlap", () => {
    expect(chooseMatch([l("a", "broader")])).toEqual({ match: "broader", codes: ["a"] });
    expect(chooseMatch([l("a", "overlap")])).toEqual({ match: "none", codes: [] });
    expect(chooseMatch([])).toEqual({ match: "none", codes: [] });
  });
});

it("formats millions of dollars", () => {
  expect(formatMillions(279038)).toBe("$279B");
  expect(formatMillions(12.5)).toBe("$12.5M");
});
