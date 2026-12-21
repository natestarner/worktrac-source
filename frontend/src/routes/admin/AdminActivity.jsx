import { useCallback, useMemo, useState } from 'react';
import {
  listRegistrationEvents,
  getRegistrationAlertSettings,
  updateRegistrationAlertSettings,
  previewTestData,
  deleteTestData,
} from '../../api/admin';
import { useAdminData } from '../../hooks/useAdminData';
import { useUI } from '../../context/UIContext';
import { formatDateTime } from '../../utils/datetime';
import AdminTable from '../../components/admin/AdminTable';
import { loadTablePref, saveTablePref } from '../../lib/adminTablePrefs';
import Skeleton from '../../components/shared/Skeleton';

// Event types that represent "things went as expected" -- everything else (wrong code,
// expired, locked, rate-limited, a send/delivery failure, a bounce, spam, ...) is treated as
// an issue for badge coloring and the "Only show issues" filter.
const POSITIVE_EVENT_TYPES = new Set([
  'REGISTER_STARTED',
  'RESEND_REQUESTED',
  'CONFIRM_SUCCESS',
  'SOCIAL_SIGN_UP',
  'VERIFICATION_EMAIL_SENT',
  'SUCCESS_EMAIL_SENT',
  'PASSWORD_RESET_EMAIL_SENT',
  'PASSWORD_RESET_SUCCESS_EMAIL_SENT',
  'EMAIL_CHANGE_REQUESTED',
  'EMAIL_CHANGE_CONFIRMED',
  'EMAIL_CHANGE_CODE_EMAIL_SENT',
  'EMAIL_CHANGE_NOTICE_EMAIL_SENT',
  'EMAIL_CHANGE_CONFIRMATION_EMAIL_SENT',
  'EMAIL_DELIVERED',
]);

function isIssue(eventType) {
  return !POSITIVE_EVENT_TYPES.has(eventType);
}

function EventBadge({ eventType }) {
  const issue = isIssue(eventType);
  return (
    <span
      style={{
        fontSize: 12,
        fontWeight: 700,
        padding: '2px 8px',
        borderRadius: 6,
        whiteSpace: 'nowrap',
        background: issue ? 'var(--color-warning-bg)' : 'var(--color-success-bg)',
        color: issue ? 'var(--color-danger)' : 'var(--color-success)',
      }}
    >
      {eventType}
    </span>
  );
}

const COLUMNS = [
  { key: 'createdAt', label: 'Time', render: (row) => formatDateTime(row.createdAt) },
  // A deleted login's rows keep the event with the address blanked (LoginDeletionService,
  // RegistrationEmailEventListener's FORGOTTEN), so an empty address is named, not left blank.
  { key: 'email', label: 'Email', render: (row) => row.email || <em>deleted login</em> },
  { key: 'eventType', label: 'Event', render: (row) => <EventBadge eventType={row.eventType} /> },
  {
    key: 'detail',
    label: 'Detail',
    wrap: true,
    // title gives a native tooltip with the untruncated text too, in case the wrapped column
    // still isn't wide enough for a very long SMTP diagnostic.
    render: (row) => (row.detail ? <span title={row.detail}>{row.detail}</span> : '—'),
  },
  { key: 'ipAddress', label: 'IP', render: (row) => row.ipAddress || '—' },
  { key: 'messageId', label: 'Message ID', render: (row) => row.messageId || '—' },
];

