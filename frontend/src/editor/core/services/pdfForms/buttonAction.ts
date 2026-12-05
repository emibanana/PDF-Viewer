/**
 * Push-button actions as the editor spells them: "reset", "print" or "uri:<url>".
 * Only declarative actions exist; SubmitForm and JavaScript are never written.
 */
import { getExternalHref } from "@editor/utils/externalUrl";
import type { ButtonAction } from "@editor/tools/formFill/types";

/** The action as an editor spec, or null when the editor cannot express it. */
export function buttonActionToSpec(
  action: ButtonAction | null | undefined,
): string | null {
  switch (action?.type) {
    case "resetForm":
      return "reset";
    case "named":
      return action.namedAction === "Print" ? "print" : null;
    case "uri":
      return action.url ? `uri:${action.url}` : null;
    default:
      return null;
  }
}

export type ParsedButtonAction =
  | { kind: "none" }
  | { kind: "reset" }
  | { kind: "print" }
  | { kind: "uri"; url: string };

/** Throws for a spec that must not reach the PDF (submit, or an unsafe URL). */
export function parseButtonActionSpec(spec: string): ParsedButtonAction {
  if (spec === "" || spec === "none") return { kind: "none" };
  if (spec === "reset") return { kind: "reset" };
  if (spec === "print") return { kind: "print" };
  if (spec.startsWith("uri:")) {
    const href = getExternalHref(spec.slice(4));
    if (!href) throw new Error("The button's link is not a valid web address");
    return { kind: "uri", url: href };
  }
  throw new Error("This button action is not supported");
}
