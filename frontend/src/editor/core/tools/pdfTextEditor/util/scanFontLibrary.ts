import { getFontBaseUrl } from "@editor/services/fontBaseUrl";
import {
  faceStyleFlags,
  retryLocalFonts,
  loadLocalFontBytes,
  loadedLocalFonts,
  normaliseName,
  pickLocalFontFace,
  registerFontBytes,
} from "@editor/tools/pdfTextEditor/util/localFonts";
import { localFontPermission } from "@editor/tools/pdfTextEditor/util/localFontSource";
import {
  embeddingForbidden,
  hasTrueTypeOutlines,
  parseFontMetrics,
  type FaceKind,
  type FontMetrics,
} from "@editor/tools/pdfTextEditor/util/fontMetrics";
import { encodesInBase14 } from "@editor/tools/pdfTextEditor/util/fontFamily";
import { getExternalFontBytes } from "@editor/tools/pdfTextEditor/util/externalFonts";
import { visibleCodePoints } from "@editor/tools/pdfTextEditor/util/deviceFontEmbed";

type FaceSource = "base14" | "bundled" | "device";

export interface Face {
  label: string;
  family: string;
  bold: string;
  cap: number;
  asc: number;
  xh: number;
  kind: FaceKind;
  source: FaceSource;
  metrics?: Map<string, FontMetrics>;
  twin?: Face;
}

export const HELVETICA: Face = {
  label: "Helvetica / Arial",
  family: "Helvetica",
  bold: "Helvetica-Bold",
  cap: 718,
  asc: 718,
  xh: 523,
  kind: "sans",
  source: "base14",
};
export const TIMES: Face = {
  label: "Times",
  family: "Times-Roman",
  bold: "Times-Bold",
  cap: 662,
  asc: 683,
  xh: 450,
  kind: "serif",
  source: "base14",
};
export const COURIER: Face = {
  label: "Courier",
  family: "Courier",
  bold: "Courier-Bold",
  cap: 562,
  asc: 629,
  xh: 426,
  kind: "mono",
  source: "base14",
};
export const BASE14_FACES: Face[] = [HELVETICA, TIMES, COURIER];

type BundledScanFont = Pick<Face, "label" | "family" | "bold" | "twin"> & {
  files: [regular: string, bold?: string];
};

export const BUNDLED_SCAN_FONTS: Array<
  BundledScanFont & { files: [regular: string, bold: string] }
> = [
  {
    label: "Calibri (Carlito)",
    family: "Carlito",
    bold: "Carlito Bold",
    files: ["Carlito-Regular.ttf", "Carlito-Bold.ttf"],
  },
  {
    label: "Cambria (Caladea)",
    family: "Caladea",
    bold: "Caladea Bold",
    files: ["Caladea-Regular.ttf", "Caladea-Bold.ttf"],
  },
  {
    label: "DejaVu Sans",
    family: "DejaVu Sans",
    bold: "DejaVu Sans Bold",
    files: ["DejaVuSans.ttf", "DejaVuSans-Bold.ttf"],
  },
  {
    label: "DejaVu Serif",
    family: "DejaVu Serif",
    bold: "DejaVu Serif Bold",
    files: ["DejaVuSerif.ttf", "DejaVuSerif-Bold.ttf"],
  },
];

const DEVICE_TEXT_FAMILIES = [
  "Arial",
  "Arial Narrow",
  "Aptos",
  "Book Antiqua",
  "Bookman Old Style",
  "Calibri",
  "Cambria",
  "Candara",
  "Century Gothic",
  "Century Schoolbook",
  "Consolas",
  "Constantia",
  "Corbel",
  "Courier New",
  "Franklin Gothic Book",
  "Garamond",
  "EB Garamond",
  "Georgia",
  "Gill Sans MT",
  "Lato",
  "Lucida Console",
  "Lucida Sans",
  "Noto Sans",
  "Noto Serif",
  "Open Sans",
  "Palatino Linotype",
  "Roboto",
  "Segoe UI",
  "Source Sans Pro",
  "Tahoma",
  "Times New Roman",
  "Trebuchet MS",
  "Verdana",
  "American Typewriter",
  "Arial Black",
  "Avenir",
  "Avenir Next",
  "Baskerville",
  "Bodoni 72",
  "Cochin",
  "Comic Sans MS",
  "Copperplate",
  "Didot",
  "Futura",
  "Gill Sans",
  "Helvetica",
  "Helvetica Neue",
  "Hoefler Text",
  "Impact",
  "Optima",
  "Palatino",
  "Rockwell",
];

