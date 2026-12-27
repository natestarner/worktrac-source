import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKeepPlace, useOpensAtTop, useRestoreListScroll } from './useListScroll';

function List({ ready = true }) {
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();
  useRestoreListScroll(ready);
  const { state } = useLocation();
  return (
    <button
      type="button"
      onClick={() => {
        keepPlace({ picked: 'b' });
        navigate('/detail');
      }}
    >
      Open, last picked {state?.picked ?? 'nothing'}
    </button>
  );
}
function Detail() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>Back</button>;
}

describe('coming back to a long page', () => {
  beforeEach(() => vi.spyOn(window, 'scrollTo').mockImplementation(() => {}));
  afterEach(() => {
    vi.restoreAllMocks();
    window.scrollY = 0;
  });

  it('returns to the same place, with what was picked', () => {
    render(
      <MemoryRouter initialEntries={['/list']}>
        <Routes>
          <Route path="/list" element={<List />} />
          <Route path="/detail" element={<Detail />} />
        </Routes>
      </MemoryRouter>,
    );
    window.scrollY = 640;
    fireEvent.click(screen.getByRole('button', { name: 'Open, last picked nothing' }));
    expect(window.scrollTo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: 'Open, last picked b' })).toBeInTheDocument();
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 640);
  });

  it('waits until the page is drawn', () => {
    const at = (ready) => (
      <MemoryRouter initialEntries={[{ pathname: '/list', state: { listScrollY: 300 } }]}>
        <List ready={ready} />
      </MemoryRouter>
    );
    const { rerender } = render(at(false));
    expect(window.scrollTo).not.toHaveBeenCalled();
    rerender(at(true));
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 300);
  });

  it('opens a detail at its top, and comes Back to its place in it', () => {
    function Middle() {
      const navigate = useNavigate();
      const keepPlace = useKeepPlace();
      useOpensAtTop(true);
      return <button type="button" onClick={() => { keepPlace(); navigate('/detail'); }}>Deeper</button>;
    }
    render(
      <MemoryRouter initialEntries={['/list']}>
        <Routes>
          <Route path="/list" element={<Link to="/middle">Open</Link>} />
          <Route path="/middle" element={<Middle />} />
          <Route path="/detail" element={<Detail />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Open' }));
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    window.scrollY = 420;
    fireEvent.click(screen.getByRole('button', { name: 'Deeper' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 420);
  });
});
