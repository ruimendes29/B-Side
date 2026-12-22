// Lista de jogadores no telemóvel, com os pontos. O anfitrião pode passar aqui o seu papel a outro.
import type { Player } from './players';
import { PlayerName } from './PlayerName';

interface Props {
  players: [string, Player][];
  me: string;
  host?: string;
  /** Sem pontos (antes do primeiro jogo), a lista fica por ordem de entrada. */
  scores?: Record<string, number>;
  onMakeHost: (id: string) => void;
}

export function PlayersPanel({ players, me, host, scores, onMakeHost }: Props) {
  const rows = scores ? [...players].sort((a, b) => (scores[b[0]] ?? 0) - (scores[a[0]] ?? 0)) : players;
  return (
    <ul className="players-panel">
      {rows.map(([id, p]) => (
        <li key={id} className={id === me ? 'me' : undefined}>
          <PlayerName id={id} player={p} host={id === host} />
          {host === me && id !== me && !p.offline && (
            <button type="button" className="make-host" aria-label={`Passar o papel de anfitrião a ${p.name}`}
              onClick={() => { if (confirm(`Passar o papel de anfitrião a ${p.name}? Deixas de comandar o jogo.`)) onMakeHost(id); }}>
              Tornar anfitrião
            </button>
          )}
          {scores && <b className="players-score">{scores[id] ?? 0}</b>}
        </li>
      ))}
    </ul>
  );
}
