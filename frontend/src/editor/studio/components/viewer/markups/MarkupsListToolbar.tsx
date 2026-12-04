import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Button } from "@editor/ui/Button";
import { Checkbox } from "@editor/ui/Checkbox";
import { Dropdown } from "@editor/ui/Dropdown";
import { Icon, type IconName } from "@editor/ui/Icon";
import { Input } from "@editor/ui/Input";
import {
  columnHeader,
  defaultMarkupListLayout,
  markupColumn,
  type MarkupColumnId,
  type MarkupListLayout,
} from "@editor/services/markups/markupColumns";
import {
  addCustomColumn,
  removeCustomColumn,
  useCustomColumns,
  type CustomColumnType,
} from "@editor/services/markups/customColumns";
import type { RowFacet, RowFacetFilter } from "@editor/services/markups/markupRows";

export interface FacetOption {
  value: string;
  label: string;
  count: number;
}

export type FacetOptions = Record<RowFacet, FacetOption[]>;

const FACET_ORDER: readonly RowFacet[] = ["type", "page", "author", "status"];

export type ExportFormat = "csv" | "xlsx";

interface MarkupsListToolbarProps {
  shownCount: number;
  totalCount: number;
  query: string;
  onQueryChange: (query: string) => void;
  facetOptions: FacetOptions;
  facets: RowFacetFilter;
  onFacetsChange: (facets: RowFacetFilter) => void;
  grouped: boolean;
  onToggleGrouped: () => void;
  allCollapsed: boolean;
  onToggleCollapsed: () => void;
  layout: MarkupListLayout;
  onLayoutChange: (layout: MarkupListLayout) => void;
  selectedCount: number;
  selectionHidden: boolean;
  onToggleHidden: () => void;
  onDelete: () => void;
  onExport: (format: ExportFormat) => void;
  onClose: () => void;
  /** Opens the list in its own window; absent in that window. */
  onPopOut?: () => void;
  /** The file the list is about, shown beside the title so two documents are never confused. */
  title?: string;
  /** Full location of that file, shown in the popover the narrow bar collapses the name into. */
  filePath?: string;
}

