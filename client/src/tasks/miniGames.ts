import { el } from "../ui/dom";
import { taskForStation } from "./taskDefs";

export interface MiniGameCallbacks {
  /** The player finished the mini-game (the caller sends TASK_COMPLETE). */
  solved(): void;
  /** The player closed the panel. */
  cancel(): void;
}

export interface MiniGame {
  /** Shows "Done!" while the completion is being sent. */
  showDone(): void;
  dispose(): void;
}

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Random crate code like "K7-Q2" (T08). */
export function crateCode(rand: () => number = Math.random): string {
  const c = () => CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)]!;
  return `${c()}${c()}-${c()}${c()}`;
}

/** Three distinct choices containing `answer`, in random order. */
export function codeChoices(answer: string, rand: () => number = Math.random): string[] {
  const set = new Set([answer]);
  while (set.size < 3) set.add(crateCode(rand));
  const list = [...set];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

const TITLES: Record<string, string> = {
  "crows-nest": "Crow's nest: tap the reefs",
  furnace: "Furnace: shovel the coal",
  "crate-a": "Cargo: match the crate code",
  "crate-b": "Cargo: match the crate code",
  "crate-c": "Cargo: match the crate code",
  "ammo-store": "Ammo store",
  "bow-turret": "Bow turret",
  breakers: "Electrical panel: reset the breakers",
};

/**
 * The task panel (§11: never full screen). The game keeps rendering behind it and the
 * joystick still works, so walking away closes it.
 */
export function mountMiniGame(root: HTMLElement, station: string, cb: MiniGameCallbacks): MiniGame {
  const body = el("div", { className: "minigame-body" });
  const close = el("button", { type: "button", className: "minigame-close", textContent: "✕", ariaLabel: "Close" });
  const panel = el(
    "div",
    { className: "minigame" },
    el("div", { className: "minigame-head" }, el("span", { textContent: TITLES[station] ?? "Task" }), close),
    body,
  );
  root.append(panel);
  close.addEventListener("click", () => cb.cancel());
  let finished = false;
  const solve = () => {
    if (finished) return;
    finished = true;
    cb.solved();
  };
  const timers: number[] = [];

  switch (station === "breakers" ? "S03" : taskForStation(station)?.id) {
    case "S03": {
      // Five tripped breakers: flip each one back on.
      const row = el("div", { className: "mg-breakers" });
      let off = 5;
      for (let i = 0; i < 5; i++) {
        const sw = el("button", { type: "button", className: "mg-breaker", textContent: "OFF" });
        sw.addEventListener("click", () => {
          if (sw.dataset.on) return;
          sw.dataset.on = "1";
          sw.textContent = "ON";
          if (--off === 0) solve();
        });
        row.append(sw);
      }
      body.append(row);
      break;
    }
    case "T01": {
      // Four reefs appear one at a time on the sea; tap each.
      const sea = el("div", { className: "mg-sea" });
      body.append(sea);
      let left = 4;
      const spawn = () => {
        const spot = el("button", { type: "button", className: "mg-reef", ariaLabel: "Reef" });
        spot.style.left = `${10 + Math.random() * 75}%`;
        spot.style.top = `${15 + Math.random() * 65}%`;
        spot.addEventListener("click", () => {
          spot.remove();
          if (--left === 0) solve();
          else timers.push(window.setTimeout(spawn, 250));
        });
        sea.append(spot);
      };
      spawn();
      break;
    }
    case "T04": {
      let left = 5;
      const fire = el("div", { className: "mg-fire" });
      const shovel = el("button", { type: "button", className: "mg-big", textContent: `Shovel coal (${left})` });
      shovel.addEventListener("click", () => {
        left--;
        fire.style.setProperty("--heat", String((5 - left) / 5));
        shovel.textContent = left > 0 ? `Shovel coal (${left})` : "Roaring!";
        if (left === 0) {
          shovel.disabled = true;
          solve();
        }
      });
      body.append(fire, shovel);
      break;
    }
    case "T08": {
      const answer = crateCode();
      const label = el("div", { className: "mg-crate", textContent: answer });
      const hint = el("p", { className: "muted", textContent: "Which code is on this crate's manifest?" });
      const row = el("div", { className: "row" });
      for (const c of codeChoices(answer)) {
        const b = el("button", { type: "button", className: "mg-choice", textContent: c });
        b.addEventListener("click", () => {
          if (c === answer) {
            b.dataset.state = "ok";
            solve();
          } else {
            b.dataset.state = "wrong";
            b.disabled = true;
          }
        });
        row.append(b);
      }
      body.append(label, hint, row);
      break;
    }
    case "T10": {
      const take = station === "ammo-store";
      const b = el("button", { type: "button", className: "mg-big", textContent: take ? "Take a shell" : "Load the shell" });
      const hint = el("p", {
        className: "muted",
        textContent: take ? "Heavy: you will walk slowly until it is loaded at the bow turret." : "Push it into the breech.",
      });
      b.addEventListener("click", () => {
        b.disabled = true;
        solve();
      });
      body.append(hint, b);
      break;
    }
    default:
      body.append(el("p", { textContent: "Unknown task." }));
  }

  return {
    showDone() {
      body.replaceChildren(el("p", { className: "mg-done", textContent: "Done!" }));
    },
    dispose() {
      timers.forEach((t) => window.clearTimeout(t));
      panel.remove();
    },
  };
}
