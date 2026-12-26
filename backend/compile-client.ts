// Sends work to compile-process.ts, and restarts it if it crashes or never finishes.
import { utilityProcess, type UtilityProcess } from 'electron';
import type { Answer, Job } from './compile-process.ts';

const TIMEOUT = 30_000;

export class CompileClient {
  private readonly script: string;
  private readonly assets: string;
  private child: UtilityProcess | null = null;
  private lastId = 0;
  private readonly waiting = new Map<number, (answer: Answer) => void>();

  constructor(script: string, assets: string) { this.script = script; this.assets = assets; }

  get busy() { return this.waiting.size; }

  /** Until it is needed again. */
  close() { this.stop('The typesetter was closed'); }

  run<T>(kind: Job['kind'], request: Job['request']): Promise<T> {
    const child = this.child ?? this.start();
    const id = ++this.lastId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop('Typesetting took too long. Is there an endless loop in a Typst or LaTeX block?'), TIMEOUT);
      this.waiting.set(id, ({ result, error }) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        if (error === undefined) resolve(result as T);
        else reject(new Error(error));
      });
      child.postMessage({ id, kind, request } as Job);
    });
  }

  private start(): UtilityProcess {
    const child = utilityProcess.fork(this.script, [], { env: { ...process.env, KERN_ASSETS: this.assets }, serviceName: 'Kern typesetter' });
    child.on('message', (answer: Answer) => this.waiting.get(answer.id)?.(answer));
    child.on('exit', () => { if (this.child === child) this.stop('The typesetter stopped unexpectedly. Try again.'); });
    this.child = child;
    return child;
  }

  private stop(reason: string) {
    const child = this.child;
    this.child = null; // the next job starts a new one
    child?.kill();
    for (const [id, finish] of [...this.waiting]) finish({ id, error: reason });
  }
}

const IDLE = 20_000;

/** Several processes for work that comes in many pieces. Those with nothing to do for a while are closed. */
export class CompilePool {
  private readonly clients: CompileClient[];
  private idle: ReturnType<typeof setTimeout> | undefined;

  constructor(script: string, assets: string, size: number) { this.clients = Array.from({ length: size }, () => new CompileClient(script, assets)); }

  async run<T>(kind: Job['kind'], request: Job['request']): Promise<T> {
    clearTimeout(this.idle);
    // The first that is free, so that no more are started than needed.
    const client = this.clients.reduce((best, one) => (one.busy < best.busy ? one : best));
    try { return await client.run<T>(kind, request); } finally {
      if (this.clients.every(({ busy }) => !busy)) {
        clearTimeout(this.idle);
        this.idle = setTimeout(() => { for (const one of this.clients) one.close(); }, IDLE);
        this.idle.unref();
      }
    }
  }
}
