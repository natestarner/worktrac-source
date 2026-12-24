import { useQuery } from '@tanstack/react-query';
import { getTrainerMessages } from '../api/reminders';
import { queryKeys } from '../api/queryKeys';

// Whether this login hears from its trainer: { on }. Asked for when App settings opens rather than carried
// on /me, the app's hottest request, for a switch most people never touch.
//
// staleTime 0: always checked again on opening. The saved copy lags a change by a second or so, and under
// the usual 60s a reload in that second showed "On" to someone who had just turned it off.
export function useTrainerMessages(enabled) {
  return useQuery({
    queryKey: queryKeys.trainerMessages(),
    queryFn: getTrainerMessages,
    enabled,
    staleTime: 0,
  });
}
