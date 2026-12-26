import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  session,
  shell,
  Tray,
} from "electron";
import fs from "fs";
import path from "path";

export type SnapPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "center";

export interface DesktopState {
  contentProtection: boolean;
  alwaysOnTop: boolean;
  clickThrough: boolean;
  skipTaskbar: boolean;
  compactMode: boolean;
  opacity: number;
  visible: boolean;
  platform: NodeJS.Platform;
}

const IS_DEV = process.env.PARIKIT_DEV === "1";

function resolveAppUrl(): string {
  const envUrl = process.env.PARIKIT_URL?.trim();
  if (envUrl) return envUrl;

  if (!IS_DEV) {
    const candidates = [
      path.join(process.resourcesPath, "app-config.json"),
      path.join(__dirname, "..", "electron", "app-config.json"),
    ];
    for (const file of candidates) {
      try {
        if (!fs.existsSync(file)) continue;
        const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
          appUrl?: string;
        };
        const candidate = raw.appUrl?.trim();
        if (candidate && /^https?:\/\//i.test(candidate)) {
          return candidate.replace(/\/+$/, "");
        }
      } catch {
        // Ignore malformed config and fall through
      }
    }
  }

  return "http://localhost:3000";
}

const APP_URL = resolveAppUrl();
const IS_PLACEHOLDER_URL =
  app.isPackaged &&
  (/YOUR_VERCEL_APP/i.test(APP_URL) || APP_URL === "http://localhost:3000");

const OPACITY_STEPS = [0.96, 0.82, 0.65, 0.45];
const DEFAULT_WIDTH = 460;
const DEFAULT_HEIGHT = 720;
const COMPACT_WIDTH = 390;
const COMPACT_HEIGHT = 240;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let previousExpandedSize: { width: number; height: number } = {
  width: DEFAULT_WIDTH,
  height: DEFAULT_HEIGHT,
};
let saveBoundsTimer: NodeJS.Timeout | null = null;

const state: DesktopState = {
  contentProtection: true,
  alwaysOnTop: true,
  clickThrough: false,
  skipTaskbar: false,
  compactMode: false,
  opacity: 0.96,
  visible: true,
  platform: process.platform,
};

function boundsFilePath(): string {
  return path.join(app.getPath("userData"), "window-bounds.json");
}

function loadSavedBounds(): Electron.Rectangle | null {
  try {
    const file = boundsFilePath();
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<Electron.Rectangle>;
    if (
      typeof raw.width !== "number" ||
      typeof raw.height !== "number" ||
      typeof raw.x !== "number" ||
      typeof raw.y !== "number"
    ) {
      return null;
    }
    const display = screen.getDisplayMatching({
      x: raw.x,
      y: raw.y,
      width: raw.width,
      height: raw.height,
    });
    const wa = display.workArea;
    const width = Math.min(Math.max(raw.width, 340), wa.width);
    const height = Math.min(Math.max(raw.height, 200), wa.height);
    const x = Math.min(Math.max(raw.x, wa.x), wa.x + wa.width - width);
    const y = Math.min(Math.max(raw.y, wa.y), wa.y + wa.height - height);
    return { x, y, width, height };
  } catch {
    return null;
  }
}

function scheduleSaveBounds(): void {
  if (!mainWindow || mainWindow.isDestroyed() || state.compactMode) return;
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed() || state.compactMode) return;
    try {
      const bounds = mainWindow.getBounds();
      fs.writeFileSync(boundsFilePath(), JSON.stringify(bounds), "utf8");
    } catch {
      // Ignore write failures
    }
  }, 400);
}

function createTrayIcon(): Electron.NativeImage {
  const size = 16;
  const buffer = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const cx = x - (size - 1) / 2;
      const cy = y - (size - 1) / 2;
      const dist = Math.sqrt(cx * cx + cy * cy);

      if (dist <= 6.8) {
        const inner = dist <= 3.2;
        if (inner) {
          buffer[idx] = 248;
          buffer[idx + 1] = 250;
          buffer[idx + 2] = 252;
          buffer[idx + 3] = 255;
        } else if (state.contentProtection) {
          buffer[idx] = 129; // B
          buffer[idx + 1] = 185; // G
          buffer[idx + 2] = 16; // R (#10b981)
          buffer[idx + 3] = 255;
        } else {
          buffer[idx] = 11; // B
          buffer[idx + 1] = 158; // G
          buffer[idx + 2] = 245; // R (#f59e0b)
          buffer[idx + 3] = 255;
        }
      } else {
        buffer[idx + 3] = 0;
      }
    }
  }

  return nativeImage.createFromBitmap(buffer, { width: size, height: size });
}

