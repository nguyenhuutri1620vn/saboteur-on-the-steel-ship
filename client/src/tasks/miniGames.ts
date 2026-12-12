import { el } from "../ui/dom";
import { taskForStation } from "./taskDefs";
import {
  BREAKER_COUNT,
  BREAKER_FLASH_MS,
  CHANNEL,
  CHANNEL_H,
  CHANNEL_HALF,
  CHANNEL_W,
  FURNACE_RULE,
  MAX_SPOTS,
  RAM_RULE,
  REEF_SPAWN_MS,
  REEF_TARGET,
  REEL_COUNT,
  REEL_STEP_MS,
  breakerOrder,
  breakerPress,
  dragShell,
  gaugeTap,
  lockCode,
  needleAt,
  newGauge,
  reefScore,
  reelDigit,
  spawnSpot,
  spotAlive,
  type GaugeRule,
  type Point,
  type Spot,
} from "./skillGames";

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

const TITLES: Record<string, string> = {
  "crows-nest": "Crow's nest: spot the reefs",
  furnace: "Furnace: shovel on the draught",
  "crate-a": "Cargo: open the crate lock",
  "crate-b": "Cargo: open the crate lock",
  "crate-c": "Cargo: open the crate lock",
  "ammo-store": "Ammo store: carry the shell",
  "bow-turret": "Bow turret: ram the shell",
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
  let raf = 0;
  /** Runs `frame` every animation frame until the game is solved or closed. */
  const loop = (frame: (now: number) => void) => {
    const tick = (now: number) => {
      if (finished) return;
      frame(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };
  const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
  const hint = (text: string) => el("p", { className: "muted", textContent: text });

  /** A sweeping needle over a dial with a green zone; `onTap` answers the button. */
  const gaugeGame = (rule: GaugeRule, basePeriod: number, label: string, unit: string) => {
    let g = newGauge(rule);
    const zone = el("div", { className: "mg-zone" });
    const needle = el("div", { className: "mg-needle" });
    const dial = el("div", { className: "mg-gauge" }, zone, needle);
    const count = el("div", { className: "mg-count" });
    const button = el("button", { type: "button", className: "mg-big", textContent: label });
    const t0 = performance.now();
    let pos = 0;
    const draw = () => {
      zone.style.left = `${(g.center - g.half) * 100}%`;
      zone.style.width = `${g.half * 200}%`;
      count.textContent = `${unit} ${g.hits}/${rule.target}`;
    };
    draw();
    loop((now) => {
      pos = needleAt(now - t0, Math.max(700, basePeriod - 90 * g.hits));
      needle.style.left = `${pos * 100}%`;
    });
    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (finished) return;
      const r = gaugeTap(g, pos, rule);
      g = r.state;
      dial.dataset.flash = r.hit ? "ok" : "wrong";
      later(180, () => delete dial.dataset.flash);
      draw();
      if (r.done) {
        button.disabled = true;
        solve();
      }
    });
    return { dial, count, button, hits: () => g.hits };
  };

  switch (station === "breakers" ? "S03" : taskForStation(station)?.id) {
    case "S03": {
      // Lamps flash an order; flip the breakers in that order. A wrong flip resets.
      const order = breakerOrder();
      const lamps: HTMLElement[] = [];
      const switches: HTMLButtonElement[] = [];
      const lampRow = el("div", { className: "mg-breakers" });
      const row = el("div", { className: "mg-breakers" });
      const note = hint("Watch the lamps…");
      let flipped = 0;
      let showing = false;
      const show = () => {
        showing = true;
        note.textContent = "Watch the lamps…";
        switches.forEach((sw) => {
          delete sw.dataset.on;
          sw.textContent = "OFF";
        });
        order.forEach((idx, k) => {
          later(300 + k * (BREAKER_FLASH_MS + 120), () => (lamps[idx]!.dataset.lit = "1"));
          later(300 + k * (BREAKER_FLASH_MS + 120) + BREAKER_FLASH_MS, () => delete lamps[idx]!.dataset.lit);
        });
        later(300 + BREAKER_COUNT * (BREAKER_FLASH_MS + 120), () => {
          showing = false;
          note.textContent = "Flip them in the same order.";
        });
      };
      for (let i = 0; i < BREAKER_COUNT; i++) {
        lamps.push(lampRow.appendChild(el("div", { className: "mg-lamp" })));
        const sw = el("button", { type: "button", className: "mg-breaker", textContent: "OFF" });
        sw.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          if (showing || sw.dataset.on || finished) return;
          const r = breakerPress(order, flipped, i);
          flipped = r.flipped;
          if (r.result === "wrong") {
            row.dataset.flash = "wrong";
            later(250, () => delete row.dataset.flash);
            show();
            return;
          }
          sw.dataset.on = "1";
          sw.textContent = "ON";
          if (r.result === "done") solve();
        });
        switches.push(sw);
        row.append(sw);
      }
      body.append(lampRow, row, note);
      show();
      break;
    }
    case "T01": {
      // Reefs surface for a moment; whitecaps are decoys that cost a point.
      const sea = el("div", { className: "mg-sea" });
      const count = el("div", { className: "mg-count" });
      let score = 0;
      let nextId = 0;
      let lastSpawn = -Infinity;
      const live = new Map<number, { spot: Spot; node: HTMLButtonElement }>();
      const drawCount = () => (count.textContent = `Reefs ${score}/${REEF_TARGET}`);
      drawCount();
      loop((now) => {
        for (const [id, s] of live) {
          if (!spotAlive(s.spot, now)) {
            s.node.remove();
            live.delete(id);
          }
        }
        if (live.size < MAX_SPOTS && now - lastSpawn >= REEF_SPAWN_MS) {
          lastSpawn = now;
          const spot = spawnSpot(nextId++, now);
          const node = el("button", {
            type: "button",
            className: spot.decoy ? "mg-whitecap" : "mg-reef",
            ariaLabel: spot.decoy ? "Whitecap" : "Reef",
          });
          node.style.left = `${spot.x * 100}%`;
          node.style.top = `${spot.y * 100}%`;
          node.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            if (finished) return;
            score = reefScore(score, spot);
            node.remove();
            live.delete(spot.id);
            if (spot.decoy) {
              sea.dataset.flash = "wrong";
              later(200, () => delete sea.dataset.flash);
            }
            drawCount();
            if (score >= REEF_TARGET) solve();
          });
          live.set(spot.id, { spot, node });
          sea.append(node);
        }
      });
      body.append(sea, count, hint("Tap the dark reefs before they sink. Not the white foam!"));
      break;
    }
    case "T04": {
      const fire = el("div", { className: "mg-fire" });
      const g = gaugeGame(FURNACE_RULE, 1500, "Shovel!", "Coal");
      const heat = () => fire.style.setProperty("--heat", String(g.hits() / FURNACE_RULE.target));
      g.button.addEventListener("pointerdown", heat);
      body.append(fire, g.dial, g.count, g.button, hint("Shovel when the needle is in the green. A miss spills coal."));
      break;
    }
    case "T08": {
      // Rolling reels: stop each on the manifest digit.
      const code = lockCode();
      const reels = el("div", { className: "mg-reels" });
      const locked: boolean[] = [];
      const reelState = Array.from({ length: REEL_COUNT }, (_, i) => ({
        start: performance.now(),
        offset: Math.floor(Math.random() * 10),
        step: REEL_STEP_MS * [1, 0.85, 1.15][i % 3]!,
        digit: 0,
        paused: false,
      }));
      const nodes = reelState.map((r, i) => {
        const node = el("button", { type: "button", className: "mg-reel", ariaLabel: `Reel ${i + 1}` });
        node.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          if (finished || locked[i] || r.paused) return;
          if (String(r.digit) === code[i]) {
            locked[i] = true;
            node.dataset.state = "ok";
            if (locked.filter(Boolean).length === REEL_COUNT) solve();
          } else {
            r.paused = true;
            node.dataset.state = "wrong";
            later(450, () => {
              r.paused = false;
              r.start = performance.now();
              r.offset = r.digit;
              delete node.dataset.state;
            });
          }
        });
        reels.append(node);
        return node;
      });
      loop((now) => {
        reelState.forEach((r, i) => {
          if (locked[i] || r.paused) return;
          r.digit = reelDigit(now - r.start, r.offset, r.step);
          nodes[i]!.textContent = String(r.digit);
        });
      });
      const manifest = el("div", { className: "mg-crate", textContent: `Manifest ${code.split("").join(" ")}` });
      body.append(manifest, reels, hint("Tap each reel when it shows the manifest digit."));
      break;
    }
    case "T10": {
      if (station === "ammo-store") {
        body.append(...shellChannel(solve, later), hint("Drag the shell along the rail. Touch the wall and it rolls back."));
      } else {
        const g = gaugeGame(RAM_RULE, 1100, "Ram!", "Rammed");
        body.append(g.dial, g.count, g.button, hint("Ram when the needle lines up with the breech."));
      }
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
      finished = true;
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
      panel.remove();
    },
  };
}

