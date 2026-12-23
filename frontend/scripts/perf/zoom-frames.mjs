// Frame times and main-thread hot spots of a Ctrl+wheel zoom glide in the viewer.
//
//   npx vite build --mode studio --outDir <dir> && npx vite preview --mode studio --outDir <dir>
//   node scripts/perf/zoom-frames.mjs http://localhost:4173 <file.pdf> [pageIndex] [toolId]
//
// A tool id (pdfTextEditor, formFill, redact...) opens that tool first, so its page layer zooms too.
// Profile a production build: the dev build renders twice under StrictMode and runs React's dev
// checks, which roughly doubles every React cost. Runs the installed Edge, the engine WebView2
// uses. A smooth glide has p90 near 16.7 ms and no long tasks.
import { chromium } from "playwright";

const [url, pdf, pageArg = "1", toolId] = process.argv.slice(2);
if (!url || !pdf) {
  console.error(
    "usage: node scripts/perf/zoom-frames.mjs <viewer url> <pdf> [pageIndex] [toolId]",
  );
  process.exit(2);
}
const pageIndex = Number(pageArg);

const browser = await chromium.launch({ headless: true, channel: "msedge" });
const page = await browser.newPage({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: 1.5,
});
await page.goto(url);
await page.waitForSelector('input[type="file"]', {
  state: "attached",
  timeout: 240_000,
});
await page.locator('input[type="file"]').first().setInputFiles(pdf);
await page.waitForSelector(`[data-page-index="${pageIndex}"]`, {
  timeout: 120_000,
});
await page.waitForTimeout(4000);
await page.evaluate((index) => {
  const target = document.querySelector(`[data-page-index="${index}"]`);
  const viewport = document.querySelector("[data-viewer-viewport]");
  viewport.scrollTop +=
    target.getBoundingClientRect().top -
    viewport.getBoundingClientRect().top +
    40;
}, pageIndex);
await page.waitForTimeout(3000);
if (toolId) {
  await page
    .getByRole("button", { name: "Editor", exact: true })
    .first()
    .click();
  await page.locator(`[data-tour="tool-button-${toolId}"]`).first().click();
  if (toolId === "pdfTextEditor")
    await page.waitForSelector("[data-run-id]", { timeout: 60_000 });
  await page.waitForTimeout(4000);
}
const box = await (await page.$("[data-viewer-viewport]")).boundingBox();
await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.5);

const cdp = await page.context().newCDPSession(page);
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 200 });

async function glide(direction, notches) {
  await page.evaluate(() => {
    const probe = (window.__zoomProbe = {
      frames: [],
      long: [],
      running: true,
    });
    let last = performance.now();
    const tick = (time) => {
      probe.frames.push(time - last);
      last = time;
      if (probe.running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    probe.observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) probe.long.push(entry.duration);
    });
    probe.observer.observe({ entryTypes: ["longtask"] });
  });
  await page.keyboard.down("Control");
  for (let i = 0; i < notches; i++) {
    await page.mouse.wheel(0, direction * 100);
    await page.waitForTimeout(40);
  }
  await page.keyboard.up("Control");
  await page.waitForTimeout(1200);
  return page.evaluate(() => {
    const probe = window.__zoomProbe;
    probe.running = false;
    probe.observer.disconnect();
    const frames = probe.frames.slice(1).sort((a, b) => a - b);
    const at = (q) =>
      frames[Math.min(frames.length - 1, Math.floor(q * frames.length))];
    return {
      frames: frames.length,
      p50: +at(0.5).toFixed(1),
      p90: +at(0.9).toFixed(1),
      max: +frames[frames.length - 1].toFixed(1),
      longTasks: probe.long.length,
      longTaskMs: Math.round(probe.long.reduce((a, b) => a + b, 0)),
    };
  });
}

await cdp.send("Profiler.start");
const zoomIn = await glide(-1, 12);
const zoomOut = await glide(1, 12);
const { profile } = await cdp.send("Profiler.stop");
await browser.close();

const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
const selfMs = new Map();
profile.samples.forEach((id, i) => {
  const { functionName, url: source, lineNumber } = nodes.get(id).callFrame;
  const key = `${functionName || "(anonymous)"} ${source.split("/").pop()}:${lineNumber + 1}`;
  selfMs.set(key, (selfMs.get(key) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
});
console.log(JSON.stringify({ zoomIn, zoomOut }, null, 1));
console.log("Main-thread self time during both glides:");
for (const [key, ms] of [...selfMs].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
  console.log(`${ms.toFixed(0).padStart(7)} ms  ${key}`);
}