export type Script =
  | "greekCyrillic"
  | "hangul"
  | "kana"
  | "han"
  | "arabic"
  | "hebrew"
  | "thai"
  | "devanagari"
  | "malayalam"
  | "tibetan";

interface ScriptFonts {
  script: Script;
  chars: RegExp;
  /** Installed families that draw the script, tried in order. */
  device: string[];
  /** Faces shipped in `public/fonts`, so the script is drawable on a PC with none installed. */
  bundled?: BundledScanFont[];
}

const SCRIPTS: ScriptFonts[] = [
  {
    script: "greekCyrillic",
    chars: /[\u0370-\u03ff\u0400-\u04ff]/,
    device: [],
    bundled: [
      {
        label: "Arial (Liberation Sans)",
        family: "Liberation Sans",
        bold: "Liberation Sans Bold",
        files: ["LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf"],
        twin: HELVETICA,
      },
      {
        label: "Times New Roman (Liberation Serif)",
        family: "Liberation Serif",
        bold: "Liberation Serif Bold",
        files: ["LiberationSerif-Regular.ttf", "LiberationSerif-Bold.ttf"],
        twin: TIMES,
      },
      {
        label: "Courier New (Liberation Mono)",
        family: "Liberation Mono",
        bold: "Liberation Mono Bold",
        files: ["LiberationMono-Regular.ttf", "LiberationMono-Bold.ttf"],
        twin: COURIER,
      },
    ],
  },
  {
    script: "hangul",
    chars: /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/,
    device: [
      "Malgun Gothic",
      "AppleGothic",
      "Gulim",
      "Dotum",
      "Batang",
      "NanumGothic",
      "Noto Sans KR",
      "UnDotum",
    ],
  },
  {
    script: "kana",
    chars: /[\u3040-\u30ff]/,
    device: [
      "Yu Gothic",
      "Meiryo",
      "MS Gothic",
      "MS PGothic",
      "MS Mincho",
      "Osaka",
      "Noto Sans JP",
      "TakaoGothic",
    ],
  },
  {
    script: "han",
    chars: /[\u3400-\u4dbf\u4e00-\u9fff]/,
    device: [
      "Microsoft YaHei",
      "SimSun",
      "SimHei",
      "Microsoft JhengHei",
      "PMingLiU",
      "MingLiU",
      "Heiti SC",
      "Heiti TC",
      "STHeiti",
      "Noto Sans SC",
      "Noto Sans TC",
      "WenQuanYi Micro Hei",
      "AR PL UMing CN",
      // Japanese and Korean fonts draw most Han characters too, so a PC with only those still covers the text.
      "Yu Gothic",
      "Meiryo",
      "MS Gothic",
      "Malgun Gothic",
    ],
  },
  {
    script: "arabic",
    chars: /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/,
    device: ["Noto Naskh Arabic", "Geeza Pro", "Segoe UI"],
    bundled: [
      {
        label: "Noto Sans Arabic",
        family: "Noto Sans Arabic",
        bold: "Noto Sans Arabic",
        files: ["NotoSansArabic-Regular.ttf"],
      },
    ],
  },
  {
    script: "hebrew",
    chars: /[\u0590-\u05ff]/,
    device: ["Noto Sans Hebrew", "Arial Hebrew", "David"],
    bundled: [
      {
        label: "Noto Sans Hebrew",
        family: "Noto Sans Hebrew",
        bold: "Noto Sans Hebrew",
        files: ["NotoSansHebrew-Regular.ttf"],
      },
    ],
  },
  {
    script: "thai",
    chars: /[\u0e00-\u0e7f]/,
    device: ["Noto Sans Thai", "Tahoma", "Leelawadee UI", "Thonburi"],
    bundled: [
      {
        label: "Noto Sans Thai",
        family: "Noto Sans Thai",
        bold: "Noto Sans Thai",
        files: ["NotoSansThai-Regular.ttf"],
      },
    ],
  },
  {
    script: "devanagari",
    chars: /[\u0900-\u097f]/,
    device: ["Noto Sans Devanagari", "Mangal", "Kohinoor Devanagari"],
  },
  {
    script: "malayalam",
    chars: /[\u0d00-\u0d7f]/,
    device: ["Noto Sans Malayalam", "Kartika"],
  },
  {
    script: "tibetan",
    chars: /[\u0f00-\u0fff]/,
    device: ["Noto Serif Tibetan", "Microsoft Himalaya"],
  },
];

