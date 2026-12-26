// Um jogador numa lista: inicial colorida e nome. Se se desligou, no lugar do nome fica um spinner.
import type { Player } from './players';

const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
export const avatarColor = (id: string) => `hsl(${hue(id)} 75% 68%)`;

export function PlayerName({ id, player, host }: { id: string; player: Pick<Player, 'name' | 'offline'>; host?: boolean }) {
  return (
    <span className={`pname${player.offline ? ' offline' : ''}`}>
      <i className="avatar" aria-hidden="true" style={{ background: avatarColor(id) }}>{[...player.name][0]?.toUpperCase()}</i>
      {player.offline ? (
        <span className="pname-off">
          <span className="sr-only">{player.name}: </span>
          <i className="spinner" aria-hidden="true" />Desligado
        </span>
      ) : <span className="pname-text">{player.name}</span>}
      {host && <span className="host-tag">Anfitrião</span>}
    </span>
  );
}
