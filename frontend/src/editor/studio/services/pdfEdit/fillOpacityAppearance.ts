import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, PDFHexString } from "@cantoo/pdf-lib";
import { n, readNumbers, readText } from "@editor/services/pdfEdit/freeTextParts";

const KEY = (name: string) => PDFName.of(name);
const SHAPES = new Set(["Polygon", "Square", "Circle"]);
/** The control point offset that makes four Bezier curves a circle. */
const KAPPA = 0.5522847498;

/** The fill alpha `markupSync` noted on a shape edited here, or null. */
function editedFillOpacity(annot: PDFDict): number | null {
  const value = annot.lookup(KEY("EPDFCustom"));
  if (!(value instanceof PDFString || value instanceof PDFHexString)) return null;
  try {
    const opacity = (
      JSON.parse(readText(annot, "EPDFCustom")) as {
        fillOpacity?: unknown;
      } | null
    )?.fillOpacity;
    return typeof opacity === "number" && opacity >= 0 && opacity <= 1 ? opacity : null;
  } catch {
    return null;
  }
}

function colourOperands(values: number[]): string | null {
  if (values.length === 3) return values.map(n).join(" ");
  return values.length === 1 ? [values[0], values[0], values[0]].map(n).join(" ") : null;
}

function ellipse(x: number, y: number, width: number, height: number): string {
  const rx = width / 2;
  const ry = height / 2;
  const cx = x + rx;
  const cy = y + ry;
  const ox = rx * KAPPA;
  const oy = ry * KAPPA;
  const curve = (...values: number[]) => `${values.map(n).join(" ")} c`;
  return [
    `${n(cx + rx)} ${n(cy)} m`,
    curve(cx + rx, cy + oy, cx + ox, cy + ry, cx, cy + ry),
    curve(cx - ox, cy + ry, cx - rx, cy + oy, cx - rx, cy),
    curve(cx - rx, cy - oy, cx - ox, cy - ry, cx, cy - ry),
    curve(cx + ox, cy - ry, cx + rx, cy - oy, cx + rx, cy),
    "h",
  ].join(" ");
}

function paint(doc: PDFDocument, annot: PDFDict, subtype: string, fillOpacity: number): boolean {
  const rect = readNumbers(annot, "Rect");
  if (rect.length < 4) return false;
  const [x0, y0, x1, y1] = rect;
  const width = Math.abs(x1 - x0);
  const height = Math.abs(y1 - y0);
  const fill = colourOperands(readNumbers(annot, "IC"));
  const stroke = colourOperands(readNumbers(annot, "C"));
  const bs = annot.lookup(KEY("BS"));
  const declared = bs instanceof PDFDict ? bs.lookup(KEY("W")) : null;
  const border = declared instanceof PDFNumber ? declared.asNumber() : 1;
  const dashes = bs instanceof PDFDict && bs.lookup(KEY("S")) === KEY("D") ? readNumbers(bs, "D") : [];

  let path: string;
  if (subtype === "Polygon") {
    const vertices = readNumbers(annot, "Vertices");
    if (vertices.length < 6) return false;
    const points = Array.from(
      { length: vertices.length / 2 },
      (_, i) => `${n(vertices[i * 2] - x0)} ${n(vertices[i * 2 + 1] - y0)}`,
    );
    path = `${points.map((point, i) => `${point} ${i === 0 ? "m" : "l"}`).join(" ")} h`;
  } else {
    const inset = border / 2;
    const box = [inset, inset, Math.max(0, width - border), Math.max(0, height - border)] as const;
    path = subtype === "Circle" ? ellipse(...box) : `${box.map(n).join(" ")} re`;
  }

  const paintsStroke = !!stroke && border > 0;
  const operator = fill ? (paintsStroke ? "B" : "f") : paintsStroke ? "S" : null;
  if (!operator) return false;
  const ops = ["q /GS gs"];
  if (fill) ops.push(`${fill} rg`);
  if (paintsStroke) ops.push(`${stroke} RG ${n(border)} w`);
  if (dashes.length > 0) ops.push(`[${dashes.map(n).join(" ")}] 0 d`);
  ops.push(path, operator, "Q");

  const ca = annot.lookup(KEY("CA"));
  const opacity = ca instanceof PDFNumber ? ca.asNumber() : 1;
  const { context } = doc;
  const stream = context.stream(ops.join("\n"), {
    Type: "XObject",
    Subtype: "Form",
    FormType: 1,
    BBox: [0, 0, width, height],
    Resources: {
      ExtGState: {
        GS: { Type: "ExtGState", ca: opacity * fillOpacity, CA: opacity },
      },
    },
  });
  annot.set(KEY("AP"), context.obj({ N: context.register(stream) }));
  annot.set(KEY("FillOpacity"), PDFNumber.of(fillOpacity));
  return true;
}

const marked = (bytes: Uint8Array) => {
  const text = new TextDecoder("latin1").decode(bytes);
  return text.includes("fillOpacity") || text.includes("/ObjStm") || text.includes("/EPDFCustom");
};

/**
 * Gives each shape edited here with its own fill opacity an appearance that has it, and Revu's
 * `/FillOpacity`: the engine draws fill and outline at one opacity. Shapes it cannot redraw
 * (cloudy, or turned by the engine) keep theirs. Returns the same bytes when there is nothing to
 * do, or the file cannot be read.
 */
export async function ensureFillOpacityAppearances(bytes: Uint8Array): Promise<Uint8Array> {
  if (!marked(bytes)) return bytes;
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    let changed = false;
    for (const page of doc.getPages()) {
      const annots = page.node.lookupMaybe(KEY("Annots"), PDFArray);
      for (let i = 0; annots && i < annots.size(); i++) {
        const annot = annots.lookup(i);
        if (!(annot instanceof PDFDict) || annot.has(KEY("EPDFRotate")) || annot.has(KEY("BE"))) continue;
        const subtype = annot.lookup(KEY("Subtype"));
        if (!(subtype instanceof PDFName) || !SHAPES.has(subtype.decodeText())) continue;
        const fillOpacity = editedFillOpacity(annot);
        if (fillOpacity !== null && paint(doc, annot, subtype.decodeText(), fillOpacity)) changed = true;
      }
    }
    return changed ? await doc.save() : bytes;
  } catch (error) {
    console.warn("[fillOpacity] could not draw see-through fills", error);
    return bytes;
  }
}