// Explains the two things that are easy to misread at a glance: what each event type actually
// means, and -- most importantly -- that a *_SENT event is not proof of delivery. Placed above
// the alert settings panel per admin feedback that the raw event-type strings alone weren't
// self-explanatory.
function ActivityLegend() {
  return (
    <div
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 16,
        padding: '16px 20px',
        marginBottom: 20,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        fontSize: 13,
      }}
    >
      <div style={{ fontSize: 14, fontWeight: 700 }}>Legend</div>
      <div>
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            padding: '2px 8px',
            borderRadius: 6,
            background: 'var(--color-success-bg)',
            color: 'var(--color-success)',
          }}
        >
          green
        </span>{' '}
        = expected step in a healthy registration.{' '}
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            padding: '2px 8px',
            borderRadius: 6,
            background: 'var(--color-warning-bg)',
            color: 'var(--color-danger)',
          }}
        >
          red
        </span>{' '}
        = worth a look -- check the Detail column for the reason.
      </div>
      <div>
        <strong>Registration flow:</strong> REGISTER_STARTED / RESEND_REQUESTED / CONFIRM_SUCCESS
        are the happy path. SOCIAL_SIGN_UP is an account created with Apple or Google, which skips
        the emailed code. REGISTER_DUPLICATE_EMAIL, REGISTER_RATE_LIMITED, RESEND_THROTTLED,
        RESEND_NOT_FOUND, and CONFIRM_WRONG_CODE / CONFIRM_EXPIRED / CONFIRM_LOCKED /
        CONFIRM_NOT_FOUND are the ways it can fail before an account is created.
      </div>
      <div>
        <strong>Email -- two different things, don't conflate them:</strong> *_EMAIL_SENT only
        means Azure Communication Services <em>accepted</em> the send request -- it is NOT proof
        the email reached anyone. *_EMAIL_FAILED means ACS rejected the send outright (detail has
        the real ACS error). EMAIL_DELIVERED / EMAIL_BOUNCED / EMAIL_FILTERED_SPAM /
        EMAIL_SUPPRESSED / EMAIL_QUARANTINED / EMAIL_DELIVERY_FAILED are the actual, true outcome,
        reported later by Event Grid -- this is the only way to know whether an email really
        arrived, and the detail column carries the recipient server's real diagnostic (e.g. the
        SMTP bounce reason). PASSWORD_RESET_EMAIL_* / PASSWORD_RESET_SUCCESS_EMAIL_* are the same
        two levels for the password-reset flow.
      </div>
      <div>
        <strong>Safety-net events:</strong> REGISTRATION_EMAIL_DISPATCH_MISSING means a
        registration started but no VERIFICATION_EMAIL_SENT/FAILED ever showed up for it within 15
        minutes (time for every retry) -- the dispatch never ran at all (not the same as it running
        and failing, which the types above already cover). ADMIN_ALERT_FAILED means an alert email
        about one of these events itself failed to send -- if you see this, whatever it names still
        happened, you just weren't emailed about it; check the Detail column and this feed directly.
        EMAIL_VOLUME_HIGH (email &quot;system&quot;) means sign-up and reset emails crossed the hourly
        warning level, or the hard cap that starts refusing them -- the Detail column says which.
        Check for abuse, or raise the caps and the Azure email quota if it is real traffic.
        EMAIL_SEND_UNCONFIRMED means ACS accepted an email but had not finished with it after 2
        minutes, so it was not sent again -- usual during an Azure email slowdown, and its delivery
        report normally follows (sometimes hours later). EMAIL_DELIVERY_REPORT_MISSING means 24
        hours passed with no delivery report for it: nobody can say whether it arrived.
      </div>
    </div>
  );
}

function AlertSettingsPanel() {
  const fetchFn = useCallback(() => getRegistrationAlertSettings(), []);
  const { data: settings, loading, error, refetch } = useAdminData(fetchFn);
  const [saving, setSaving] = useState(false);

  async function handleToggle(field, checked) {
    if (!settings) return;
    setSaving(true);
    try {
      await updateRegistrationAlertSettings({ ...settings, [field]: checked });
      await refetch();
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Skeleton height={80} />;
  if (error) return <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>;

  return (
    <div
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 16,
        padding: '16px 20px',
        marginBottom: 20,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ fontSize: 14, fontWeight: 700 }}>Alert me by email when...</div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input
          type="checkbox"
          checked={settings.alertOnRegistrationConfirmed}
          disabled={saving}
          onChange={(e) => handleToggle('alertOnRegistrationConfirmed', e.target.checked)}
        />
        A new registration is confirmed
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input
          type="checkbox"
          checked={settings.alertOnSendFailure}
          disabled={saving}
          onChange={(e) => handleToggle('alertOnSendFailure', e.target.checked)}
        />
        A verification, success, or password-reset email fails to send, or a registration's email
        dispatch never runs at all
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input
          type="checkbox"
          checked={settings.alertOnDeliveryFailure}
          disabled={saving}
          onChange={(e) => handleToggle('alertOnDeliveryFailure', e.target.checked)}
        />
        An email bounces, is filtered as spam, or otherwise fails to deliver
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input
          type="checkbox"
          checked={settings.alertOnContactMessage}
          disabled={saving}
          onChange={(e) => handleToggle('alertOnContactMessage', e.target.checked)}
        />
        Someone sends a message from the Contact Us page
      </label>
    </div>
  );
}