function broadcastState(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("desktop:state-changed", { ...state });
  }
  updateTrayMenu();
}

function applyWindowState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setContentProtection(state.contentProtection);
  mainWindow.setAlwaysOnTop(state.alwaysOnTop, "screen-saver");
  mainWindow.setIgnoreMouseEvents(state.clickThrough, { forward: true });
  mainWindow.setSkipTaskbar(state.skipTaskbar);
  mainWindow.setOpacity(state.opacity);
}

function toggleVisibility(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (mainWindow.isVisible()) {
    mainWindow.hide();
    state.visible = false;
  } else {
    mainWindow.show();
    mainWindow.setContentProtection(state.contentProtection);
    if (!state.clickThrough) {
      mainWindow.focus();
    }
    state.visible = true;
  }
  broadcastState();
}

function toggleVoice(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) {
    mainWindow.show();
    state.visible = true;
    broadcastState();
  }
  mainWindow.webContents.send("desktop:voice-toggle");
}

function setContentProtection(enabled: boolean): DesktopState {
  state.contentProtection = enabled;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setContentProtection(enabled);
  }
  if (tray) {
    tray.setImage(createTrayIcon());
    tray.setToolTip(
      enabled
        ? "Interview Assist App — Hidden from screen share"
        : "Interview Assist App — Visible on screen share"
    );
  }
  broadcastState();
  return { ...state };
}

function setAlwaysOnTop(enabled: boolean): DesktopState {
  state.alwaysOnTop = enabled;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(enabled, "screen-saver");
  }
  broadcastState();
  return { ...state };
}

function setClickThrough(enabled: boolean): DesktopState {
  state.clickThrough = enabled;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setIgnoreMouseEvents(enabled, { forward: true });
  }
  broadcastState();
  return { ...state };
}

function setSkipTaskbar(enabled: boolean): DesktopState {
  state.skipTaskbar = enabled;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setSkipTaskbar(enabled);
  }
  broadcastState();
  return { ...state };
}

function setCompactMode(enabled: boolean): DesktopState {
  if (!mainWindow || mainWindow.isDestroyed()) return { ...state };
  if (enabled === state.compactMode) return { ...state };

  const currentBounds = mainWindow.getBounds();
  if (enabled) {
    previousExpandedSize = {
      width: Math.max(currentBounds.width, 360),
      height: Math.max(currentBounds.height, 420),
    };
    state.compactMode = true;
    mainWindow.setMinimumSize(320, 180);
    mainWindow.setSize(COMPACT_WIDTH, COMPACT_HEIGHT, true);
  } else {
    state.compactMode = false;
    mainWindow.setMinimumSize(340, 420);
    mainWindow.setSize(previousExpandedSize.width, previousExpandedSize.height, true);
  }

  broadcastState();
  return { ...state };
}

function snapWindow(position: SnapPosition): DesktopState {
  if (!mainWindow || mainWindow.isDestroyed()) return { ...state };
  const bounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const wa = display.workArea;
  const margin = 16;

  let x = bounds.x;
  let y = bounds.y;

  switch (position) {
    case "top-left":
      x = wa.x + margin;
      y = wa.y + margin;
      break;
    case "top-right":
      x = wa.x + wa.width - bounds.width - margin;
      y = wa.y + margin;
      break;
    case "bottom-left":
      x = wa.x + margin;
      y = wa.y + wa.height - bounds.height - margin;
      break;
    case "bottom-right":
      x = wa.x + wa.width - bounds.width - margin;
      y = wa.y + wa.height - bounds.height - margin;
      break;
    case "center":
      x = wa.x + Math.round((wa.width - bounds.width) / 2);
      y = wa.y + Math.round((wa.height - bounds.height) / 2);
      break;
  }

  mainWindow.setPosition(Math.round(x), Math.round(y), true);
  scheduleSaveBounds();
  return { ...state };
}

