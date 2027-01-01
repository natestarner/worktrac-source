import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { useOpenWeek } from './useOpenWeek';

// On the browser's own history, which is what Back, Forward and a reload go by.

function Page({ whose }) {
  const { opened, open, close, weeks, leaveFor } = useOpenWeek(whose, 2);
  return (
    <>
      <p data-testid="week" ref={weeks}>{opened ?? 'their own'}</p>
      {[2, 4, 6].map((n) => <button key={n} onClick={() => open(n)}>Week {n}</button>)}
      <button onClick={close}>Go to another week</button>
      <button onClick={() => leaveFor('/list')}>Delete</button>
    </>
  );
}

function List() {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/program')}>Open the program</button>;
}

const tree = (whose) => (
  <BrowserRouter>
    <Routes>
      <Route path="/program" element={<Page whose={whose} />} />
      <Route path="*" element={<List />} />
    </Routes>
  </BrowserRouter>
);

const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const shows = (week) => waitFor(() => expect(screen.getByTestId('week')).toHaveTextContent(week));
const leftProgram = () => screen.findByRole('button', { name: 'Open the program' });

beforeEach(() => {
  window.history.replaceState(null, '', '/list');
  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

it('goes back to the page from a week, however many were looked at, then out of the program', async () => {
  render(tree('7:3'));
  press('Open the program');
  press('Week 4');
  await shows('4');
  press('Week 6');
  await shows('6');
  window.history.back();
  await shows('their own');
  window.history.forward();
  await shows('6');
  window.history.go(-2);
  await leftProgram();
});

it('keeps the week over a reload, for the same person only', async () => {
  const { unmount } = render(tree('7:3'));
  press('Open the program');
  press('Week 4');
  await shows('4');
  unmount();
  const again = render(tree('7:3'));
  await shows('4');
  again.unmount();
  render(tree('8:3'));
  await shows('their own');
});

it("closes the week from the page's own week and from Go to another week", async () => {
  render(tree('7:3'));
  press('Open the program');
  for (const closing of ['Week 2', 'Go to another week']) {
    press('Week 4');
    await shows('4');
    press(closing);
    await shows('their own');
  }
  window.history.back();
  await leftProgram();
});

it('shows a tapped week at its heading, and Back where the tap was', async () => {
  render(tree('7:3'));
  press('Open the program');
  await waitFor(() => expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled());
  window.scrollY = 640;
  press('Week 4');
  await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1));
  window.history.back();
  await waitFor(() => expect(window.scrollTo).toHaveBeenLastCalledWith(0, 640));
  window.scrollY = 0;
});

it('leaves no step to a program that is gone', async () => {
  render(tree('7:3'));
  press('Open the program');
  press('Week 4');
  await shows('4');
  press('Delete');
  await leftProgram();
  expect(window.history.state.idx).toBe(1); // in the program's place, right after the list
});

// A person switch marks its own entry, where Back has nothing to go back to. Copied onto the week's, Back left the
// program (2.7's review, 2027-01-01).
it('keeps a person switch’s mark off the week’s own entry', async () => {
  window.history.replaceState({ usr: { switchedTo: true, from: 'programs' }, key: 'a', idx: 1 }, '', '/program');
  render(tree('7:3'));
  press('Week 4');
  await shows('4');
  expect(window.history.state.usr).toMatchObject({ from: 'programs', openWeek: { number: 4 } });
  expect(window.history.state.usr).not.toHaveProperty('switchedTo');
});
