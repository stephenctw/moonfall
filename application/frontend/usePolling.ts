import { useEffect, useEffectEvent } from "react";

// Only poll read-only resources here. A changed key retires the old request.
// Keep running in background tabs because deadlines follow chain time.
export function usePolling<T>(
  key: string | null,
  interval: number,
  load: (signal: AbortSignal) => Promise<T>,
  publish: (result: T) => void,
  onError: (error: unknown) => void,
) {
  const fetchValue = useEffectEvent(load);
  const accept = useEffectEvent(publish);
  const reject = useEffectEvent(onError);
  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number,
      busy = false,
      failures = 0;
    async function refresh() {
      if (signal.aborted || busy) return;
      clearTimeout(timer);
      busy = true;
      try {
        const data = await fetchValue(signal);
        if (!signal.aborted) {
          failures = 0;
          accept(data);
        }
      } catch (error) {
        if (!signal.aborted) {
          failures++;
          reject(error);
        }
      } finally {
        busy = false;
        if (!signal.aborted)
          timer = window.setTimeout(
            refresh,
            interval * Math.min(4, 2 ** failures),
          );
      }
    }
    window.addEventListener("online", refresh);
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("online", refresh);
    };
  }, [key, interval]);
}
