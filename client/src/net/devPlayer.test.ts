import { describe, expect, it } from "vitest";
import { devDeviceId } from "./devPlayer";

describe("devDeviceId", () => {
  it("suffixes the id in dev builds", () => {
    expect(devDeviceId("abc", "?player=2", true)).toBe("abc-p2");
  });
  it("ignores the param in production builds", () => {
    expect(devDeviceId("abc", "?player=2", false)).toBe("abc");
  });
  it("ignores missing or odd values", () => {
    expect(devDeviceId("abc", "", true)).toBe("abc");
    expect(devDeviceId("abc", "?player=x1", true)).toBe("abc");
    expect(devDeviceId("abc", "?player=123", true)).toBe("abc");
  });
});
