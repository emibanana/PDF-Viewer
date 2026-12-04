import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ReactElement,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@editor/components/shared/Tooltip";
import { Dropdown } from "@editor/ui/Dropdown";
import { Icon } from "@editor/ui/Icon";
import "@editor/components/shared/quickNav/QuickNavRail.css";

export type QuickNavTarget = "reader" | "editor" | "files" | "processor";

export interface QuickNavEntry {
  id: string;
  label: string;
  icon: ReactNode;
  /** The app you are in, drawn with an edge bar. */
  current?: boolean;
  /** Only for entries that toggle something; use `current` for the app you are in. */
  pressed?: boolean;
  /** Inert, with `reason` as its tooltip. Entries are dimmed, never dropped. */
  disabled?: boolean;
  reason?: string;
  badge?: number;
  /** Counts above this use a plus suffix; null shows the full count. Defaults to nine. */
  badgeMax?: number | null;
  /** Popup semantics for an entry whose panel is rendered in another tree. */
  expanded?: boolean;
  controls?: string;
  /** "danger" waits on the user; "warning" is awareness only. */
  badgeTone?: "danger" | "warning";
  /** Stable hook for tests and tours. */
  testId?: string;
  /** Stable guided-tour anchor when it differs from the test hook. */
  tourId?: string;
  onClick: () => void;
  /** Allows an entry to anchor a popup while retaining the shared rail control. */
  wrap?: (button: ReactElement<{ onClick: () => void }>) => ReactNode;
}

export interface QuickNavRailBaseProps {
  /** Divided by a rule; empty groups are dropped. */
  groups: QuickNavEntry[][];
  footer?: ReactNode;
}

/** Exported so footer entries reuse it rather than a lookalike. */
export function RailButton({
  label,
  icon,
  pressed,
  disabled,
  reason,
  badge,
  badgeMax = 9,
  badgeTone = "danger",
  current,
  expanded,
  controls,
  testId,
  tourId,
  onClick,
  ref,
  "aria-haspopup": popupRole,
  "aria-controls": popupControls,
}: Omit<QuickNavEntry, "id"> & {
  ref?: Ref<HTMLButtonElement>;
  "aria-haspopup"?: "menu" | "dialog";
  "aria-controls"?: string;
}) {
  return (
    <Tooltip
      content={disabled && reason ? `${label} — ${reason}` : label}
      position="right"
      arrow
      containerStyle={{ pointerEvents: "none" }}
    >
      <button
        ref={ref}
        type="button"
        className="quick-nav-rail-item"
        aria-pressed={pressed}
        aria-current={current ? "true" : undefined}
        aria-label={label}
        aria-haspopup={
          popupRole ?? (expanded === undefined ? undefined : "dialog")
        }
        aria-expanded={expanded}
        aria-controls={
          popupControls ?? (expanded === undefined ? undefined : controls)
        }
        // aria-disabled, not `disabled`: stays focusable, so its tooltip is reachable.
        aria-disabled={disabled || undefined}
        data-testid={testId}
        data-tour={tourId}
        onClick={disabled ? undefined : onClick}
      >
        {icon}
        {badge !== undefined && badge > 0 && (
          <span
            className="quick-nav-rail-badge"
            data-tone={badgeTone}
            aria-hidden="true"
          >
            {badgeMax !== null && badge > badgeMax ? `${badgeMax}+` : badge}
          </span>
        )}
      </button>
    </Tooltip>
  );
}

/**
 * Ids of the entries that do not fit above the footer, measured from the laid-out
 * rail. Every entry stays in the DOM (hidden ones are only clipped), so positions
 * do not move while measuring and the result cannot oscillate.
 */
