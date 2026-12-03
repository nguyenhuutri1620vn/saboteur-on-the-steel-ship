import { INVITE_CODE_LENGTH } from "../shared/inviteCode";
import { el } from "./dom";
import { MAX_NAME_LENGTH } from "./nameStore";

export interface LobbyMenuActions {
  /** Each returns an error message to show, or null on success (the menu is then unmounted by the caller). */
  create(name: string): Promise<string | null>;
  join(code: string, name: string): Promise<string | null>;
}

/** Name entry + "Create room" + "Join by code". Returns an unmount function. */
export function mountLobbyMenu(root: HTMLElement, initialName: string, actions: LobbyMenuActions): () => void {
  const name = el("input", {
    type: "text",
    value: initialName,
    maxLength: MAX_NAME_LENGTH,
    placeholder: "Your name",
    autocomplete: "off",
    enterKeyHint: "done",
  });
  name.setAttribute("aria-label", "Your name");
  const create = el("button", { type: "button", className: "primary", textContent: "Create room" });
  const code = el("input", {
    type: "text",
    maxLength: INVITE_CODE_LENGTH + 2,
    placeholder: "CODE",
    autocomplete: "off",
    autocapitalize: "characters",
    spellcheck: false,
    enterKeyHint: "go",
    className: "code-input",
  });
  code.setAttribute("aria-label", "Invite code");
  const join = el("button", { type: "button", textContent: "Join" });
  const status = el("p", { className: "status" });

  const panel = el(
    "div",
    { className: "panel lobby-menu" },
    el("h1", { textContent: "Steel Mutiny" }),
    el("label", { className: "field" }, el("span", { textContent: "Name" }), name),
    create,
    el("div", { className: "divider", textContent: "or join a crew" }),
    el("div", { className: "row" }, code, join),
    status,
  );
  const overlay = el("div", { className: "overlay" }, panel);
  root.append(overlay);

  const setBusy = (busy: boolean, text = "") => {
    for (const c of [name, create, code, join]) c.disabled = busy;
    status.textContent = text;
    status.dataset.state = busy ? "pending" : "";
  };
  const run = async (action: () => Promise<string | null>, pending: string) => {
    setBusy(true, pending);
    const err = await action();
    if (err) {
      setBusy(false, err);
      status.dataset.state = "error";
    }
  };

  create.addEventListener("click", () => void run(() => actions.create(name.value), "Creating room…"));
  const doJoin = () => void run(() => actions.join(code.value, name.value), "Joining…");
  join.addEventListener("click", doJoin);
  code.addEventListener("keydown", (e) => {
    if (e.key === "Enter") doJoin();
  });
  code.addEventListener("input", () => {
    code.value = code.value.toUpperCase();
  });

  return () => overlay.remove();
}
