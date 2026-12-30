import PersonCircle from '../shared/PersonCircle';
import { IconPlus } from '../shared/icons';
import { colorByKey } from '../../utils/personColors';

// What each padlock on "Unlocks" gives way to (PlusCelebration.jsx). Nate, 2026-12-30: "Only one image has color
// though and I like that. Could you liven the others up as well." So every one is in the colors people have, a shade
// lighter to sit on the dark tile, and none is an outline in one color.
//
// What moves is an element of its own, never a part inside a drawing: Safari repaints those on every frame.
// unlockMotion.js looks for: .unlocks-past (drawn in from the right), .unlocks-drop (drops into place),
// .unlocks-who's children (step apart) and .unlocks-pop (pops in after the rest).

const CREAM = '#f6eee2';
const PAPER_LINE = '#d9cbb8';
const AMBER = '#f2a65a';
const TERRACOTTA = '#d9703f';
const BLUE = '#5e8fd6';
const VIOLET = '#9a7ad0';
const TEAL = '#45a08f';
const BERRY = '#cf6590';

const Box = ({ w, h, children }) => (
  <span className="unlocks-stack" style={{ width: w, height: h }}>
    {children}
  </span>
);
const Art = ({ w, h, className, children }) => (
  <svg className={className} viewBox={`0 0 ${w} ${h}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

// Somebody, on a disc: a client, an assistant, a trusted adult. The household's own people are PersonCircles.
const Somebody = ({ x, y, r, color, ring }) => (
  <g transform={`translate(${x} ${y}) scale(${r / 20})`}>
    <circle r="20" fill={color} stroke={ring ? '#4d4138' : 'none'} strokeWidth={60 / r} />
    <circle cy="-5" r="5.6" fill={CREAM} />
    <path d="M-10 11.500a10 8.5 0 0 1 20 0z" fill={CREAM} />
  </g>
);

const Dot = ({ x, y, color }) => <circle cx={x} cy={y} r="5" fill={color} stroke="#4d4138" strokeWidth="2.5" />;

const Shade = ({ id }) => (
  <linearGradient id={id} x1="0" y1="8" x2="0" y2="62" gradientUnits="userSpaceOnUse">
    <stop stopColor={AMBER} stopOpacity=".22" />
    <stop offset="1" stopColor={AMBER} stopOpacity="0" />
  </linearGradient>
);

const History = () => (
  <Box w={132} h={64}>
    <Art w={132} h={64} className="unlocks-past">
      <Shade id="unlocks-shade-past" />
      <path d="M4 56C16 55 20 47 32 48S48 38 58 39 74 27 84 28V64H4z" fill="url(#unlocks-shade-past)" />
      <path d="M4 56C16 55 20 47 32 48S48 38 58 39 74 27 84 28" stroke={AMBER} strokeWidth="4.5" />
      <Dot x={8} y={55} color={TEAL} />
      <Dot x={33} y={48} color={VIOLET} />
      <Dot x={59} y={39} color={BLUE} />
    </Art>
    <Art w={132} h={64}>
      <Shade id="unlocks-shade-now" />
      <path d="M84 28C96 29 98 18 108 19S120 11 126 9V64H84z" fill="url(#unlocks-shade-now)" />
      <path d="M84 28C96 29 98 18 108 19S120 11 126 9" stroke={AMBER} strokeWidth="4.5" />
      <Dot x={85} y={28} color={BERRY} />
      <circle cx="125" cy="9" r="6.5" fill={TERRACOTTA} stroke={CREAM} strokeWidth="2.5" />
    </Art>
  </Box>
);

const Medal = ({ x, color }) => (
  <Art w={136} h={66} className="unlocks-pop">
    <path d={`M${x - 8} 18h7l5 18h-8zM${x + 8} 18h-7l-5 18h8z`} fill={CREAM} opacity=".8" />
    <circle cx={x} cy="44" r="12" fill={color} />
    <circle cx={x} cy="44" r="7" stroke={CREAM} strokeWidth="2" opacity=".75" />
  </Art>
);

const Records = () => (
  <Box w={136} h={66}>
    <Medal x={20} color={BLUE} />
    <Medal x={116} color={VIOLET} />
    <Art w={136} h={66} className="unlocks-drop">
      <path d="M50 12h-6c-5 0-5 16 9 18M86 12h6c5 0 5 16-9 18" stroke={TERRACOTTA} strokeWidth="5" />
      <path d="M64 40h8v12h-8z" fill={TERRACOTTA} />
      <rect x="52" y="52" width="32" height="10" rx="4" fill={TERRACOTTA} />
      <path d="M49 5h38v17c0 14-8 22-19 22S49 36 49 22z" fill={AMBER} />
      <path d="m68 11 3.1 6.4 7 1-5.1 4.9 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-4.9 7-1z" fill={CREAM} />
    </Art>
  </Box>
);

// The household itself: three of them and how many more, or one person and room for another.
const Logins = ({ people }) => (
  <span className="unlocks-who">
    {people.slice(0, 3).map((p) => (
      <PersonCircle key={p.id} personId={p.id} size={42} />
    ))}
    {people.length > 3 && <span className="unlocks-more">+{people.length - 3}</span>}
    {people.length < 2 && (
      <span className="unlocks-more unlocks-more--room">
        <IconPlus size={18} />
      </span>
    )}
  </span>
);

// The one who may log for everybody, in front of the others.
const Trusted = ({ color, others }) => (
  <Box w={132} h={64}>
    <Art w={132} h={64}>
      <Somebody x={27} y={35} r={17} color={others[0]} />
      <Somebody x={105} y={35} r={17} color={others[1]} />
    </Art>
    <Art w={132} h={64} className="unlocks-drop">
      <Somebody x={66} y={32} r={29} color={color} ring />
    </Art>
    <Art w={132} h={64} className="unlocks-pop">
      <circle cx="88" cy="50" r="12" fill={AMBER} stroke="#4d4138" strokeWidth="3" />
      <path d="m82.5 50.5 4 4 7-8" stroke="#40362f" strokeWidth="3.2" />
    </Art>
  </Box>
);

// The apps by NAME, in Huddle's type and Huddle's colors, not by their logos. Checked 2026-12-30: OpenAI's brand page
// asks for "words rather than OpenAI logos" to say a plugin works in ChatGPT, and Anthropic's trademark guidelines want
// each use of a mark approved beforehand. Don't put AiAppLogo's marks here without those permissions.
// White words need the people's own, deeper shades.
const AI_APPS = [
  ['Claude', 'violet'],
  ['Grok', 'teal'],
  ['ChatGPT', 'blue'],
];
const AiApps = () => (
  <span className="unlocks-who unlocks-apps">
    {AI_APPS.map(([name, color]) => (
      <span key={name} className="unlocks-app" style={{ '--app-color': colorByKey(color).hex }}>
        {name}
      </span>
    ))}
  </span>
);

const Import = () => (
  <Box w={84} h={66}>
    <Art w={84} h={66}>
      <path d="M8 34h68v18a10 10 0 0 1-10 10H18A10 10 0 0 1 8 52z" fill="#a34e28" />
    </Art>
    <Art w={84} h={66} className="unlocks-drop">
      <rect x="20" y="2" width="44" height="50" rx="5" fill={CREAM} />
      <path d="M20 7a5 5 0 0 1 5-5h34a5 5 0 0 1 5 5v6H20z" fill={TEAL} />
      {[BLUE, AMBER, BERRY].map((c, i) => (
        <g key={c} strokeWidth="4.5">
          <path d={`M27 ${20 + i * 8}h7`} stroke={c} />
          <path d={`M43 ${20 + i * 8}h${[14, 9, 12][i]}`} stroke={PAPER_LINE} />
        </g>
      ))}
    </Art>
    <Art w={84} h={66}>
      <path d="M8 40h17c3 0 3 8 7 8h20c4 0 4-8 7-8h17v12a10 10 0 0 1-10 10H18A10 10 0 0 1 8 52z" fill={TERRACOTTA} />
    </Art>
  </Box>
);

// One client on each side, and the shield between them.
const Private = () => (
  <Box w={132} h={64}>
    <Art w={132} h={64}>
      <Somebody x={24} y={33} r={19} color={BLUE} />
      <Somebody x={108} y={33} r={19} color={TERRACOTTA} />
    </Art>
    <Art w={132} h={64} className="unlocks-drop">
      <path d="M66 3c7 5 14 7 21 7v20c0 15-9 25-21 30-12-5-21-15-21-30V10c7 0 14-2 21-7z" fill={VIOLET} stroke="#4d4138" strokeWidth="3" />
      <path d="m56.5 31 7 7 12.5-14" stroke={CREAM} strokeWidth="5" />
    </Art>
  </Box>
);

const Roster = () => (
  <Box w={66} h={66}>
    <Art w={66} h={66} className="unlocks-drop">
      <rect x="8" y="7" width="50" height="57" rx="7" fill={CREAM} />
      <rect x="21" y="2" width="24" height="11" rx="4" fill={TERRACOTTA} />
      {[[TEAL, 21], [BLUE, 17]].map(([c, w], i) => (
        <g key={c}>
          <circle cx="19" cy={24 + i * 14} r="4.5" fill={c} />
          <path d={`M30 ${24 + i * 14}h${w}`} stroke={PAPER_LINE} strokeWidth="5" />
        </g>
      ))}
    </Art>
    {/* The quiet one. */}
    <Art w={66} h={66} className="unlocks-pop">
      <circle cx="19" cy="52" r="4.5" fill={AMBER} />
      <path d="M30 52h9" stroke={AMBER} strokeWidth="5" />
    </Art>
  </Box>
);

const CheckIns = () => (
  <Box w={66} h={64}>
    <Art w={66} h={64} className="unlocks-drop">
      <rect x="5" y="4" width="56" height="56" rx="14" fill={BLUE} />
      <path d="M15 31a18 18 0 0 1 36 0c0 2-1 3-3 3H18c-2 0-3-1-3-3z" fill={CREAM} />
      <path d="M22 26l2 1.500M33 19v2.500M44 26l-2 1.5" stroke={PAPER_LINE} strokeWidth="2.5" />
      <path d="M33 31l6-8" stroke={TERRACOTTA} strokeWidth="3.5" />
      <path d="M21 47h24" stroke={CREAM} strokeWidth="4" opacity=".55" />
    </Art>
  </Box>
);

const Reminders = () => (
  <Box w={66} h={66}>
    <Art w={66} h={66} className="unlocks-drop">
      <path d="M25 54a8 8 0 0 0 16 0z" fill={TERRACOTTA} />
      <path d="M33 5a18 18 0 0 1 18 18c0 14 3 19 7 23 2 3 1 6-3 6H11c-4 0-5-3-3-6 4-4 7-9 7-23A18 18 0 0 1 33 5z" fill={AMBER} />
    </Art>
    <Art w={66} h={66} className="unlocks-pop">
      <circle cx="49" cy="15" r="10" fill={BERRY} stroke="#4d4138" strokeWidth="3" />
    </Art>
  </Box>
);

export default function UnlockPicture({ id, people }) {
  switch (id) {
    case 'history': return <History />;
    case 'records': return <Records />;
    case 'logins':
    case 'client': return <Logins people={people} />;
    case 'trusted': return <Trusted color={TEAL} others={[TERRACOTTA, BLUE]} />;
    case 'assistants': return <Trusted color={BERRY} others={[TEAL, VIOLET]} />;
    case 'ai': return <AiApps />;
    case 'import': return <Import />;
    case 'private': return <Private />;
    case 'roster': return <Roster />;
    case 'checkins': return <CheckIns />;
    case 'reminders': return <Reminders />;
    default: return null;
  }
}
