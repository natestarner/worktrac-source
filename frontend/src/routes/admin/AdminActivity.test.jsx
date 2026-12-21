import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminActivity from './AdminActivity';
import {
  listRegistrationEvents,
  getRegistrationAlertSettings,
  updateRegistrationAlertSettings,
  previewTestData,
  deleteTestData,
} from '../../api/admin';
import { useUI } from '../../context/UIContext';

vi.mock('../../api/admin', () => ({
  listRegistrationEvents: vi.fn(),
  getRegistrationAlertSettings: vi.fn(),
  updateRegistrationAlertSettings: vi.fn(),
  previewTestData: vi.fn(),
  deleteTestData: vi.fn(),
}));

vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));

const SAMPLE_EVENTS = [
  {
    id: 1,
    email: 'jo@example.com',
    eventType: 'REGISTER_STARTED',
    detail: null,
    ipAddress: '1.2.3.4',
    messageId: null,
    createdAt: '2026-08-03T10:00:00Z',
  },
  {
    id: 2,
    email: 'jo@example.com',
    eventType: 'VERIFICATION_EMAIL_FAILED',
    detail: 'ACS send did not succeed: status=FAILED code=SenderNotVerified',
    ipAddress: null,
    messageId: null,
    createdAt: '2026-08-03T10:00:05Z',
  },
];

const DEFAULT_SETTINGS = {
  alertOnRegistrationConfirmed: false,
  alertOnSendFailure: true,
  alertOnDeliveryFailure: true,
};

