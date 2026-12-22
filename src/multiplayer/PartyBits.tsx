// Peças do modo Party usadas na TV e nos telemóveis.
import { useEffect, useState } from 'react';
import { PARTY_TONES } from '../categories/sides';
import { COUNTDOWN_S } from '../hooks/useGame';
import { toneVar } from '../theme/colors';
import { type Player } from './players';
import { TEAM_NAMES, type Teams, type Wedges, wedgeCount } from './party';

/** Os queijinhos de um jogador: seis fatias, cheias as que já ganhou. */
export function WedgePie({ wedges }: { wedges?: Wedges }) {
  const slice = 360 / PARTY_TONES.length;
  const stops = PARTY_TONES.map((t, i) => `var(--black) ${i * slice}deg ${i * slice + 5}deg, ${wedges?.[t] ? toneVar(t) : '#444'} ${i * slice + 5}deg ${(i + 1) * slice}deg`);
  return <i className="wedges" role="img" aria-label={`${wedgeCount(wedges)} de ${PARTY_TONES.length} queijinhos`} style={{ background: `conic-gradient(${stops.join(', ')})` }} />;
}

/** "3, 2, 1" antes de abrirem as respostas. */
export function Countdown() {
  const [n, setN] = useState(COUNTDOWN_S);
  useEffect(() => {
    const timer = window.setInterval(() => setN((x) => Math.max(1, x - 1)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <b key={n} className="countdown" role="timer">{n}</b>;
}

/** Tempo que falta para responder. Quem fecha a ronda é a TV. */
export const TimeBar = ({ seconds }: { seconds: number }) => (
  <div className="time-bar" aria-hidden="true"><i style={{ animationDuration: `${seconds}s` }} /></div>
);

export function TeamList({ teams, players }: { teams: Teams; players: [string, Player][] }) {
  return (
    <div className="teams">
      {TEAM_NAMES.map((name, team) => (
        <p key={name}><b>{name}</b> {players.filter(([id]) => teams[id] === team).map(([, p]) => p.name).join(', ')}</p>
      ))}
    </div>
  );
}
