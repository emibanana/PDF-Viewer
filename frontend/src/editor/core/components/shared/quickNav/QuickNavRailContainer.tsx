import { NavSurface } from "@editor/ui/NavSurface";
import {
  QuickNavRailBase,
  type QuickNavRailBaseProps,
} from "@editor/components/shared/quickNav/QuickNavRailBase";
import { QuickNavRailAccount } from "@editor/components/shared/quickNav/QuickNavRailAccount";
import "@editor/components/shared/quickNav/QuickNavRailContainer.css";

export type {
  QuickNavEntry,
  QuickNavTarget,
} from "@editor/components/shared/quickNav/QuickNavRailBase";

export interface QuickNavRailContainerProps extends Omit<
  QuickNavRailBaseProps,
  "footer"
> {
  /** Opens the settings page; the rail owns this control, so the sidebars drop their own row. */
  onOpenAccount?: () => void;
  /** Marks the control current for the whole settings page. */
  accountActive?: boolean;
}

/** The fixed-width column the rail sits in. */
export function QuickNavRailContainer({
  onOpenAccount,
  accountActive = false,
  ...railProps
}: QuickNavRailContainerProps) {
  return (
    <div className="quick-nav-rail-container">
      <NavSurface className="quick-nav-rail-surface">
        <QuickNavRailBase
          {...railProps}
          footer={
            <div className="quick-nav-rail-footer">
              {onOpenAccount && (
                <QuickNavRailAccount
                  onOpenSettings={onOpenAccount}
                  active={accountActive}
                />
              )}
            </div>
          }
        />
      </NavSurface>
    </div>
  );
}
