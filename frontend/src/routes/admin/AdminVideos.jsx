import { useCallback, useState } from 'react';
import { getLibraryVideos, getTurnedOffVideos, turnOffVideo, turnOnVideo } from '../../api/admin';
import { useAdminData } from '../../hooks/useAdminData';
import { formatDateTime } from '../../utils/datetime';
import { watchUrl } from '../../utils/exerciseVideo';
import { useUI } from '../../context/UIContext';
import AdminTable from '../../components/admin/AdminTable';
import Button from '../../components/shared/Button';
import Input from '../../components/shared/Input';
import SectionLabel from '../../components/shared/SectionLabel';
import Skeleton from '../../components/shared/Skeleton';

// The how-to video curation queue: every library exercise with no video to show, the ones people
// actually log first. Read-only: a library exercise's video is added by a reviewed CSV and
// a migration (docs/exercise-videos/README.md), never from here.
//
// Two reasons a row is here. "No video yet": none was found (most of these are Muscle & Strength
// clips on their site-locked Vimeo player). "Hidden": the daily check (ExerciseVideoChecker) found
// the YouTube video gone and stopped showing it -- the dead id is linked, so it can be confirmed and
// replaced.

function Reason({ row }) {
  if (row.reason !== 'unavailable') {
    return <span style={{ color: 'var(--color-muted)' }}>No video yet</span>;
  }
  return (
    <span>
      <span style={{ color: 'var(--color-danger)', fontWeight: 700 }}>Hidden</span>
      {' '}— gone from YouTube
      {row.checkedAt ? `, checked ${formatDateTime(row.checkedAt)}` : ''} (
      <a href={watchUrl({ videoId: row.videoId })} target="_blank" rel="noopener noreferrer">
        {row.videoId}
      </a>
      )
    </span>
  );
}

function reasonText(row) {
  if (row.reason !== 'unavailable') return 'No video yet';
  return `Hidden gone from YouTube ${row.videoId ?? ''} ${row.checkedAt ? formatDateTime(row.checkedAt) : ''}`.trim();
}

const COLUMNS = [
  { key: 'name', label: 'Exercise' },
  {
    key: 'reason',
    label: 'Why',
    render: (row) => <Reason row={row} />,
    filterText: reasonText,
    sortValue: reasonText,
  },
  { key: 'peopleUsing', label: 'People using it' },
];

// The videos nobody can use, wherever they are: Huddle's own, a household's, and every copy that came with a shared
// routine. Turning one off is what a report ("Report this video") is answered with; turning it on brings it back
// where it was. Plain async handlers, as in AdminAccounts.
function TurnedOffVideos() {
  const fetchFn = useCallback(() => getTurnedOffVideos(), []);
  const { data, error, refetch } = useAdminData(fetchFn);
  const { showToast } = useUI();
  const [video, setVideo] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function run(action, message) {
    setBusy(true);
    setProblem('');
    try {
      await action();
      showToast(message);
      await refetch();
      return true;
    } catch (err) {
      setProblem(err?.message || 'That did not work. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (await run(() => turnOffVideo(video.trim()), 'That video is off everywhere.')) setVideo('');
  }

  const columns = [
    {
      key: 'videoId',
      label: 'Video',
      render: (row) => (
        <a href={watchUrl({ videoId: row.videoId })} target="_blank" rel="noopener noreferrer">
          {row.videoId}
        </a>
      ),
    },
    { key: 'turnedOffAt', label: 'Turned off', render: (row) => formatDateTime(row.turnedOffAt) },
    { key: 'turnedOffBy', label: 'By' },
    { key: 'exercises', label: 'Exercises with it' },
    {
      key: 'actions',
      label: '',
      sortable: false,
      filter: false,
      render: (row) => (
        <Button size="sm" disabled={busy} onClick={() => run(() => turnOnVideo(row.videoId), 'That video is back.')} aria-label={`Turn ${row.videoId} back on`}>
          Turn back on
        </Button>
      ),
    },
  ];

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <SectionLabel as="h2">Turned off</SectionLabel>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--color-muted)' }}>
        A video turned off here can&rsquo;t be played or added in Huddle, wherever it is.
      </p>
      <form onSubmit={submit} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
        <div style={{ flex: '1 1 260px', maxWidth: 420 }}>
          <Input
            id="turn-off-video"
            value={video}
            onChange={(e) => setVideo(e.target.value)}
            placeholder="A YouTube link or video id"
            aria-label="Video to turn off"
            error={problem}
          />
        </div>
        <Button type="submit" disabled={busy || !video.trim()}>
          Turn off
        </Button>
      </form>
      {error && <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>}
      <AdminTable
        tableId="turned-off-videos"
        name="Turned-off videos"
        columns={columns}
        rows={data ?? []}
        rowKey={(row) => row.videoId}
        emptyMessage="No video is turned off."
      />
    </section>
  );
}

export default function AdminVideos() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <LibraryVideos />
      <TurnedOffVideos />
    </div>
  );
}

function LibraryVideos() {
  const fetchFn = useCallback(() => getLibraryVideos(), []);
  const { data, loading, error } = useAdminData(fetchFn);

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} height={40} />
        ))}
      </div>
    );
  }

  if (error) {
    return <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--color-muted)' }}>
        {data.withVideoCount} of {data.libraryCount} library exercises have a how-to video.{' '}
        {data.missing.length} don&rsquo;t, most-used first.
      </p>
      <AdminTable
        tableId="videos"
        name="Exercises"
        columns={COLUMNS}
        rows={data.missing}
        rowKey={(row) => row.exerciseId}
        emptyMessage="Every library exercise has a video."
      />
    </div>
  );
}
