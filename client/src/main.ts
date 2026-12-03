import "./style.css";
import { loadNetConfig } from "./net/config";
import { connect } from "./net/connection";
import { getOrCreateDeviceId } from "./net/deviceId";
import { createScene } from "./render/scene";
import { tryCreate } from "./render/tryCreate";
import { mountEnterScreen } from "./ui/enterScreen";

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function makeId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("#app not found");

const canvas = document.createElement("canvas");
app.append(canvas);
const scene = tryCreate(() => createScene(canvas));

const cfg = loadNetConfig(import.meta.env, window.location.hostname);
const deviceId = getOrCreateDeviceId(safeLocalStorage(), makeId);
mountEnterScreen(app, () => connect(cfg, deviceId), {
  fatal: scene ? undefined : "This device or browser cannot run 3D (WebGL). Try Chrome or Safari.",
});
