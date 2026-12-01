import { useEffect } from 'react';
import { act, render } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PageViewBeacon from './PageViewBeacon';
import { sendPageView } from '../../lib/native';

vi.mock('../../lib/native', () => ({ sendPageView: vi.fn() }));

const router = { navigate: null };
function Navigator() {
  const navigate = useNavigate();
  useEffect(() => {
    router.navigate = navigate;
  }, [navigate]);
  return null;
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PageViewBeacon />
      <Navigator />
    </MemoryRouter>,
  );
}

describe('PageViewBeacon', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('counts each page once per visit, not once per path or render', () => {
    renderAt('/app/log/exercise/1');
    expect(sendPageView).toHaveBeenCalledWith('/app/log/exercise');

    // Another exercise is the same page.
    act(() => router.navigate('/app/log/exercise/2'));
    expect(sendPageView).toHaveBeenCalledTimes(1);
  });

  it('counts a move to a different page', () => {
    renderAt('/app/log');
    act(() => router.navigate('/app/history'));
    expect(sendPageView.mock.calls.map(([page]) => page)).toEqual(['/app/log', '/app/history']);
  });

  it('sends nothing on a page that is not counted', () => {
    renderAt('/admin/errors');
    expect(sendPageView).not.toHaveBeenCalled();
  });
});