const COVERAGE = 0.9;

export function faceCovers(face: Face, text: string): boolean {
  const advances = face.metrics?.get(face.family)?.advances;
  const codePoints = visibleCodePoints(text);
  const drawable = codePoints.filter((cp) =>
    advances ? advances.has(cp) : encodesInBase14(cp),
  ).length;
  return drawable >= codePoints.length * COVERAGE;
}

export function candidateFaces(text: string): Face[] {
  return scanFaces().filter(
    (face) =>
      faceCovers(face, text) && !(face.twin && faceCovers(face.twin, text)),
  );
}

const DEVICE_TEXT_SCRIPTS =
  /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u;

export function deviceFontsCouldCover(text: string): boolean {
  for (const ch of text) {
    if (!/\p{L}/u.test(ch) || DEVICE_TEXT_SCRIPTS.test(ch)) continue;
    if (!SCRIPTS.some((s) => s.device.length > 0 && s.chars.test(ch)))
      return false;
  }
  return true;
}

export function scanScriptsOf(text: string): Script[] {
  return SCRIPTS.filter((s) => s.chars.test(text)).map((s) => s.script);
}

function faceHas(face: Face, codePoint: number): boolean {
  return face.metrics?.get(face.family)?.advances.has(codePoint) ?? false;
}

function scriptFaceCovering(codePoint: number): Face | undefined {
  return [...scriptFaces, ...device].find(
    (face) =>
      faceHas(face, codePoint) && getExternalFontBytes(face.family) !== null,
  );
}

/** A loaded script face whose embeddable bytes draw every visible character of `text`, or null. */
export function scriptFaceFamilyFor(text: string): string | null {
  const codePoints = visibleCodePoints(text);
  if (codePoints.length === 0) return null;
  const face = scriptFaceCovering(codePoints[0]);
  return face && codePoints.every((cp) => faceHas(face, cp))
    ? face.family
    : null;
}

/** True when every visible character of `text` has a loaded script face to draw it. */
export function scriptFacesCover(text: string): boolean {
  return visibleCodePoints(text).every((cp) => !!scriptFaceCovering(cp));
}

let undrawnText = "";

/** Record text an emit had to drop for want of a font of its script, and start loading that script's fonts. */
export function noteUndrawnScriptText(text: string): void {
  const scripts = scanScriptsOf(text);
  if (scripts.length === 0) return;
  undrawnText += text;
  void loadScriptScanFaces(scripts).catch(() => undefined);
}

/** The text recorded by {@link noteUndrawnScriptText} since the last take. */
export function takeUndrawnScriptText(): string {
  const text = undrawnText;
  undrawnText = "";
  return text;
}

let bundled: Face[] = [];
let scriptFaces: Face[] = [];
const neededScripts = new Set<Script>();
const scriptJobs = new Map<Script, Promise<void>>();
let device: Face[] = [];
let deviceRead = false;
const deviceFamiliesRead = new Set<string>();
let bundledJob: Promise<void> | null = null;
let deviceJob: Promise<number> | null = null;
let generation = 0;
const listeners = new Set<() => void>();

function notify(): void {
  generation++;
  for (const listener of [...listeners]) listener();
}

