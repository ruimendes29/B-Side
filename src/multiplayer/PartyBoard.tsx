// Quem lança o dado e mexe os peões é a TV (ou o telemóvel do anfitrião); aqui só se anima até à posição nova.
import { useEffect, useRef, useState } from 'react';
import { reducedMotion, sleep } from '../lib/util';
import { type CategoryTone, toneVar } from '../theme/colors';
import type { Player } from './players';
import { BOARD, BONUS_POINTS, type Bonus, CELLS, CENTER, RING, branches, type Positions, STEP_MS, type Turn, type Wedges, routeTo } from './party';
import { avatarColor } from './PlayerName';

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
  const branch = branches.find(b => b.arms.includes(i));
  if (branch) return `Alcova · ${TONE_NAMES[branch.tone]}`;
  return dice ? 'Lançar outra vez' : bonus === 'help' ? 'Ajuda' : bonus ? BONUS_TEXT.points : 'Casa normal';
}

/** Hexágono com `r` do centro aos cantos. */
const hexagon = (r: number) => Array.from({ length: 6 }, (_, i) => `${(r * Math.cos((i * Math.PI) / 3)).toFixed(2)},${(r * Math.sin((i * Math.PI) / 3)).toFixed(2)}`).join(' ');
const SMALL = hexagon(3.95);
const LARGE = hexagon(6.7);
const icon = (d: string, size: number) => <path d={d} transform={`scale(${size / 24}) translate(-12 -12)`} />;

/** O tabuleiro parado: não muda durante o jogo, só as casas já ganhas. */
function Squares({ wedges, starting }: { wedges?: Wedges; starting: boolean }) {
  return (
    <>
      <circle cx="50" cy="50" r="48.8" fill="#121414" stroke="#424647" strokeWidth=".35" />
      {[22, 23, 37, 38].map(r =>
        <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="#ffffff12" strokeWidth=".3" />)}
      <circle cx="50" cy="50" r="44" stroke="#727879" strokeWidth="2" fill="none" />
      {branches.map(({ tone, loop }) => (
        <polyline key={tone} points={[...loop.slice(2), loop[0]].map(i => CELLS[i].join(',')).join(' ')}
          stroke="#727879" strokeWidth="1.45" fill="none" />
      ))}
      {BOARD.slice(0, -branches.length).map(({ dice, bonus }, i) => {
        const [x, y] = CELLS[i];
        const branch = branches.find(b => b.loop.includes(i));
        const angle = (branch?.junction ?? i) * 360 / RING;
        return (
          <g key={i} className={bonus ? "square bonus" : "square"} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
            <polygon points={SMALL} transform={`rotate(${(angle + 30).toFixed(1)})`} />
            {dice ? [-2, 0, 2].map((d) => <circle key={d} cx={d} cy={-d} r={0.95} />)
              : bonus === 'points' ? <text className="square-text">+{BONUS_POINTS}</text> : bonus ? icon(HELP, 5.4) : null}
          </g>
        );
      })}
      {starting && branches.map(({ hub }) =>
        <line key={hub} x1={50} y1={50} x2={CELLS[hub][0]} y2={CELLS[hub][1]} stroke="#727879" strokeWidth="1.2" />)}
      {starting && <circle cx="50" cy="50" r="7.9" fill="#222528" stroke="#848889" strokeWidth=".4" />}
      {branches.map(({ tone, hub }) => {
        const [x, y] = CELLS[hub];
        return (
          <g key={tone} className={`square hub${wedges?.[tone] ? ' owned' : ''}`} style={{ '--cat': toneVar(tone) } as React.CSSProperties} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
            <polygon points={LARGE} transform={`rotate(${((Math.atan2(y - 50, x - 50) * 180) / Math.PI).toFixed(1)})`} />
            {icon(TONE_ICONS[tone]!, 7)}
          </g>
        );
      })}
      {!starting && <text className="board-logo" x={50} y={50}>B-<tspan>Side</tspan></text>}
    </>
  );
}

function placeTokens(ids: string[], shown: Positions) {
  return ids.map((id) => {
    const at = shown[id];
    const same = ids.filter((o) => shown[o] === at);
    const angle = (same.indexOf(id) / same.length) * 2 * Math.PI - Math.PI / 2;
    const [x, y] = at == null ? [50, 50] : CELLS[at];
    const spread = same.length === 1 ? 0 : at == null ? 4.5 : 2.8;
    return { id, x: x + spread * Math.cos(angle), y: y + spread * Math.sin(angle) };
  });
}

/** `playing`: quem está a jogar, em destaque. `wedges`: os queijinhos já ganhos, com as casas apagadas. */
/** `moves`: as casas que este jogador pode escolher, numeradas como os botões por baixo. */
export function PartyBoard({ pos = {}, rolls, players, playing, wedges, moves = [], onMove }: {
  pos?: Positions; rolls?: Turn["rolls"]; players: [string, Player][]; playing: string[]; wedges?: Wedges; moves?: number[]; onMove?: (square: number) => void;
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
          const from = now.current[id] ?? CENTER;
          const to = target.current[id];
          for (const next of routeTo(from, to, rolls?.[id]?.die)) {
            if (!alive.current || target.current[id] !== to) break;
            put({ ...now.current, [id]: next });
            await sleep(STEP_MS);
          }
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
      <Squares wedges={wedges} starting={ids.some(id => shown[id] == null)} />
      {/* Os de quem joga ficam por cima. */}
      {placeTokens(ids, shown).sort((a, b) => Number(on(a.id)) - Number(on(b.id))).map(({ id, x, y }) => (
        <g key={id} className={`token${on(id) ? ' playing' : ''}`} style={{ transform: `translate(${x}px, ${y}px)` }}>
          <title>{names[id]}</title>
          <circle r={on(id) ? 3.6 : 2.9} fill={avatarColor(id)} />
          <text>{[...names[id]][0]?.toUpperCase()}</text>
        </g>
      ))}
      {/* Os botões por baixo fazem o mesmo, para quem não acerta numa casa pequena ou usa leitor de ecrã. */}
      {moves.map((i, k) => {
        const tone = BOARD[i].tone;
        const [x, y] = CELLS[i];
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
