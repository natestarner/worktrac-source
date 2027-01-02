import { errorBannerStyle } from '../auth/authStyles';

// Why a form didn't go through, above its fields. Not reaching Huddle is nobody's mistake, so that one is a quiet note
// with what to do, not the red banner of a wrong password. Its words are api/client.js#CANT_REACH, or a page's own that
// start the same ("Couldn’t reach Huddle to check this invitation. ...").
const UNREACHED = /^(Couldn’t reach Huddle[^.]*)\.\s*(.*)$/;

export default function FormError({ children: message, code = null }) {
  if (!message) return null;
  const [, title, rest] = UNREACHED.exec(message) ?? [];
  if (title) {
    return (
      <div role="alert" className="form-note">
        <b>{title}</b> {rest}
      </div>
    );
  }
  return (
    <div role="alert" style={errorBannerStyle}>
      {message}
      {code && <span className="sign-in-error-code">Error code: {code}</span>}
    </div>
  );
}
