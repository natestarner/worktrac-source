import { exerciseImageSrc } from '../../utils/exerciseImage';
import { hideBroken } from '../../utils/missingPicture';

// A blank screen is where an app most needs to look deliberate, and where this one
// previously did least: centre-aligned --color-faint text (2.07:1, effectively
// unreadable) at five different paddings depending on the tab.
//
// icon + title + one line of body + an optional action. Keep `body` to a single short
// sentence -- an empty state explains, it doesn't document.
//
// `fan`: three exercise picture keys drawn as an overlapping fan in place of the icon (Duet loop 5,
// N21: the empty History, PRs, Trends and Routines screens). A picture that can't load leaves its
// cream square (alt="").
export default function EmptyState({ icon: Icon, fan = null, title, body, action, className = '', ...rest }) {
  return (
    <div className={['empty-state', fan && 'empty-state--fan', className].filter(Boolean).join(' ')} {...rest}>
      {fan && (
        <div className="empty-state-fan" aria-hidden="true">
          {fan.map((imageKey) => (
            <img key={imageKey} src={exerciseImageSrc({ imageKey })} alt="" width={62} height={62} decoding="async" onError={hideBroken} />
          ))}
        </div>
      )}
      {!fan && Icon && (
        <span className="empty-state-icon">
          <Icon size={32} />
        </span>
      )}
      {title && <div className="empty-state-title">{title}</div>}
      {body && <div className="empty-state-body">{body}</div>}
      {action}
    </div>
  );
}
