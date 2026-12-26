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

/** Casa em que está o peão de cada jogador (sem entrada = ainda no centro, à espera do primeiro lançamento). */
export type Positions = Record<string, number>;

/** `help`: uma ajuda para a próxima pergunta que a aceite (ver helpFor). `points`: BONUS_POINTS pontos, que só desempatam. */
export type Bonus = 'help' | 'points';
export const BONUS_POINTS = 2;
export interface Square { tone?: CategoryTone; dice?: boolean; bonus?: Bonus }
/**
 * O anel: uma volta com 6 ondas de 5 casas. `tone`: a entrada para a casa grande do queijinho dessa cor, junto ao centro.
 * `dice`: lança-se outra vez. `bonus`: um bónus fraco, três de cada.
 */
export const BOARD: Square[] = PARTY_TONES.flatMap((tone, i): Square[] => [{ tone }, {}, { bonus: i % 2 ? 'points' : 'help' }, { dice: true }, {}]);

const INNER = 30.5;
const OUTER = 44.5;
const HUB = 17.8;
const polar = (radius: number, angle: number): [x: number, y: number] => [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)];
/** Centro da casa grande de cada queijinho, à volta do centro do tabuleiro. */
export const hubOf = (tone: CategoryTone) => polar(HUB, ((PARTY_TONES as readonly CategoryTone[]).indexOf(tone) / PARTY_TONES.length) * 2 * Math.PI - Math.PI / 2);
/** Ponto do anel, com `u` de 0 a 1 numa volta, num desenho de 100 × 100: mais perto do centro à frente de cada queijinho. */
function trackPoint(u: number): [x: number, y: number] {
  const radius = (INNER + OUTER) / 2 - ((OUTER - INNER) / 2) * Math.cos(u * PARTY_TONES.length * 2 * Math.PI);
  const angle = u * 2 * Math.PI - Math.PI / 2;
  return polar(radius, angle);
}
/** Centro de cada casa do anel, à mesma distância umas das outras. */
export const CELLS: [x: number, y: number][] = (() => {
  const steps = 6000;
  const lengths = [0];
  for (let i = 1; i <= steps; i++) {
    const [a, b] = [trackPoint((i - 1) / steps), trackPoint(i / steps)];
    lengths.push(lengths[i - 1] + Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  return BOARD.map((_, i) => trackPoint(lengths.findIndex((l) => l >= (lengths[steps] * i) / BOARD.length - 1e-9) / steps));
})();

/** A cor do queijinho por que se joga nesta casa, se for uma casa de queijinho e ainda faltar. */
export const missingAt = (square: number | undefined, w?: Wedges) => {
  const tone = square == null ? undefined : BOARD[square].tone;
  return tone && !w?.[tone] ? tone : undefined;
};
/** Passos de uma casa a outra pelo lado mais curto; negativo = para trás. */
export function stepsBetween(from: number, to: number) {
  const n = BOARD.length;
  return ((((to - from + n / 2) % n) + n) % n) - n / 2;
}
/**
 * As casas a que se pode ir com este dado: as que ficam a essa distância, para um lado e para o outro, e os queijinhos em falta
 * por que se passa pelo caminho (senão um jogo durava horas). Primeiro os queijinhos em falta.
 */
export function movesFor(from: number | undefined, die: number, w?: Wedges): number[] {
  const n = BOARD.length;
  const out = new Set<number>();
  for (const way of [1, -1]) {
    for (let k = 1; k <= die; k++) {
      const at = ((((from ?? 0) + way * k) % n) + n) % n;
      if (k === die || missingAt(at, w)) out.add(at);
    }
  }
  return [...out].sort((a, b) => Number(!!missingAt(b, w)) - Number(!!missingAt(a, w)));
}

/** O que uma ajuda dá: nas opções, tira metade das erradas; na letra, a primeira letra de cada palavra. Nas outras perguntas não se gasta. */
export interface Help { hide?: number[]; letters?: string }
export function helpFor(cat: { options?: string[]; picker?: unknown; lyric?: unknown } | null, answer: string, correct: number, rng: () => number = Math.random): Help | null {
  if (cat?.lyric) return { letters: answer.split(' ').map((w) => `${[...w][0]}…`).join(' ') };
  if (!cat?.options || cat.picker || correct < 0) return null;
  const wrong = cat.options.map((_, i) => i).filter((i) => i !== correct);
  return { hide: shuffle(wrong, rng).slice(0, Math.floor(cat.options.length / 2)) };
}
export const DIE_MS = 900;
export const STEP_MS = 220;
/** O peão a andar, no máximo 6 casas, com um instante para se ver onde parou. */
export const WALK_MS = 6 * STEP_MS + 500;
/** Fora dos queijinhos. */
export const RANDOM_ARTIST = 'um artista ao acaso';

/**
 * Os lançamentos de um jogador: `n` já feitos; `moves`: as casas por onde tem de escolher; `bonus`: o que ganhou na casa onde parou;
 * `done`: não lança mais (parou numa casa sem dado, ou ficou no queijinho).
 */
export interface Roll { n: number; die?: number; moves?: number[]; bonus?: Bonus; done?: boolean }
/** Alguém num queijinho, à espera de jogar por ele. */
export interface Challenge { player: string; tone: CategoryTone }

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
 * - Por um queijinho (`challenger`): só o leva se acertar e algum dos `others` falhar (não responder é falhar). Ninguém lança o dado.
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
  return { points, wedge: order.includes(challenger) && !stopped ? [challenger] : [], rollers: [] };
}
