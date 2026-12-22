import { usePlayPeople } from '../timed/playPeople';
import { colorByKey } from '../../utils/personColors';

/**
 * A person's circle: their color with their initial. The one place it is drawn (Duet loop 6), so a
 * profile picture could take the initial's place here later.
 *
 * It takes the person's ID and looks the rest up (usePlayPeople), so no screen hands it an initial or a
 * color. `className` is for where it sits, not how it looks. Decorative: the name is always beside it, or
 * on whatever holds it.
 *
 * `previewColor` (a color key) shows a color not saved yet, for the picker's preview.
 */
export default function PersonCircle({ personId, size, className, previewColor }) {
  const { initial, color } = usePlayPeople()(personId);
  return (
    <Circle initial={initial} color={previewColor ? colorByKey(previewColor).hex : color} size={size} className={className} />
  );
}

/** The circle of somebody being added, who has no id to look up yet. */
export function NewPersonCircle({ name, colorKey, size }) {
  return <Circle initial={name.trim().charAt(0).toUpperCase()} color={colorByKey(colorKey).hex} size={size} />;
}

function Circle({ initial, color, size, className }) {
  return (
    <span
      aria-hidden="true"
      className={`person-circle${className ? ` ${className}` : ''}`}
      style={{ '--person-circle-size': `${size}px`, background: color }}
    >
      {initial}
    </span>
  );
}
