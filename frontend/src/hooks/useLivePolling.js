import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Clean, configurable polling hook for live election counting.
 * Pauses automatically when the browser tab is hidden and degrades gracefully
 * into a non-disruptive `isReconnecting` state when a poll fails.
 */
export const useLivePolling = (fetcher, { intervalMs = 5000, enabled = true } = {}) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [isLive, setIsLive] = useState(enabled);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState(null);

  const fetcherRef = useRef(fetcher);
  const inFlightRef = useRef(false);

  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  const runFetch = useCallback(async ({ silent = false } = {}) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;

    if (silent) setIsRefreshing(true);
    else setLoading(true);

    try {
      const result = await fetcherRef.current();
      setData(result);
      setError(null);
      setIsReconnecting(false);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err);
      if (silent) {
        setIsReconnecting(true);
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    runFetch({ silent: false });
  }, [runFetch]);

  useEffect(() => {
    if (!isLive || intervalMs <= 0) return undefined;

    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        runFetch({ silent: true });
      }
    }, intervalMs);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        runFetch({ silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isLive, intervalMs, runFetch]);

  const toggleLive = useCallback(() => setIsLive((prev) => !prev), []);
  const refresh = useCallback(() => runFetch({ silent: Boolean(data) }), [runFetch, data]);

  return {
    data,
    setData,
    loading,
    isRefreshing,
    isReconnecting,
    isLive,
    toggleLive,
    lastUpdated,
    error,
    refresh,
  };
};

export default useLivePolling;
