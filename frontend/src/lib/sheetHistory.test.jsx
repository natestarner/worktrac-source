import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HuddleRouter from '../components/shared/HuddleRouter';
import Modal from '../components/shared/Modal';
import { createSheetHistory } from './sheetHistory';

// Nate, 2026-12-30: the browser's Back closes an open sheet before it leaves the page. On the browser's own history.

let history;
let mounted;

function Sheet({ name, onClose, stays, children }) {
  return (
    <Modal title={name} onClose={stays ? () => stays() : onClose}>
      {children}
    </Modal>
  );
}

const refuses = vi.fn();

function Page({ name }) {
  const navigate = useNavigate();
  const location = useLocation();
  const how = useNavigationType();
  const [sheet, setSheet] = useState(null);
  const [second, setSecond] = useState(false);
  const button = (label, onClick) => <button type="button" onClick={onClick}>{label}</button>;
  return (
    <>
      <p data-testid="page">{name}</p>
      <p data-testid="how">{how}</p>
      <p data-testid="kept">{location.state?.kept ?? 'nothing'}</p>
      {button('Next page', () => navigate('/next'))}
      {button('Cancel', () => navigate(-1))}
      {button('Open', () => setSheet('Menu'))}
      {button('Open one that asks', () => setSheet('Asks'))}
      {button('Open one that is busy', () => setSheet('Busy'))}
      {sheet && (
        <Sheet name={sheet} onClose={sheet === 'Busy' ? null : () => setSheet(null)} stays={sheet === 'Asks' ? refuses : null}>
          {button('Other sheet', () => setSheet('Other'))}
          {button('On top', () => setSecond(true))}
          {button('Go', () => { setSheet(null); navigate('/next'); })}
          {button('Go, staying open', () => navigate('/next'))}
          {button('Keep the place and go', () => {
            navigate('.', { replace: true, state: { kept: 'the place' } });
            navigate('/next');
          })}
          {button('Keep the place', () => navigate('.', { replace: true, state: { kept: 'the place' } }))}
          {button('Delete', () => { setSheet(null); navigate('/list', { replace: true }); })}
          {button('Back out', () => { setSheet(null); navigate(-1); })}
          {button('Close, then go', async () => { setSheet(null); await null; navigate('/next'); })}
          {second && <Sheet name="Second" onClose={() => setSecond(false)} />}
        </Sheet>
      )}
    </>
  );
}

function open() {
  history = createSheetHistory();
  mounted = render(
    <HuddleRouter history={history}>
      <Routes>
        <Route path="/start" element={<Page key="start" name="start" />} />
        <Route path="/page" element={<Page key="page" name="page" />} />
        <Route path="*" element={<Page key="other" name="other" />} />
      </Routes>
    </HuddleRouter>,
  );
}

function reload() {
  history.dispose();
  mounted.unmount();
  open();
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 150)));
const press = async (name) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const go = async (steps) => {
  window.history.go(steps);
  await settle();
};
const page = () => window.location.pathname;
const shown = () => screen.getByTestId('page').textContent;
const sheets = () => screen.queryAllByRole('dialog').map((d) => d.querySelector('h2').textContent);

// On /page, with /start before it.
beforeEach(async () => {
  refuses.mockClear();
  sessionStorage.clear();
  window.scrollTo = vi.fn();
  window.history.pushState(null, '', '/start');
  open();
  act(() => history.push('/page'));
  await settle();
});
afterEach(() => history.dispose());

describe('Back with a sheet open', () => {
  it('closes the sheet, and the next one leaves the page', async () => {
    await press('Open');
    await go(-1);
    expect(sheets()).toEqual([]);
    expect(shown()).toBe('page');
    await go(-1);
    expect(shown()).toBe('start');
  });

  it('closes one at a time, the top one first', async () => {
    await press('Open');
    await press('On top');
    await go(-1);
    expect(sheets()).toEqual(['Menu']);
    await go(-1);
    expect(sheets()).toEqual([]);
    expect(shown()).toBe('page');
  });

  it('closes the sheet that took the place of another', async () => {
    await press('Open');
    await press('Other sheet');
    await go(-1);
    expect(sheets()).toEqual([]);
    expect(shown()).toBe('page');
  });

  it('stays with a sheet that asks something first, every time', async () => {
    await press('Open one that asks');
    await go(-1);
    await go(-1);
    expect(refuses).toHaveBeenCalledTimes(2);
    expect(sheets()).toEqual(['Asks']);
    expect(shown()).toBe('page');
  });

  it('is an ordinary Back where the sheet cannot be closed', async () => {
    await press('Open one that is busy');
    await go(-1);
    expect(shown()).toBe('start');
  });
});

