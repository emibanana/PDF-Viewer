// Drives the installed Linux app through WebDriver: open, measure, save, print, second launch.
// Needs a display, a session bus, WebKitWebDriver and xdotool; see
// .github/workflows/build-linux.yml. Usage: node smoke-test.mjs <app> <pdf> <output folder>
import { spawn, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inflateSync } from "node:zlib";

const [app, samplePdf, outDir] = process.argv.slice(2).map((arg) => resolve(arg));
const DRIVER = "http://127.0.0.1:4444";
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
mkdirSync(outDir, { recursive: true });

// A home of its own: the test writes file associations and app settings.
const home = join(outDir, "home");
process.env.HOME = home;
for (const name of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"]) delete process.env[name];

const plan = join(outDir, "Plan é 1.pdf");
const second = join(outDir, "Second plan.pdf");
copyFileSync(samplePdf, plan);
copyFileSync(samplePdf, second);

// This app is the default for PDFs, so printing has to pass over it and pick the catcher.
const printed = join(outDir, "printed.pdf");
const catcher = join(outDir, "print-catcher.sh");
writeFileSync(catcher, `#!/bin/sh\ncp "$1" "${printed}"\n`, { mode: 0o755 });
const applications = join(home, ".local/share/applications");
mkdirSync(applications, { recursive: true });
mkdirSync(join(home, ".config"), { recursive: true });
writeFileSync(
  join(applications, "print-catcher.desktop"),
  `[Desktop Entry]\nType=Application\nName=Print catcher\nExec="${catcher}" %f\nMimeType=application/pdf;\n`,
);
writeFileSync(
  join(home, ".config/mimeapps.list"),
  "[Default Applications]\napplication/pdf=PDF Viewer.desktop\n[Added Associations]\napplication/pdf=print-catcher.desktop;\n",
);

async function call(method, path, body) {
  const response = await fetch(DRIVER + path, { method, body: body ? JSON.stringify(body) : undefined });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${value?.error} ${value?.message}`);
  return value;
}

async function until(what, check, timeoutMs = 30_000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`Timed out waiting for ${what}${last ? `: ${last.message}` : ""}`);
}

// Tauri only lets a driver control the webview when this variable is set.
const driver = spawn("WebKitWebDriver", ["--port=4444"], {
  stdio: "inherit",
  env: { ...process.env, TAURI_WEBVIEW_AUTOMATION: "true" },
});
let session;
const at = (path) => `/session/${session}${path}`;
const js = (script, ...args) => call("POST", at("/execute/sync"), { script, args });
const invoke = (command, args = {}) =>
  call("POST", at("/execute/async"), {
    script:
      "const done = arguments[2]; window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then((value) => done({ value }), (error) => done({ error: String(error) }));",
    args: [command, args],
  });
const find = (css) => call("POST", at("/element"), { using: "css selector", value: css });
const click = async (css) => call("POST", at(`/element/${(await find(css))[ELEMENT]}/click`), {});
const shot = async (name) =>
  writeFileSync(join(outDir, `${name}.png`), Buffer.from(await call("GET", at("/screenshot")), "base64"));
const keys = (...down) =>
  call("POST", at("/actions"), {
    actions: [
      {
        type: "key",
        id: "keyboard",
        actions: [
          ...down.map((value) => ({ type: "keyDown", value })),
          ...down.toReversed().map((value) => ({ type: "keyUp", value })),
        ],
      },
    ],
  });
const clickAt = (x, y) =>
  call("POST", at("/actions"), {
    actions: [
      {
        type: "pointer",
        id: "mouse",
        parameters: { pointerType: "mouse" },
        actions: [
          { type: "pointerMove", duration: 100, x: Math.round(x), y: Math.round(y) },
          { type: "pointerDown", button: 0 },
          { type: "pointerUp", button: 0 },
        ],
      },
    ],
  });
const windowCount = () => {
  try {
    return execFileSync("xdotool", ["search", "--onlyvisible", "--name", "PDF Viewer"]).toString().trim().split("\n").length;
  } catch {
    return 0; // xdotool exits 1 when nothing matches
  }
};

/** The PDF's text with its compressed streams opened, so a dictionary in an object stream is seen. */
function pdfText(path) {
  const bytes = readFileSync(path);
  const raw = bytes.toString("latin1");
  const parts = [raw];
  for (const match of raw.matchAll(/stream\r?\n/g)) {
    if (raw.slice(match.index - 3, match.index) === "end") continue;
    try {
      parts.push(inflateSync(bytes.subarray(match.index + match[0].length), { finishFlush: 2 }).toString("latin1"));
    } catch {
      // Not a deflate stream.
    }
  }
  return parts.join("\n");
}

const results = [];
async function step(name, run) {
  const detail = await run();
  results.push(name);
  console.log(`ok - ${name}${detail ? ` (${detail})` : ""}`);
}

let failure;
try {
  await until("WebKitWebDriver", async () => (await fetch(`${DRIVER}/status`)).ok);
  ({ sessionId: session } = await call("POST", "/session", {
    capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: app, args: [plan] } } },
  }));

  await step("opens the PDF given on the command line", async () => {
    await until("the first page", () =>
      js(
        "const page = document.querySelector('[data-page-index=\"0\"]'); return !!page && [...page.querySelectorAll('img, canvas')].some((el) => (el.naturalWidth ?? el.width) > 0);",
      ),
    );
    await until("the page picture on screen", () =>
      js("const r = document.querySelector('[data-page-index=\"0\"]').getBoundingClientRect(); return r.width > 100 && r.top < innerHeight;"),
    );
    await shot("1-open");
  });

  await step("host reports Linux and finds the system fonts", async () => {
    const os = await invoke("get_desktop_os");
    if (os.value !== "linux") throw new Error(`desktop OS is ${JSON.stringify(os)}`);
    const fonts = await invoke("list_installed_fonts");
    if (!fonts.value?.length) throw new Error(`no fonts: ${JSON.stringify(fonts).slice(0, 200)}`);
    return `${fonts.value.length} font faces`;
  });

  await step("sets the page scale to 1:100", async () => {
    await keys("\uE008", "l");
    const input = await until("the scale field", () =>
      find('[data-testid="markups-page-scale"] input[placeholder="100"]'),
    );
    await call("POST", at(`/element/${input[ELEMENT]}/clear`), {});
    await call("POST", at(`/element/${input[ELEMENT]}/value`), { text: "100" });
    await click('[data-testid="markups-scale-set"]');
    return until("the scale label", async () => {
      const label = await js("return document.querySelector('[data-testid=\"markups-page-scale-label\"]').textContent;");
      return /1:100/.test(label) && label;
    });
  });

  /** Clicks points given as fractions of the visible part of page 1. */
  const clickPage = async (...points) => {
    const [left, top, width, height] = await js(
      "const r = document.querySelector('[data-page-index=\"0\"]').getBoundingClientRect(); return [r.left, Math.max(r.top, 0), r.width, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)];",
    );
    for (const [x, y] of points) await clickAt(left + width * x, top + height * y);
  };

  await step("measures a length with two clicks", async () => {
    await clickPage([0.25, 0.2], [0.65, 0.2]);
    const caption = await until("the measured value", () =>
      js("return document.querySelector('[data-testid=\"dimension-annotation\"]')?.textContent;"),
    );
    await shot("2-measure");
    if (!/\d+\.\d+ m/.test(caption)) throw new Error(`unexpected value: ${caption}`);
    return caption;
  });

  await step("measures an area", async () => {
    await keys("\uE008", "a");
    await clickPage([0.25, 0.35], [0.6, 0.35], [0.6, 0.6], [0.25, 0.6]);
    await keys("\uE007");
    const label = await until("the measured area", () =>
      js(
        "return [...document.querySelectorAll('[data-testid=\"measure-label\"], [data-testid=\"measure-caption\"]')].map((el) => el.textContent).find((text) => /\\d+\\.\\d+ (sq m|m²)/.test(text));",
      ),
    );
    await shot("3-area");
    return label;
  });

  await step("saves the measurements into the same file", async () => {
    await click('[data-testid="reader-save"]');
    await until("the saved file", () => pdfText(plan).includes("/Measure"));
    const leftovers = readdirSync(outDir).filter((name) => name.endsWith(".tmp"));
    if (leftovers.length) throw new Error(`temp files left: ${leftovers}`);
  });

  await step("prints through another app, not itself", async () => {
    await keys("\uE009", "p");
    await until("the printed copy", () => existsSync(printed) && readFileSync(printed).subarray(0, 5).toString() === "%PDF-");
  });

  await step("a second launch opens its file in a new window of the same app", async () => {
    const before = windowCount();
    execFileSync(app, [second], { timeout: 20_000 });
    await until("the second window", () => windowCount() > before);
    return `${before} -> ${windowCount()} windows`;
  });
} catch (error) {
  failure = error;
  console.error(`FAILED after ${results.length} steps: ${error.message}`);
  if (session) {
    await shot("failure").catch(() => {});
    const logs = await invoke("get_app_logs").catch(() => null);
    console.error(JSON.stringify(logs)?.slice(0, 4000));
  }
} finally {
  if (session) await call("DELETE", at("")).catch(() => {});
  driver.kill();
}
process.exit(failure ? 1 : 0);