describe('AdminActivity', () => {
  let openConfirm;
  let showToast;

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    listRegistrationEvents.mockResolvedValue(SAMPLE_EVENTS);
    getRegistrationAlertSettings.mockResolvedValue(DEFAULT_SETTINGS);
    updateRegistrationAlertSettings.mockResolvedValue(DEFAULT_SETTINGS);
    openConfirm = vi.fn();
    showToast = vi.fn();
    useUI.mockReturnValue({ openConfirm, showToast });
  });

  it('renders the event feed once loaded', async () => {
    render(<AdminActivity />);

    expect(await screen.findByText('REGISTER_STARTED')).toBeInTheDocument();
    expect(screen.getAllByText('jo@example.com')).toHaveLength(2);
    expect(screen.getByText('VERIFICATION_EMAIL_FAILED')).toBeInTheDocument();
    expect(screen.getByText(/SenderNotVerified/)).toBeInTheDocument();
  });

  it('shows an empty message when there is no activity', async () => {
    listRegistrationEvents.mockResolvedValue([]);
    render(<AdminActivity />);

    expect(await screen.findByText('No registration activity yet.')).toBeInTheDocument();
  });

  it('remembers "Only show issues" on this device', async () => {
    const first = render(<AdminActivity />);
    await screen.findByText('REGISTER_STARTED');
    fireEvent.click(screen.getByLabelText('Only show issues'));
    first.unmount();

    render(<AdminActivity />);
    expect(await screen.findByText('VERIFICATION_EMAIL_FAILED')).toBeInTheDocument();
    expect(screen.queryByText('REGISTER_STARTED')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Only show issues')).toBeChecked();
  });

  it('"Only show issues" hides positive events like REGISTER_STARTED', async () => {
    render(<AdminActivity />);
    await screen.findByText('REGISTER_STARTED');

    fireEvent.click(screen.getByLabelText('Only show issues'));

    expect(screen.queryByText('REGISTER_STARTED')).not.toBeInTheDocument();
    expect(screen.getByText('VERIFICATION_EMAIL_FAILED')).toBeInTheDocument();
  });

  it('treats the new safety-net event types as issues and password-reset sends as positive', async () => {
    listRegistrationEvents.mockResolvedValue([
      { ...SAMPLE_EVENTS[0], id: 3, eventType: 'REGISTRATION_EMAIL_DISPATCH_MISSING' },
      { ...SAMPLE_EVENTS[0], id: 4, eventType: 'ADMIN_ALERT_FAILED' },
      { ...SAMPLE_EVENTS[0], id: 5, eventType: 'PASSWORD_RESET_EMAIL_SENT' },
    ]);
    render(<AdminActivity />);

    fireEvent.click(await screen.findByLabelText('Only show issues'));

    expect(screen.getByText('REGISTRATION_EMAIL_DISPATCH_MISSING')).toBeInTheDocument();
    expect(screen.getByText('ADMIN_ALERT_FAILED')).toBeInTheDocument();
    expect(screen.queryByText('PASSWORD_RESET_EMAIL_SENT')).not.toBeInTheDocument();
  });

  it('renders a legend explaining event colors and the sent-vs-delivered distinction', async () => {
    render(<AdminActivity />);
    await screen.findByText('REGISTER_STARTED');

    expect(screen.getByText('Legend')).toBeInTheDocument();
    expect(screen.getByText(/not proof the email reached anyone/i)).toBeInTheDocument();
  });

  it('gives the Detail cell a title attribute with the full untruncated text', async () => {
    const longDetail =
      'ACS send did not succeed: status=FAILED code=SenderNotVerified message=The sender domain has not completed verification and cannot be used to send email until DNS records are confirmed';
    listRegistrationEvents.mockResolvedValue([{ ...SAMPLE_EVENTS[1], detail: longDetail }]);
    render(<AdminActivity />);

    const cell = await screen.findByTitle(longDetail);
    expect(cell).toHaveTextContent(longDetail);
  });

  it('toggling an alert-settings checkbox saves and refetches the settings', async () => {
    render(<AdminActivity />);

    const sendFailureCheckbox = await screen.findByLabelText(
      "A verification, success, or password-reset email fails to send, or a registration's email dispatch never runs at all",
    );
    expect(sendFailureCheckbox).toBeChecked();

    updateRegistrationAlertSettings.mockResolvedValue({ ...DEFAULT_SETTINGS, alertOnSendFailure: false });
    getRegistrationAlertSettings.mockResolvedValue({ ...DEFAULT_SETTINGS, alertOnSendFailure: false });

    fireEvent.click(sendFailureCheckbox);

    await waitFor(() =>
      expect(updateRegistrationAlertSettings).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        alertOnSendFailure: false,
      }),
    );
    await waitFor(() => expect(getRegistrationAlertSettings).toHaveBeenCalledTimes(2));
  });

  it('previews counts and opens the confirm dialog before deleting test data', async () => {
    previewTestData.mockResolvedValue({
      accountCount: 3,
      loginCount: 4,
      registrationEventCount: 42,
      pendingRegistrationCount: 1,
    });
    render(<AdminActivity />);
    await screen.findByText('REGISTER_STARTED');

    fireEvent.click(screen.getByRole('button', { name: 'Delete all e2e test data' }));

    await waitFor(() => expect(previewTestData).toHaveBeenCalled());
    expect(openConfirm).toHaveBeenCalledWith(
      expect.stringContaining(
        '3 test household(s), 4 test login(s), 42 activity event(s), and 1 pending registration(s)',
      ),
      expect.any(Function),
      { title: 'Delete e2e test data?' },
    );
    // Both address patterns the e2e suites use, not just the legacy one.
    const message = openConfirm.mock.calls[0][0];
    expect(message).toContain('huddle+…@starner.co');
    expect(message).toContain('e2e-…@example.com');
    // Nothing deleted yet -- only confirming actually calls the delete endpoint.
    expect(deleteTestData).not.toHaveBeenCalled();
  });

  it('deletes test data, shows a toast, and refetches the feed once the dialog is confirmed', async () => {
    previewTestData.mockResolvedValue({ accountCount: 1, registrationEventCount: 2, pendingRegistrationCount: 0 });
    deleteTestData.mockResolvedValue({ accountCount: 1, registrationEventCount: 2, pendingRegistrationCount: 0 });
    render(<AdminActivity />);
    await screen.findByText('REGISTER_STARTED');

    fireEvent.click(screen.getByRole('button', { name: 'Delete all e2e test data' }));
    await waitFor(() => expect(openConfirm).toHaveBeenCalled());

    // Simulate the shared ConfirmDialog's "Delete" button invoking the callback it was given.
    const confirmCallback = openConfirm.mock.calls[0][1];
    listRegistrationEvents.mockResolvedValue([]);
    await act(async () => {
      await confirmCallback();
    });

    expect(deleteTestData).toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Deleted all e2e test data.');
    await waitFor(() => expect(listRegistrationEvents).toHaveBeenCalledTimes(2));
  });

  // One press works for a bounded time, so a large backlog is cleared over several presses; the
  // toast must say so rather than claim everything went.
  it('says how many households are left when one press does not finish', async () => {
    previewTestData.mockResolvedValue({ accountCount: 900, registrationEventCount: 0, pendingRegistrationCount: 0 });
    deleteTestData.mockResolvedValue({
      accountCount: 600,
      registrationEventCount: 0,
      pendingRegistrationCount: 0,
      loginCount: 600,
      remainingAccountCount: 300,
      complete: false,
    });
    render(<AdminActivity />);
    await screen.findByText('REGISTER_STARTED');

    fireEvent.click(screen.getByRole('button', { name: 'Delete all e2e test data' }));
    await waitFor(() => expect(openConfirm).toHaveBeenCalled());
    await act(async () => {
      await openConfirm.mock.calls[0][1]();
    });

    expect(showToast).toHaveBeenCalledWith(
      'Deleted 600 test household(s). 300 left: press the button again to carry on.',
      { tone: 'info', durationMs: 8000 },
    );
    expect(showToast).not.toHaveBeenCalledWith('Deleted all e2e test data.');
  });

  it("shows the server's reason when a cleanup is already running", async () => {
    previewTestData.mockResolvedValue({ accountCount: 1, registrationEventCount: 0, pendingRegistrationCount: 0 });
    deleteTestData.mockRejectedValue(
      Object.assign(new Error('A test-data cleanup is already running. Try again in a minute.'), { status: 409 }),
    );
    render(<AdminActivity />);
    await screen.findByText('REGISTER_STARTED');

    fireEvent.click(screen.getByRole('button', { name: 'Delete all e2e test data' }));
    await waitFor(() => expect(openConfirm).toHaveBeenCalled());
    await act(async () => {
      await openConfirm.mock.calls[0][1]();
    });

    expect(showToast).toHaveBeenCalledWith('A test-data cleanup is already running. Try again in a minute.', {
      tone: 'error',
    });
    expect(showToast).not.toHaveBeenCalledWith('Deleted all e2e test data.');
  });

  // Duet loop 3: a deleted login's rows keep the event with the address blanked, and say so.
  it('names a row whose address was forgotten "deleted login"', async () => {
    listRegistrationEvents.mockResolvedValue([{ ...SAMPLE_EVENTS[0], id: 9, email: '' }]);
    render(<AdminActivity />);

    expect(await screen.findByText('deleted login')).toBeInTheDocument();
  });
});
