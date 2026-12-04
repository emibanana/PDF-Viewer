import { ReactNode, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createAppQueryClient } from "@editor/query/queryClient";
import { ToolRegistryProvider } from "@editor/contexts/ToolRegistryProvider";
import { PreferencesProvider } from "@editor/contexts/PreferencesContext";
import { ThemeProvider } from "@editor/components/shared/ThemeProvider";
export interface PlatformProvidersProps {
  children: ReactNode;
}

/**
 * Session-wide state every app reads. Mounted above the app frame, so it
 * survives switching between apps; each app's own providers sit inside it and
 * must not mount a second copy of anything here.
 */
export function PlatformProviders({ children }: PlatformProvidersProps) {
  const [queryClient] = useState(createAppQueryClient);
  return (
    <PreferencesProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <ToolRegistryProvider>{children}</ToolRegistryProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </PreferencesProvider>
  );
}
