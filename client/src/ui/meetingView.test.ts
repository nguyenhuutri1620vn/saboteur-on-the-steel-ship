import { describe, expect, it } from "vitest";
import type { MeetingState } from "../shared/protocol";
import { meetingViewModel } from "./meetingView";

const slots = [
  { id: "u1", name: "Ann", connected: true },
  { id: "u2", name: "Bob", connected: true },
  { id: "u3", name: "Cid", connected: true },
  { id: "u4", name: "Dan", connected: true },
];
const voting: MeetingState = { phase: "voting", endsInMs: 5000, caller: 2, reason: "body", body: 1, dead: [1], voted: [0] };

describe("meetingViewModel", () => {
  it("lists living players, who voted and the summary", () => {
    const v = meetingViewModel(voting, slots, 3, null);
    expect(v.subtitle).toBe("Cid found Bob's body.");
    expect(v.eliminated).toEqual(["Bob"]);
    expect(v.options.map((o) => o.name)).toEqual(["Ann", "Cid", "Dan"]);
    expect(v.options[0]?.hasVoted).toBe(true);
    expect(v.canVote).toBe(true);
  });

  it("ghosts and players who voted cannot vote", () => {
    expect(meetingViewModel(voting, slots, 1, null).canVote).toBe(false);
    expect(meetingViewModel(voting, slots, 3, 0).canVote).toBe(false);
    expect(meetingViewModel({ ...voting, phase: "summary" }, slots, 3, null).canVote).toBe(false);
  });

  it("shows the result with counts and the ejected role", () => {
    const ms: MeetingState = {
      ...voting,
      phase: "result",
      dead: [0, 1],
      result: { ejected: 0, role: "saboteur", counts: [{ slot: 0, votes: 2 }], skip: 1 },
    };
    const v = meetingViewModel(ms, slots, 3, 0);
    expect(v.resultLine).toBe("Ann was thrown overboard. Ann was a SABOTEUR.");
    expect(v.options.find((o) => o.slot === 0)?.votes).toBe(2);
    expect(v.eliminated).toEqual(["Bob"]);
    expect(v.skipVotes).toBe(1);
    const none = meetingViewModel({ ...ms, result: { ejected: -1, counts: [], skip: 3 } }, slots, 3, null);
    expect(none.resultLine).toBe("Nobody was thrown overboard.");
  });

  it("describes a bell meeting", () => {
    expect(meetingViewModel({ ...voting, reason: "bell", body: -1 }, slots, 0, null).subtitle).toBe(
      "Cid rang the alarm bell.",
    );
  });
});
