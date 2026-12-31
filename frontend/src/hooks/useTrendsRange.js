import { useAppState } from '../context/AppStateContext';
import { useHistoryWindow } from './useHistoryWindow';
import { ALL_WEEKS } from '../utils/trendsPeriod';
import { rangeOptions } from '../components/trends/periodWords';

// The time picked at the top of Trends, for all three of its pages, with the Free window it has to fit. Free has no
// 12 weeks (Nate, 2026-12-30: nearly the same as its 90 days), so 12, which everybody starts on, reads as the 90
// days there. The pick itself is kept, and is 12 weeks again on Plus.
export function useTrendsRange(personId) {
  const { trendsRangeWeeks, setTrendsRange } = useAppState();
  const { historyWindow } = useHistoryWindow(personId);
  const windowStart = historyWindow?.windowStart ?? null;
  const offered = rangeOptions(windowStart).some((option) => option.value === trendsRangeWeeks);
  return { weeks: offered ? trendsRangeWeeks : ALL_WEEKS, setTrendsRange, historyWindow, windowStart };
}
