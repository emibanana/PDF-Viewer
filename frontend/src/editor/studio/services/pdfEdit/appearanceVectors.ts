/**
 * A reader for the simple appearance streams other programs write for annotations they draw
 * themselves (boxes, leader lines, arrowheads, lines of text), turning them into vector items the
 * viewer can draw as SVG: sharp at every zoom and free of the bitmap rendering PDFium would need.
 *
 * Understands paths (`m l c v y re h`, painted with `f F f* S s B B* b b* n`), colours
 * (`g G rg RG k K`, `sc SC scn SCN` with one, three or four components), line width, `q Q cm`, and
 * text (`BT ET Tf Tm Td TD T* TL Tr Tj TJ ' "`). Everything else (images, shadings, form XObjects,
 * clipping, transparency, dashes) is skipped, so the result is a faithful picture only of streams
 * that stay inside that set; callers keep the original annotation for anything richer.
 */

export interface Point {
  x: number;
  y: number;
}

export type Matrix = [number, number, number, number, number, number];

export interface VectorPath {
  kind: "path";
  /** SVG path data in the space the stream was drawn in, after `initial` and the stream's own `cm`. */
  d: string;
  fill: string | null;
  stroke: string | null;
  width: number;
}

export interface VectorText {
  kind: "text";
  text: string;
  /** The text rendering matrix (text space to output space), as the stream sets it. */
  matrix: Matrix;
  size: number;
  /** The font resource name the stream selected, such as `Helv`. */
  font: string;
  fill: string;
}

export type VectorItem = VectorPath | VectorText;

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** The matrix that applies `first`, then `second`. */
export function multiply(first: Matrix, second: Matrix): Matrix {
  const [a0, a1, a2, a3, a4, a5] = first;
  const [b0, b1, b2, b3, b4, b5] = second;
  return [
    a0 * b0 + a1 * b2,
    a0 * b1 + a1 * b3,
    a2 * b0 + a3 * b2,
    a2 * b1 + a3 * b3,
    a4 * b0 + a5 * b2 + b4,
    a4 * b1 + a5 * b3 + b5,
  ];
}

type Token = { type: "number"; value: number } | { type: "name"; value: string } | { type: "string"; value: string } | { type: "op"; value: string };

const WHITESPACE = /[\0\t\n\f\r ]/;
const DELIMITER = /[()<>[\]{}/%]/;

function decodeLiteral(source: string, start: number): { value: string; end: number } {
  let depth = 1;
  let out = "";
  let i = start + 1;
  while (i < source.length && depth > 0) {
    const char = source[i];
    if (char === "\\") {
      const next = source[i + 1];
      if (next >= "0" && next <= "7") {
        let octal = next;
        let j = i + 2;
        while (octal.length < 3 && source[j] >= "0" && source[j] <= "7") octal += source[j++];
        out += String.fromCharCode(parseInt(octal, 8) & 0xff);
        i = j;
        continue;
      }
      const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
      if (next === "\r" || next === "\n") i += next === "\r" && source[i + 2] === "\n" ? 3 : 2;
      else {
        out += escapes[next] ?? next ?? "";
        i += 2;
      }
      continue;
    }
    if (char === "(") depth++;
    else if (char === ")" && --depth === 0) return { value: out, end: i + 1 };
    out += char;
    i++;
  }
  return { value: out, end: i };
}

function* tokens(source: string): Generator<Token | "[" | "]"> {
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (WHITESPACE.test(char)) {
      i++;
    } else if (char === "%") {
      while (i < source.length && source[i] !== "\n" && source[i] !== "\r") i++;
    } else if (char === "(") {
      const { value, end } = decodeLiteral(source, i);
      yield { type: "string", value };
      i = end;
    } else if (char === "<" && source[i + 1] === "<") {
      let depth = 1;
      i += 2;
      while (i < source.length && depth > 0) {
        if (source.startsWith("<<", i)) {
          depth++;
          i += 2;
        } else if (source.startsWith(">>", i)) {
          depth--;
          i += 2;
        } else i++;
      }
    } else if (char === "<") {
      const end = source.indexOf(">", i);
      const hex = source.slice(i + 1, end < 0 ? source.length : end).replace(/\s+/g, "");
      let out = "";
      for (let j = 0; j < hex.length; j += 2) out += String.fromCharCode(parseInt(hex.slice(j, j + 2).padEnd(2, "0"), 16));
      yield { type: "string", value: out };
      i = end < 0 ? source.length : end + 1;
    } else if (char === "[" || char === "]") {
      yield char;
      i++;
    } else if (char === "/") {
      let j = i + 1;
      while (j < source.length && !WHITESPACE.test(source[j]) && !DELIMITER.test(source[j])) j++;
      yield { type: "name", value: source.slice(i + 1, j) };
      i = j;
    } else if (char === ">" || char === ")" || char === "{" || char === "}") {
      i++;
    } else {
      let j = i;
      while (j < source.length && !WHITESPACE.test(source[j]) && !DELIMITER.test(source[j])) j++;
      const word = source.slice(i, j);
      const number = Number(word);
      yield word !== "" && Number.isFinite(number) ? { type: "number", value: number } : { type: "op", value: word };
      i = j;
    }
  }
}