describe('a sheet closed another way', () => {
  it('leaves no step behind, back or forward', async () => {
    await press('Open');
    await press('Close');
    expect(window.history.state.step).toBeUndefined();
    await go(1); // the browser still has the step
    expect(shown()).toBe('page');
    await go(-1);
    expect(shown()).toBe('start');
  });

  it.each(['Go', 'Close, then go', 'Go, staying open'])('and going on to a page: %s', async (how) => {
    await press('Open');
    await press(how);
    expect(page()).toBe('/next');
    expect(screen.getByTestId('how')).toHaveTextContent('PUSH');
    await go(-1);
    expect(shown()).toBe('page');
    expect(sheets()).toEqual([]);
    await go(-1);
    expect(shown()).toBe('start');
  });

  it('and going back from inside it leaves the page', async () => {
    await press('Open');
    await press('Back out');
    expect(shown()).toBe('start');
  });

  it("and another page in this one's place leaves nothing of this one", async () => {
    await press('Open');
    await press('Delete');
    expect(page()).toBe('/list');
    expect(window.history.state.step).toBeUndefined();
    await go(-1);
    expect(shown()).toBe('start');
    await go(1);
    expect(page()).toBe('/list');
  });
});

// Nate, 2026-12-31, on an iPhone: picked "Superset/circuit" from a sheet, began to drag, and was thrown out of the new
// routine. The step back was asked for again after a second, and the browser answered both.
describe('a browser slow to answer', () => {
  const SLOW = 1300;
  const answered = () => act(() => new Promise((resolve) => setTimeout(resolve, SLOW * 2 + 300)));
  beforeEach(() => {
    const quick = window.history.go.bind(window.history);
    vi.spyOn(window.history, 'go').mockImplementation((steps) => void setTimeout(() => quick(steps), SLOW));
  });
  afterEach(() => vi.restoreAllMocks());

  it('stays on the page when a sheet is closed', async () => {
    await press('Open');
    await press('Close');
    await answered();
    expect(shown()).toBe('page');
    expect(window.history.state.step).toBeUndefined();
    expect(window.history.go).toHaveBeenCalledTimes(1);
  });

  it('goes back one page, not two, from inside a sheet', async () => {
    act(() => history.push('/next'));
    await settle();
    await press('Open');
    await press('Back out');
    await answered();
    expect(shown()).toBe('page');
  });

  it('goes back one page for a Cancel tapped twice', async () => {
    act(() => history.push('/next'));
    await settle();
    await press('Cancel');
    await press('Cancel');
    await answered();
    expect(shown()).toBe('page');
  });

  it('keeps a sheet opened in the meantime', async () => {
    await press('Open');
    await press('Close');
    await press('Open');
    await answered();
    expect(sheets()).toEqual(['Menu']);
  });

  it('goes on to a page tapped in the meantime, and stays there', async () => {
    await press('Open');
    await press('Close');
    await press('Next page');
    await answered();
    expect(page()).toBe('/next');
  });
});

describe('what a page keeps in its entry', () => {
  it('is there after Back closed the sheet', async () => {
    await press('Open');
    await press('Keep the place');
    await go(-1);
    expect(screen.getByTestId('kept')).toHaveTextContent('the place');
    expect(window.history.state.usr).toEqual({ kept: 'the place' });
  });

  it('is there on the way back from a page opened in the sheet, after a reload of that page too', async () => {
    await press('Open');
    await press('Keep the place and go');
    expect(page()).toBe('/next');
    reload();
    await go(-1);
    expect(page()).toBe('/page');
    expect(screen.getByTestId('kept')).toHaveTextContent('the place');
  });
});

it('asks for nothing while the page still loads, and puts it right after', async () => {
  const state = vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
  const go = vi.spyOn(window.history, 'go');
  await press('Open');
  await press('Close');
  expect(go).not.toHaveBeenCalled();
  state.mockReturnValue('complete');
  history.check(); // HuddleRouter, on load
  await settle();
  expect(window.history.state.step).toBeUndefined();
  expect(shown()).toBe('page');
  vi.restoreAllMocks();
});

it('puts a page loaded again with a sheet open right', async () => {
  await press('Open');
  expect(window.history.state.step).toBeDefined();
  reload();
  await settle();
  expect(window.history.state.step).toBeUndefined();
  await go(-1);
  expect(shown()).toBe('start');
});
