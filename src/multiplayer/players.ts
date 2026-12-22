// Quem está na sessão e quem manda (sem Firebase, para se poder testar).

/** `offline`: fechou o browser ou perdeu a rede. Continua no jogo, com os pontos, até a TV desistir de esperar. */
export interface Player { name: string; joinedAt: number; offline?: boolean }

/** Por ordem de entrada. */
export const sortPlayers = (players: Record<string, Player> = {}) =>
  Object.entries(players).filter(([, p]) => p.name).sort((a, b) => a[1].joinedAt - b[1].joinedAt);

/**
 * A quem deve passar o papel de anfitrião (null = fica como está).
 * Se o anfitrião saiu, passa já (`now`); se só se desligou, a TV dá-lhe tempo para voltar.
 * Só passa a quem está ligado: sem ninguém ligado, um anfitrião desligado continua a sê-lo.
 */
export function nextHost(players: [string, Player][], host?: string | null): { id: string | null; now: boolean } | null {
  const current = players.find(([id]) => id === host)?.[1];
  if (current && !current.offline) return null;
  const id = players.find(([, p]) => !p.offline)?.[0] ?? null;
  if (current) return id ? { id, now: false } : null;
  return id === (host ?? null) ? null : { id, now: true };
}
