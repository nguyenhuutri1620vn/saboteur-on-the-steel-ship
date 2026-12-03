import type { GameRole } from "../shared/protocol";
import { el } from "./dom";

export const ROLE_REVEAL_MS = 4000;

/** Pure text for the reveal card. */
export function roleRevealText(role: GameRole, teammateNames: string[]): { title: string; detail: string } {
  if (role.role === "saboteur") {
    return {
      title: "You are a SABOTEUR",
      detail:
        teammateNames.length > 0
          ? `Your fellow saboteurs: ${teammateNames.join(", ")}`
          : "Sink the ship. Trust no one, and don't get thrown overboard.",
    };
  }
  return { title: "You are a SAILOR", detail: "Bring the ship to port. Find the saboteur." };
}

/** Shows the secret role for a few seconds (RAW_REQUIREMENT §5 step 2), then removes itself. */
export function showRoleReveal(root: HTMLElement, role: GameRole, teammateNames: string[]): () => void {
  const { title, detail } = roleRevealText(role, teammateNames);
  const card = el(
    "div",
    { className: `role-reveal ${role.role}` },
    el("h2", { textContent: title }),
    el("p", { textContent: detail }),
  );
  root.append(card);
  const timer = window.setTimeout(() => card.remove(), ROLE_REVEAL_MS);
  return () => {
    window.clearTimeout(timer);
    card.remove();
  };
}
