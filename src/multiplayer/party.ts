// Regras do modo Party (sem Firebase, para se poder testar).
// Ninguém joga à vez: todos respondem a tudo, com a categoria sorteada, e todos os que acertam lançam o dado ao mesmo tempo.
// Quem parar num queijinho escolhe o artista e joga por ele: tem de acertar e alguém tem de falhar. Se pararem vários, jogam à vez.
import { PARTY_TONES } from '../categories/sides';
import type { CategoryTone } from '../theme/colors';
import { shuffle } from '../lib/util';
import type { Player } from './players';

/** De quantas em quantas rondas se joga em equipa, e com quantos jogadores ligados no mínimo. */
const TEAM_EVERY = 4;
const TEAM_MIN = 4;
export const TEAM_NAMES = ['Lado A', 'Lado B'];
const SPEED_POINTS = [3, 2];
const TEAM_POINTS = 2;
/** Segundos para responder: cantarolar e escrever a letra, roda de anos (que dá mais trabalho no telemóvel), rapidez e normal. */
export const limitOf = (cat: { speed?: boolean; picker?: unknown; hum?: boolean; lyric?: unknown } | null) => (cat?.hum || cat?.lyric ? 45 : cat?.picker ? 30 : cat?.speed ? 12 : 20);

export type Teams = Record<string, number>;
export type Wedges = Partial<Record<CategoryTone, true>>;

/** Casa em que está o peão de cada jogador (sem entrada = no centro, à espera do primeiro lançamento). */
export type Positions = Record<string, number>;

/** `help`: uma ajuda para a próxima pergunta que a aceite (ver helpFor). `points`: BONUS_POINTS pontos, que só desempatam. */
export type Bonus = 'help' | 'points';
export const BONUS_POINTS = 2;
export interface Square { tone?: CategoryTone; dice?: boolean; bonus?: Bonus }
// Cada circuito partilha três casas com o anel. Os dois braços encontram-se no queijinho.
const sector = 5;
export const RING = PARTY_TONES.length * sector;
export const branches = PARTY_TONES.map((tone, i) => {
  const junction = i * sector;
  const first = RING + 4 * i;
  const hub = RING + 4 * PARTY_TONES.length + i;
  const arms = [first, first + 1, first + 2, first + 3];
  const loop = [(junction + RING - 1) % RING, junction, junction + 1, first, first + 1, hub, first + 2, first + 3];
  return { tone, junction, arms, hub, loop };
});
export const BOARD: Square[] = [
  ...branches.flatMap((_, i): Square[] => [{}, {}, { bonus: i % 2 ? 'points' : 'help' }, { dice: true }, {}]),
  ...branches.flatMap(({ arms }) => arms.map(() => ({}))),
  ...branches.map(({ tone }) => ({ tone })),
];
function polar(radius: number, index: number, offset = 0): [number, number] {
  const angle = index * 2 * Math.PI / RING;
  return [50 + radius * Math.sin(angle) + offset * Math.cos(angle), 50 - radius * Math.cos(angle) + offset * Math.sin(angle)];
}
export const CELLS = [
  ...Array.from({ length: RING }, (_, i) => polar(44, i)),
  ...branches.flatMap(({ junction: j }) => [polar(34, j, 9), polar(25, j, 9), polar(25, j, -9), polar(34, j, -9)]),
  ...branches.map(({ junction }) => polar(15, junction)),
];

/** A cor do queijinho por que se joga nesta casa, se for uma casa de queijinho e ainda faltar. */
export const missingAt = (square: number | undefined, w?: Wedges) => {
  const tone = square == null ? undefined : BOARD[square].tone;
  return tone && !w?.[tone] ? tone : undefined;
};
// Os trajetos servem tanto para validar destinos como para animar cada passo.
// Nunca se inverte a marcha dentro do mesmo lançamento.
const neighbors = BOARD.map((_, i) => i < RING ? [(i + 1) % RING, (i + RING - 1) % RING] : []);
for (const { loop } of branches) {
  for (let i = 2; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    neighbors[a].push(b);
    neighbors[b].push(a);
  }
}
// A partida tem seis saídas. O centro não é uma casa de chegada.
export const CENTER = BOARD.length;
neighbors.push(branches.map(({ hub }) => hub));
const paths = neighbors.map((_, start) => {
  const routes = Array.from({ length: 7 }, () => new Map<number, number[]>());
  function visit(at: number, path: number[]) {
    if (path.length === 6) return;
    for (const next of neighbors[at]) {
      if (next === start || path.includes(next)) continue;
      const route = [...path, next];
      routes[route.length].set(next, route);
      visit(next, route);
    }
  }
  visit(start, []);
  return routes;
});

export function routeTo(from: number, to: number, die?: number) {
  const routes = paths[from];
  return (die && routes[die].get(to)) || routes.find(r => r.has(to))?.get(to) || [to];
}

export function movesFor(from: number | undefined, die: number, w?: Wedges): number[] {
  return [...paths[from ?? CENTER][die].keys()]
    .sort((a, b) => Number(!!missingAt(b, w)) - Number(!!missingAt(a, w)));
}

/** O que uma ajuda dá: nas opções, tira metade das erradas; na letra, a primeira letra de cada palavra. Nas outras perguntas não se gasta. */
export interface Help { hide?: number[]; letters?: string }
export function helpFor(cat: { options?: string[]; picker?: unknown; lyric?: unknown } | null, answer: string, correct: number, rng: () => number = Math.random): Help | null {
  if (cat?.lyric) return { letters: answer.split(' ').map((w) => `${[...w][0]}…`).join(' ') };
  if (!cat?.options || cat.picker || correct < 0) return null;
  const wrong = cat.options.map((_, i) => i).filter((i) => i !== correct);
  return { hide: shuffle(wrong, rng).slice(0, Math.floor(cat.options.length / 2)) };
}
export const DIE_MS = 1200;
export const STEP_MS = 220;
/** O peão a andar, no máximo 6 casas, com um instante para se ver onde parou. */
export const WALK_MS = 6 * STEP_MS + 500;
/** Fora dos queijinhos. */
export const RANDOM_ARTIST = 'um artista ao acaso';

