import Svg, { Path } from 'react-native-svg';

// SF Symbols draw nothing on react-native-web, so the web preview gets these 24px line drawings instead.
const O = 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0';
const SQ = 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z';
const BELL = 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0';
const BOLT = 'M13 2L3 14h9l-1 8 10-12h-9l1-8z';
const PEOPLE = 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75';
const MEGA = 'M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1zM17 8a5 5 0 0 1 0 8';

export const WEB_ICONS: Record<string, string> = {
  'arrow.right': 'M5 12h14M12 5l7 7-7 7',
  'arrow.down.circle': O + 'M8 12l4 4 4-4M12 8v8',
  'arrow.up.right.square': SQ + 'M9 15l6-6M10 9h5v5',
  bell: BELL,
  'bell.fill': BELL,
  bolt: BOLT,
  'bolt.fill': BOLT,
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
  'building.columns': 'M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3',
  'chart.bar': 'M18 20V10M12 20V4M6 20v-6',
  checkmark: 'M20 6L9 17l-5-5',
  'checkmark.circle.fill': O + 'M8 12l3 3 5-6',
  'checkmark.shield': 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  'chevron.right': 'M9 18l6-6-6-6',
  circle: O,
  'doc.on.doc': 'M9 9h11v13H9zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  dollarsign: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  'dollarsign.circle': O + 'M12 6v12M15 8.5h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9',
  'envelope.fill': 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6',
  exclamationmark: 'M12 4v11M12 20v.01',
  'house.fill': 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  'megaphone.fill': MEGA,
  number: 'M4 9h16M4 15h16M10 3L8 21M16 3l-2 18',
  'person.2': PEOPLE,
  'person.2.fill': PEOPLE,
  'person.badge.plus': 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM20 8v6M23 11h-6',
  'person.crop.circle': O + 'M12 7a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM6.2 18.4a7 7 0 0 1 11.6 0',
  'play.fill': 'M6 3l14 9-14 9V3z',
  'play.rectangle': 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM10 9l5 3-5 3z',
  plus: 'M12 5v14M5 12h14',
  'plus.square': SQ + 'M12 8v8M8 12h8',
  'square.and.arrow.up': 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13',
  'square.and.pencil': 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',
  xmark: 'M18 6L6 18M6 6l12 12',
};

export function WebIcon({ name, size, color }: { name: string; size: number; color: string }) {
  const filled = name === 'play.fill';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <Path d={WEB_ICONS[name] ?? O} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill={filled ? color : 'none'} />
    </Svg>
  );
}
