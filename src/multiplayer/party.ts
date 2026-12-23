// Regras do modo Party (sem Firebase, para se poder testar).
// À vez, cada jogador escolhe um artista e todos respondem. Cada cor é um queijinho: ganha quem juntar os 6 primeiro.
import { PARTY_TONES } from '../categories/sides';
import type { CategoryTone } from '../theme/colors';
import { shuffle } from '../lib/util';
import type { Player } from './players';

/** De quantas em quantas rondas se joga em equipa, e com quantos jogadores ligados no mínimo. */
const TEAM_EVERY = 4;
const TEAM_MIN = 4;
export const TEAM_NAMES = ['Lado A', 'Lado B'];
const SPEED_POINTS = [3, 2];
const HUM_POINTS = 2;
/** Segundos para responder: cantarolar, roda de anos (que dá mais trabalho no telemóvel), rapidez e normal. */
export const limitOf = (cat: { speed?: boolean; picker?: unknown; hum?: boolean } | null) => (cat?.hum ? 45 : cat?.picker ? 30 : cat?.speed ? 12 : 20);

export type Teams = Record<string, number>;
export type Wedges = Partial<Record<CategoryTone, true>>;

/** A vez de um jogador: escolhe o artista no telemóvel. Com `artist`, a TV já está a preparar a pergunta. */
export interface Turn {
  player: string;
  n: number;
  teams?: Teams | null;
  artist?: string;
  /** Artista que não deu nenhuma pergunta: tem de escolher outro. */
  failed?: string;
}

const online = (players: [string, Player][]) => players.filter(([, p]) => !p.offline).map(([id]) => id);

/** Quem joga a seguir a `last`, por ordem de entrada, saltando quem está desligado. */
export function nextPlayer(players: [string, Player][], last?: string): string | null {
  const at = players.findIndex(([id]) => id === last);
  return online([...players.slice(at + 1), ...players.slice(0, at + 1)])[0] ?? null;
}

/** Equipas ao acaso, equilibradas, nas rondas de equipa; null nas outras. */
export function teamsFor(n: number, players: [string, Player][], rng: () => number = Math.random): Teams | null {
  const ids = online(players);
  if (n % TEAM_EVERY || ids.length < TEAM_MIN) return null;
  return Object.fromEntries(shuffle(ids, rng).map((id, i) => [id, i % 2]));
}

export const wedgeCount = (w?: Wedges) => PARTY_TONES.filter((t) => w?.[t]).length;
export const missingTones = (w?: Wedges) => PARTY_TONES.filter((t) => !w?.[t]);
export const hasWon = (w?: Wedges) => wedgeCount(w) === PARTY_TONES.length;
/** Para ordenar a classificação: primeiro os queijinhos, depois os pontos. */
export const standing = (score = 0, w?: Wedges) => wedgeCount(w) * 10_000 + score;

/**
 * Pontos e queijinhos de uma ronda. `right`: quem acertou; `at`: quando cada um respondeu (hora do servidor).
 * - Normal: 1 ponto por acertar; na rapidez, 3 para o primeiro, 2 para o segundo e 1 para os outros.
 *   O queijinho é do jogador da vez, se acertou; se falhou, rouba-o quem acertou primeiro.
 * - A cantarolar (`hummer`): se alguém acertar, o queijinho é de quem cantarolou e do primeiro a acertar, para ninguém ganhar em ficar calado.
 * - Em equipa: ganha a que tiver maior parte dos seus a acertar (num empate ganham as duas): 2 pontos e o queijinho para todos os seus.
 */
export function partyResult({ right, at, player, speed, teams, hummer }: {
  right: string[]; at: Record<string, number | undefined>; player?: string; speed?: boolean; teams?: Teams | null; hummer?: string;
}): { points: Record<string, number>; wedge: string[] } {
  if (teams) {
    const share = [0, 1].map((team) => {
      const ids = Object.keys(teams).filter((id) => teams[id] === team);
      return ids.length ? ids.filter((id) => right.includes(id)).length / ids.length : 0;
    });
    const best = Math.max(...share);
    const wedge = best ? Object.keys(teams).filter((id) => share[teams[id]] === best) : [];
    return { points: Object.fromEntries(wedge.map((id) => [id, 2])), wedge };
  }
  const order = right.filter((id) => id !== hummer).sort((a, b) => (at[a] ?? Infinity) - (at[b] ?? Infinity) || 0);
  const winner = player && right.includes(player) ? player : order[0];
  const points = Object.fromEntries(order.map((id, i) => [id, speed ? SPEED_POINTS[i] ?? 1 : 1]));
  if (hummer) return order.length ? { points: { ...points, [hummer]: HUM_POINTS }, wedge: [hummer, order[0]] } : { points, wedge: [] };
  return {
    points,
    wedge: winner ? [winner] : [],
  };
}
