import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RemindClientModal from './RemindClientModal';
import { remindClient } from '../../api/reminders';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';

vi.mock('../../api/reminders', () => ({ remindClient: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));

const delivery = readFileSync(
  resolve(process.cwd(), '../backend/src/main/java/com/worktrac/backend/reminder/ClientReminderDelivery.java'), 'utf8');

const people = [
  { id: 9, name: 'Riley', isPrimary: true },
  { id: 4, name: 'Alex', isPrimary: false },
  { id: 1, name: 'Casey', isPrimary: false },
];
const client = { personId: 1, personName: 'Casey' };

describe('RemindClientModal', () => {
  const showToast = vi.fn();
  const onClose = vi.fn();
  const onSent = vi.fn();
  const open = () => render(<RemindClientModal client={client} onClose={onClose} onSent={onSent} />);

  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue({ showToast });
    useAuth.mockReturnValue({ people });
    remindClient.mockResolvedValue(undefined);
  });

  it('shows what the client will get, from the signed-in trainer', () => {
    open();
    expect(screen.getByText('Riley sent you a reminder')).toBeInTheDocument();
  });

  it('is from the assistant when an assistant sends it', () => {
    useAuth.mockReturnValue({ people, membership: { accountRole: 'MANAGER', personId: 4 } });
    open();
    expect(screen.getByText('Alex sent you a reminder')).toBeInTheDocument();
  });

  // The server writes the real message, so the preview is only honest while the two agree.
  it('previews the words the server sends', () => {
    open();
    expect(delivery).toContain('" sent you a reminder"');
    expect(delivery).toContain(`"${document.querySelector('.reminder-preview-body').textContent}"`);
  });

  it('sends, says so and closes', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Send reminder' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(remindClient).toHaveBeenCalledWith(1);
    expect(onSent).toHaveBeenCalledWith(1);
    expect(showToast).toHaveBeenCalledWith('Reminder sent to Casey');
  });

  it("shows the server's own reason when it refuses, and stays open", async () => {
    remindClient.mockRejectedValue(Object.assign(new Error('Casey already got a reminder in the last day. Try again tomorrow.'), { status: 429 }));
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Send reminder' }));
    // In the sheet itself: it covers a toast.
    expect(await screen.findByText('Casey already got a reminder in the last day. Try again tomorrow.')).toBeInTheDocument();
    expect(onSent).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
