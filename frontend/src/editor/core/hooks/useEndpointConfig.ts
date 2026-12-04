import { useCallback, useMemo } from "react";
import type { EndpointAvailabilityDetails } from "@editor/types/endpointAvailability";

const ENABLED: EndpointAvailabilityDetails = { enabled: true, reason: null };

/**
 * There is no server to ask: every tool runs in-process, so every endpoint
 * name a tool declares reads as enabled.
 */
export function useEndpointEnabled(_endpoint: string): {
  enabled: boolean | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const refetch = useCallback(async () => {}, []);
  return { enabled: true, loading: false, error: null, refetch };
}

/** See {@link useEndpointEnabled}. */
export function useMultipleEndpointsEnabled(endpoints: string[]): {
  endpointStatus: Record<string, boolean>;
  endpointDetails: Record<string, EndpointAvailabilityDetails>;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const key = (endpoints ?? []).join(",");
  const projected = useMemo(() => {
    const status: Record<string, boolean> = {};
    const details: Record<string, EndpointAvailabilityDetails> = {};
    for (const endpoint of key ? key.split(",") : []) {
      status[endpoint] = true;
      details[endpoint] = ENABLED;
    }
    return { status, details };
  }, [key]);
  const refetch = useCallback(async () => {}, []);
  return {
    endpointStatus: projected.status,
    endpointDetails: projected.details,
    loading: false,
    error: null,
    refetch,
  };
}
