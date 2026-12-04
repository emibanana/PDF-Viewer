import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { useAuth } from "@editor/auth/UseSession";
import { AppConfigProvider } from "@editor/contexts/AppConfigContext";
import {
  QuickNavHostProvider,
  useQuickNavHost,
} from "@editor/contexts/QuickNavHostContext";
import { QuickNavHostBridge } from "@editor/components/shared/quickNav/QuickNavHostBridge";
import { QuickNavRailAccount } from "@editor/components/shared/quickNav/QuickNavRailAccount";

const auth = vi.hoisted<
  Pick<ReturnType<typeof useAuth>, "displayName" | "loading" | "isAnonymous">
>(() => ({ displayName: "Ada", loading: false, isAnonymous: false }));
const picture = vi.hoisted<{ url: string | null; loading: boolean }>(() => ({
  url: "/ada.png",
  loading: false,
}));

vi.mock("@editor/auth/UseSession", () => ({ useAuth: () => auth }));
vi.mock("@editor/hooks/useProfilePictureUrl", () => ({
  useProfilePictureUrl: () => picture.url,
  useProfilePictureLoading: () => picture.loading,
}));
vi.mock("@editor/services/thumbnailGenerationService", () => ({
  thumbnailGenerationService: { generateThumbnails: vi.fn(async () => []) },
}));

/** The avatar is decorative inside its named button, so query the picture itself. */
const railPicture = () =>
  document.querySelector<HTMLImageElement>(".quick-nav-rail-avatar img");

function Account() {
  const host = useQuickNavHost();
  return (
    <QuickNavRailAccount
      identity={host?.identity ?? null}
      onOpenSettings={() => {}}
      onOpenShortcut={() => {}}
    />
  );
}

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const markup = (view: string | null) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <QuickNavHostProvider>
          <Account />
          {view && (
            <AppConfigProvider
              key={view}
              autoFetch={false}
              bootstrapMode="non-blocking"
              initialConfig={{ enableLogin: false }}
            >
              <QuickNavHostBridge />
            </AppConfigProvider>
          )}
        </QuickNavHostProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(markup("editor"));
  return (name: string | null) => view.rerender(markup(name));
}

describe("quick-nav identity during view switches", () => {
  beforeEach(() => {
    auth.displayName = "Ada";
    auth.loading = false;
    picture.url = "/ada.png";
    picture.loading = false;
  });

  it("keeps the name and avatar through unmount, session loading and picture loading", () => {
    const switchView = setup();
    expect(railPicture()).toHaveAttribute("src", "/ada.png");

    switchView(null);
    expect(screen.getByRole("button", { name: /Ada/ })).toBeInTheDocument();
    expect(railPicture()).toHaveAttribute("src", "/ada.png");

    auth.displayName = null;
    auth.loading = true;
    picture.url = null;
    picture.loading = true;
    switchView("processor");
    expect(screen.getByRole("button", { name: /Ada/ })).toBeInTheDocument();
    expect(railPicture()).toHaveAttribute("src", "/ada.png");

    auth.displayName = "Grace";
    auth.loading = false;
    switchView("processor");
    expect(screen.getByRole("button", { name: /Ada/ })).toBeInTheDocument();
    expect(railPicture()).toHaveAttribute("src", "/ada.png");

    picture.url = "/grace.png";
    picture.loading = false;
    switchView("processor");
    expect(screen.getByRole("button", { name: /Grace/ })).toBeInTheDocument();
    expect(railPicture()).toHaveAttribute("src", "/grace.png");

    auth.displayName = null;
    picture.url = null;
    auth.loading = true;
    switchView("editor");
    expect(screen.getByRole("button", { name: /Grace/ })).toBeInTheDocument();
    expect(railPicture()).toHaveAttribute("src", "/grace.png");

    auth.loading = false;
    switchView("editor");
    expect(
      screen.getByRole("button", { name: /auth.displayName.user/ }),
    ).toBeInTheDocument();
    expect(railPicture()).toBeNull();
  });
});