// Wipes every household, login, activity event and pending registration the e2e suites made (a
// household counts only when its OWNER's email is a test address -- TestDataCleanupService), to
// clear the noise those runs leave behind. Shows a preview count before the shared global
// ConfirmDialog (see CLAUDE.md's Frontend State Notes on that being one of the few
// genuinely-global, one-shot UI pieces) so the admin sees exactly what's about to go, not just a
// generic "are you sure". Only rendered at all when the backend route actually exists (see
// TestDataAdminController) -- a 404 there just leaves this button silently absent rather than
// erroring, since it can never be reached in production anyway.
//
// One press works for a bounded time (~40s, inside deleteTestData's 60s timeout) and commits each
// batch as it goes, so a big backlog takes several presses: the reply's `complete` says whether
// anything is left, and the toast says how much. A 409 means lower's own two-week sweep
// (TestDataRetention) is mid-run; its message is shown as is.
function TestDataCleanupButton({ onDeleted }) {
  const { openConfirm, showToast } = useUI();
  const [checking, setChecking] = useState(false);

  async function handleClick() {
    setChecking(true);
    try {
      const preview = await previewTestData();
      const message =
        `This deletes ${preview.accountCount} test household(s), ${preview.loginCount ?? 0} test ` +
        `login(s), ${preview.registrationEventCount} activity event(s), and ` +
        `${preview.pendingRegistrationCount} pending registration(s) made by the e2e suites ` +
        `(huddle+…@starner.co and e2e-…@example.com). This cannot be undone.`;
      openConfirm(
        message,
        async () => {
          let result;
          try {
            result = await deleteTestData();
          } catch (err) {
            showToast(err?.message || "Couldn't delete the test data. Try again.", { tone: 'error' });
            return;
          }
          if (result?.complete === false) {
            showToast(
              `Deleted ${result.accountCount} test household(s). ${result.remainingAccountCount} ` +
                'left: press the button again to carry on.',
              { tone: 'info', durationMs: 8000 },
            );
          } else {
            showToast('Deleted all e2e test data.');
          }
          onDeleted();
        },
        { title: 'Delete e2e test data?' },
      );
    } finally {
      setChecking(false);
    }
  }

  return (
    <button onClick={handleClick} disabled={checking} style={testDataButtonStyle}>
      {checking ? 'Checking…' : 'Delete all e2e test data'}
    </button>
  );
}

const testDataButtonStyle = {
  background: 'none',
  border: '1px solid var(--color-border)',
  borderRadius: 8,
  padding: '8px 14px',
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--color-danger)',
  cursor: 'pointer',
  marginBottom: 20,
};

export default function AdminActivity() {
  const fetchFn = useCallback(() => listRegistrationEvents(), []);
  const { data: events, loading, error, refetch } = useAdminData(fetchFn);
  const [onlyIssues, setOnlyIssues] = useState(() => loadTablePref('activity').onlyIssues);

  const rows = useMemo(() => {
    if (!events) return [];
    return onlyIssues ? events.filter((e) => isIssue(e.eventType)) : events;
  }, [events, onlyIssues]);

  return (
    <div>
      <ActivityLegend />
      <AlertSettingsPanel />
      <TestDataCleanupButton onDeleted={refetch} />

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 12 }}>
        <input
          type="checkbox"
          checked={onlyIssues}
          onChange={(e) => {
            const next = e.target.checked;
            setOnlyIssues(next);
            saveTablePref('activity', { onlyIssues: next });
          }}
        />
        Only show issues
      </label>

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} height={40} />
          ))}
        </div>
      ) : error ? (
        <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>
      ) : (
        <AdminTable
          tableId="activity"
          name="Activity"
          columns={COLUMNS}
          rows={rows}
          rowKey={(row) => row.id}
          emptyMessage={onlyIssues ? 'No issues recorded.' : 'No registration activity yet.'}
        />
      )}
    </div>
  );
}
