// Ícones das categorias (caminhos SVG de 24 × 24), para a roleta do sorteio e o tabuleiro do Party.
import type { CategoryTone } from '../theme/colors';

const ALBUM = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 14.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm0-5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z';
const YEAR = 'M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V9h14z';
const REVERSE = 'M11 18V6l-8.5 6zm.5-6 8.5 6V6z';
const STOPWATCH = 'M15 1H9v2h6zm-4 13h2V8h-2zm8-6.6 1.4-1.4L19 4.6 17.6 6A9 9 0 1 0 19 7.4zM12 20a7 7 0 1 1 0-14 7 7 0 0 1 0 14z';
const QUOTE = 'M6 17h3l2-4V7H5v6h3zm8 0h3l2-4V7h-6v6h3z';
const TROPHY = 'M19 5h-2V3H7v2H5a2 2 0 0 0-2 2v1a5 5 0 0 0 4.4 5 5 5 0 0 0 3.6 3v3H7v2h10v-2h-4v-3a5 5 0 0 0 3.6-3A5 5 0 0 0 21 8V7a2 2 0 0 0-2-2zM5 8V7h2v3.8A3 3 0 0 1 5 8zm14 0a3 3 0 0 1-2 2.8V7h2z';
const MIC = 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11z';
const HOURGLASS = 'M6 2v6l4 4-4 4v6h12v-6l-4-4 4-4V2zm10 14.5V20H8v-3.5l4-4zm-4-5-4-4V4h8v3.5z';
const UP_DOWN = 'M16 17v-7h-2v7h-3l4 4 4-4zM9 3 5 7h3v7h2V7h3z';
const PODIUM = 'M9 4h6v16H9zM2 10h6v10H2zm14 3h6v7h-6z';
const CLOSED_MOUTH = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM8 14h8v2H8zm.5-6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z';
const CAKE = 'M12 6a2 2 0 0 0 2-2c0-.4-.1-.7-.3-1L12 0l-1.7 3c-.2.3-.3.6-.3 1a2 2 0 0 0 2 2zm6 3h-5V7h-2v2H6a3 3 0 0 0-3 3v9a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-9a3 3 0 0 0-3-3zm1 11H5v-3h14zm0-5H5v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1z';
export const NOTE = 'M12 3v10.6A4 4 0 1 0 14 17V7h4V3z';

/** Nas casas do tabuleiro do Party. */
export const TONE_ICONS: Partial<Record<CategoryTone, string>> = { pink: ALBUM, yellow: YEAR, blue: REVERSE, orange: STOPWATCH, purple: QUOTE, red: TROPHY };

/** Pelo início da chave da categoria (ex.: "reverse_artist", "capsule3"). */
const ICONS: [prefix: string, icon: string][] = [
  ['reverse', REVERSE], ['flash', STOPWATCH], ['closest', YEAR], ['exact', YEAR], ['capsule', HOURGLASS], ['chorus', QUOTE],
  ['title', NOTE], ['artist', MIC], ['album', ALBUM], ['party_album', ALBUM], ['age', CAKE], ['duel', UP_DOWN], ['popularity', UP_DOWN],
  ['podium', PODIUM], ['party_hit', TROPHY], ['party_hum', CLOSED_MOUTH],
];
export const categoryIcon = (key: string) => ICONS.find(([prefix]) => key.startsWith(prefix))?.[1];
