/** Tracks pressed keys (KeyboardEvent.code). Cleared when the window loses focus. */
export function createKeyboard(target: Window = window): { pressed: ReadonlySet<string>; dispose(): void } {
  const pressed = new Set<string>();
  const down = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    pressed.add(e.code);
  };
  const up = (e: KeyboardEvent) => pressed.delete(e.code);
  const clear = () => pressed.clear();
  target.addEventListener("keydown", down);
  target.addEventListener("keyup", up);
  target.addEventListener("blur", clear);
  return {
    pressed,
    dispose() {
      target.removeEventListener("keydown", down);
      target.removeEventListener("keyup", up);
      target.removeEventListener("blur", clear);
    },
  };
}
