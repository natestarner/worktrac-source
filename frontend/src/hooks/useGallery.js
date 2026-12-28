import { useQuery } from '@tanstack/react-query';
import { getGallery } from '../api/shared';
import { queryKeys } from '../api/queryKeys';

// Explore (Duet loop 2): the featured creator and their routines. Warmed for offline
// (offlineCacheWarm), so it shows as last read whatever the connection. Nothing held and nothing
// fetched yet (a first offline boot) reads as empty: the Routines tab then shows no Explore section,
// as it does when nothing is switched on -- there is nothing of the person's own to lose by that.
export function useGallery(enabled = true) {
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
  return { creator: query.data?.creator ?? null, routines, loading: query.isLoading };
}
