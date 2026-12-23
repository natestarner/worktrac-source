import { useQuery } from '@tanstack/react-query';
import { getTrainerMessages } from '../api/reminders';
import { queryKeys } from '../api/queryKeys';

// Whether this login hears from its trainer: { on }. Asked for when App settings opens rather than carried
// on /me, the app's hottest request, for a switch most people never touch.
export function useTrainerMessages(enabled) {
  return useQuery({ queryKey: queryKeys.trainerMessages(), queryFn: getTrainerMessages, enabled });
}
