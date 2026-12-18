import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  columnResizingFeature,
  columnSizingFeature,
  columnOrderingFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createSortedRowModel,
  functionalUpdate,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type ColumnDef,
  type Updater,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { showContextMenu } from "@editor/utils/suppressWebviewMenu";
import { Icon, type IconName } from "@editor/ui/Icon";
import { Dropdown } from "@editor/ui/Dropdown";
import type { MarkupsListSource } from "@editor/services/markups/listSource";
import {
  allMarkupColumns,
  columnDisplayText,
  columnHeader,
  columnSortValue,
  isMarkupColumnId,
  loadMarkupListLayout,
  markupColumn,
  numberFieldIds,
  sanitizeMarkupListLayout,
  saveMarkupListLayout,
  visibleColumnIds,
  type MarkupColumnId,
  type MarkupColumnSpec,
  type MarkupListLayout,
} from "@editor/services/markups/markupColumns";
import {
  buildMarkupsCsv,
  buildMarkupsTable,
  defaultCsvFileName,
  type MarkupsCsvInput,
} from "@editor/services/markups/csvExport";
import { XLSX_FILE, saveCsvFile, saveExportFile } from "@editor/services/markups/csvSave";
import { useCustomColumns } from "@editor/services/markups/customColumns";
import { buildMarkupsXlsx } from "@editor/services/markups/xlsxExport";
import {
  MARKUP_STATUSES,
  MIXED_UNITS,
  computeTotals,
  facetValue,
  facetValues,
  filterByFacets,
  filterByText,
  groupBySubject,
  type MarkupGroup,
  type MarkupRow,
  type MarkupTotals,
  type MarkupTypeId,
  type RowFacet,
  type RowFacetFilter,
} from "@editor/services/markups/markupRows";
import { formatNumber } from "@editor/services/markups/measureMath";
import { useMarkupTextFormat } from "@editor/services/markups/useMarkupRows";
import {
  MarkupsListToolbar,
  type ExportFormat,
  type FacetOptions,
} from "@editor/components/viewer/markups/MarkupsListToolbar";
import "@editor/components/viewer/markups/MarkupsList.css";

const ROW_HEIGHT = 24;
const HEADER_HEIGHT = 26;
const MAX_COLUMN_WIDTH = 800;
const LAYOUT_SAVE_DELAY_MS = 250;
const NOTICE_DURATION_MS = 5000;
const NO_VALUE = "—";
const SAFE_COLOUR = /^#[0-9a-f]{3,8}$/i;

const TABLE_FEATURES = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  columnSizingFeature,
  columnResizingFeature,
  columnVisibilityFeature,
  columnOrderingFeature,
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});
type Features = typeof TABLE_FEATURES;

const EMPTY_FILTERS: RowFacetFilter = {};

type ListItem =
  | { kind: "group"; key: string; group: MarkupGroup; collapsed: boolean }
  | { kind: "row"; key: string; row: MarkupRow };

function buildItems(groups: MarkupGroup[] | null, rows: MarkupRow[], collapsed: ReadonlySet<string>): ListItem[] {
  if (!groups) return rows.map((row) => ({ kind: "row", key: row.id, row }));
  const items: ListItem[] = [];
  for (const group of groups) {
    const isCollapsed = collapsed.has(group.key);
    items.push({ kind: "group", key: `group:${group.key}`, group, collapsed: isCollapsed });
    if (!isCollapsed) for (const row of group.rows) items.push({ kind: "row", key: row.id, row });
  }
  return items;
}

const TYPE_ICONS: Record<MarkupTypeId, IconName> = {
  length: "ruler",
  polylength: "polyline",
  curve: "spline",
  arc: "rainbow",
  area: "square-dashed",
  wall: "rows-2",
  volume: "boxes",
  angle: "triangle",
  count: "check",
  note: "sticky-note",
  textBox: "type",
  line: "minus",
  polyline: "polyline",
  polygon: "diamond",
  rectangle: "square",
  ellipse: "circle",
  highlight: "highlighter",
  underline: "underline",
  squiggly: "line-squiggle",
  strikeout: "strikethrough",
  stamp: "stamp",
  caret: "chevron-up",
  ink: "pencil",
  redaction: "redact",
  attachment: "paperclip",
  other: "shapes",
};

