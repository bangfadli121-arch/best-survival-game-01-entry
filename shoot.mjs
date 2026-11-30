// Take Emberwood screenshots with Playwright (node module already on this VM).
// Usage: node shoot.mjs [port] — serves nothing itself; serve.ts must be running.
import { chromium } from '/home/hatch/workspace/tools/playwright/node_modules/playwright/index.mjs';

const port = process.argv[2] || '8080';
const shots = [
  { name: '1-cover.jpg', query: '?shot=cover&seed=7' },
  { name: '2-night.jpg', query: '?shot=night&seed=7' },
  { name: '3-build.jpg', query: '?shot=build&seed=7' },
  { name: '4-title.jpg', query: '?shot=title&seed=7' },
];
const outDir = new URL('./screenshots/', import.meta.url).pathname;

const browser = await chromium.launch({
  executablePath: `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

for (const shot of shots) {
  await page.goto(`http://localhost:${port}/${shot.query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 15000 });
  await page.waitForTimeout(250);
  const path = `${outDir}${shot.name}`;
  await page.screenshot({ path, type: 'jpeg', quality: 88 });
  console.log('shot', shot.name);
}
console.log('page errors:', errors.length ? errors.join(' | ') : 'none');
await browser.close();