function setOpacity(value: number): DesktopState {
  const clamped = Math.min(1, Math.max(0.35, value));
  state.opacity = clamped;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setOpacity(clamped);
  }
  broadcastState();
  return { ...state };
}

function cycleOpacity(): DesktopState {
  const currentIdx = OPACITY_STEPS.findIndex(
    (step) => Math.abs(step - state.opacity) < 0.05
  );
  const nextOpacity = OPACITY_STEPS[(currentIdx + 1) % OPACITY_STEPS.length];
  return setOpacity(nextOpacity);
}

function updateTrayMenu(): void {
  if (!tray) return;

  const menu = Menu.buildFromTemplate([
    {
      label: state.visible
        ? "Hide Overlay (Ctrl+Shift+Space)"
        : "Show Overlay (Ctrl+Shift+Space)",
      click: () => toggleVisibility(),
    },
    {
      label: "Toggle Voice Listening (Ctrl+Shift+V)",
      click: () => toggleVoice(),
    },
    { type: "separator" },
    {
      label: "Hide from Screen Share (Ctrl+Shift+H)",
      type: "checkbox",
      checked: state.contentProtection,
      click: (item) => setContentProtection(item.checked),
    },
    {
      label: "Always on Top",
      type: "checkbox",
      checked: state.alwaysOnTop,
      click: (item) => setAlwaysOnTop(item.checked),
    },
    {
      label: "Compact Mode",
      type: "checkbox",
      checked: state.compactMode,
      click: (item) => setCompactMode(item.checked),
    },
    {
      label: "Click-Through Mode (Ctrl+Shift+M)",
      type: "checkbox",
      checked: state.clickThrough,
      click: (item) => setClickThrough(item.checked),
    },
    {
      label: "Hide from Taskbar",
      type: "checkbox",
      checked: state.skipTaskbar,
      click: (item) => setSkipTaskbar(item.checked),
    },
    {
      label: "Reposition",
      submenu: [
        { label: "Top Right", click: () => snapWindow("top-right") },
        { label: "Top Left", click: () => snapWindow("top-left") },
        { label: "Bottom Right", click: () => snapWindow("bottom-right") },
        { label: "Bottom Left", click: () => snapWindow("bottom-left") },
        { label: "Center", click: () => snapWindow("center") },
      ],
    },
    {
      label: "Cycle Opacity (Ctrl+Shift+O)",
      click: () => cycleOpacity(),
    },
    { type: "separator" },
    {
      label: "Quit Interview Assist App",
      click: () => app.quit(),
    },
  ]);

  tray.setContextMenu(menu);
}

function createTray(): void {
  tray = new Tray(createTrayIcon());
  tray.setToolTip("Interview Assist App — Hidden from screen share");
  tray.on("click", () => toggleVisibility());
  updateTrayMenu();
}

function configurePermissions(): void {
  const allowedOrigin = new URL(APP_URL).origin;
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback, details) => {
      const requestingOrigin = details.requestingUrl
        ? (() => {
            try {
              return new URL(details.requestingUrl).origin;
            } catch {
              return "";
            }
          })()
        : webContents.getURL()
        ? (() => {
            try {
              return new URL(webContents.getURL()).origin;
            } catch {
              return "";
            }
          })()
        : "";

      const isAllowedOrigin =
        requestingOrigin === allowedOrigin || requestingOrigin === "";

      if (
        isAllowedOrigin &&
        (permission === "media" || permission === "clipboard-read")
      ) {
        callback(true);
        return;
      }
      callback(false);
    }
  );

  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission, requestingOrigin) => {
      const isAllowedOrigin =
        !requestingOrigin || requestingOrigin.startsWith(allowedOrigin);
      if (isAllowedOrigin && permission === "media") {
        return true;
      }
      return false;
    }
  );
}