function MarkupTypeIcon({ type }: { type: MarkupTypeId }) {
  return (
    <span className="markups-list__icon">
      <Icon name={TYPE_ICONS[type]} size="0.85rem" />
    </span>
  );
}

function cellClass(spec: MarkupColumnSpec, extra = ""): string {
  return `markups-list__cell${spec.kind === "number" ? " markups-list__cell--number" : ""}${extra}`;
}

function totalText(totals: MarkupTotals, spec: MarkupColumnSpec): string {
  if (spec.id === "unit") return totals.unit === MIXED_UNITS ? NO_VALUE : (totals.unit ?? "");
  if (spec.field) {
    const sum = totals.fieldSums[spec.id];
    return sum === undefined ? "" : String(Math.round(sum * 1e6) / 1e6);
  }
  if (!spec.total) return "";
  const sum = totals.sums[spec.total];
  if (sum === null) return "";
  if (sum === MIXED_UNITS) return NO_VALUE;
  return spec.total === "count" ? String(sum.value) : formatNumber(sum.value, totals.precision);
}

/** A custom column's cell: double-click to type (a choice column is a picker); Enter or leaving the field stores it on the markup. */
function FieldCell({
  row,
  spec,
  onChange,
}: {
  row: MarkupRow;
  spec: MarkupColumnSpec;
  onChange: (row: MarkupRow, columnId: string, value: string) => void;
}) {
  const value = row.fields[spec.id] ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
  const commit = () => {
    if (draft !== null && draft.trim() !== value) onChange(row, spec.id, draft.trim());
    setDraft(null);
  };
  if (spec.kind === "choice") {
    return (
      <select
        className="markups-list__field markups-list__select"
        value={value}
        onClick={stop}
        onDoubleClick={stop}
        onMouseDown={stop}
        onKeyDown={stop}
        onChange={(event) => onChange(row, spec.id, event.target.value)}
        data-testid={`markups-field-${spec.id}`}
      >
        <option value="">{NO_VALUE}</option>
        {[...new Set([...(spec.choices ?? []), ...(value ? [value] : [])])].map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </select>
    );
  }
  if (draft === null) {
    return (
      <span
        className="markups-list__field-text"
        title={value}
        onDoubleClick={(event) => {
          event.stopPropagation();
          setDraft(value);
        }}
        data-testid={`markups-field-${spec.id}`}
      >
        {value}
      </span>
    );
  }
  return (
    <input
      className="markups-list__field"
      ref={(node) => node?.focus()}
      inputMode={spec.kind === "number" ? "decimal" : undefined}
      value={draft}
      onClick={stop}
      onDoubleClick={stop}
      onMouseDown={stop}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") commit();
        else if (event.key === "Escape") setDraft(null);
      }}
      data-testid={`markups-field-input-${spec.id}`}
    />
  );
}

