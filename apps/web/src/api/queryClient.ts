import { QueryClient } from "@tanstack/react-query";
import { DEFAULT_STALE_TIME_MS } from "./queryKeys";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}
