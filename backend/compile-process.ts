// Runs the compiler in a process of its own (started by compile-client.ts), so that a heavy
// document cannot freeze the window.
import type { CompileRequest } from '../shared/app.ts';
import { compile, exportDocument } from './compiler.ts';

export interface Job { id: number; kind: 'compile' | 'pdf' | 'svg'; request: CompileRequest }
export interface Answer { id: number; result?: unknown; error?: string }

process.parentPort.on('message', ({ data }: { data: Job }) => {
  const answer: Answer = { id: data.id };
  try {
    answer.result = data.kind === 'compile' ? compile(data.request) : exportDocument(data.request, data.kind);
  } catch (error) {
    answer.error = error instanceof Error ? error.message : String(error);
  }
  process.parentPort.postMessage(answer);
});