type Operand = number | string | { name: string } | Operand[];

const hex = (value: number) => Math.round(Math.min(Math.max(value, 0), 1) * 255).toString(16).padStart(2, "0");
const gray = (g: number) => `#${hex(g)}${hex(g)}${hex(g)}`;
const rgb = (r: number, g: number, b: number) => `#${hex(r)}${hex(g)}${hex(b)}`;
const cmyk = (c: number, m: number, y: number, k: number) => rgb((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));

function colourOf(operands: Operand[]): string | null {
  const values = operands.filter((operand): operand is number => typeof operand === "number");
  if (values.length === 1) return gray(values[0]);
  if (values.length === 3) return rgb(values[0], values[1], values[2]);
  if (values.length === 4) return cmyk(values[0], values[1], values[2], values[3]);
  return null;
}

const num = (value: number) => String(Number(value.toFixed(4)));

interface GraphicsState {
  ctm: Matrix;
  fill: string;
  stroke: string;
  width: number;
}

/**
 * The paths and text runs `content` draws, in painting order. `initial` is the matrix the stream
 * starts from: the appearance's `/Matrix` fitted to its annotation rectangle, and whatever turns
 * the page's space into the one the caller wants. Text matrices come out in that same space.
 */
export function parseAppearanceVectors(content: string, initial: Matrix = IDENTITY): VectorItem[] {
  const items: VectorItem[] = [];
  const stack: GraphicsState[] = [];
  let state: GraphicsState = { ctm: initial, fill: "#000000", stroke: "#000000", width: 1 };

  let segments: string[] = [];
  let current: Point | null = null;
  let start: Point | null = null;
  const place = (x: number, y: number): Point => {
    const [a, b, c, d, e, f] = state.ctm;
    return { x: a * x + c * y + e, y: b * x + d * y + f };
  };
  const at = (point: Point) => `${num(point.x)} ${num(point.y)}`;

  let textMatrix: Matrix = IDENTITY;
  let lineMatrix: Matrix = IDENTITY;
  let font = "";
  let size = 0;
  let leading = 0;
  let renderMode = 0;

  const paint = (fill: boolean, stroke: boolean, close: boolean) => {
    if (close && current) segments.push("Z");
    if (segments.length > 0 && (fill || stroke)) {
      items.push({
        kind: "path",
        d: segments.join(" "),
        fill: fill ? state.fill : null,
        stroke: stroke ? state.stroke : null,
        width: state.width,
      });
    }
    segments = [];
    current = null;
    start = null;
  };

  const show = (text: string) => {
    if (text !== "" && renderMode !== 3) {
      items.push({ kind: "text", text, matrix: multiply(textMatrix, state.ctm), size, font, fill: state.fill });
    }
    textMatrix = multiply([1, 0, 0, 1, text.length * size * 0.5, 0], textMatrix);
  };
  const nextLine = (tx: number, ty: number) => {
    lineMatrix = multiply([1, 0, 0, 1, tx, ty], lineMatrix);
    textMatrix = lineMatrix;
  };

  const operands: Operand[] = [];
  const arrays: Operand[][] = [];
  const numbers = () => operands.filter((operand): operand is number => typeof operand === "number");
  const strings = () => operands.filter((operand): operand is string => typeof operand === "string");

  const run = (op: string) => {
    const n = numbers();
    switch (op) {
      case "q":
        stack.push({ ...state });
        break;
      case "Q":
        state = stack.pop() ?? state;
        break;
      case "cm":
        if (n.length >= 6) state = { ...state, ctm: multiply(n.slice(0, 6) as Matrix, state.ctm) };
        break;
      case "w":
        if (n.length >= 1) state = { ...state, width: Math.abs(n[0] * Math.hypot(state.ctm[0], state.ctm[1])) || state.width };
        break;
      case "g":
      case "rg":
      case "k":
        state = { ...state, fill: colourOf(operands) ?? state.fill };
        break;
      case "G":
      case "RG":
      case "K":
        state = { ...state, stroke: colourOf(operands) ?? state.stroke };
        break;
      case "sc":
      case "scn":
        state = { ...state, fill: colourOf(operands) ?? state.fill };
        break;
      case "SC":
      case "SCN":
        state = { ...state, stroke: colourOf(operands) ?? state.stroke };
        break;
      case "m":
        if (n.length >= 2) {
          current = start = place(n[0], n[1]);
          segments.push(`M ${at(current)}`);
        }
        break;
      case "l":
        if (n.length >= 2 && current) {
          current = place(n[0], n[1]);
          segments.push(`L ${at(current)}`);
        }
        break;
      case "c":
      case "v":
      case "y":
        if (current) {
          const from = current;
          const points =
            op === "c" && n.length >= 6
              ? [place(n[0], n[1]), place(n[2], n[3]), place(n[4], n[5])]
              : op === "v" && n.length >= 4
                ? [from, place(n[0], n[1]), place(n[2], n[3])]
                : op === "y" && n.length >= 4
                  ? [place(n[0], n[1]), place(n[2], n[3]), place(n[2], n[3])]
                  : null;
          if (points) {
            current = points[2];
            segments.push(`C ${points.map(at).join(" ")}`);
          }
        }
        break;
      case "re":
        if (n.length >= 4) {
          const [x, y, w, h] = n;
          const corners = [place(x, y), place(x + w, y), place(x + w, y + h), place(x, y + h)];
          segments.push(`M ${at(corners[0])}`, ...corners.slice(1).map((corner) => `L ${at(corner)}`), "Z");
          current = start = corners[0];
        }
        break;
      case "h":
        if (current && start) {
          segments.push("Z");
          current = start;
        }
        break;
      case "f":
      case "F":
      case "f*":
        paint(true, false, false);
        break;
      case "S":
        paint(false, true, false);
        break;
      case "s":
        paint(false, true, true);
        break;
      case "B":
      case "B*":
        paint(true, true, false);
        break;
      case "b":
      case "b*":
        paint(true, true, true);
        break;
      case "n":
        paint(false, false, false);
        break;
      case "BT":
        textMatrix = lineMatrix = IDENTITY;
        renderMode = 0;
        break;
      case "Tf": {
        const name = operands.find((operand): operand is { name: string } => typeof operand === "object" && !Array.isArray(operand));
        if (name) font = name.name;
        if (n.length >= 1) size = n[n.length - 1];
        break;
      }
      case "TL":
        if (n.length >= 1) leading = n[0];
        break;
      case "Tr":
        if (n.length >= 1) renderMode = n[0];
        break;
      case "Tm":
        if (n.length >= 6) textMatrix = lineMatrix = n.slice(0, 6) as Matrix;
        break;
      case "Td":
        if (n.length >= 2) nextLine(n[0], n[1]);
        break;
      case "TD":
        if (n.length >= 2) {
          leading = -n[1];
          nextLine(n[0], n[1]);
        }
        break;
      case "T*":
        nextLine(0, -leading);
        break;
      case "Tj":
        show(strings()[0] ?? "");
        break;
      case "'":
        nextLine(0, -leading);
        show(strings()[0] ?? "");
        break;
      case '"':
        nextLine(0, -leading);
        show(strings()[0] ?? "");
        break;
      case "TJ": {
        const parts = arrays[arrays.length - 1] ?? [];
        let text = "";
        for (const part of parts) {
          if (typeof part === "string") text += part;
          else if (typeof part === "number" && part < -200) text += " ";
        }
        show(text);
        break;
      }
      default:
        break;
    }
  };

  let depth = 0;
  for (const token of tokens(content)) {
    if (token === "[") {
      depth++;
      arrays.push([]);
    } else if (token === "]") {
      depth = Math.max(0, depth - 1);
      const finished = arrays[arrays.length - 1] ?? [];
      operands.push(finished);
    } else if (depth > 0) {
      const open = arrays[arrays.length - 1];
      if (token.type === "number" || token.type === "string") open.push(token.value);
    } else if (token.type === "op") {
      run(token.value);
      operands.length = 0;
      arrays.length = 0;
    } else if (token.type === "name") {
      operands.push({ name: token.value });
    } else {
      operands.push(token.value);
    }
  }
  return items;
}
