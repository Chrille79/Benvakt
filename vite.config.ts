import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

/** Counts the commits, so that every version that is published gets a higher number by itself. */
const buildName = (isLocal: boolean) => {
  try {
    const git = (args: string) => execSync(`git ${args}`, { encoding: 'utf8' }).trim();
    const isChanged = git('status --porcelain --untracked-files=no') !== '';
    return `Bygge ${git('rev-list --count HEAD')} · ${isChanged ? 'lokala ändringar' : `${git('log -1 --format=%cs')}${isLocal ? ' · lokal' : ''}`}`;
  } catch {
    return 'Okänt bygge';
  }
};

export default defineConfig(({ command }) => ({
  // Written into the page every time it is loaded, so that it is right also when the server has been on for long
  plugins: [{ name: 'build-name', transformIndexHtml: (html) => html.replace('{{build}}', buildName(command === 'serve')) }],
  base: './', // Published in a subfolder
  server: { port: 5190, strictPort: true },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000, rollupOptions: { input: ['index.html', 'ljud.html'] } },
}));
