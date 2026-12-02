import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnnotationTool } from "@embedpdf/plugin-annotation";
import { registerUprightStampTools } from "./uprightStampTools";
import { turnPicture } from "../../../services/markups/uprightPicture";

vi.mock("../../../services/markups/uprightPicture", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../services/markups/uprightPicture")>()),
  turnPicture: vi.fn(),
}));

type Handler = NonNullable<AnnotationTool["pointerHandler"]>;
type Context = Parameters<Handler["create"]>[0];

const picture = new Uint8Array([1, 2, 3]).buffer;
const turnedPicture = new Uint8Array([9, 9]).buffer;
const annotation = { id: "stamp-1", rect: { origin: { x: 100, y: 100 }, size: { width: 200, height: 50 } } };

function setup() {
  let inner: Context | undefined;
  const handler = { annotationType: "stamp", create: vi.fn((context: Context) => ((inner = context), {})) } as unknown as Handler;
  const tools = new Map<string, Record<string, unknown>>(
    ["stamp", "signatureStamp"].map((id) => [id, { id, behavior: { insertUpright: true, keep: 1 }, pointerHandler: handler }]),
  );
  const api = {
    getTool: (id: string) => tools.get(id) as unknown as AnnotationTool | undefined,
    addTool: vi.fn((tool: AnnotationTool) => void tools.set(tool.id, tool as unknown as Record<string, unknown>)),
  };
  registerUprightStampTools(api);
  const placed = vi.fn();
  const place = (pageRotation: number, created: unknown) => {
    const wrapped = tools.get("stamp")!.pointerHandler as Handler;
    wrapped.create({ pageRotation, pageSize: { width: 600, height: 800 }, onCommit: placed } as unknown as Context);
    inner!.onCommit(annotation as never, created as never);
  };
  return { api, tools, handler, placed, place };
}

beforeEach(() => vi.mocked(turnPicture).mockReset());

describe("registerUprightStampTools", () => {
  it("wraps both stamp tools and leaves the plugin's own upright insertion off", () => {
    const { tools, handler } = setup();
    for (const id of ["stamp", "signatureStamp"]) {
      const tool = tools.get(id)!;
      expect(tool.pointerHandler).not.toBe(handler);
      expect(tool.behavior).toEqual({ insertUpright: false, keep: 1 });
    }
  });

  it("does not wrap again when called again", () => {
    const { api } = setup();
    registerUprightStampTools(api);
    expect(api.addTool).toHaveBeenCalledTimes(2);
  });

  it("does nothing while the plugin has no stamp handler", () => {
    const addTool = vi.fn();
    registerUprightStampTools({ getTool: () => undefined, addTool });
    expect(addTool).not.toHaveBeenCalled();
  });
});

describe("the wrapped stamp handler", () => {
  it("turns the picture and its rectangle back upright on a turned page", async () => {
    vi.mocked(turnPicture).mockResolvedValue({ data: turnedPicture, mimeType: "image/png" });
    const { placed, place } = setup();
    place(1, { data: picture, mimeType: "image/jpeg" });
    await vi.waitFor(() => expect(placed).toHaveBeenCalled());
    expect(turnPicture).toHaveBeenCalledWith(picture, 3);
    expect(placed).toHaveBeenCalledWith(
      { ...annotation, rect: { origin: { x: 175, y: 25 }, size: { width: 50, height: 200 } } },
      { data: turnedPicture, mimeType: "image/png" },
    );
  });

  it("passes the stamp through untouched on an unturned page", () => {
    const { placed, place } = setup();
    const created = { data: picture, mimeType: "image/png" };
    place(0, created);
    expect(turnPicture).not.toHaveBeenCalled();
    expect(placed).toHaveBeenCalledWith(annotation, created);
  });

  it("passes the stamp through when it carries no picture", () => {
    const { placed, place } = setup();
    place(2, undefined);
    expect(turnPicture).not.toHaveBeenCalled();
    expect(placed).toHaveBeenCalledWith(annotation, undefined);
  });

  it("keeps the picture as it was when it cannot be turned", async () => {
    vi.mocked(turnPicture).mockResolvedValue(null);
    const { placed, place } = setup();
    const created = { data: picture, mimeType: "image/png" };
    place(2, created);
    await vi.waitFor(() => expect(placed).toHaveBeenCalled());
    expect(placed).toHaveBeenCalledWith(annotation, created);
  });
});
