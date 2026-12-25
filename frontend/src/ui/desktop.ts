// The backend, as offered by backend/preload.ts.
import type { Desktop } from '../../../shared/app.ts';

const bridge = (globalThis as { desktop?: Desktop }).desktop;

/** Electron wraps errors as "Error invoking remote method 'x': Error: message"; only the message is for people. */
const plain = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => (...args: A): Promise<R> =>
  call(...args).catch((error: Error) => { throw new Error(error.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')); });

export const desktop = (bridge && {
  ...bridge,
  compile: plain(bridge.compile), exportDocument: plain(bridge.exportDocument), open: plain(bridge.open),
  openTour: plain(bridge.openTour), recent: plain(bridge.recent), save: plain(bridge.save),
}) as Desktop; // absent only in tests, which do not use it
