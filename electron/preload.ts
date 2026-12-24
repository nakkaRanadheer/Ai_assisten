import { contextBridge, ipcRenderer } from "electron";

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

const desktopBridge = {
  isDesktop: true as const,
  getState: (): Promise<DesktopState> => ipcRenderer.invoke("desktop:get-state"),
  setContentProtection: (enabled: boolean): Promise<DesktopState> =>
    ipcRenderer.invoke("desktop:set-content-protection", enabled),
  setAlwaysOnTop: (enabled: boolean): Promise<DesktopState> =>
    ipcRenderer.invoke("desktop:set-always-on-top", enabled),
  setClickThrough: (enabled: boolean): Promise<DesktopState> =>
    ipcRenderer.invoke("desktop:set-click-through", enabled),
  setSkipTaskbar: (enabled: boolean): Promise<DesktopState> =>
    ipcRenderer.invoke("desktop:set-skip-taskbar", enabled),
  setCompactMode: (enabled: boolean): Promise<DesktopState> =>
    ipcRenderer.invoke("desktop:set-compact-mode", enabled),
  snap: (position: SnapPosition): Promise<DesktopState> =>
    ipcRenderer.invoke("desktop:snap", position),
  setOpacity: (value: number): Promise<DesktopState> =>
    ipcRenderer.invoke("desktop:set-opacity", value),
  hide: (): Promise<void> => ipcRenderer.invoke("desktop:hide"),
  minimize: (): Promise<void> => ipcRenderer.invoke("desktop:minimize"),
  close: (): Promise<void> => ipcRenderer.invoke("desktop:close"),
  onStateChange: (callback: (state: DesktopState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, nextState: DesktopState) => {
      callback(nextState);
    };
    ipcRenderer.on("desktop:state-changed", listener);
    return () => {
      ipcRenderer.removeListener("desktop:state-changed", listener);
    };
  },
  onVoiceToggle: (callback: () => void): (() => void) => {
    const listener = () => callback();
    ipcRenderer.on("desktop:voice-toggle", listener);
    return () => {
      ipcRenderer.removeListener("desktop:voice-toggle", listener);
    };
  },
};

contextBridge.exposeInMainWorld("parikitDesktop", desktopBridge);
