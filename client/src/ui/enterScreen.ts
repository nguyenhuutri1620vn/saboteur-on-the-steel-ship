import type { ConnectResult } from "../net/connection";

/**
 * Title overlay with the "Enter game" button. The tap is the user gesture iOS needs
 * before audio/mic can be enabled (later milestones); in M0 it starts the connection.
 */
export function mountEnterScreen(
  root: HTMLElement,
  onEnter: () => Promise<ConnectResult>,
  opts: { fatal?: string } = {},
): void {
  const panel = document.createElement("div");
  panel.className = "enter";
  const title = document.createElement("h1");
  title.textContent = "Steel Mutiny";
  const status = document.createElement("p");
  status.className = "status";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Enter game";
  panel.append(title, button, status);
  root.append(panel);

  if (opts.fatal) {
    status.textContent = opts.fatal;
    status.dataset.state = "error";
    button.hidden = true;
    return;
  }

  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "Connecting…";
    status.dataset.state = "pending";
    const result = await onEnter();
    if (result.ok) {
      status.textContent = `Connected (server v${result.serverVersion})`;
      status.dataset.state = "ok";
      button.hidden = true;
    } else {
      status.textContent = result.message;
      status.dataset.state = "error";
      button.textContent = "Retry";
      button.disabled = false;
    }
  });
}
