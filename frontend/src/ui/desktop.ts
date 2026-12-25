// The backend, as offered by backend/preload.ts.
import type { Desktop } from '../../../shared/app.ts';

const bridge = (globalThis as { desktop?: Desktop }).desktop;

/** Electron wraps errors as "Error invoking remote method 'x': Error: message"; only the message is for people. */
const plain = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => (...args: A): Promise<R> =>
  call(...args).catch((error: Error) => { throw new Error(error.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')); });

export const desktop = (bridge && {
  ...bridge,
  compile: plain(bridge.compile), latex: plain(bridge.latex), exportDocument: plain(bridge.exportDocument), open: plain(bridge.open),
  openTour: plain(bridge.openTour), recent: plain(bridge.recent), save: plain(bridge.save),
  autosave: plain(bridge.autosave), finishRecovery: plain(bridge.finishRecovery), recoveries: plain(bridge.recoveries),
  openRecovery: plain(bridge.openRecovery), discardRecoveries: plain(bridge.discardRecoveries), showRecovery: plain(bridge.showRecovery),
  defaults: plain(bridge.defaults), setDefaults: plain(bridge.setDefaults),
}) as Desktop; // absent only in tests, which do not use it
