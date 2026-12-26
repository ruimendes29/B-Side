// Modo Party: o tabuleiro (um anel ondulado e as casas dos queijinhos à volta do centro), os peões e o dado.
// Quem lança o dado e mexe os peões é a TV (ou o telemóvel do anfitrião); aqui só se anima até à posição nova.
import { useEffect, useRef, useState } from 'react';
import { randInt, reducedMotion, sleep } from '../lib/util';
import { type CategoryTone, toneVar } from '../theme/colors';
import { PARTY_TONES } from '../categories/sides';
import type { Player } from './players';
import { BOARD, BONUS_POINTS, type Bonus, CELLS, DIE_MS, type Positions, STEP_MS, type Turn, type Wedges, hubOf, stepsBetween } from './party';
import { avatarColor } from './PlayerName';

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

/** O dado: sem `value` está à espera; com ele, roda e para nessa face. */
export function Die({ value }: { value?: number }) {
  const [face, setFace] = useState(value ?? 5);
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    if (!value) return;
    if (reducedMotion()) { setFace(value); return; }
    setRolling(true);
    const spin = window.setInterval(() => setFace(randInt(1, 6)), 90);
    const stop = () => { clearInterval(spin); setFace(value); setRolling(false); };
    const timer = window.setTimeout(stop, DIE_MS);
    return () => { clearTimeout(timer); stop(); };
  }, [value]);
  return (
    <svg className={`die${rolling ? ' rolling' : ''}${value ? '' : ' idle'}`} viewBox="0 0 100 100" role="img" aria-label={value ? `Saiu ${value}` : 'Dado por lançar'}>
      {PIPS[face].map((i) => <circle key={i} cx={24 + 26 * (i % 3)} cy={24 + 26 * Math.floor(i / 3)} r={12} />)}
    </svg>
  );
}

const list = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' e $1');

/** O que está a acontecer entre duas perguntas, para quem está a ver. */
export function turnText({ player, rolls, tone, artist, failed }: Turn, players: [string, Player][]) {
  if (rolls) {
    const named = (choosing: boolean) => players.filter(([id]) => rolls[id] && !rolls[id].done && !!rolls[id].moves === choosing).map(([, p]) => p.name);
    const [rolling, choosing] = [named(false), named(true)];
    if (rolling.length + choosing.length > 3) return `Lancem o dado e escolham a casa! Faltam ${rolling.length + choosing.length}`;
    if (rolling.length) return `${rolling.length > 1 ? 'Lançam' : 'Lança'} o dado: ${list(rolling)}`;
    return choosing.length ? `${choosing.length > 1 ? 'Escolhem' : 'Escolhe'} a casa: ${list(choosing)}` : 'Os peões estão a andar…';
  }
  if (failed && !artist && !player) return 'Não consegui preparar uma pergunta. O anfitrião pode tentar outra vez.';
  const name = players.find(([id]) => id === player)?.[1].name ?? 'Um jogador';
  if (tone) return artist ? `${name} joga pelo queijinho, com ${artist}` : `${name} está no queijinho e escolhe o artista`;
  return 'A preparar a próxima pergunta…';
}

// Ícones (24 × 24): álbum, ano, ao contrário, dois segundos, verso e êxito; nas casas normais, uma nota.
const TONE_ICONS: Partial<Record<CategoryTone, string>> = {
  pink: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 14.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm0-5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  yellow: 'M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V9h14z',
  blue: 'M11 18V6l-8.5 6zm.5-6 8.5 6V6z',
  orange: 'M15 1H9v2h6zm-4 13h2V8h-2zm8-6.6 1.4-1.4L19 4.6 17.6 6A9 9 0 1 0 19 7.4zM12 20a7 7 0 1 1 0-14 7 7 0 0 1 0 14z',
  purple: 'M6 17h3l2-4V7H5v6h3zm8 0h3l2-4V7h-6v6h3z',
  red: 'M19 5h-2V3H7v2H5a2 2 0 0 0-2 2v1a5 5 0 0 0 4.4 5 5 5 0 0 0 3.6 3v3H7v2h10v-2h-4v-3a5 5 0 0 0 3.6-3A5 5 0 0 0 21 8V7a2 2 0 0 0-2-2zM5 8V7h2v3.8A3 3 0 0 1 5 8zm14 0a3 3 0 0 1-2 2.8V7h2z',
};
const HELP = 'M9 21h6v-1H9zm3-19a7 7 0 0 0-4 12.7V18h8v-3.3A7 7 0 0 0 12 2z';
export const BONUS_TEXT: Record<Bonus, string> = { help: 'Ajuda!', points: `+${BONUS_POINTS} pontos` };
const TONE_NAMES: Partial<Record<CategoryTone, string>> = { pink: 'rosa', yellow: 'amarelo', blue: 'azul', orange: 'laranja', purple: 'roxo', red: 'vermelho' };
/** Uma casa por palavras, para os botões. */
export function squareName(i: number, wedges?: Wedges) {
  const { tone, dice, bonus } = BOARD[i];
  if (tone) return `Queijinho ${TONE_NAMES[tone]}${wedges?.[tone] ? ' (já tens)' : ''}`;
  return dice ? 'Lançar outra vez' : bonus === 'help' ? 'Ajuda' : bonus ? BONUS_TEXT.points : 'Casa normal';
}
const NOTE = 'M12 3v10.6A4 4 0 1 0 14 17V7h4V3z';

/** Hexágono com `r` do centro aos cantos. */
const hexagon = (r: number) => Array.from({ length: 6 }, (_, i) => `${(r * Math.cos((i * Math.PI) / 3)).toFixed(2)},${(r * Math.sin((i * Math.PI) / 3)).toFixed(2)}`).join(' ');
const SMALL = hexagon(5.1);
const LARGE = hexagon(8.6);
const icon = (d: string, size: number) => <path d={d} transform={`scale(${size / 24}) translate(-12 -12)`} />;