function createWindow(): void {
  const saved = loadSavedBounds();
  const primary = screen.getPrimaryDisplay().workArea;
  const initialBounds = saved ?? {
    x: primary.x + primary.width - DEFAULT_WIDTH - 24,
    y: primary.y + 40,
    width: DEFAULT_WIDTH,
    height: Math.min(DEFAULT_HEIGHT, primary.height - 64),
  };

  previousExpandedSize = {
    width: initialBounds.width,
    height: initialBounds.height,
  };

  mainWindow = new BrowserWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 340,
    minHeight: 420,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: true,
    resizable: true,
    show: false,
    alwaysOnTop: state.alwaysOnTop,
    skipTaskbar: state.skipTaskbar,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  applyWindowState();

  mainWindow.once("ready-to-show", () => {
    if (!mainWindow) return;
    mainWindow.setContentProtection(state.contentProtection);
    mainWindow.show();
    state.visible = true;
    broadcastState();
  });

  mainWindow.on("move", scheduleSaveBounds);
  mainWindow.on("resize", scheduleSaveBounds);

  mainWindow.on("show", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setContentProtection(state.contentProtection);
    }
    state.visible = true;
    broadcastState();
  });

  mainWindow.on("hide", () => {
    state.visible = false;
    broadcastState();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    const allowedOrigin = new URL(APP_URL).origin;
    try {
      if (new URL(targetUrl).origin !== allowedOrigin) {
        event.preventDefault();
        if (targetUrl.startsWith("http://") || targetUrl.startsWith("https://")) {
          void shell.openExternal(targetUrl);
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  if (IS_PLACEHOLDER_URL) {
    const message = encodeURIComponent(
      "No Vercel URL is configured yet. Set appUrl in electron/app-config.json (or PARIKIT_URL) and rebuild the desktop installer."
    );
    void mainWindow.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Interview Assist App Setup</title></head>
  <body style="font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;padding:28px;line-height:1.5;">
    <h2 style="margin:0 0 8px;">Interview Assist App</h2>
    <p style="margin:0;color:#94a3b8;">${decodeURIComponent(message)}</p>
  </body>
</html>`)}`
    );
  } else {
    void mainWindow.loadURL(APP_URL);
  }

  if (IS_DEV && process.env.PARIKIT_DEVTOOLS === "1") {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }
}

function registerShortcuts(): void {
  globalShortcut.register("CommandOrControl+Shift+Space", () => {
    toggleVisibility();
  });
  globalShortcut.register("CommandOrControl+Shift+V", () => {
    toggleVoice();
  });
  globalShortcut.register("CommandOrControl+Shift+H", () => {
    setContentProtection(!state.contentProtection);
  });
  globalShortcut.register("CommandOrControl+Shift+M", () => {
    setClickThrough(!state.clickThrough);
  });
  globalShortcut.register("CommandOrControl+Shift+O", () => {
    cycleOpacity();
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle("desktop:get-state", () => ({ ...state }));
  ipcMain.handle("desktop:set-content-protection", (_event, enabled: boolean) =>
    setContentProtection(Boolean(enabled))
  );
  ipcMain.handle("desktop:set-always-on-top", (_event, enabled: boolean) =>
    setAlwaysOnTop(Boolean(enabled))
  );
  ipcMain.handle("desktop:set-click-through", (_event, enabled: boolean) =>
    setClickThrough(Boolean(enabled))
  );
  ipcMain.handle("desktop:set-skip-taskbar", (_event, enabled: boolean) =>
    setSkipTaskbar(Boolean(enabled))
  );
  ipcMain.handle("desktop:set-compact-mode", (_event, enabled: boolean) =>
    setCompactMode(Boolean(enabled))
  );
  ipcMain.handle("desktop:snap", (_event, position: SnapPosition) =>
    snapWindow(position)
  );
  ipcMain.handle("desktop:set-opacity", (_event, value: number) =>
    setOpacity(Number(value))
  );
  ipcMain.handle("desktop:hide", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
  });
  ipcMain.handle("desktop:minimize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });
  ipcMain.handle("desktop:close", () => {
    app.quit();
  });
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(() => {
    configurePermissions();
    registerIpcHandlers();
    createTray();
    createWindow();
    registerShortcuts();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      } else if (mainWindow && !mainWindow.isVisible()) {
        mainWindow.show();
      }
    });
  });

  app.on("will-quit", () => {
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    globalShortcut.unregisterAll();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