const SVG = "http://www.w3.org/2000/svg";

/** T10 ammo store: drag the shell along the channel without touching the walls. */
function shellChannel(solve: () => void, later: (ms: number, fn: () => void) => void): Element[] {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${CHANNEL_W} ${CHANNEL_H}`);
  svg.setAttribute("class", "mg-channel");
  const d = CHANNEL.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ");
  const wall = document.createElementNS(SVG, "path");
  wall.setAttribute("d", d);
  wall.setAttribute("class", "mg-channel-wall");
  wall.setAttribute("stroke-width", String(CHANNEL_HALF * 2 + 6));
  const rail = document.createElementNS(SVG, "path");
  rail.setAttribute("d", d);
  rail.setAttribute("class", "mg-channel-rail");
  rail.setAttribute("stroke-width", String(CHANNEL_HALF * 2));
  const end = CHANNEL[CHANNEL.length - 1]!;
  const goal = document.createElementNS(SVG, "circle");
  goal.setAttribute("cx", String(end[0]));
  goal.setAttribute("cy", String(end[1]));
  goal.setAttribute("r", "12");
  goal.setAttribute("class", "mg-channel-goal");
  const shell = document.createElementNS(SVG, "circle");
  shell.setAttribute("r", "9");
  shell.setAttribute("class", "mg-shell");
  svg.append(wall, rail, goal, shell);

  const start = CHANNEL[0]!;
  let pos: Point = start;
  let dragging = false;
  let done = false;
  const place = (p: Point) => {
    pos = p;
    shell.setAttribute("cx", String(p[0]));
    shell.setAttribute("cy", String(p[1]));
  };
  place(start);
  const toLocal = (e: PointerEvent): Point => {
    const r = svg.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * CHANNEL_W, ((e.clientY - r.top) / r.height) * CHANNEL_H];
  };
  svg.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const p = toLocal(e);
    if (done || Math.hypot(p[0] - pos[0], p[1] - pos[1]) > 26) return;
    dragging = true;
    svg.setPointerCapture?.(e.pointerId);
  });
  svg.addEventListener("pointermove", (e) => {
    if (!dragging || done) return;
    const p = toLocal(e);
    const r = dragShell(pos, p);
    if (r.result === "wall") {
      dragging = false;
      svg.dataset.flash = "wrong";
      later(250, () => delete svg.dataset.flash);
      place(start);
      return;
    }
    place(p);
    if (r.result === "done") {
      done = true;
      dragging = false;
      svg.dataset.flash = "ok";
      solve();
    }
  });
  const stop = () => (dragging = false);
  svg.addEventListener("pointerup", stop);
  svg.addEventListener("pointercancel", stop);
  return [svg];
}
