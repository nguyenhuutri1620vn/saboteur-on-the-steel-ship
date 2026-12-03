import { describe, expect, it } from "vitest";
import { normalizeInviteCode } from "./inviteCode";

// Same vectors as TestNormalizeInviteCode in server/rules/invite_test.go.
const cases: [string, string | null][] = [
  ["ABC234", "ABC234"],
  ["abc234", "ABC234"],
  [" ab c-234 ", "ABC234"],
  ["ABC23", null],
  ["ABC2345", null],
  ["ABCD10", null],
  ["ABCDEO", null],
  ["", null],
  ["ÁBC234", null],
];

describe("normalizeInviteCode", () => {
  it.each(cases)("%j → %j", (input, want) => {
    expect(normalizeInviteCode(input)).toBe(want);
  });
});
