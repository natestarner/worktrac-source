import { useState } from 'react';
import { SIGN_UP_COLORS } from '../../utils/personColors';

// Who is signing up: their name and color as they stand on the pill (YouPill.jsx), for every page that has one.
export function useYou({ name = '', color = SIGN_UP_COLORS[0].key } = {}) {
  const [you, setYou] = useState({ name, color, typing: false });
  const change = (part) => setYou((now) => ({ ...now, ...part }));
  return { ...you, change };
}
