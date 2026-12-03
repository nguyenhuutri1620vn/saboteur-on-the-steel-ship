import { SKIP_VOTE, type LobbyPlayer, type MeetingState } from "../shared/protocol";
import { el } from "./dom";

export interface VoteOption {
  slot: number;
  name: string;
  isMe: boolean;
  hasVoted: boolean;
  /** Votes received (result phase only). */
  votes: number | null;
}

export interface MeetingViewModel {
  title: string;
  subtitle: string;
  eliminated: string[];
  options: VoteOption[];
  canVote: boolean;
  skipVotes: number | null;
  resultLine: string | null;
}

const nameOf = (slots: LobbyPlayer[], slot: number) => slots[slot]?.name ?? "?";

/** Pure view model for the meeting overlay (§9, R9: no chat, vote buttons only). */
export function meetingViewModel(
  ms: MeetingState,
  slots: LobbyPlayer[],
  mySlot: number,
  myVote: number | null,
): MeetingViewModel {
  const dead = new Set(ms.dead);
  const caller = nameOf(slots, ms.caller);
  const subtitle =
    ms.reason === "body" ? `${caller} found ${nameOf(slots, ms.body)}'s body.` : `${caller} rang the alarm bell.`;
  const counts = new Map((ms.result?.counts ?? []).map((c) => [c.slot, c.votes]));
  const options = slots
    .map((p, slot) => ({ p, slot }))
    .filter(({ slot }) => !dead.has(slot) || ms.result?.ejected === slot)
    .map(({ p, slot }) => ({
      slot,
      name: p.name,
      isMe: slot === mySlot,
      hasVoted: ms.voted.includes(slot),
      votes: ms.result ? (counts.get(slot) ?? 0) : null,
    }));
  let resultLine: string | null = null;
  if (ms.result) {
    const r = ms.result;
    resultLine =
      r.ejected < 0
        ? "Nobody was thrown overboard."
        : `${nameOf(slots, r.ejected)} was thrown overboard.` +
          (r.role ? ` ${nameOf(slots, r.ejected)} was ${r.role === "saboteur" ? "a SABOTEUR" : "a sailor"}.` : "");
  }
  return {
    title: ms.phase === "summary" ? "Emergency meeting" : ms.phase === "voting" ? "Vote" : "Result",
    subtitle,
    eliminated: ms.dead.filter((s) => ms.result?.ejected !== s).map((s) => nameOf(slots, s)),
    options,
    canVote: ms.phase === "voting" && mySlot >= 0 && !dead.has(mySlot) && myVote === null,
    skipVotes: ms.result ? ms.result.skip : null,
    resultLine,
  };
}

export interface MeetingOverlay {
  update(ms: MeetingState): void;
  dispose(): void;
}

/** The meeting overlay. Voting is anonymous: only "has voted" marks are shown. */
export function mountMeeting(
  root: HTMLElement,
  slots: LobbyPlayer[],
  mySlot: number,
  vote: (slot: number) => void,
): MeetingOverlay {
  const title = el("h2");
  const subtitle = el("p", { className: "status" });
  const timer = el("p", { className: "muted meeting-timer" });
  const dead = el("p", { className: "muted" });
  const grid = el("div", { className: "vote-grid" });
  const skip = el("button", { type: "button", className: "vote-skip" });
  const result = el("p", { className: "meeting-result" });
  const panel = el("div", { className: "panel meeting" }, title, subtitle, timer, dead, grid, skip, result);
  const overlay = el("div", { className: "overlay meeting-overlay" }, panel);
  root.append(overlay);

  let myVote: number | null = null;
  let current: MeetingState | null = null;
  let endsAt = 0;
  const cast = (slot: number) => {
    if (myVote !== null) return;
    myVote = slot;
    vote(slot);
    if (current) render(current);
  };
  const refreshTimer = () => {
    const s = Math.max(0, Math.ceil((endsAt - performance.now()) / 1000));
    timer.textContent = current && current.phase !== "result" ? `${s} s` : "";
  };
  const tick = window.setInterval(refreshTimer, 250);

  function render(ms: MeetingState) {
    const v = meetingViewModel(ms, slots, mySlot, myVote);
    title.textContent = v.title;
    subtitle.textContent = v.subtitle;
    dead.textContent = v.eliminated.length ? `Eliminated: ${v.eliminated.join(", ")}` : "";
    grid.replaceChildren(
      ...v.options.map((o) => {
        const b = el("button", { type: "button", className: "vote-option", disabled: !v.canVote });
        b.append(
          el("span", { textContent: o.name + (o.isMe ? " (you)" : "") }),
          el("span", {
            className: "vote-mark",
            textContent: o.votes !== null ? String(o.votes) : o.hasVoted ? "✓ voted" : "",
          }),
        );
        if (myVote === o.slot) b.dataset.mine = "1";
        b.addEventListener("click", () => cast(o.slot));
        return b;
      }),
    );
    skip.disabled = !v.canVote;
    skip.textContent = v.skipVotes !== null ? `Skip · ${v.skipVotes}` : "Skip vote";
    skip.dataset.mine = myVote === SKIP_VOTE ? "1" : "";
    skip.onclick = () => cast(SKIP_VOTE);
    result.textContent = v.resultLine ?? "";
  }

  return {
    update(ms) {
      current = ms;
      endsAt = performance.now() + ms.endsInMs;
      render(ms);
      refreshTimer();
    },
    dispose() {
      window.clearInterval(tick);
      overlay.remove();
    },
  };
}