/** O tabuleiro parado: não muda durante o jogo, só as casas já ganhas. */
function Squares({ wedges, logo }: { wedges?: Wedges; logo: boolean }) {
  return (
    <>
      {BOARD.map(({ tone, dice, bonus }, i) => {
        const [x, y] = CELLS[i];
        const [[ax, ay], [bx, by]] = [CELLS[(i + BOARD.length - 1) % BOARD.length], CELLS[(i + 1) % BOARD.length]];
        const angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
        return (
          <g key={i} className={`square${tone ? ' entry' : ''}${bonus ? ' bonus' : ''}`} style={tone && { '--cat': toneVar(tone) } as React.CSSProperties} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
            <polygon points={SMALL} transform={`rotate(${(angle + 30).toFixed(1)})`} />
            {dice ? [-2, 0, 2].map((d) => <circle key={d} cx={d} cy={-d} r={0.95} />)
              : bonus === 'points' ? <text className="square-text">+{BONUS_POINTS}</text> : bonus ? icon(HELP, 5.4) : icon(tone ? TONE_ICONS[tone]! : NOTE, 5)}
          </g>
        );
      })}
      {PARTY_TONES.map((tone) => {
        const [x, y] = hubOf(tone);
        return (
          <g key={tone} className={`square hub${wedges?.[tone] ? ' owned' : ''}`} style={{ '--cat': toneVar(tone) } as React.CSSProperties} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
            <polygon points={LARGE} transform={`rotate(${((Math.atan2(y - 50, x - 50) * 180) / Math.PI).toFixed(1)})`} />
            {icon(TONE_ICONS[tone]!, 9)}
          </g>
        );
      })}
      {logo && <text className="board-logo" x={50} y={50}>B-<tspan>Side</tspan></text>}
    </>
  );
}

/** Lugar de cada peão: os que ainda não andaram estão no centro; os que pararam na entrada de um queijinho, na casa grande dele. */
function placeTokens(ids: string[], shown: Positions, pos: Positions) {
  return ids.map((id) => {
    const at = shown[id];
    const same = ids.filter((o) => shown[o] === at);
    const angle = (same.indexOf(id) / same.length) * 2 * Math.PI - Math.PI / 2;
    const tone = at == null || at !== pos[id] ? undefined : BOARD[at].tone;
    const [x, y] = at == null ? [50, 50] : tone ? hubOf(tone) : CELLS[at];
    const spread = at == null ? 6.4 : same.length > 1 ? 2.8 : 0;
    return { id, x: x + spread * Math.cos(angle), y: y + spread * Math.sin(angle) };
  });
}

/** `playing`: quem está a jogar, em destaque. `wedges`: os queijinhos já ganhos, com as casas apagadas. */
/** `moves`: as casas que este jogador pode escolher, numeradas como os botões por baixo. */
export function PartyBoard({ pos = {}, players, playing, wedges, moves = [], onMove }: {
  pos?: Positions; players: [string, Player][]; playing: string[]; wedges?: Wedges; moves?: number[]; onMove?: (square: number) => void;
}) {
  const [shown, setShown] = useState(pos);
  const now = useRef(pos);
  const target = useRef(pos);
  target.current = pos;
  const walking = useRef(new Set<string>()); // cada peão anda por si: os dados não são lançados ao mesmo tempo
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const put = (next: Positions) => { now.current = next; setShown(next); };
    if (reducedMotion() || !Object.keys(pos).length) { put(pos); return; } // sem posições é um jogo novo: voltam todos ao centro
    for (const id of Object.keys(pos)) {
      if (now.current[id] === pos[id] || walking.current.has(id)) continue;
      walking.current.add(id);
      void (async () => {
        while (alive.current && target.current[id] != null && now.current[id] !== target.current[id]) {
          const from = now.current[id] ?? 0;
          const way = Math.sign(stepsBetween(from, target.current[id])); // 0: saiu do centro para a primeira casa
          put({ ...now.current, [id]: (from + way + BOARD.length) % BOARD.length });
          await sleep(STEP_MS);
        }
        walking.current.delete(id);
      })();
    }
  }, [JSON.stringify(pos)]); // eslint-disable-line react-hooks/exhaustive-deps

  const ids = players.map(([id]) => id);
  const names = Object.fromEntries(players.map(([id, p]) => [id, p.name]));
  const on = (id: string) => playing.includes(id);
  return (
    <svg className="party-board" viewBox="0 0 100 100" role="img" aria-label="Tabuleiro">
      <Squares wedges={wedges} logo={ids.every((id) => shown[id] != null)} />
      {/* Os de quem joga ficam por cima. */}
      {placeTokens(ids, shown, pos).sort((a, b) => Number(on(a.id)) - Number(on(b.id))).map(({ id, x, y }) => (
        <g key={id} className={`token${on(id) ? ' playing' : ''}`} style={{ transform: `translate(${x}px, ${y}px)` }}>
          <title>{names[id]}</title>
          <circle r={on(id) ? 3.6 : 2.9} fill={avatarColor(id)} />
          <text>{[...names[id]][0]?.toUpperCase()}</text>
        </g>
      ))}
      {/* Os botões por baixo fazem o mesmo, para quem não acerta numa casa pequena ou usa leitor de ecrã. */}
      {moves.map((i, k) => {
        const tone = BOARD[i].tone;
        const [x, y] = tone ? hubOf(tone) : CELLS[i];
        return (
          <g key={i} className="target" transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`} onClick={() => onMove?.(i)}>
            <circle r={tone ? 7 : 5} />
            <text>{k + 1}</text>
          </g>
        );
      })}
    </svg>
  );
}
