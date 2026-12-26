import { createPortal } from 'react-dom';
import type { Player } from './players';
import type { RoundInfo } from './session';
import { RESULT_DELAY_MS } from './roundCategory';
import './wedge-award.css';

// Uma fatia de 60°. As duas tampas e as paredes partilham o mesmo contorno.
const contour = [[50, 0], ...Array.from({ length: 17 }, (_, i) => {
  const a = (8 - i) * Math.PI / 48;
  return [50 + 100 * Math.sin(a), 100 * Math.cos(a)];
})];
const clipPath = `polygon(${contour.map(([x, y]) => `${x}% ${y}%`).join(',')})`;
const walls = contour.map(([x, y], i) => {
  const [u, v] = contour[(i + 1) % contour.length];
  const angle = Math.atan2(v - y, u - x);
  return <i key={i} style={{
    left: `${x}%`, top: `${y}%`, width: `${Math.hypot(u - x, v - y) + 0.3}%`,
    transform: `translateZ(-.1em) rotateZ(${angle}rad) rotateX(90deg)`,
    backgroundColor: `rgba(0,0,0,${.38 + .22 * Math.sin(angle)})`,
  }} />;
});

export function WedgeAward({ round, players, me }: { round: RoundInfo; players: [string, Player][]; me?: string }) {
  const id = round.player;
  if (!round.revealed || !id || !round.wedge?.[id] || round.owned) return null;
  const name = players.find(([uid]) => uid === id)?.[1].name ?? 'Alguém';
  return createPortal(
    <div className="wedge-award" aria-hidden="true" style={{
      '--prize': round.cat?.color ?? 'var(--cat-yellow)', '--delay': `${RESULT_DELAY_MS}ms`,
    } as React.CSSProperties}>
      <div className="wedge-stage">
        <div className="wedge-piece">
          {walls}
          <span style={{ clipPath }} />
          <span style={{ clipPath }} />
        </div>
      </div>
      <strong>{id === me ? 'Ganhaste' : `${name} ganhou`} o queijinho!</strong>
    </div>, document.body,
  );
}
