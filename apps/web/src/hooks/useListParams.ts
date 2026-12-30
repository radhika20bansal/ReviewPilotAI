import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

type ParamUpdates = Record<string, string | number | null>;

// Keeps list filters and pagination in the URL so they survive back navigation and reloads.
export function useListParams() {
  const [searchParams, setSearchParams] = useSearchParams();

  const updateParams = useCallback(
    (updates: ParamUpdates, { replace = true }: { replace?: boolean } = {}) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(updates)) {
            if (value === null || value === "") {
              next.delete(key);
            } else {
              next.set(key, String(value));
            }
          }
          return next;
        },
        { replace },
      );
    },
    [setSearchParams],
  );

  return { searchParams, updateParams };
}
