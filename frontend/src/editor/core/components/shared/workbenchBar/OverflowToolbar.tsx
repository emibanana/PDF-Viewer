import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Popover } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon } from "@editor/ui/Icon";
import { Tooltip } from "@editor/components/shared/Tooltip";

export interface OverflowItem {
  id: string;
  /** Separator between groups; dropped when it would sit at an edge. */
  divider?: boolean;
  node?: React.ReactNode;
  /** Marks the "…" trigger while this item is folded into the menu. */
  active?: boolean;
}

interface OverflowToolbarProps {
  items: readonly OverflowItem[];
  className?: string;
}

const GAP = 2;
const DIVIDER_WIDTH = 9;
const MORE_WIDTH = 24;
const FALLBACK_WIDTH = 24;
const TOLERANCE = 2;

/** Last items fold first, so the leading controls stay put as the row narrows. */
export function visibleCount(widths: readonly number[], room: number): number {
  const total =
    widths.reduce((sum, w) => sum + w, 0) +
    GAP * Math.max(0, widths.length - 1);
  if (total <= room + TOLERANCE) return widths.length;
  const budget = room - MORE_WIDTH - GAP;
  let used = 0;
  let count = 0;
  for (const w of widths) {
    const next = used + (count > 0 ? GAP : 0) + w;
    if (next > budget + TOLERANCE) break;
    used = next;
    count += 1;
  }
  return count;
}

function trimDividers(items: readonly OverflowItem[]): OverflowItem[] {
  const out: OverflowItem[] = [];
  for (const item of items) {
    if (item.divider && (out.length === 0 || out[out.length - 1].divider))
      continue;
    out.push(item);
  }
  while (out.length > 0 && out[out.length - 1].divider) out.pop();
  return out;
}

/**
 * A row of controls that folds the ones that do not fit into a "…" popover.
 *
 * Width comes from CSS: the root's flex-basis is the natural width of every
 * control (`--overflow-natural`) and it may shrink, so a neighbour such as the
 * search gives way first, down to its own minimum. The row then reads the width
 * it was left with and folds from the end. Controls not on screen keep the width
 * last measured, so folding and unfolding do not oscillate. The popover keeps
 * controls that open their own portalled menus working: a click inside those
 * menus does not count as outside.
 */
export default function OverflowToolbar({
  items,
  className,
}: OverflowToolbarProps) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const widthsRef = useRef(new Map<string, number>());
  const [room, setRoom] = useState<number | null>(null);
  const [measureTick, setMeasureTick] = useState(0);
  const [opened, setOpened] = useState(false);

  const itemWidths = useMemo(
    () =>
      items.map((item) =>
        item.divider
          ? DIVIDER_WIDTH
          : (widthsRef.current.get(item.id) ?? FALLBACK_WIDTH),
      ),
    // measureTick is the signal that widthsRef changed.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [items, measureTick],
  );
  const naturalWidth =
    itemWidths.reduce((sum, w) => sum + w, 0) +
    GAP * Math.max(0, itemWidths.length - 1);

  const shown = room == null ? items.length : visibleCount(itemWidths, room);
  const visible = trimDividers(items.slice(0, shown));
  const hidden = items.slice(shown).filter((item) => !item.divider);
  const hiddenActive = hidden.some((item) => item.active);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const readRoom = () => {
      const style = getComputedStyle(root);
      const padding =
        parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const next = Math.floor(root.clientWidth - padding);
      setRoom((prev) => (prev === next ? prev : next));
    };
    const observer = new ResizeObserver(readRoom);
    observer.observe(root);
    readRoom();
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const measure = () => {
      let changed = false;
      root.querySelectorAll<HTMLElement>("[data-overflow-id]").forEach((el) => {
        const id = el.dataset.overflowId as string;
        const width = Math.ceil(el.getBoundingClientRect().width);
        if (width > 0 && widthsRef.current.get(id) !== width) {
          widthsRef.current.set(id, width);
          changed = true;
        }
      });
      if (changed) setMeasureTick((tick) => tick + 1);
    };
    const observer = new ResizeObserver(measure);
    root
      .querySelectorAll("[data-overflow-id]")
      .forEach((el) => observer.observe(el));
    measure();
    return () => observer.disconnect();
  }, [shown, items]);

  const closeAfterAction = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      const button = (event.target as HTMLElement).closest("button");
      if (
        button &&
        !button.hasAttribute("aria-haspopup") &&
        !button.hasAttribute("aria-expanded")
      ) {
        setOpened(false);
      }
    },
    [],
  );

  const moreLabel = t("workbenchBar.moreActions", "More actions");
  const renderItem = (item: OverflowItem) =>
    item.divider ? (
      <div key={item.id} className="workbench-bar-divider" />
    ) : (
      <div
        key={item.id}
        className="workbench-bar-overflow-item"
        data-overflow-id={item.id}
      >
        {item.node}
      </div>
    );

  return (
    <div
      ref={rootRef}
      className={["workbench-bar-overflow", className]
        .filter(Boolean)
        .join(" ")}
      style={
        { "--overflow-natural": `${naturalWidth}px` } as React.CSSProperties
      }
    >
      <div className="workbench-bar-overflow-row">
        {visible.map(renderItem)}
        {hidden.length > 0 && (
          <Popover
            opened={opened}
            onChange={setOpened}
            position="bottom-end"
            shadow="md"
            withinPortal
            closeOnClickOutside={false}
            withRoles={false}
          >
            <Popover.Target>
              <div className="workbench-bar-overflow-more" data-overflow-more>
                <Tooltip
                  content={moreLabel}
                  position="bottom"
                  offset={6}
                  arrow
                  disabled={opened}
                >
                  <ActionIcon
                    variant={hiddenActive ? "primary" : "quiet"}
                    className="workbench-bar-action-icon"
                    aria-label={moreLabel}
                    aria-haspopup="true"
                    aria-expanded={opened}
                    onClick={() => setOpened((o) => !o)}
                    data-testid="workbench-bar-overflow"
                  >
                    <Icon name="ellipsis" />
                  </ActionIcon>
                </Tooltip>
              </div>
            </Popover.Target>
            <Popover.Dropdown
              className="workbench-bar-overflow-dropdown"
              onClick={closeAfterAction}
            >
              <OutsideClose onClose={() => setOpened(false)} />
              {hidden.map(renderHidden)}
            </Popover.Dropdown>
          </Popover>
        )}
      </div>
    </div>
  );
}

function renderHidden(item: OverflowItem) {
  return (
    <div key={item.id} className="workbench-bar-overflow-item">
      {item.node}
    </div>
  );
}

/**
 * Closes the popover on Escape or a press outside it, except inside another portalled
 * layer: the menus and tooltips of the controls it holds live there, and
 * Mantine would count a press in them as outside and unmount them mid-click.
 */
function OutsideClose({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const handler = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        ref.current
          ?.closest(".workbench-bar-overflow-dropdown")
          ?.contains(target)
      )
        return;
      if (target.closest("[data-overflow-more]")) return;
      if (
        target.closest(
          "[data-portal], .mantine-Menu-dropdown, .mantine-Popover-dropdown",
        )
      )
        return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", handler, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", handler, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return <span ref={ref} hidden />;
}
