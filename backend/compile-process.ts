// Runs the compilers in a process of its own (started by compile-client.ts), so that a heavy
// document cannot freeze the window.
import { join } from 'node:path';
import type { CompileRequest, LatexRequest } from '../shared/app.ts';
import { ASSETS, exportDocument } from './compiler.ts';
import { LatexEngine } from './latex/engine.ts';
import { compilePages } from './pages.ts';

export type Job = { id: number } & (
  | { kind: 'compile' | 'pdf' | 'svg'; request: CompileRequest }
  | { kind: 'latex'; request: LatexRequest });
export interface Answer { id: number; result?: unknown; error?: string }

const latex = new LatexEngine(join(ASSETS, 'latex'), join(ASSETS, 'fonts/DavidLibre-Regular.ttf'));

process.parentPort.on('message', async ({ data }: { data: Job }) => {
  const answer: Answer = { id: data.id };
  try {
    answer.result = data.kind === 'compile' ? compilePages(data.request)
      : data.kind === 'latex' ? await latex.render(data.request)
        : exportDocument(data.request, data.kind);
  } catch (error) {
    answer.error = error instanceof Error ? error.message : String(error);
  }
  process.parentPort.postMessage(answer);
});
