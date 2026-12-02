import { useTranslation } from "react-i18next";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Button } from "@editor/ui/Button";
import { FormField } from "@editor/ui/FormField";
import { Input } from "@editor/ui/Input";
import { Tooltip } from "@editor/ui/Tooltip";
import { Icon, type IconName } from "@editor/ui/Icon";
import { useCustomColumns, type CustomColumn } from "@editor/services/markups/customColumns";
import { startCutouts, stopCutouts, useCutoutTarget, withoutCutouts } from "@editor/services/markups/cutoutStore";
import { MARKUP_STATUS_LABELS } from "@editor/services/markups/markupColumns";
import {
  COUNT_SYMBOLS,
  mergeMarkupCustom,
  readMarkupCustom,
  type CountSymbol,
  type MarkupAnnotation,
  type MarkupPoint,
} from "@editor/services/markups/markupModel";
import {
  MARKUP_STATUSES,
  readMarkupFields,
  readMarkupStatus,
  withMarkupField,
  withMarkupStatus,
} from "@editor/services/markups/markupRows";
import { setMarkupsUi, useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { COUNT_SHAPES } from "@editor/components/viewer/markups/measureTools";
import { useBufferedValue } from "@editor/components/viewer/markups/useBufferedValue";

type Patch = Record<string, unknown> | null;

export function StatusField({ annotation, onPatch }: { annotation: MarkupAnnotation; onPatch: (patch: Patch) => void }) {
  const { t } = useTranslation();
  const status = readMarkupStatus(annotation.custom);
  const known = (MARKUP_STATUSES as readonly string[]).includes(status);
  return (
    <FormField label={t("markups.props.status", "Status")}>
      <select
        className="markups-select"
        value={status}
        onChange={(event) => onPatch({ custom: withMarkupStatus(annotation.custom, event.target.value) })}
        data-testid="markups-prop-status"
      >
        <option value="">{t("markups.list.status.none", "None")}</option>
        {MARKUP_STATUSES.map((value) => (
          <option key={value} value={value}>
            {t(...(MARKUP_STATUS_LABELS[value] ?? [value, value]))}
          </option>
        ))}
        {!known && status !== "" && <option value={status}>{status}</option>}
      </select>
    </FormField>
  );
}

function CustomTextField({
  column,
  value,
  onCommit,
}: {
  column: CustomColumn;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [shown, change, flush] = useBufferedValue(value, (next) => onCommit(next.trim()));
  return (
    <FormField label={column.name}>
      <Input
        inputSize="sm"
        inputMode={column.type === "number" ? "decimal" : undefined}
        value={shown}
        onChange={(event) => change(event.target.value)}
        onBlur={flush}
        onKeyDown={(event) => {
          if (event.key === "Enter") flush();
        }}
        data-testid={`markups-prop-${column.id}`}
      />
    </FormField>
  );
}

/** The values of the Markups List's custom columns for this markup; empty when the user has defined none. */
export function CustomFields({ annotation, onPatch }: { annotation: MarkupAnnotation; onPatch: (patch: Patch) => void }) {
  const columns = useCustomColumns();
  if (columns.length === 0) return null;
  const fields = readMarkupFields(annotation.custom);
  const commit = (id: string, value: string) => {
    if ((fields[id] ?? "") !== value) onPatch({ custom: withMarkupField(annotation.custom, id, value) });
  };
  return (
    <>
      {columns.map((column) =>
        column.type === "choice" ? (
          <FormField key={column.id} label={column.name}>
            <select
              className="markups-select"
              value={fields[column.id] ?? ""}
              onChange={(event) => commit(column.id, event.target.value)}
              data-testid={`markups-prop-${column.id}`}
            >
              <option value="">—</option>
              {[...new Set([...(column.choices ?? []), ...(fields[column.id] ? [fields[column.id]] : [])])].map((choice) => (
                <option key={choice} value={choice}>
                  {choice}
                </option>
              ))}
            </select>
          </FormField>
        ) : (
          <CustomTextField
            key={column.id}
            column={column}
            value={fields[column.id] ?? ""}
            onCommit={(value) => commit(column.id, value)}
          />
        ),
      )}
    </>
  );
}

/** Add, finish and clear cutouts of an area or volume. */
export function CutoutFields({
  annotation,
  onPatch,
}: {
  annotation: MarkupAnnotation & { id: string; pageIndex: number };
  onPatch: (patch: Patch) => void;
}) {
  const { t } = useTranslation();
  const target = useCutoutTarget();
  const count = readMarkupCustom(annotation.custom)?.cutouts?.length ?? 0;
  const active = target?.id === annotation.id;
  return (
    <div className="markups-cutouts" data-testid="markups-cutouts">
      <span className="markups-hint">
        {active
          ? t("markups.cutouts.drawing", "Draw the hole: click its corners, or drag a rectangle. Esc or Done stops.")
          : t("markups.cutouts.count", "Cutouts: {{count}}", { count })}
      </span>
      <div className="markups-dock__tools">
        {active ? (
          <Button size="sm" variant="primary" onClick={stopCutouts} data-testid="markups-cutout-done">
            {t("markups.cutouts.done", "Done")}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => startCutouts(annotation.pageIndex, annotation.id)}
            data-testid="markups-cutout-add"
          >
            {t("markups.cutouts.add", "Add cutout")}
          </Button>
        )}
        {count > 0 && !active && (
          <Button size="sm" variant="tertiary" onClick={() => onPatch({ custom: withoutCutouts(annotation) })}>
            {t("markups.cutouts.clear", "Remove cutouts")}
          </Button>
        )}
      </div>
    </div>
  );
}

const SYMBOL_ICONS: Record<CountSymbol, IconName> = {
  check: "check",
  circle: "circle",
  square: "square",
  cross: "x",
  triangle: "triangle",
  diamond: "diamond",
};

function useSymbolLabels(): Record<CountSymbol, string> {
  const { t } = useTranslation();
  return {
    check: t("markups.count.check", "Check mark"),
    circle: t("markups.count.circle", "Circle"),
    square: t("markups.count.square", "Square"),
    cross: t("markups.count.cross", "Cross"),
    triangle: t("markups.count.triangle", "Triangle"),
    diamond: t("markups.count.diamond", "Diamond"),
  };
}

function SymbolButtons({ value, onPick }: { value: CountSymbol; onPick: (symbol: CountSymbol) => void }) {
  const { t } = useTranslation();
  const labels = useSymbolLabels();
  return (
    <FormField label={t("markups.count.symbol", "Symbol")}>
      <div className="measure-toolbar__group" role="group" data-testid="markups-count-symbols">
        {COUNT_SYMBOLS.map((symbol) => (
          <Tooltip key={symbol} content={labels[symbol]}>
            <ActionIcon
              variant={symbol === value ? "primary" : "tertiary"}
              size="sm"
              aria-label={labels[symbol]}
              aria-pressed={symbol === value}
              onClick={() => onPick(symbol)}
              data-testid={`markups-count-symbol-${symbol}`}
            >
              <Icon name={SYMBOL_ICONS[symbol]} size="1rem" />
            </ActionIcon>
          </Tooltip>
        ))}
      </div>
    </FormField>
  );
}

/** The symbol the Count tool drops next. */
export function CountSymbolDefault() {
  const value = useMarkupsUi((state) => state.countSymbol);
  return <SymbolButtons value={value} onPick={(countSymbol) => setMarkupsUi({ countSymbol })} />;
}

function centreOf(points: readonly MarkupPoint[]): MarkupPoint {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/** Redraws a count markup as another symbol in the same place. */
export function countSymbolPatch(annotation: MarkupAnnotation & { strokeWidth?: number }, symbol: CountSymbol): Patch {
  const vertices = annotation.vertices;
  if (!vertices || vertices.length === 0) return null;
  const centre = centreOf(vertices);
  const next = COUNT_SHAPES[symbol].map(({ x, y }) => ({ x: centre.x + x, y: centre.y - y }));
  const pad = (annotation.strokeWidth ?? 0.5) / 2;
  const xs = next.map((point) => point.x);
  const ys = next.map((point) => point.y);
  const left = Math.min(...xs) - pad;
  const top = Math.min(...ys) - pad;
  return {
    vertices: next,
    rect: { origin: { x: left, y: top }, size: { width: Math.max(...xs) + pad - left, height: Math.max(...ys) + pad - top } },
    custom: mergeMarkupCustom(annotation.custom, { symbol }),
  };
}

export function CountSymbolField({ annotation, onPatch }: { annotation: MarkupAnnotation; onPatch: (patch: Patch) => void }) {
  const value = readMarkupCustom(annotation.custom)?.symbol ?? "check";
  return <SymbolButtons value={value} onPick={(symbol) => onPatch(countSymbolPatch(annotation, symbol))} />;
}
