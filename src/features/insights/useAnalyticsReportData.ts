import { useCallback, useEffect, useState } from 'react';
import { useFoodos } from '../../state/FoodosContext';
import type { BusinessAnalyticsReport } from '../../types/domain';

interface AnalyticsLoadState {
  key: string | null;
  report: BusinessAnalyticsReport | null;
  error: string | null;
}

export function useAnalyticsReportData(enabled = true) {
  const {
    dataMode,
    selectedBusiness,
    selectedBranchId,
    dateFilter,
    fetchAnalyticsReport,
  } = useFoodos();

  const [reloadTick, setReloadTick] = useState(0);
  const [state, setState] = useState<AnalyticsLoadState>({
    key: null,
    report: null,
    error: null,
  });

  const requestKey = `${dataMode}::${selectedBusiness.id}::${selectedBranchId}::${dateFilter.preset}::${dateFilter.customStart}::${dateFilter.customEnd}::${reloadTick}`;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchAnalyticsReport().then((res) => {
      if (cancelled) return;
      setState({
        key: requestKey,
        report: res.data,
        error: res.error?.message ?? null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, fetchAnalyticsReport, requestKey]);

  const refresh = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  const loading = enabled && state.key !== requestKey;

  return {
    loading,
    report: enabled ? state.report : null,
    error: enabled ? state.error : null,
    refresh,
  };
}