export function subscribeScanFaces(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function scanFacesGeneration(): number {
  return generation;
}

const generationAtRanking = new WeakMap<object, number>();

export function noteRankedWithCurrentFaces(ranked: object): void {
  generationAtRanking.set(ranked, generation);
}

export function rankedWithCurrentFaces(ranked: object): boolean {
  return generationAtRanking.get(ranked) === generation;
}

export function scanFaces(): Face[] {
  return [...BASE14_FACES, ...bundled, ...scriptFaces, ...device];
}

/** CSS `font-family` list that draws a scan face by its family or bold name; give a bold name weight 700, as the regular family's CSS face carries the bold cut. */
export function scanFaceCssFamily(family: string): string {
  const face = scanFaces().find(
    (f) => f.family === family || f.bold === family,
  );
  const named = [...new Set([family, face?.family ?? family])]
    .map((name) => `"${name}", `)
    .join("");
  if (face?.kind === "serif")
    return `${named}"Liberation Serif", "Times New Roman", Times, serif`;
  if (face?.kind === "mono")
    return `${named}"Liberation Mono", "Courier New", Courier, monospace`;
  return `${named}"Liberation Sans", "Helvetica Neue", Helvetica, Arial, sans-serif`;
}

function hasFaceFor(family: string): boolean {
  const key = normaliseName(family);
  return scanFaces().some((face) => normaliseName(face.family) === key);
}

export function deviceScanFaceCount(): number | null {
  return deviceRead ? device.length : null;
}

type FaceSpec = Pick<Face, "label" | "family" | "bold" | "source" | "twin">;

function drawableMetrics(
  bytes: Uint8Array | null,
  weight: (variable: number) => boolean,
): FontMetrics | null {
  if (!bytes || embeddingForbidden(bytes) || !hasTrueTypeOutlines(bytes))
    return null;
  const metrics = parseFontMetrics(bytes);
  if (!metrics) return null;
  if (metrics.variableWeight !== null && !weight(metrics.variableWeight))
    return null;
  return metrics;
}

export function faceFromBytes(
  spec: FaceSpec,
  regular: Uint8Array,
  boldBytes: Uint8Array | null,
): Face | null {
  const regularMetrics = drawableMetrics(regular, (w) => w >= 300);
  if (!regularMetrics) return null;
  const metrics = new Map<string, FontMetrics>([[spec.family, regularMetrics]]);
  const boldMetrics = drawableMetrics(boldBytes, (w) => w >= 600);
  if (boldMetrics) metrics.set(spec.bold, boldMetrics);
  return {
    ...spec,
    bold: boldMetrics ? spec.bold : spec.family,
    cap: regularMetrics.cap,
    asc: regularMetrics.asc,
    xh: regularMetrics.xh,
    kind: regularMetrics.kind,
    metrics,
  };
}

type FontBytesLoader = (family: string) => Promise<Uint8Array | null>;

async function loadFace(
  spec: FaceSpec,
  load: FontBytesLoader,
  hasBold = true,
): Promise<Face | "unusable" | null> {
  const [regular, boldBytes] = await Promise.all([
    load(spec.family),
    hasBold ? load(spec.bold) : Promise.resolve(null),
  ]);
  if (!regular) return null;
  return faceFromBytes(spec, regular, boldBytes) ?? "unusable";
}

const cssFacesAdded = new Set<string>();

async function addCssFace(
  family: string,
  bytes: Uint8Array,
  bold: boolean,
): Promise<void> {
  const key = `${family}|${bold}`;
  if (cssFacesAdded.has(key) || typeof FontFace === "undefined") return;
  const fonts = typeof document === "undefined" ? undefined : document.fonts;
  if (!fonts) return;
  cssFacesAdded.add(key);
  try {
    const face = new FontFace(family, bytes.slice().buffer, {
      weight: bold ? "700" : "400",
    });
    await face.load();
    fonts.add(face);
  } catch {
    cssFacesAdded.delete(key);
  }
}

export async function loadBundledFile(
  file: string,
  family: string,
  cssFamily: string,
  bold: boolean,
): Promise<Uint8Array | null> {
  try {
    const res = await fetch(`${getFontBaseUrl()}/${file}`);
    const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    if (!bytes || bytes.length === 0) return null;
    registerFontBytes(family, bytes);
    void addCssFace(cssFamily, bytes, bold);
    return bytes;
  } catch {
    return null;
  }
}

function bundledFontBytes(spec: BundledScanFont): FontBytesLoader {
  return async (family) => {
    const bold = family !== spec.family;
    const file = spec.files[bold ? 1 : 0];
    return file ? loadBundledFile(file, family, spec.family, bold) : null;
  };
}

function isFace(face: Face | "unusable" | null): face is Face {
  return face !== null && face !== "unusable";
}

export function loadBundledScanFaces(): Promise<void> {
  if (bundledJob) return bundledJob;
  let job: Promise<void> | null = null;
  job = (async () => {
    const faces = await Promise.all(
      BUNDLED_SCAN_FONTS.map((spec) =>
        loadFace(
          {
            label: spec.label,
            family: spec.family,
            bold: spec.bold,
            source: "bundled",
          },
          bundledFontBytes(spec),
          spec.files.length > 1,
        ),
      ),
    );
    if (bundledJob !== job) return;
    bundled = faces.filter(isFace);
    if (faces.includes(null)) bundledJob = null;
    notify();
  })();
  bundledJob = job;
  return job;
}

async function loadBundledScript(script: ScriptFonts): Promise<boolean> {
  for (const spec of script.bundled ?? []) {
    if (hasFaceFor(spec.family)) continue;
    const face = await loadFace(
      {
        label: spec.label,
        family: spec.family,
        bold: spec.bold,
        source: "bundled",
        twin: spec.twin,
      },
      bundledFontBytes(spec),
      spec.files.length > 1,
    );
    if (face === null) return false;
    if (face === "unusable") continue;
    scriptFaces = [...scriptFaces, face];
    notify();
  }
  return true;
}

export function loadScriptScanFaces(scripts: readonly Script[]): Promise<void> {
  const wanted = SCRIPTS.filter((s) => scripts.includes(s.script));
  for (const script of wanted) neededScripts.add(script.script);
  return Promise.all([
    ...wanted.map(scriptJob),
    loadDeviceScanFacesIfAllowed(),
  ]).then(() => undefined);
}

function scriptJob(script: ScriptFonts): Promise<void> {
  let job = scriptJobs.get(script.script);
  if (!job) {
    job = loadBundledScript(script)
      .catch(() => false)
      .then((settled) => {
        if (!settled && scriptJobs.get(script.script) === job)
          scriptJobs.delete(script.script);
      });
    scriptJobs.set(script.script, job);
  }
  return job;
}

export function _setBundledScanFacesForTests(faces: Face[]): void {
  bundled = faces;
  bundledJob = Promise.resolve();
  notify();
}

export function _resetScanFacesForTests(): void {
  undrawnText = "";
  bundled = [];
  scriptFaces = [];
  neededScripts.clear();
  scriptJobs.clear();
  device = [];
  deviceRead = false;
  deviceFamiliesRead.clear();
  bundledJob = null;
  deviceJob = null;
  cssFacesAdded.clear();
  notify();
}

// Null when reading the installed file failed, which a later read may not.
async function deviceFace(family: string): Promise<Face | "unusable" | null> {
  const fonts = loadedLocalFonts();
  if (!fonts) return null;
  const regularFace = pickLocalFontFace(fonts, family);
  if (!regularFace || regularFace.family.toLowerCase() !== family.toLowerCase())
    return "unusable";
  const bold = `${family} Bold`;
  const boldFace = pickLocalFontFace(fonts, bold);
  const face = await loadFace(
    { label: family, family, bold, source: "device" },
    loadLocalFontBytes,
    !!boldFace && faceStyleFlags(boldFace).bold,
  );
  return face;
}

function sameOutlines(a: Face, b: Face): boolean {
  const key = a.metrics?.get(a.family)?.outlines;
  return !!key && key === b.metrics?.get(b.family)?.outlines;
}

async function readDeviceFaces(
  families: string[],
  known: Face[],
): Promise<Face[]> {
  const faces = [...known];
  for (const family of families) {
    if (hasFaceFor(family)) {
      deviceFamiliesRead.add(family);
      continue;
    }
    const face = await deviceFace(family);
    if (face === null) continue;
    deviceFamiliesRead.add(family);
    if (isFace(face) && !faces.some((other) => sameOutlines(other, face)))
      faces.push(face);
  }
  return faces;
}

function unreadDeviceFamilies(): string[] {
  const families = [
    ...DEVICE_TEXT_FAMILIES,
    ...SCRIPTS.filter((s) => neededScripts.has(s.script)).flatMap(
      (s) => s.device,
    ),
  ];
  return [...new Set(families)].filter((f) => !deviceFamiliesRead.has(f));
}

/** Reads the installed fonts for Latin text and every script requested so far; a later call reads only the families a newly requested script adds. */
export function loadDeviceScanFaces(): Promise<number> {
  if (deviceJob && unreadDeviceFamilies().length === 0) return deviceJob;
  const previous = deviceJob;
  let job: Promise<number> | null = null;
  job = (async () => {
    await previous?.catch(() => undefined);
    const fonts = await retryLocalFonts();
    if (!fonts) {
      if (deviceJob === job) deviceJob = null;
      return device.length;
    }
    device = await readDeviceFaces(unreadDeviceFamilies(), device);
    deviceRead = true;
    notify();
    return device.length;
  })();
  deviceJob = job;
  return job;
}

/** Reads device fonts for scan matching only when that cannot prompt (granted earlier, or no permission needed); otherwise resolves at once. */
export async function loadDeviceScanFacesIfAllowed(): Promise<void> {
  if ((await localFontPermission()) === "granted") await loadDeviceScanFaces();
}
