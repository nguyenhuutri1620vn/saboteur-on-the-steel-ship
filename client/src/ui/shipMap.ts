import type { Layout, Rect, SpaceId } from "../physics/layout";
import type { SabotageState } from "../shared/protocol";
import { el } from "./dom";

/**
 * HUD ship map (RAW_REQUIREMENT §11, top right): a top-down plan of both levels drawn
 * from the shared layout, with the local player's own position, their unfinished task
 * stations and the stations to fix during a sabotage. It never shows other players:
 * everything on it is either static layout or the player's own private state.
 */

export type MarkerKind = "task" | "fix" | "bell" | "exit";

export interface MapMarker {
  id: string;
  level: string;
  x: number;
  z: number;
  kind: MarkerKind;
}

const MARGIN = 1;

/** SVG viewBox for a level: the bounds of its walls plus a margin (x right, z down). */
export function levelViewBox(layout: Layout, level: string): Rect {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const w of layout.levels.find((l) => l.id === level)?.walls ?? []) {
    x0 = Math.min(x0, w.box[0]);
    z0 = Math.min(z0, w.box[1]);
    x1 = Math.max(x1, w.box[2]);
    z1 = Math.max(z1, w.box[3]);
  }
  if (!Number.isFinite(x0)) return [0, 0, 1, 1];
  return [x0 - MARGIN, z0 - MARGIN, x1 - x0 + 2 * MARGIN, z1 - z0 + 2 * MARGIN];
}

/** Stations to repair for the active sabotages (S03 breakers, S01 valves). */
export function fixStations(layout: Layout, sabotage: SabotageState): string[] {
  return layout.stations
    .filter((s) => (sabotage.powerCut && s.task === "S03") || (sabotage.boiler !== null && s.task === "S01"))
    .map((s) => s.id);
}

/**
 * Points of interest: the alarm bell and the level exits are always shown; task
 * stations only while `doable` (the player's own list, identical in shape for
 * saboteurs, R8); repair stations only while their sabotage is active.
 */
export function mapMarkers(layout: Layout, doable: readonly string[], sabotage: SabotageState): MapMarker[] {
  const fix = new Set(fixStations(layout, sabotage));
  const todo = new Set(doable);
  const out: MapMarker[] = [];
  for (const s of layout.stations) {
    const [x, z] = s.pos;
    if (s.id === "bell") out.push({ id: s.id, level: s.level, x, z, kind: "bell" });
    else if (fix.has(s.id)) out.push({ id: s.id, level: s.level, x, z, kind: "fix" });
    else if (todo.has(s.id)) out.push({ id: s.id, level: s.level, x, z, kind: "task" });
  }
  for (const t of layout.transitions) {
    const [x0, z0, x1, z1] = t.rect;
    out.push({ id: t.id, level: t.from, x: (x0 + x1) / 2, z: (z0 + z1) / 2, kind: "exit" });
  }
  return out;
}

const area = ([x0, z0, x1, z1]: Rect) => (x1 - x0) * (z1 - z0);

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function rectEl([x0, z0, x1, z1]: Rect, cls: string): SVGRectElement {
  return svgEl("rect", { x: x0, y: z0, width: x1 - x0, height: z1 - z0, class: cls });
}

export interface MapInput {
  me: { x: number; z: number; level: string; heading: number };
  space: SpaceId | null;
  doable: readonly string[];
  sabotage: SabotageState;
}

export interface ShipMap {
  /** The HUD button that opens and closes the map. */
  button: HTMLButtonElement;
  /** The panel (append to the HUD). */
  panel: HTMLElement;
  isOpen(): boolean;
  close(): void;
  /** Redraws the player and markers; cheap, call each frame while open. */
  update(input: MapInput): void;
}

const LEVELS: { id: string; caption: string }[] = [
  { id: "deck", caption: "Upper level: open deck, bridge & engine room" },
  { id: "hold", caption: "Lower level: cargo hold" },
];

