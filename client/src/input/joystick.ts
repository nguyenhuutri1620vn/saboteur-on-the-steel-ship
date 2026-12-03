import nipplejs from "nipplejs";
import { ZERO_STICK, type Stick } from "./stick";

/**
 * Floating joystick on the given zone (the left half of the screen): it appears
 * where the thumb lands. Push lightly to walk, fully to run (RAW_REQUIREMENT §11).
 */
export function createJoystick(zone: HTMLElement): { readonly stick: Stick; dispose(): void } {
  let stick: Stick = ZERO_STICK;
  const manager = nipplejs.create({ zone, mode: "dynamic", color: "#b08d57", size: 120 });
  manager.on("move", (evt) => {
    const { x, y } = evt.data.vector;
    const len = Math.hypot(x, y);
    stick = len > 1 ? { x: x / len, y: y / len } : { x, y };
  });
  manager.on("end", () => {
    stick = ZERO_STICK;
  });
  return {
    get stick() {
      return stick;
    },
    dispose() {
      manager.destroy();
    },
  };
}