/**
 * Os lançamentos de um jogador: `n` já feitos; `moves`: as casas por onde tem de escolher; `bonus`: o que ganhou na casa onde parou;
 * `done`: já se moveu e parou numa casa sem dado.
 */
export interface Roll { n: number; die?: number; moves?: number[]; bonus?: Bonus; done?: boolean }
/** Alguém num queijinho, à espera de jogar por ele. */
export interface Challenge { player: string; tone: CategoryTone }

/** Quem já esperava mantém a vez. Só uma nova chegada pode dar outro desafio. */
export function afterRolls({ queue = [], rolls = {} }: Turn, order: string[] = [], pos: Positions = {}, wedges: Record<string, Wedges> = {}) {
  return queue.concat(order.flatMap((player) => {
    const tone = rolls[player]?.done && missingAt(pos[player], wedges[player]);
    return tone ? [{ player, tone }] : [];
  }));
}

/**
 * Entre duas perguntas. Com `rolls`, quem acertou lança o dado, todos ao mesmo tempo. Com `tone`, `player` está no queijinho
 * dessa cor e escolhe o artista. Com `artist`, a TV já está a preparar a pergunta.
 */
export interface Turn {
  n: number;
  rolls?: Record<string, Roll>;
  /** Nas rondas de equipa, com `artist`, é quem cantarola se sair essa categoria (as regras do Firebase só o deixam responder a ele). */
  player?: string;
  tone?: CategoryTone;
  /** Os outros que também estão em queijinhos: jogam a seguir, um de cada vez. */
  queue?: Challenge[];
  teams?: Teams | null;
  artist?: string;
  artistId?: number;
  /** Não deu nenhuma pergunta: o artista escolhido ou RANDOM_ARTIST. */
  failed?: string;
}

const online = (players: [string, Player][]) => players.filter(([, p]) => !p.offline).map(([id]) => id);

/** Equipas ao acaso, equilibradas, nas rondas de equipa; null nas outras. */
export function teamsFor(n: number, players: [string, Player][], rng: () => number = Math.random): Teams | null {
  const ids = online(players);
  if (n % TEAM_EVERY || ids.length < TEAM_MIN) return null;
  return Object.fromEntries(shuffle(ids, rng).map((id, i) => [id, i % 2]));
}

export const wedgeCount = (w?: Wedges) => PARTY_TONES.filter((t) => w?.[t]).length;
export const hasWon = (w?: Wedges) => wedgeCount(w) === PARTY_TONES.length;
/** Para ordenar a classificação: primeiro os queijinhos, depois os pontos. */
export const standing = (score = 0, w?: Wedges) => wedgeCount(w) * 10_000 + score;

/** Quem responde: numa ronda a cantarolar, só a equipa de quem cantarola; nas outras, todos. */
export const canAnswer = ({ hummer, teams }: { hummer?: string; teams?: Teams | null }, id: string) =>
  id !== hummer && (!hummer || teams?.[id] === teams?.[hummer]);

/**
 * Pontos, queijinho e quem lança o dado (`rollers`, do mais rápido para o mais lento) numa ronda. `right`: quem acertou; `at`: quando cada um respondeu (hora do servidor).
 * - Normal: 1 ponto por acertar; na rapidez, 3 para o primeiro, 2 para o segundo e 1 para os outros. Lançam o dado todos os que acertaram.
 * - Por um queijinho (`challenger`): só o leva se acertar e algum dos `others` falhar (não responder é falhar). Só quem o ganha lança o dado.
 * - Em equipa: 2 pontos para todos da que tiver maior parte dos seus a acertar (num empate, as duas). Lançam os dela que acertaram.
 * - A cantarolar: 2 pontos para a equipa se alguém dela adivinhar, e quem lança o dado é quem cantarolou.
 */
export function partyResult({ right, at, speed, teams, hummer, challenger, others = [] }: {
  right: string[]; at: Record<string, number | undefined>; speed?: boolean; teams?: Teams | null; hummer?: string; challenger?: string; others?: string[];
}): { points: Record<string, number>; wedge: string[]; rollers: string[] } {
  const order = right.filter((id) => canAnswer({ hummer, teams }, id)).sort((a, b) => (at[a] ?? Infinity) - (at[b] ?? Infinity) || 0);
  if (teams) {
    const share = [0, 1].map((team) => {
      const ids = Object.keys(teams).filter((id) => teams[id] === team);
      return ids.length ? ids.filter((id) => order.includes(id)).length / ids.length : 0;
    });
    const best = Math.max(...share);
    const won = best ? Object.keys(teams).filter((id) => share[teams[id]] === best) : [];
    const rollers = hummer ? (won.length ? [hummer] : []) : order.filter((id) => won.includes(id));
    return { points: Object.fromEntries(won.map((id) => [id, TEAM_POINTS])), wedge: [], rollers };
  }
  const points = Object.fromEntries(order.map((id, i) => [id, speed ? SPEED_POINTS[i] ?? 1 : 1]));
  if (!challenger) return { points, wedge: [], rollers: order };
  const stopped = others.length > 0 && others.every((id) => order.includes(id));
  const wedge = order.includes(challenger) && !stopped ? [challenger] : [];
  return { points, wedge, rollers: wedge };
}
