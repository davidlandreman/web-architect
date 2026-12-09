import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(
  path.resolve(process.cwd(), '../webnite/node_modules/playwright-core')
) as typeof import('playwright-core');

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP_URL = process.env.DEMO_URL || 'http://127.0.0.1:5174';
const OUT_DIR = path.resolve('screenshots');

async function main(): Promise<void> {
  await fs.mkdir(OUT_DIR, { recursive: true });

  console.log(`Launching Chrome WebGPU verification against ${APP_URL}...`);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: false,
    args: [
      '--enable-unsafe-webgpu',
      '--enable-features=Vulkan,UseSkiaRenderer',
      '--use-angle=metal',
      '--ignore-gpu-blocklist',
      '--window-size=1280,760',
    ],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });

  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') {
      consoleErrors.push(text);
      console.error(`[browser console.error] ${text}`);
    } else if (text.includes('WebGPU') || text.includes('WGSL')) {
      console.log(`[browser ${msg.type()}] ${text}`);
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
    console.error(`[browser pageerror]`, err);
  });

  await page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForFunction(
    () => Boolean((window as any).__WEB_ARCHITECT_DEMO__?.isReady?.()),
    null,
    { timeout: 60_000 }
  );

  const snap = async (filename: string, settleMs = 700) => {
    await page.waitForTimeout(settleMs);
    const stats = await page.evaluate(() => (window as any).__WEB_ARCHITECT_DEMO__.getStats());
    const outPath = path.join(OUT_DIR, filename);
    await page.screenshot({ path: outPath });
    console.log(
      `Saved ${filename} | virtualized=${stats.webnite.virtualizedTriangles.toLocaleString()} tris | rendered=${stats.webnite.renderedTriangles.toLocaleString()} | drawCalls=${stats.webnite.drawCalls} | instances=${stats.building?.instanceCount}`
    );
  };

  // 1. 1900s Mixed-Use Brick Commercial (Chamfered Corner, Day)
  await snap('01-hist-commercial-day.png', 1000);

  // 2. 1900s Mixed-Use Brick Commercial (Night — Lit Windows & Interiors!)
  await page.evaluate(async () => {
    await (window as any).__WEB_ARCHITECT_DEMO__.setConfig({ nightFactor: 1.0 }, false);
  });
  await snap('02-hist-commercial-night.png', 700);

  // 3. Floor Cutaway Slicer showing interior partitions, core, blinds & thick wall reveals
  await page.evaluate(async () => {
    await (window as any).__WEB_ARCHITECT_DEMO__.setConfig(
      { nightFactor: 0.2, cutawayPercent: 48 },
      false
    );
    (window as any).__WEB_ARCHITECT_DEMO__.setCamera([24, 28, 24], [0, 8, 0]);
  });
  await snap('03-floor-cutaway.png', 700);

  // 4. Modern Curtain-Wall Office Tower (L-Shape + Setback Rooftop Deck, Dusk)
  await page.evaluate(async () => {
    await (window as any).__WEB_ARCHITECT_DEMO__.setConfig(
      {
        presetId: 'modern_commercial_tower',
        shape: 'l_shape',
        cutawayPercent: 100,
        nightFactor: 0.72,
      },
      true
    );
  });
  await snap('04-modern-tower-dusk.png', 900);

  // 5. 1890s Mansard Residential Block (U-Shape Courtyard + Mansard Roof + Dormers, Day)
  await page.evaluate(async () => {
    await (window as any).__WEB_ARCHITECT_DEMO__.setConfig(
      {
        presetId: 'historical_residential_mansard',
        shape: 'u_courtyard',
        cutawayPercent: 100,
        nightFactor: 0.0,
      },
      true
    );
  });
  await snap('05-mansard-courtyard-day.png', 900);

  // 6. Modern Residential Mid-Rise with Rooftop Amenity Deck & Loggias + Webnite Clusters Viz
  await page.evaluate(async () => {
    await (window as any).__WEB_ARCHITECT_DEMO__.setConfig(
      {
        presetId: 'modern_residential_midrise',
        shape: 'rectangle',
        cutawayPercent: 100,
        nightFactor: 0.0,
        vizMode: 'clusters',
      },
      true
    );
  });
  await snap('06-modern-deck-clusters.png', 800);

  await browser.close();

  if (consoleErrors.length > 0 || pageErrors.length > 0) {
    console.error('Verification failed with browser errors:', { consoleErrors, pageErrors });
    process.exit(1);
  }
  console.log('\nAll 6 WebGPU verification captures succeeded with 0 console/page errors!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
