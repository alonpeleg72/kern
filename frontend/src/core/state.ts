// The open document's settings and file, shared by the UI and the features.
import { defaultSettings, type Settings } from './settings.ts';

export const state = {
  settings: defaultSettings() as Settings,
  /** Where the document is saved; null while it is not. */
  path: null as string | null,
  /** File name without extension; null while unsaved. */
  name: null as string | null,
  /** Modification time on disk, to notice changes made elsewhere. */
  modified: null as number | null,
  dirty: false,
};

const listeners = new Set<() => void>();
/** Returns a function that stops listening. */
export const onSettingsChange = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function updateSettings(changes: Partial<Settings>) {
  Object.assign(state.settings, changes);
  listeners.forEach((listener) => listener());
}
