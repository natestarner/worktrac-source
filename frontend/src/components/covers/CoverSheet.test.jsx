import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addCover, frameCover, removeCover } from '../../api/covers';
import { CoverPhotoError, coverFromFile } from '../../lib/coverUpload';
import { renderWithQuery } from '../../test/queryWrapper';
import CoverSheet from './CoverSheet';

const ui = vi.hoisted(() => ({ showToast: vi.fn(), openConfirm: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ui }));
vi.mock('../../api/covers', () => ({ addCover: vi.fn(), frameCover: vi.fn(), removeCover: vi.fn() }));
vi.mock('../../lib/coverUpload', async (original) => ({ ...(await original()), coverFromFile: vi.fn() }));
vi.mock('../../hooks/useRequireOnline', () => ({ useRequireOnline: () => ({ online: true, requireOnline: (action) => action }) }));

const COVER = { small: '/s.jpg', large: '/l.jpg', width: 2000, height: 1500, framings: { ALL: { x: 0.5, y: 0.4, zoom: 1.5 } } };
const PICKED = { blob: new Blob(['jpeg']), width: 3000, height: 2000 };

const onClose = vi.fn();
const open = (cover = null) =>
  renderWithQuery(<CoverSheet kind="routines" id={7} personId={3} cover={cover} card={(photo) => <div>{photo ?? 'the drawings'}</div>} onClose={onClose} />);
const choose = () => fireEvent.change(document.querySelector('input[type=file]'), { target: { files: [new File(['x'], 'a.heic')] } });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('CoverSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:picked');
    URL.revokeObjectURL = vi.fn();
    coverFromFile.mockResolvedValue(PICKED);
    addCover.mockResolvedValue(null);
    frameCover.mockResolvedValue(null);
    removeCover.mockResolvedValue(null);
  });

  it('starts from the drawings, then a chosen photo is framed once and sent whole', async () => {
    open();
    expect(screen.getByText('the drawings')).toBeInTheDocument();
    expect(screen.getByText('Until you add a photo, it shows the exercises.')).toBeInTheDocument();
    choose();
    await screen.findByTestId('cover-framer');
    // One framing, for the card and the page: nothing here asks which.
    expect(screen.queryByRole('tab')).toBeNull();
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } });
    fireEvent.keyDown(screen.getByTestId('cover-framer'), { key: 'ArrowRight' });
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [personId, kind, id, blob, framing] = addCover.mock.calls[0];
    expect([personId, kind, id, blob]).toEqual([3, 'routines', 7, PICKED.blob]);
    expect(framing.zoom).toBe(2);
    expect(framing.x).toBeCloseTo(0.48, 5);
    expect(ui.showToast).toHaveBeenCalledWith('Cover photo saved');
  });

  it('moves a saved photo without sending it again, and Center brings it back', async () => {
    open(COVER);
    fireEvent.keyDown(screen.getByTestId('cover-framer'), { key: 'ArrowDown' });
    press('Center');
    press('Save');
    await waitFor(() => expect(frameCover).toHaveBeenCalledWith(3, 'routines', 7, { x: 0.5, y: 0.5, zoom: 1.5 }));
    expect(addCover).not.toHaveBeenCalled();
  });

  // Found with Huddle's own seven covers, which are already the cover's shape: "Drag to move" did nothing.
  it('only offers a drag that would do something, and says so until the photo moves', async () => {
    const hint = () => document.querySelector('.cover-framer-hint');
    coverFromFile.mockResolvedValue({ ...PICKED, width: 2816, height: 1584 });
    open();
    choose();
    const framer = await screen.findByTestId('cover-framer');
    expect(hint()).toHaveTextContent('Pinch to zoom, then drag');
    fireEvent.pointerDown(framer, { pointerId: 1, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(framer, { pointerId: 1 });
    expect(hint()).not.toHaveClass('cover-framer-hint--gone');
    press('Zoom in');
    expect(screen.getByRole('slider', { name: 'Zoom' })).toHaveValue('1.25');
    expect(hint()).toHaveClass('cover-framer-hint--gone');
  });

  it('names the wheel to somebody with a mouse', () => {
    window.matchMedia = vi.fn(() => ({ matches: true }));
    open(COVER);
    expect(screen.getByText('Drag to move, scroll to zoom')).toBeInTheDocument();
    delete window.matchMedia;
  });

  it('holds the photo still while it is being saved', async () => {
    frameCover.mockReturnValue(new Promise(() => {}));
    open(COVER);
    const style = () => screen.getByTestId('cover-framer').querySelector('img').getAttribute('style');
    const before = style();
    press('Save');
    await waitFor(() => expect(screen.getByRole('slider', { name: 'Zoom' })).toBeDisabled());
    fireEvent.keyDown(screen.getByTestId('cover-framer'), { key: 'ArrowDown' });
    expect(style()).toBe(before);
  });

  it('says why a photo cannot be used, and keeps the one there', async () => {
    coverFromFile.mockRejectedValue(new CoverPhotoError('That photo is too small.'));
    open(COVER);
    choose();
    expect(await screen.findByRole('alert')).toHaveTextContent('That photo is too small.');
    expect(screen.getByTestId('cover-framer').querySelector('img')).toHaveAttribute('src', '/l.jpg');
  });

  it('stays open with the photo when saving fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    addCover.mockRejectedValue(new Error('gone'));
    open();
    choose();
    await screen.findByTestId('cover-framer');
    press('Save');
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save that photo. Try again.');
    expect(screen.getByTestId('cover-framer')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Remove asks first for a saved photo, and only puts back an unsaved one', async () => {
    open(COVER);
    choose();
    await waitFor(() => expect(screen.getByTestId('cover-framer').querySelector('img')).toHaveAttribute('src', 'blob:picked'));
    press('Remove');
    expect(ui.openConfirm).not.toHaveBeenCalled();
    expect(screen.getByTestId('cover-framer').querySelector('img')).toHaveAttribute('src', '/l.jpg');
    press('Remove');
    expect(removeCover).not.toHaveBeenCalled();
    ui.openConfirm.mock.calls[0][1]();
    await waitFor(() => expect(removeCover).toHaveBeenCalledWith(3, 'routines', 7));
  });
});
