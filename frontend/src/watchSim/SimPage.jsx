import { useEffect } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import WatchSync from '../components/watch/WatchSync';
import { AppStateProvider, useAppState } from '../context/AppStateContext';
import { TimedPlayProvider, useTimedPlay } from '../context/TimedPlayContext';
import { queryClient } from '../lib/queryClient';

// What the page's own screens would do, handed out to the test after every render.
function Probe({ into }) {
  const app = useAppState();
  const play = useTimedPlay();
  useEffect(() => {
    Object.assign(into, { app, play });
  });
  return null;
}

/** The part of the app that the Apple Watch talks to, as AppShell mounts it. */
export default function SimPage({ into }) {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AppStateProvider>
          <TimedPlayProvider>
            <WatchSync />
            <Probe into={into} />
          </TimedPlayProvider>
        </AppStateProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
