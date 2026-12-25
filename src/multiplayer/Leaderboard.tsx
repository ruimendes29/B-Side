// Classificação na TV (à esquerda): coroa no primeiro lugar e, quando alguém sobe ou desce,
// a linha desliza para o lugar novo (FLIP) com um "solavanco" e uma cor rápida (verde a subir, vermelho a descer).
import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import { reducedMotion } from '../lib/util';
import { CrownIcon } from '../components/icons';
import { PlayerName } from './PlayerName';
import { WedgePie } from './PartyBits';
import { type Wedges, standing } from './party';

export interface BoardRow { id: string; name: string; score: number; offline?: boolean; /** Modo Party. */ wedges?: Wedges }

const rankOf = (r: BoardRow) => standing(r.score, r.wedges);

/** Com memo pelo conteúdo: `rows` é uma lista nova em cada render da TV, e medir as linhas obriga a calcular o layout. */
export const Leaderboard = memo(function Leaderboard({ rows }: { rows: BoardRow[] }) {
  const els = useRef(new Map<string, HTMLLIElement>());
  const before = useRef(new Map<string, { y: number; rank: number; score: number }>());
  // Num empate ninguém perde o lugar que já tinha; quem é novo fica por ordem de entrada (sort é estável).
  const was = (id: string) => before.current.get(id)?.rank ?? Infinity;
  const sorted = [...rows].sort((a, b) => rankOf(b) - rankOf(a) || was(a.id) - was(b.id));
  const top = sorted[0] ? rankOf(sorted[0]) : 0;

  useLayoutEffect(() => {
    const next = new Map<string, { y: number; rank: number; score: number }>();
    sorted.forEach((r, rank) => {
      const el = els.current.get(r.id);
      if (!el) return;
      const y = el.offsetTop; // sem transformações, ao contrário de getBoundingClientRect
      next.set(r.id, { y, rank, score: r.score });
      const old = before.current.get(r.id);
      if (!old || reducedMotion()) return;
      if (old.y !== y) {
        el.animate([{ transform: `translateY(${old.y - y}px)` }, { transform: 'none' }],
          { duration: 600, easing: 'cubic-bezier(.3, 1.35, .5, 1)' });
      }
      if (old.rank !== rank) {
        const color = rank < old.rank ? 'rgba(30, 215, 96, .45)' : 'rgba(255, 80, 80, .4)';
        el.animate([
          { background: color, scale: 1 }, { scale: 1.06, offset: .25 }, { scale: .98, offset: .5 }, { background: 'transparent', scale: 1 },
        ], { duration: 900, easing: 'ease-out' });
      } else if (old.score !== r.score) {
        el.querySelector('.lb-score')?.animate([{ scale: 1 }, { scale: 1.5 }, { scale: 1 }], { duration: 450, easing: 'ease-out' });
      }
    });
    before.current = next;
  });

  return (
    <section className="tv-board" aria-label="Classificação">
      <h2>Classificação</h2>
      <ol>
        {sorted.map((r, i) => (
          <li key={r.id} ref={(el) => { if (el) els.current.set(r.id, el); else els.current.delete(r.id); }}>
            <span className="lb-pos">{i + 1}</span>
            <span className="lb-name"><PlayerName id={r.id} player={r} /></span>
            {r.wedges && <WedgePie wedges={r.wedges} />}
            {top > 0 && rankOf(r) === top && <span className="lb-crown" role="img" aria-label="Primeiro lugar"><CrownIcon /></span>}
            <b className="lb-score">{r.score}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}, (a, b) => JSON.stringify(a) === JSON.stringify(b));

/** Fim do jogo (TV): classificação final e confettis a explodir para o vencedor. Empatados no topo ganham todos. */
export function GameOver({ rows, phone }: { rows: BoardRow[]; phone?: boolean }) {
  const sorted = [...rows].sort((a, b) => rankOf(b) - rankOf(a));
  const top = sorted[0] ? rankOf(sorted[0]) : 0;
  const winners = top > 0 ? sorted.filter((r) => rankOf(r) === top).map((r) => r.name) : [];

  useEffect(() => {
    if (!winners.length) return;
    const fire = (x: number, angle: number) =>
      void confetti({ particleCount: 120, spread: 80, startVelocity: 60, angle, origin: { x, y: .7 }, disableForReducedMotion: true });
    fire(.5, 90);
    const timers = [400, 800, 1400].map((ms, i) => window.setTimeout(() => (i % 2 ? fire(.85, 120) : fire(.15, 60)), ms));
    return () => { timers.forEach(clearTimeout); confetti.reset(); };
  }, [winners.length]);

  const title = !winners.length ? 'Ninguém pontuou' : winners.length === 1 ? `Ganhou ${winners[0]}!` : `Empate: ${winners.join(' e ')}!`;
  return (
    <section className="tv-results tv-gameover" role={phone ? undefined : 'dialog'} aria-label="Fim do jogo">
      <p className="tv-gameover-kicker">Fim do jogo</p>
      <h1>{title}</h1>
      <ol className="tv-gameover-list">
        {sorted.map((r, i) => {
          const place = 1 + sorted.findIndex((o) => rankOf(o) === rankOf(r)); // empatados no mesmo lugar
          return (
            <li key={r.id} className={top > 0 && rankOf(r) === top ? 'winner' : undefined} style={{ '--i': i } as React.CSSProperties}>
              <span className="lb-pos">{place}</span>
              <span className="lb-name">{r.name}</span>
              {r.wedges && <WedgePie wedges={r.wedges} />}
              {top > 0 && rankOf(r) === top && <span className="lb-crown" role="img" aria-label="Vencedor"><CrownIcon /></span>}
              <b className="lb-score">{r.score} {r.score === 1 ? 'ponto' : 'pontos'}</b>
            </li>
          );
        })}
      </ol>
      {!phone && <p className="hint">Carrega OK para fechar · o anfitrião começa um jogo novo no telemóvel</p>}
    </section>
  );
}
