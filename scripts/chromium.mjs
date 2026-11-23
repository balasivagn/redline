import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export { chromium };

export function chromiumOptions() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH };
  }
  if (existsSync(chromium.executablePath())) return { channel: 'chromium' };
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  if (process.platform === 'darwin' && existsSync(cache)) {
    for (const build of readdirSync(cache).filter(n => /^chromium-\d+$/.test(n)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))) {
      const dir = join(cache, build, process.arch === 'arm64' ? 'chrome-mac-arm64' : 'chrome-mac-x64');
      if (!existsSync(dir)) continue;
      const app = readdirSync(dir).find(n => n.endsWith('.app'));
      if (app) return { executablePath: join(dir, app, 'Contents/MacOS', app.replace(/\.app$/, '')) };
    }
  }
  throw new Error('Install Playwright Chromium with npx playwright install chromium, or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.');
}
