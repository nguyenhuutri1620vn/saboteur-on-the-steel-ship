import type { Connection, ConnectResult } from "../net/connection";

/**
 * Title overlay with the "Enter game" button. The tap is the user gesture iOS needs
 * before audio/mic can be enabled (later milestones); it starts the connection and,
 * once connected, hands over to `onConnected` (the lobby).
 */
export function mountEnterScreen(
  root: HTMLElement,
  onEnter: () => Promise<ConnectResult>,
  opts: { fatal?: string; onConnected?: (connection: Connection) => void } = {},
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
      if (opts.onConnected) {
        panel.remove();
        opts.onConnected(result.connection);
      }
    } else {
      status.textContent = result.message;
      status.dataset.state = "error";
      button.textContent = "Retry";
      button.disabled = false;
    }
  });
}