const SPACE_LABELS: Record<SpaceId, string> = { deck: "Deck", bridge: "Bridge", hold: "Hold" };

export function createShipMap(layout: Layout): ShipMap {
  const button = el("button", { type: "button", className: "hud-map-button", textContent: "Map" });
  const panel = el("div", { className: "ship-map", hidden: true });
  const spaceRects = new Map<SpaceId, SVGRectElement>();
  const markerLayers = new Map<string, SVGGElement>();
  const players = new Map<string, SVGGElement>();

  for (const lv of LEVELS) {
    const [vx, vz, vw, vh] = levelViewBox(layout, lv.id);
    const svg = svgEl("svg", { viewBox: `${vx} ${vz} ${vw} ${vh}`, class: "ship-map-level" });
    // The whole-level space (deck) first, so the bridge inside it is drawn on top.
    const spaces = layout.spaces.filter((sp) => sp.level === lv.id).sort((a, b) => area(b.rect) - area(a.rect));
    for (const s of spaces) {
      const r = rectEl(s.rect, `map-space map-space-${s.id}`);
      spaceRects.set(s.id, r);
      svg.append(r);
    }
    for (const w of layout.levels.find((l) => l.id === lv.id)?.walls ?? []) {
      svg.append(rectEl(w.box, `map-wall map-wall-${w.kind}`));
    }
    for (const s of layout.spaces.filter((sp) => sp.level === lv.id && sp.id !== "deck")) {
      const label = svgEl("text", { x: (s.rect[0] + s.rect[2]) / 2, y: s.rect[1] + 2.2, class: "map-label" });
      label.textContent = SPACE_LABELS[s.id];
      svg.append(label);
    }
    const markers = svgEl("g", {});
    markerLayers.set(lv.id, markers);
    // The player: a dot with a nose pointing along the heading (+X at heading 0).
    const player = svgEl("g", { class: "map-me" });
    player.append(svgEl("path", { d: "M 1.6 0 L -0.6 1.1 L -0.6 -1.1 Z" }), svgEl("circle", { r: 0.9 }));
    players.set(lv.id, player);
    svg.append(markers, player);
    panel.append(el("div", { className: "ship-map-caption", textContent: lv.caption }), svg);
  }

  let open = false;
  let lastKey = "";
  const setOpen = (v: boolean) => {
    open = v;
    panel.hidden = !v;
    button.dataset.open = v ? "1" : "";
    lastKey = "";
  };
  button.addEventListener("click", () => setOpen(!open));
  panel.addEventListener("click", () => setOpen(false));

  return {
    button,
    panel,
    isOpen: () => open,
    close: () => setOpen(false),
    update({ me, space, doable, sabotage }) {
      if (!open) return;
      for (const [id, r] of spaceRects) r.classList.toggle("here", id === space);
      for (const [level, p] of players) {
        p.style.display = level === me.level ? "" : "none";
        if (level === me.level) {
          const deg = (me.heading * 180) / Math.PI;
          p.setAttribute("transform", `translate(${me.x.toFixed(2)} ${me.z.toFixed(2)}) rotate(${deg.toFixed(1)})`);
        }
      }
      // Markers only change with tasks or sabotages: rebuild them only then.
      const markers = mapMarkers(layout, doable, sabotage);
      const key = markers.map((m) => `${m.id}:${m.kind}`).join(",");
      if (key === lastKey) return;
      lastKey = key;
      for (const g of markerLayers.values()) g.replaceChildren();
      for (const m of markers) {
        const g = markerLayers.get(m.level);
        if (!g) continue;
        const shape =
          m.kind === "exit"
            ? svgEl("rect", { x: m.x - 0.7, y: m.z - 0.7, width: 1.4, height: 1.4, class: "map-exit" })
            : svgEl("circle", { cx: m.x, cy: m.z, r: m.kind === "bell" ? 0.8 : 1, class: `map-${m.kind}` });
        g.append(shape);
      }
    },
  };
}
