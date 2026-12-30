import { useIsRestoring, useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { EARLY_ACCESS, hasEarlyAccess } from '../utils/earlyAccess';
import { getGallery } from '../api/shared';
import { queryKeys } from '../api/queryKeys';

// Explore (Duet loop 2): the featured creator, and their programs and routines. Warmed for offline
// (offlineCacheWarm), so it shows as last read whatever the connection. Nothing held and nothing
// fetched yet (a first offline boot) reads as empty: the Routines tab then shows no Explore section,
// as it does when nothing is switched on -- there is nothing of the person's own to lose by that.
export function useGallery(enabled = true) {
  const { account } = useAuth();
  const isRestoring = useIsRestoring();
  const query = useQuery({
    queryKey: queryKeys.gallery(),
    queryFn: getGallery,
    enabled,
    // Asked again each time Routines opens (Duet loop 3, S3): a routine switched off or deleted must
    // leave Explore then, not up to five minutes later. What is held shows meanwhile, and offline it
    // is all there is (the warm). The server caches the answer for a minute per replica.
    staleTime: 0,
  });
  const routines = query.data?.routines ?? [];
  // A gallery held from before programs has none.
  const programs = (hasEarlyAccess(account, EARLY_ACCESS.PROGRAMS) && query.data?.programs) || [];
  return {
    creator: query.data?.creator ?? null,
    routines,
    programs,
    loading: query.isLoading,
    // The first answer is still on its way, from this device or the server. Never true for a read that can't finish.
    arriving: query.data === undefined && (isRestoring || query.isLoading),
  };
}
