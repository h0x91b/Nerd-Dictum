import type { MenuItemConstructorOptions } from 'electron';

export interface WidgetMenuActions {
  openSettings: () => void;
  openStats: () => void;
  openHide: () => void;
  openInfo: () => void;
  quit: () => void;
}

export interface WidgetMenuOptions {
  hotkey: string;
  version: string;
  actions: WidgetMenuActions;
}

// Template for the strip widget's ⋮ / right-click menu. Kept free of
// Electron runtime imports so it can be unit-tested.
export function buildWidgetMenuTemplate({ hotkey, version, actions }: WidgetMenuOptions): MenuItemConstructorOptions[] {
  return [
    { label: `Record / stop: ${hotkey}`, enabled: false },
    { type: 'separator' },
    { label: 'Settings…', click: () => actions.openSettings() },
    { label: 'Statistics…', click: () => actions.openStats() },
    { label: 'Hide Widget…', click: () => actions.openHide() },
    { label: 'Help / About…', click: () => actions.openInfo() },
    { type: 'separator' },
    { label: `Nerd Dictum ${version === 'dev' ? 'dev' : `v${version}`}`, enabled: false },
    { type: 'separator' },
    // Quit goes last, macOS-style. ⌘Q is only displayed here: the app menu's
    // role 'quit' already owns the real shortcut.
    {
      label: 'Quit Nerd Dictum',
      accelerator: 'CommandOrControl+Q',
      registerAccelerator: false,
      click: () => actions.quit(),
    },
  ];
}
