// Builds everything into dist/. `node build.ts --dev` instead runs the app with hot reload of the editor.
import { spawn } from 'node:child_process';
import electron from 'electron';
import { build, createServer } from 'vite';

/** All that is not built in. The app has only these: see electron-builder.yml. */
const external = [/^node:/, 'electron', '@myriaddreamin/typst-ts-node-compiler'];
const isExternal = (name: string) => external.some((one) => (typeof one === 'string' ? one === name : one.test(name)));
const backend = (input: Record<string, string>, format: 'es' | 'cjs', extension: string) => build({
  configFile: false, logLevel: 'warn', publicDir: false,
  ssr: { noExternal: true },
  plugins: [{
    name: 'nothing-missing',
    generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        const missing = [...file.imports, ...file.dynamicImports].filter((name) => !(name in bundle) && !isExternal(name));
        if (missing.length) this.error(`${file.fileName} needs ${missing.join(', ')}, which the installed app does not have`);
      }
    },
  }],
  build: {
    ssr: true, target: 'node24', outDir: 'dist/backend', emptyOutDir: false, minify: false,
    rollupOptions: { input, external, output: { format, entryFileNames: `[name].${extension}` } },
  },
});

await backend({ main: 'backend/main.ts', 'compile-process': 'backend/compile-process.ts' }, 'es', 'js');
await backend({ preload: 'backend/preload.ts' }, 'cjs', 'cjs'); // sandboxed preloads must be CommonJS

if (process.argv.includes('--dev')) {
  const server = await createServer();
  await server.listen();
  const app = spawn(electron as unknown as string, ['.'], { stdio: 'inherit', env: { ...process.env, KERN_DEV_URL: server.resolvedUrls!.local[0] } });
  app.on('exit', () => void server.close().then(() => process.exit()));
} else await build({ logLevel: 'warn' });