function StatusCell({
  row,
  statusName,
  onChange,
}: {
  row: MarkupRow;
  statusName: (status: string) => string;
  onChange: (row: MarkupRow, status: string) => void;
}) {
  const { t } = useTranslation();
  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
  return (
    // The dropdown menu is portalled but still bubbles through React, so the wrapper keeps its clicks off the row.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <span onClick={stop} onDoubleClick={stop} onKeyDown={stop} onMouseDown={stop}>
      <Dropdown.Root align="start">
        <Dropdown.Trigger>
          <button type="button" className="markups-list__status">
            <span>{row.status === "" ? NO_VALUE : statusName(row.status)}</span>
            <Icon name="chevron-down" size="0.7rem" />
          </button>
        </Dropdown.Trigger>
        <Dropdown.Menu width={140}>
          {["", ...MARKUP_STATUSES].map((status) => (
            <Dropdown.Item key={status} active={status === row.status} onSelect={() => onChange(row, status)}>
              {status === "" ? t("markups.list.status.none", "None") : statusName(status)}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Root>
    </span>
  );
}

function sortGlyph(direction: false | "asc" | "desc"): string {
  if (direction === "asc") return "▲";
  if (direction === "desc") return "▼";
  return "";
}

/**
 * The grid of the Markups List: every annotation of the open document, with sorting,
 * grouping by subject, subtotals, column layout, filtering, selection that follows the viewer,
 * status editing, delete and CSV export. Selection lives in the annotation plugin, so the list
 * and the pages always agree on what is selected.
 */
export function MarkupsList({
  source,
  onClose,
  onPopOut,
}: {
  source: MarkupsListSource;
  onClose: () => void;
  /** Absent where the list already is the pop-out. */
  onPopOut?: () => void;
}) {
  const { t } = useTranslation();
  const format = useMarkupTextFormat();
  const { rows: allRows, selection, focusedId, fileName, filePath } = source.snapshot;
  const { send } = source;

  const [layout, setLayout] = useState<MarkupListLayout>(loadMarkupListLayout);
  const customColumns = useCustomColumns();
  useEffect(() => {
    setLayout((previous) => sanitizeMarkupListLayout(previous));
  }, [customColumns]);
  // The ids are read from the custom column store, which `customColumns` stands for.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const numberFields = useMemo(() => numberFieldIds(), [customColumns]);
  const [query, setQuery] = useState("");
  const [facets, setFacets] = useState<RowFacetFilter>(EMPTY_FILTERS);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => saveMarkupListLayout(layout), LAYOUT_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [layout]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const selectedSet = useMemo(() => new Set(selection), [selection]);

  const visibleIds = useMemo(() => visibleColumnIds(layout), [layout]);

  const filteredRows = useMemo(() => {
    const byFacets = filterByFacets(allRows, facets);
    return filterByText(byFacets, query, (row) => visibleIds.map((id) => columnDisplayText(row, id, format)));
  }, [allRows, facets, query, visibleIds, format]);

  const columns = useMemo<ColumnDef<Features, MarkupRow>[]>(() => {
    const helper = createColumnHelper<Features, MarkupRow>();
    return allMarkupColumns().map((spec) =>
      helper.accessor((row: MarkupRow): unknown => columnSortValue(row, spec.id) ?? undefined, {
        id: spec.id,
        header: columnHeader(spec, t),
        size: spec.width,
        minSize: spec.minWidth,
        maxSize: MAX_COLUMN_WIDTH,
        sortUndefined: "last",
        sortFn: (spec.kind === "number" && !spec.field) || spec.kind === "date" ? "basic" : "alphanumeric",
      }),
    );
    // The specs come from the custom column store, which `customColumns` stands for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, customColumns]);

  const tableState = useMemo(
    () => ({
      sorting: layout.sorting,
      columnOrder: layout.order,
      columnVisibility: Object.fromEntries(layout.hidden.map((id) => [id, false])),
      columnSizing: layout.widths as Record<string, number>,
    }),
    [layout],
  );

  const table = useTable({
    features: TABLE_FEATURES,
    columns,
    data: filteredRows,
    getRowId: (row) => row.id,
    state: tableState,
    columnResizeMode: "onChange",
    onSortingChange: (updater: Updater<{ id: string; desc: boolean }[]>) =>
      setLayout((previous) => ({
        ...previous,
        sorting: functionalUpdate(updater, previous.sorting).flatMap((entry) =>
          isMarkupColumnId(entry.id) ? [{ id: entry.id, desc: entry.desc }] : [],
        ),
      })),
    onColumnSizingChange: (updater: Updater<Record<string, number>>) =>
      setLayout((previous) => {
        const next = functionalUpdate(updater, previous.widths as Record<string, number>);
        const widths: MarkupListLayout["widths"] = {};
        for (const [id, width] of Object.entries(next)) if (isMarkupColumnId(id)) widths[id] = Math.round(width);
        return { ...previous, widths };
      }),
  });

  const sortedModelRows = table.getRowModel().rows;
  const sortedRows = useMemo(() => sortedModelRows.map((row) => row.original), [sortedModelRows]);
  const sizeById = new Map(table.getVisibleLeafColumns().map((column) => [column.id, column.getSize()]));
  const subjectDescending = layout.sorting[0]?.id === "subject" && layout.sorting[0].desc;
  const groups = useMemo(
    () => (layout.groupBySubject ? groupBySubject(sortedRows, subjectDescending, numberFields) : null),
    [layout.groupBySubject, subjectDescending, sortedRows, numberFields],
  );
  const grandTotals = useMemo(() => computeTotals(sortedRows, numberFields), [sortedRows, numberFields]);
  const items = useMemo(() => buildItems(groups, sortedRows, collapsed), [groups, sortedRows, collapsed]);
  const allCollapsed = !!groups && groups.length > 0 && groups.every((group) => collapsed.has(group.key));

  const scrollerRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollerRef.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (index) => items[index].key,
    overscan: 12,
    scrollMargin: HEADER_HEIGHT,
    scrollPaddingStart: HEADER_HEIGHT,
    scrollPaddingEnd: HEADER_HEIGHT,
  });

  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!focusedId) {
      scrolledFor.current = null;
      return;
    }
    if (scrolledFor.current === focusedId) return;
    const row = allRows.find((candidate) => candidate.id === focusedId);
    if (!row) return;
    if (groups && collapsed.has(row.subject.toLowerCase())) {
      setCollapsed((previous) => {
        const next = new Set(previous);
        next.delete(row.subject.toLowerCase());
        return next;
      });
      return;
    }
    const index = items.findIndex((item) => item.kind === "row" && item.row.id === focusedId);
    if (index < 0) return;
    virtualizer.scrollToIndex(index, { align: "auto" });
    scrolledFor.current = focusedId;
  }, [focusedId, allRows, groups, collapsed, items, virtualizer]);

  const dataRows = useMemo(() => items.flatMap((item) => (item.kind === "row" ? [item.row] : [])), [items]);
  const anchorRef = useRef<string | null>(null);
  const selectedRows = useMemo(() => filteredRows.filter((row) => selectedSet.has(row.id)), [filteredRows, selectedSet]);
  const selectionHidden = selectedRows.length > 0 && selectedRows.every((row) => row.hidden);

  const facetOptions = useMemo<FacetOptions>(() => {
    const options = (facet: RowFacet) => {
      const samples = new Map<string, { row: MarkupRow; count: number }>();
      for (const row of allRows) {
        const value = facetValue(row, facet);
        const entry = samples.get(value);
        if (entry) entry.count++;
        else samples.set(value, { row, count: 1 });
      }
      return facetValues(allRows, facet).map((value) => {
        const { row: sample, count } = samples.get(value) as { row: MarkupRow; count: number };
        let label = value;
        if (facet === "type") label = format.typeName(sample);
        else if (facet === "page") label = t("markups.list.pageNumber", "Page {{page}}", { page: sample.pageLabel });
        else if (facet === "author" && value === "") label = t("markups.list.noAuthor", "(no author)");
        else if (facet === "status") label = value === "" ? t("markups.list.status.none", "None") : format.statusName(value);
        return { value, label, count };
      });
    };
    return { type: options("type"), page: options("page"), author: options("author"), status: options("status") };
  }, [allRows, format, t]);

  const selectRow = (event: MouseEvent, row: MarkupRow) => {
    if (event.shiftKey && anchorRef.current) {
      const from = dataRows.findIndex((candidate) => candidate.id === anchorRef.current);
      const to = dataRows.findIndex((candidate) => candidate.id === row.id);
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from];
        send({ type: "setSelection", ids: dataRows.slice(start, end + 1).map((candidate) => candidate.id) });
        return;
      }
    }
    anchorRef.current = row.id;
    if (event.ctrlKey || event.metaKey) send({ type: "toggle", pageIndex: row.pageIndex, id: row.id });
    else send({ type: "select", pageIndex: row.pageIndex, id: row.id });
  };

  const changeStatus = (row: MarkupRow, status: string) => {
    const targets = selectedSet.has(row.id) ? selectedRows : [row];
    send({ type: "status", ids: targets.map((target) => target.id), status });
  };

  const changeField = (row: MarkupRow, columnId: string, value: string) => {
    const targets = selectedSet.has(row.id) ? selectedRows : [row];
    send({ type: "field", ids: targets.map((target) => target.id), columnId, value });
  };

  const toggleSelectionHidden = () => {
    const hide = !selectionHidden;
    send({ type: "hidden", ids: selectedRows.map((row) => row.id), hidden: hide });
  };

  /** Right-click: the clicked row joins the selection unless it is in it, and the menu acts on the selection. */
  const openRowMenu = (event: MouseEvent, row: MarkupRow) => {
    event.preventDefault();
    const inSelection = selectedSet.has(row.id);
    if (!inSelection) {
      anchorRef.current = row.id;
      send({ type: "select", pageIndex: row.pageIndex, id: row.id });
    }
    const targets = inSelection ? selectedRows : [row];
    const hide = !targets.every((target) => target.hidden);
    showContextMenu(
      [
        {
          label: hide ? t("markups.list.hideSelected", "Hide selected") : t("markups.list.showSelected", "Show selected"),
          run: () => send({ type: "hidden", ids: targets.map((target) => target.id), hidden: hide }),
        },
        {
          label: t("markups.list.deleteSelected", "Delete selected"),
          run: () => send({ type: "delete", targets: targets.map((target) => ({ pageIndex: target.pageIndex, id: target.id })) }),
        },
      ],
      event.clientX,
      event.clientY,
    );
  };

  const deleteSelection = () =>
    send({ type: "delete", targets: selectedRows.map((row) => ({ pageIndex: row.pageIndex, id: row.id })) });

  const exportInput = (): MarkupsCsvInput => ({
    columns: visibleIds.flatMap((id) => {
      const spec = markupColumn(id);
      return spec ? [{ id, header: columnHeader(spec, t) }] : [];
    }),
    rows: sortedRows,
    groupBySubject: layout.groupBySubject,
    subjectDescending,
    format,
    labels: {
      rowType: t("markups.list.csv.rowType", "Row type"),
      markup: t("markups.list.csv.markup", "Markup"),
      subtotal: t("markups.list.csv.subtotal", "Subtotal"),
      total: t("markups.list.csv.total", "Total"),
      group: t("markups.list.csv.group", "Group"),
      mixedUnits: t("markups.list.csv.mixedUnits", "mixed"),
    },
  });

  const exportList = async (exportFormat: ExportFormat) => {
    const suffix = t("markups.list.csv.fileSuffix", "Markups");
    try {
      const result =
        exportFormat === "xlsx"
          ? await saveExportFile(
              await buildMarkupsXlsx(buildMarkupsTable(exportInput()), suffix),
              defaultCsvFileName(fileName, suffix, "xlsx"),
              XLSX_FILE,
            )
          : await saveCsvFile(buildMarkupsCsv(exportInput()), defaultCsvFileName(fileName, suffix));
      setNotice(result.status === "saved" ? t("markups.list.csv.saved", "Markups List exported.") : null);
    } catch (error) {
      setNotice(
        t("markups.list.exportFailed", "Could not save the file: {{message}}", {
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  };

  const moveSelection = (step: -1 | 1) => {
    if (dataRows.length === 0) return;
    const current = dataRows.findIndex((row) => row.id === (focusedId ?? selection[selection.length - 1]));
    const next = dataRows[Math.min(dataRows.length - 1, Math.max(0, current < 0 ? 0 : current + step))];
    anchorRef.current = next.id;
    send({ type: "select", pageIndex: next.pageIndex, id: next.id });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(event.target.tagName)) return;
    if (event.key === "Delete" && selectedRows.length > 0) {
      deleteSelection();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      moveSelection(event.key === "ArrowDown" ? 1 : -1);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      send({ type: "setSelection", ids: dataRows.map((row) => row.id) });
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const toggleCollapsed = () => setCollapsed(allCollapsed || !groups ? new Set() : new Set(groups.map((group) => group.key)));

  const renderCell = (spec: MarkupColumnSpec, row: MarkupRow, isFirst: boolean) => {
    const text = columnDisplayText(row, spec.id, format);
    switch (spec.kind) {
      case "colour":
        return SAFE_COLOUR.test(row.colour) ? (
          <span className="markups-list__swatch" style={{ background: row.colour }} title={row.colour} />
        ) : null;
      case "status":
        return <StatusCell row={row} statusName={format.statusName} onChange={changeStatus} />;
      default:
        if (spec.field) return <FieldCell row={row} spec={spec} onChange={changeField} />;
        return (
          <>
            {isFirst && layout.groupBySubject && <span className="markups-list__indent" />}
            {spec.id === "subject" && <MarkupTypeIcon type={row.type} />}
            <span title={text}>{text}</span>
          </>
        );
    }
  };

  const resizingRef = useRef(false);
  /** A drag that ends over the header would otherwise also count as a click and re-sort the column. */
  const startResize = (handler: (event: unknown) => void, event: unknown) => {
    resizingRef.current = true;
    const end = () => setTimeout(() => (resizingRef.current = false), 0);
    window.addEventListener("mouseup", end, { once: true });
    window.addEventListener("touchend", end, { once: true });
    handler(event);
  };

  const columnWidth = (id: string) => sizeById.get(id) ?? 100;
  const totalWidth = [...sizeById.values()].reduce((sum, width) => sum + width, 0);
  const specOf = (id: string) => markupColumn(id) as MarkupColumnSpec;
  const firstColumnId: MarkupColumnId | undefined = visibleIds[0];
  const headers = table.getHeaderGroups()[0]?.headers ?? [];

  // data-no-interaction: the viewer deselects on any pointer-down outside the page unless told
  // otherwise, which would turn a Ctrl-click in the list into a plain click.
  return (
    <div className="markups-list" data-no-interaction>
      <MarkupsListToolbar
        shownCount={filteredRows.length}
        totalCount={allRows.length}
        query={query}
        onQueryChange={setQuery}
        facetOptions={facetOptions}
        facets={facets}
        onFacetsChange={setFacets}
        grouped={layout.groupBySubject}
        onToggleGrouped={() => setLayout({ ...layout, groupBySubject: !layout.groupBySubject })}
        allCollapsed={allCollapsed}
        onToggleCollapsed={toggleCollapsed}
        layout={layout}
        onLayoutChange={setLayout}
        selectedCount={selectedRows.length}
        selectionHidden={selectionHidden}
        onToggleHidden={toggleSelectionHidden}
        onDelete={deleteSelection}
        onExport={(exportFormat) => void exportList(exportFormat)}
        onClose={onClose}
        onPopOut={onPopOut}
        title={fileName ?? undefined}
        filePath={filePath ?? undefined}
      />
      <div
        ref={scrollerRef}
        className="markups-list__scroller"
        role="grid"
        aria-label={t("markups.bar.list", "Markups List")}
        aria-rowcount={items.length}
        tabIndex={0}
        onKeyDown={onKeyDown}
        style={
          { "--markups-row-height": `${ROW_HEIGHT}px`, "--markups-header-height": `${HEADER_HEIGHT}px` } as React.CSSProperties
        }
      >
        <div className="markups-list__inner" style={{ width: Math.max(totalWidth, 1) }}>
          <div className="markups-list__line markups-list__head" role="row">
            {headers.map((header) => {
              const spec = specOf(header.column.id);
              const direction = header.column.getIsSorted();
              return (
                <div
                  key={header.id}
                  role="columnheader"
                  aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}
                  className={cellClass(spec)}
                  style={{ width: header.getSize() }}
                  onClick={(event) => {
                    if (!resizingRef.current) header.column.getToggleSortingHandler()?.(event);
                  }}
                >
                  <span>{columnHeader(spec, t)}</span>
                  <span className="markups-list__sort">{sortGlyph(direction)}</span>
                  <div
                    className={`markups-list__resizer${header.column.getIsResizing() ? " is-resizing" : ""}`}
                    onMouseDown={(event) => startResize(header.getResizeHandler(), event)}
                    onTouchStart={(event) => startResize(header.getResizeHandler(), event)}
                    onClick={(event) => event.stopPropagation()}
                  />
                </div>
              );
            })}
          </div>
          <div className="markups-list__body" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((virtualItem) => {
              const item = items[virtualItem.index];
              const style = { width: "100%", transform: `translateY(${virtualItem.start - HEADER_HEIGHT}px)` };
              if (item.kind === "group") {
                const { group } = item;
                return (
                  <div
                    key={item.key}
                    role="row"
                    aria-expanded={!item.collapsed}
                    className="markups-list__line markups-list__row is-group"
                    style={style}
                    onClick={() =>
                      setCollapsed((previous) => {
                        const next = new Set(previous);
                        if (next.has(group.key)) next.delete(group.key);
                        else next.add(group.key);
                        return next;
                      })
                    }
                  >
                    {visibleIds.map((id) => {
                      const spec = specOf(id);
                      const isFirst = id === firstColumnId;
                      return (
                        <div
                          key={id}
                          role="gridcell"
                          className={cellClass(spec, isFirst ? " markups-list__cell--overflow" : "")}
                          style={{ width: columnWidth(id) }}
                        >
                          {isFirst ? (
                            <>
                              <span className="markups-list__chevron">
                                <Icon name={item.collapsed ? "chevron-right" : "chevron-down"} size="0.8rem" />
                              </span>
                              <span>{`${group.subject} (${group.rows.length})`}</span>
                            </>
                          ) : (
                            <span>{totalText(group.totals, spec)}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              }
              const { row } = item;
              return (
                <div
                  key={item.key}
                  role="row"
                  aria-selected={selectedSet.has(row.id)}
                  className={`markups-list__line markups-list__row${selectedSet.has(row.id) ? " is-selected" : ""}${row.hidden ? " is-hidden" : ""}`}
                  style={style}
                  onMouseDown={(event) => {
                    // Shift-click extends the row range; the browser would also extend a text selection across the rows.
                    if (event.shiftKey) event.preventDefault();
                  }}
                  onClick={(event) => selectRow(event, row)}
                  onContextMenu={(event) => openRowMenu(event, row)}
                  onDoubleClick={() => send({ type: "showProperties" })}
                >
                  {visibleIds.map((id) => {
                    const spec = specOf(id);
                    return (
                      <div key={id} role="gridcell" className={cellClass(spec)} style={{ width: columnWidth(id) }}>
                        {renderCell(spec, row, id === firstColumnId)}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <div className="markups-list__line markups-list__foot" role="row">
            {visibleIds.map((id) => {
              const spec = specOf(id);
              return (
                <div key={id} role="gridcell" className={cellClass(spec)} style={{ width: columnWidth(id) }}>
                  <span>
                    {id === firstColumnId
                      ? t("markups.list.totalRow", "Total ({{count}})", { count: grandTotals.count })
                      : totalText(grandTotals, spec)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        {items.length === 0 && (
          <div className="markups-list__empty">
            {allRows.length === 0
              ? t("markups.list.empty", "No markups on this document.")
              : t("markups.list.noMatches", "No markups match the filters.")}
          </div>
        )}
      </div>
      {notice && (
        <div className="markups-list__notice" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
