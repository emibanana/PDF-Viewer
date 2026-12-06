/**
 * Align, distribute and match-size buttons for the fields marked in the list. They act on
 * fields of one page only: positions on different pages are unrelated.
 */
import { useMemo } from "react";
import { Group, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import {
  useFormFill,
  type GeometryUpdates,
} from "@editor/tools/formFill/FormFillContext";
import {
  arrangeBoxes,
  minimumBoxes,
  type ArrangeBox,
  type ArrangeOp,
} from "@editor/tools/formFill/arrangeUtils";
import { currentCoords } from "@editor/tools/formFill/formCoordinateUtils";
import { pendingIdFrom } from "@editor/tools/formFill/pendingSelection";

interface Marked {
  key: string;
  pageIndex: number;
  box: ArrangeBox;
  pendingId?: string;
  /** A radio group moves as one; resizing it here would only resize its first widget. */
  resizable: boolean;
}

const OPS: Array<{ op: ArrangeOp; key: string; label: string }> = [
  { op: "alignLeft", key: "alignLeft", label: "Align left" },
  { op: "alignCenter", key: "alignCenter", label: "Align centre" },
  { op: "alignRight", key: "alignRight", label: "Align right" },
  { op: "alignTop", key: "alignTop", label: "Align top" },
  { op: "alignMiddle", key: "alignMiddle", label: "Align middle" },
  { op: "alignBottom", key: "alignBottom", label: "Align bottom" },
  {
    op: "distributeHorizontal",
    key: "distributeHorizontal",
    label: "Space across",
  },
  { op: "distributeVertical", key: "distributeVertical", label: "Space down" },
  { op: "sameWidth", key: "sameWidth", label: "Same width" },
  { op: "sameHeight", key: "sameHeight", label: "Same height" },
];

export function ArrangeBar() {
  const { t } = useTranslation();
  const {
    arrangeSelection,
    clearArrangeSelection,
    applyGeometry,
    pendingFields,
    state,
    modifiedFields,
    deletedFieldNames,
  } = useFormFill();

  const marked = useMemo(() => {
    const result: Marked[] = [];
    for (const key of arrangeSelection) {
      const id = pendingIdFrom(key);
      if (id) {
        const pf = pendingFields.find((f) => f.id === id);
        if (pf) {
          result.push({
            key,
            pageIndex: pf.pageIndex,
            pendingId: id,
            resizable: pf.type !== "radio",
            box: { x: pf.x, y: pf.y, width: pf.width, height: pf.height },
          });
        }
        continue;
      }
      if (deletedFieldNames.includes(key)) continue;
      const field = state.fields.find((f) => f.name === key);
      const widget = field?.widgets?.[0];
      const box = field && currentCoords(field, modifiedFields[key]);
      if (field && widget && box) {
        result.push({
          key,
          pageIndex: modifiedFields[key]?.pageIndex ?? widget.pageIndex,
          resizable: (field.widgets?.length ?? 0) <= 1,
          box,
        });
      }
    }
    return result;
  }, [
    arrangeSelection,
    pendingFields,
    state.fields,
    modifiedFields,
    deletedFieldNames,
  ]);

  if (marked.length === 0) return null;
  const onePage = marked.every((m) => m.pageIndex === marked[0].pageIndex);

  const run = (op: ArrangeOp) => {
    const sizing = op === "sameWidth" || op === "sameHeight";
    const next = arrangeBoxes(
      marked.map((m) => m.box),
      op,
    );
    const updates: GeometryUpdates = { pending: {}, modified: {} };
    marked.forEach((m, i) => {
      if (sizing && !m.resizable) return;
      const box = next[i];
      if (m.pendingId) updates.pending[m.pendingId] = box;
      else updates.modified[m.key] = { ...box, pageIndex: m.pageIndex };
    });
    applyGeometry(updates);
  };

  return (
    <div style={{ padding: "6px 12px" }} data-testid="form-arrange-bar">
      <Group justify="space-between" mb={4}>
        <Text size="xs" fw={600}>
          {t("formFill.arrange.title", "Arrange: {{count}} selected", {
            count: marked.length,
          })}
        </Text>
        <Button size="sm" variant="tertiary" onClick={clearArrangeSelection}>
          {t("formFill.arrange.clear", "Clear")}
        </Button>
      </Group>
      {!onePage && (
        <Text size="xs" c="dimmed">
          {t(
            "formFill.arrange.onePage",
            "Pick fields on the same page to arrange them.",
          )}
        </Text>
      )}
      {marked.length === 1 && (
        <Text size="xs" c="dimmed">
          {t("formFill.arrange.pickMore", "Tick at least one more field.")}
        </Text>
      )}
      <Group gap={4} wrap="wrap">
        {OPS.map(({ op, key, label }) => (
          <Button
            key={op}
            size="sm"
            variant="secondary"
            accent="neutral"
            disabled={!onePage || marked.length < minimumBoxes(op)}
            onClick={() => run(op)}
            data-testid={`form-arrange-${op}`}
          >
            {t(`formFill.arrange.${key}`, label)}
          </Button>
        ))}
      </Group>
    </div>
  );
}
