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
  platform: string;
}

export interface ParikitDesktopAPI {
  isDesktop: true;
  getState: () => Promise<DesktopState>;
  setContentProtection: (enabled: boolean) => Promise<DesktopState>;
  setAlwaysOnTop: (enabled: boolean) => Promise<DesktopState>;
  setClickThrough: (enabled: boolean) => Promise<DesktopState>;
  setSkipTaskbar: (enabled: boolean) => Promise<DesktopState>;
  setCompactMode: (enabled: boolean) => Promise<DesktopState>;
  snap: (position: SnapPosition) => Promise<DesktopState>;
  setOpacity: (value: number) => Promise<DesktopState>;
  hide: () => Promise<void>;
  minimize: () => Promise<void>;
  close: () => Promise<void>;
  onStateChange: (callback: (state: DesktopState) => void) => () => void;
  onVoiceToggle: (callback: () => void) => () => void;
}

declare global {
  interface Window {
    parikitDesktop?: ParikitDesktopAPI;
  }
}

export {};
