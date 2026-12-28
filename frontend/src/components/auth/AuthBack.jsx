import { IconChevronLeft } from '../shared/icons';

// The way back on a signed-out form: a chevron at the start of it. Not BackLink, whose row belongs to
// a tab's screen.
export default function AuthBack({ onClick, disabled }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="auth-back pressable" aria-label="Back">
      <IconChevronLeft size={22} />
    </button>
  );
}