function ToolButton({
  icon,
  label,
  onClick,
  pressed,
  disabled,
  accent,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  accent?: "danger";
}) {
  return (
    <ActionIcon
      variant="tertiary"
      size="sm"
      accent={accent}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={pressed ? "markups-list__tool--on" : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size="1rem" />
    </ActionIcon>
  );
}

function moveColumn(order: MarkupColumnId[], id: MarkupColumnId, step: -1 | 1): MarkupColumnId[] {
  const from = order.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= order.length) return order;
  const next = [...order];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

function ColumnChooser({ layout, onLayoutChange }: Pick<MarkupsListToolbarProps, "layout" | "onLayoutChange">) {
  const { t } = useTranslation();
  const hidden = new Set(layout.hidden);
  const toggle = (id: MarkupColumnId) => {
    const next = hidden.has(id) ? layout.hidden.filter((entry) => entry !== id) : [...layout.hidden, id];
    onLayoutChange({ ...layout, hidden: next });
  };
  return (
    <Dropdown.Root align="end">
      <Dropdown.Trigger popupRole="dialog">
        <ActionIcon
          variant="tertiary"
          size="sm"
          aria-label={t("markups.list.columnsMenu", "Columns")}
          title={t("markups.list.columnsMenu", "Columns")}
        >
          <Icon name="columns-3" size="1rem" />
        </ActionIcon>
      </Dropdown.Trigger>
      <Dropdown.Menu role="dialog" ariaLabel={t("markups.list.columnsMenu", "Columns")} width={240}>
        <div className="markups-list__popover">
          {layout.order.map((id, index) => {
            const spec = markupColumn(id);
            if (!spec) return null;
            const label = columnHeader(spec, t);
            return (
              <div key={id} className="markups-list__column-row">
                <Checkbox label={label} checked={!hidden.has(id)} onChange={() => toggle(id)} />
                <ActionIcon
                  variant="quiet"
                  size="sm"
                  aria-label={t("markups.list.moveUp", "Move {{column}} up", { column: label })}
                  disabled={index === 0}
                  onClick={() => onLayoutChange({ ...layout, order: moveColumn(layout.order, id, -1) })}
                >
                  <Icon name="chevron-up" size="0.9rem" />
                </ActionIcon>
                <ActionIcon
                  variant="quiet"
                  size="sm"
                  aria-label={t("markups.list.moveDown", "Move {{column}} down", { column: label })}
                  disabled={index === layout.order.length - 1}
                  onClick={() => onLayoutChange({ ...layout, order: moveColumn(layout.order, id, 1) })}
                >
                  <Icon name="chevron-down" size="0.9rem" />
                </ActionIcon>
              </div>
            );
          })}
          <CustomColumnEditor />
          <div className="markups-list__popover-footer">
            <Button
              variant="tertiary"
              size="sm"
              onClick={() => {
                const defaults = defaultMarkupListLayout();
                onLayoutChange({ ...layout, order: defaults.order, hidden: defaults.hidden, widths: {} });
              }}
            >
              {t("markups.list.resetColumns", "Reset columns")}
            </Button>
          </div>
        </div>
      </Dropdown.Menu>
    </Dropdown.Root>
  );
}

/** Adds and removes the user's own columns; their values are typed into the list's cells or the Properties panel. */
function CustomColumnEditor() {
  const { t } = useTranslation();
  const columns = useCustomColumns();
  const [name, setName] = useState("");
  const [type, setType] = useState<CustomColumnType>("text");
  const [choices, setChoices] = useState("");
  const typeLabels: Record<CustomColumnType, string> = {
    text: t("markups.list.custom.text", "Text"),
    number: t("markups.list.custom.number", "Number"),
    choice: t("markups.list.custom.choice", "Choice"),
  };
  const add = () => {
    if (!addCustomColumn(name, type, choices.split(","))) return;
    setName("");
    setChoices("");
  };
  return (
    <div className="markups-list__popover-section" data-testid="markups-custom-columns">
      <div className="markups-list__popover-heading">{t("markups.list.custom.title", "Custom columns")}</div>
      {columns.map((column) => (
        <div key={column.id} className="markups-list__column-row">
          <span className="markups-list__custom-name" title={column.name}>
            {column.name} <span className="markups-list__custom-type">{typeLabels[column.type]}</span>
          </span>
          <ActionIcon
            variant="quiet"
            size="sm"
            accent="danger"
            aria-label={t("markups.list.custom.remove", "Remove column {{column}}", { column: column.name })}
            onClick={() => removeCustomColumn(column.id)}
          >
            <Icon name="trash" size="0.9rem" />
          </ActionIcon>
        </div>
      ))}
      <div className="markups-list__custom-form">
        <Input
          inputSize="sm"
          value={name}
          placeholder={t("markups.list.custom.name", "Column name")}
          aria-label={t("markups.list.custom.name", "Column name")}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
          data-testid="markups-custom-name"
        />
        <select
          className="markups-list__select"
          value={type}
          aria-label={t("markups.list.custom.type", "Column type")}
          onChange={(event) => setType(event.target.value as CustomColumnType)}
          data-testid="markups-custom-type"
        >
          {(Object.keys(typeLabels) as CustomColumnType[]).map((value) => (
            <option key={value} value={value}>
              {typeLabels[value]}
            </option>
          ))}
        </select>
        {type === "choice" && (
          <Input
            inputSize="sm"
            value={choices}
            placeholder={t("markups.list.custom.choices", "Choices, separated by commas")}
            aria-label={t("markups.list.custom.choices", "Choices, separated by commas")}
            onChange={(event) => setChoices(event.target.value)}
          />
        )}
        <Button size="sm" variant="secondary" disabled={!name.trim()} onClick={add} data-testid="markups-custom-add">
          {t("markups.list.custom.add", "Add column")}
        </Button>
      </div>
    </div>
  );
}

function ExportMenu({ disabled, onExport }: { disabled: boolean; onExport: (format: ExportFormat) => void }) {
  const { t } = useTranslation();
  const label = t("markups.list.export", "Export");
  return (
    <Dropdown.Root align="end">
      <Dropdown.Trigger>
        <ActionIcon variant="tertiary" size="sm" aria-label={label} title={label} disabled={disabled} data-testid="markups-export">
          <Icon name="download" size="1rem" />
        </ActionIcon>
      </Dropdown.Trigger>
      <Dropdown.Menu width={200}>
        <Dropdown.Item onSelect={() => onExport("csv")}>{t("markups.list.exportCsv", "Export to CSV")}</Dropdown.Item>
        <Dropdown.Item onSelect={() => onExport("xlsx")}>{t("markups.list.exportXlsx", "Export to Excel (XLSX)")}</Dropdown.Item>
      </Dropdown.Menu>
    </Dropdown.Root>
  );
}

function FilterList({
  facetOptions,
  facets,
  onFacetsChange,
}: Pick<MarkupsListToolbarProps, "facetOptions" | "facets" | "onFacetsChange">) {
  const { t } = useTranslation();
  const headings: Record<RowFacet, string> = {
    type: t("markups.list.filter.type", "Type"),
    page: t("markups.list.filter.page", "Page"),
    author: t("markups.list.filter.author", "Author"),
    status: t("markups.list.filter.status", "Status"),
  };
  const activeCount = FACET_ORDER.reduce((sum, facet) => sum + (facets[facet]?.size ?? 0), 0);
  const toggle = (facet: RowFacet, value: string) => {
    const next = new Set(facets[facet] ?? []);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onFacetsChange({ ...facets, [facet]: next });
  };
  return (
    <Dropdown.Root align="start">
      <Dropdown.Trigger popupRole="dialog">
        <Button variant="tertiary" size="sm" leftSection={<Icon name="sliders-horizontal" size="0.9rem" />}>
          {t("markups.list.filterList", "Filter List")}
          {activeCount > 0 && <span className="markups-list__badge">{activeCount}</span>}
        </Button>
      </Dropdown.Trigger>
      <Dropdown.Menu role="dialog" ariaLabel={t("markups.list.filterList", "Filter List")} width={260}>
        <div className="markups-list__popover">
          {FACET_ORDER.map((facet) =>
            facetOptions[facet].length === 0 ? null : (
              <div key={facet} className="markups-list__popover-section">
                <div className="markups-list__popover-heading">{headings[facet]}</div>
                {facetOptions[facet].map((option) => (
                  <Checkbox
                    key={option.value}
                    label={`${option.label} (${option.count})`}
                    checked={facets[facet]?.has(option.value) ?? false}
                    onChange={() => toggle(facet, option.value)}
                  />
                ))}
              </div>
            ),
          )}
          <div className="markups-list__popover-footer">
            <Button variant="tertiary" size="sm" disabled={activeCount === 0} onClick={() => onFacetsChange({})}>
              {t("markups.list.clearFilters", "Clear filters")}
            </Button>
          </div>
        </div>
      </Dropdown.Menu>
    </Dropdown.Root>
  );
}

/**
 * The file name as a tag that ellipsizes first when the bar tightens. Below the bar's first width
 * breakpoint (MarkupsList.css) the tag is hidden and this icon opens the full name and location.
 */
function FileTag({ name, path }: { name: string; path?: string }) {
  const { t } = useTranslation();
  const label = t("markups.list.fileDetails", "File details");
  return (
    <>
      <span className="markups-list__file" title={path ?? name} data-testid="markups-list-file">
        {name}
      </span>
      <Dropdown.Root align="start" className="markups-list__file-icon">
        <Dropdown.Trigger popupRole="dialog">
          <ActionIcon variant="tertiary" size="sm" aria-label={label} title={name}>
            <Icon name="file-text" size="1rem" />
          </ActionIcon>
        </Dropdown.Trigger>
        <Dropdown.Menu role="dialog" ariaLabel={label} width={280}>
          <div className="markups-list__popover">
            <div className="markups-list__popover-section">
              <div className="markups-list__popover-heading">{t("markups.list.fileName", "File")}</div>
              <div className="markups-list__file-detail">{name}</div>
            </div>
            {path && (
              <div className="markups-list__popover-section">
                <div className="markups-list__popover-heading">{t("markups.list.fileLocation", "Location")}</div>
                <div className="markups-list__file-detail">{path}</div>
              </div>
            )}
          </div>
        </Dropdown.Menu>
      </Dropdown.Root>
    </>
  );
}

/** The right-hand actions folded into one menu once the bar is too narrow to show them as buttons. */
function OverflowMenu(props: MarkupsListToolbarProps) {
  const { t } = useTranslation();
  const label = t("markups.list.moreActions", "More actions");
  const hasSelection = props.selectedCount > 0;
  return (
    <Dropdown.Root align="end" className="markups-list__overflow">
      <Dropdown.Trigger>
        <ActionIcon variant="tertiary" size="sm" aria-label={label} title={label}>
          <Icon name="ellipsis" size="1rem" />
        </ActionIcon>
      </Dropdown.Trigger>
      <Dropdown.Menu width={220}>
        <Dropdown.Item
          disabled={!hasSelection}
          leading={<Icon name={props.selectionHidden ? "eye" : "eye-off"} size="1rem" />}
          onSelect={props.onToggleHidden}
        >
          {props.selectionHidden
            ? t("markups.list.showSelected", "Show selected")
            : t("markups.list.hideSelected", "Hide selected")}
        </Dropdown.Item>
        <Dropdown.Item disabled={!hasSelection} leading={<Icon name="trash" size="1rem" />} onSelect={props.onDelete}>
          {t("markups.list.deleteSelected", "Delete selected")}
        </Dropdown.Item>
        <Dropdown.Divider />
        <Dropdown.Item
          disabled={props.shownCount === 0}
          leading={<Icon name="download" size="1rem" />}
          onSelect={() => props.onExport("csv")}
        >
          {t("markups.list.exportCsv", "Export to CSV")}
        </Dropdown.Item>
        <Dropdown.Item
          disabled={props.shownCount === 0}
          leading={<Icon name="download" size="1rem" />}
          onSelect={() => props.onExport("xlsx")}
        >
          {t("markups.list.exportXlsx", "Export to Excel (XLSX)")}
        </Dropdown.Item>
        {props.onPopOut && (
          <>
            <Dropdown.Divider />
            <Dropdown.Item leading={<Icon name="external-link" size="1rem" />} onSelect={props.onPopOut}>
              {t("markups.list.popOut", "Open in a separate window")}
            </Dropdown.Item>
          </>
        )}
      </Dropdown.Menu>
    </Dropdown.Root>
  );
}

/**
 * The header bar of the Markups List: title, file tag, search, Filter List, view toggles, selection
 * actions, export and close. It is a size container, so it reacts to its own width (a docked pane,
 * the pop-out window): the file tag ellipsizes, then becomes an icon, then the right-hand actions
 * fold into a "…" menu. Close stays on the right at every width.
 */
export function MarkupsListToolbar(props: MarkupsListToolbarProps) {
  const { t } = useTranslation();
  const hasSelection = props.selectedCount > 0;
  return (
    <div className="markups-list__bar">
      <span className="markups-list__title">
        {t("markups.bar.list", "Markups List")}
        <span className="markups-list__count">
          {props.shownCount === props.totalCount
            ? props.totalCount
            : t("markups.list.countOf", "{{shown}} of {{total}}", { shown: props.shownCount, total: props.totalCount })}
        </span>
      </span>
      {props.title && <FileTag name={props.title} path={props.filePath} />}
      <Input
        inputSize="sm"
        className="markups-list__search"
        type="search"
        value={props.query}
        placeholder={t("markups.list.search", "Search markups")}
        aria-label={t("markups.list.search", "Search markups")}
        leadingIcon={<Icon name="search" size="0.9rem" />}
        onChange={(event) => props.onQueryChange(event.target.value)}
      />
      <FilterList facetOptions={props.facetOptions} facets={props.facets} onFacetsChange={props.onFacetsChange} />
      <ToolButton
        icon="layers"
        label={t("markups.list.groupBySubject", "Group by subject")}
        pressed={props.grouped}
        onClick={props.onToggleGrouped}
      />
      <ToolButton
        icon={props.allCollapsed ? "chevrons-up-down" : "chevrons-down-up"}
        label={props.allCollapsed ? t("markups.list.expandAll", "Expand all") : t("markups.list.collapseAll", "Collapse all")}
        disabled={!props.grouped}
        onClick={props.onToggleCollapsed}
      />
      <ColumnChooser layout={props.layout} onLayoutChange={props.onLayoutChange} />
      <span className="markups-list__spacer" />
      <span className="markups-list__inline-actions">
        <ToolButton
          icon={props.selectionHidden ? "eye" : "eye-off"}
          label={
            props.selectionHidden
              ? t("markups.list.showSelected", "Show selected")
              : t("markups.list.hideSelected", "Hide selected")
          }
          disabled={!hasSelection}
          onClick={props.onToggleHidden}
        />
        <ToolButton
          icon="trash"
          accent="danger"
          label={t("markups.list.deleteSelected", "Delete selected")}
          disabled={!hasSelection}
          onClick={props.onDelete}
        />
        <ExportMenu disabled={props.shownCount === 0} onExport={props.onExport} />
        {props.onPopOut && (
          <ToolButton
            icon="external-link"
            label={t("markups.list.popOut", "Open in a separate window")}
            onClick={props.onPopOut}
          />
        )}
      </span>
      <OverflowMenu {...props} />
      <ToolButton icon="x" label={t("common.close", "Close")} onClick={props.onClose} />
    </div>
  );
}
