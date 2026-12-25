// The only bridge between the page and the computer.
import { contextBridge, ipcRenderer } from 'electron';
import type { Desktop } from '../shared/app.ts';

const desktop: Desktop = {
  compile: (request) => ipcRenderer.invoke('compile', request),
  exportDocument: (request, format, suggestedName) => ipcRenderer.invoke('export', request, format, suggestedName),
  open: (recentPath) => ipcRenderer.invoke('open', recentPath),
  openTour: () => ipcRenderer.invoke('open-tour'),
  recent: () => ipcRenderer.invoke('recent'),
  save: (request) => ipcRenderer.invoke('save', request),
  setState: (state) => ipcRenderer.send('state', state),
  ready: () => ipcRenderer.send('ready'),
  onOpenFile: (listener) => void ipcRenderer.on('open-file', (_, file) => listener(file)),
  onSaveAndClose: (listener) => void ipcRenderer.on('save-and-close', () => listener()),
  close: () => ipcRenderer.send('close'),
};
contextBridge.exposeInMainWorld('desktop', desktop);