function useOverflowedIds(
  navRef: React.RefObject<HTMLElement | null>,
  mainRef: React.RefObject<HTMLElement | null>,
  flowRef: React.RefObject<HTMLElement | null>,
  entryKey: string,
) {
  const [hiddenKey, setHiddenKey] = useState("");
  const measure = useCallback(() => {
    const main = mainRef.current;
    const flow = flowRef.current;
    const nav = navRef.current;
    if (!main || !flow || !nav) return;
    const items = Array.from(
      flow.querySelectorAll<HTMLElement>("[data-rail-entry]"),
    );
    const first = items[0];
    if (!first) {
      setHiddenKey("");
      return;
    }
    const moreSlot = nav.querySelector<HTMLElement>(".quick-nav-rail-more");
    const gap =
      parseFloat(getComputedStyle(flow.firstElementChild ?? flow).rowGap) || 0;
    const slotHeight = first.offsetHeight + gap;
    // The slot is only in the layout while something overflows.
    const available = main.clientHeight + (moreSlot ? slotHeight : 0);
    if (flow.offsetHeight <= available) {
      setHiddenKey("");
      return;
    }
    const flowTop = flow.getBoundingClientRect().top;
    const limit = available - slotHeight;
    const hidden = items
      .filter((item) => item.getBoundingClientRect().bottom - flowTop > limit)
      .map((item) => item.dataset.railEntry as string);
    setHiddenKey(hidden.join("|"));
  }, [navRef, mainRef, flowRef]);

  useLayoutEffect(() => {
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    if (navRef.current) observer.observe(navRef.current);
    if (flowRef.current) observer.observe(flowRef.current);
    return () => observer.disconnect();
  }, [measure, navRef, flowRef, entryKey]);

  return hiddenKey ? new Set(hiddenKey.split("|")) : null;
}

export function QuickNavRailBase({ groups, footer }: QuickNavRailBaseProps) {
  const { t } = useTranslation();
  const populated = groups.filter((entries) => entries.length > 0);
  const navRef = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const flowRef = useRef<HTMLDivElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const entryKey = populated
    .map((group) => group.map((e) => e.id).join(","))
    .join("|");
  const hidden = useOverflowedIds(navRef, mainRef, flowRef, entryKey);
  const overflowed = hidden
    ? populated.flat().filter((entry) => hidden.has(entry.id))
    : [];
  const wrapOpen = overflowed.some((entry) => entry.expanded);

  return (
    <nav
      ref={navRef}
      className="quick-nav-rail"
      aria-label={t("quickNav.landmark", "Quick navigation")}
    >
      <div ref={mainRef} className="quick-nav-rail-main">
        <div ref={flowRef} className="quick-nav-rail-flow">
          {populated.map((group, index) => {
            const groupHidden =
              hidden !== null && group.every((entry) => hidden.has(entry.id));
            return (
              <div className="quick-nav-rail-group" key={group[0].id}>
                {index > 0 && (
                  <hr
                    className="quick-nav-rail-divider"
                    data-clipped={groupHidden || undefined}
                  />
                )}
                {group.map((entry) => {
                  const clipped = hidden?.has(entry.id) ?? false;
                  return (
                    <Fragment key={entry.id}>
                      <div
                        className="quick-nav-rail-slot"
                        data-rail-entry={entry.id}
                        data-clipped={clipped || undefined}
                        inert={clipped}
                      >
                        {/* A clipped entry's popup would anchor to a hidden button; the overflow menu hosts it instead. */}
                        {entry.wrap && !clipped ? (
                          entry.wrap(<RailButton {...entry} />)
                        ) : (
                          <RailButton {...entry} />
                        )}
                      </div>
                    </Fragment>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      {overflowed.length > 0 && (
        <div className="quick-nav-rail-more">
          <Dropdown.Root
            open={moreOpen}
            onOpenChange={(next) => {
              // A hosted popup (Sign) lives in its own portal, so clicking it counts as outside here.
              if (!next && wrapOpen) return;
              setMoreOpen(next);
            }}
            align="start"
          >
            <Tooltip
              content={t("quickNav.more", "More")}
              position="right"
              arrow
              disabled={moreOpen}
            >
              <span className="quick-nav-rail-more-target">
                <Dropdown.Trigger popupRole="dialog">
                  <button
                    type="button"
                    className="quick-nav-rail-item"
                    aria-label={t("quickNav.more", "More")}
                    data-testid="quick-nav-more"
                  >
                    <Icon name="ellipsis" size="1.125rem" />
                  </button>
                </Dropdown.Trigger>
              </span>
            </Tooltip>
            <Dropdown.Menu
              className="quick-nav-overflow-menu"
              role="dialog"
              ariaLabel={t("quickNav.more", "More")}
              placement="side"
              autoFocus
            >
              <div className="quick-nav-overflow-group">
                {overflowed.map((entry) => {
                  const select = entry.wrap
                    ? entry.onClick
                    : () => {
                        setMoreOpen(false);
                        entry.onClick();
                      };
                  const button = <RailButton {...entry} onClick={select} />;
                  return (
                    <Fragment key={entry.id}>
                      {entry.wrap ? entry.wrap(button) : button}
                    </Fragment>
                  );
                })}
              </div>
            </Dropdown.Menu>
          </Dropdown.Root>
        </div>
      )}
      {footer}
    </nav>
  );
}
