// A categoria como os telemóveis a veem: sem a resposta (sem Firebase, para se poder testar).
import type { CategoryView } from '../hooks/useGame';
import type { Picker } from '../categories/Category';
import { normalize } from '../lib/util';

/** A opção certa aparece 1,2 s depois de revelar, na TV e nos telemóveis (como a resposta da TV, em style.css). */
export const RESULT_DELAY_MS = 1200;

export interface RoundCategory {
  name: string;
  color: string;
  ask: string;
  speed?: boolean;
  options?: string[];
  /** Muitas opções (anos, idades): escolhe-se num <select>; ver Question em Category.ts. */
  picker?: Picker;
  /** A letra só leva o número de palavras escondidas, nunca as palavras. */
  lyric?: { shown: string; blanks: number };
}

export function publicCategory(c: CategoryView): RoundCategory {
  return {
    name: c.name, color: c.color, ask: c.ask,
    ...(c.speed ? { speed: true } : {}),
    ...(c.options ? { options: c.options } : {}),
    ...(c.picker ? { picker: c.picker } : {}),
    ...(c.lyric ? { lyric: { shown: c.lyric.shown, blanks: c.lyric.hidden.length } } : {}),
  };
}

/** Votos de uma resposta: quantos aprovam e quantos rejeitam (sem o voto do próprio). */
export function tally(target: string, votes: Record<string, Record<string, boolean>> = {}) {
  let approve = 0;
  let reject = 0;
  for (const [voter, v] of Object.entries(votes)) {
    if (voter === target || v?.[target] == null) continue;
    if (v[target]) approve++; else reject++;
  }
  return { approve, reject, ok: approve > reject };
}

/** Índice da opção certa: o que a TV mandou ao revelar ou, sem isso, a opção igual à resposta. */
export function correctIndex(round: { answer?: string | null; correct?: number | null; cat: RoundCategory | null }) {
  if (round.correct != null) return round.correct;
  return round.answer && round.cat?.options ? round.cat.options.indexOf(round.answer) : -1;
}

/**
 * Quem ganha um ponto nesta ronda: nas categorias com opções, quem tocou na certa (ou ficou mais perto);
 * nas outras, quem tem mais aprovações do que rejeições. Só depois de revelar.
 */
export function roundWinners(
  round: {
    revealed: boolean; n: number; answer?: string | null; correct?: number | null; cat: RoundCategory | null; answered?: Record<string, true> | null;
  } | undefined,
  answers: Record<string, { round: number; choice?: number }> = {},
  votes: Record<string, Record<string, boolean>> = {},
): string[] {
  if (!round?.revealed) return [];
  const options = round.cat?.options?.length && !round.cat.lyric ? round.cat.options : null;
  if (options) {
    const right = correctIndex(round);
    if (right < 0) return [];
    const { tolerance = 0, closest = false } = round.cat?.picker ?? {};
    const misses = Object.entries(answers).filter(([, a]) => a.round === round.n && a.choice != null)
      .map(([id, a]) => ({ id, miss: Math.abs(a.choice! - right) })).filter((m) => m.miss <= tolerance);
    const best = Math.min(...misses.map((m) => m.miss));
    return misses.filter((m) => !closest || m.miss === best).map((m) => m.id);
  }
  return Object.keys(round.answered ?? {}).filter((id) => tally(id, votes).ok);
}

/** Party, "Completar a letra": acerta quem escreveu as palavras certas (sem contar acentos nem pontuação) ou quem os outros aprovaram. */
export function writtenWinners(
  round: { n: number; answer?: string | null; answered?: Record<string, true> | null },
  answers: Record<string, { round: number; text?: string }> = {},
  votes: Record<string, Record<string, boolean>> = {},
): string[] {
  const right = normalize(round.answer);
  return Object.keys(round.answered ?? {}).filter((id) => answers[id]?.round === round.n
    && ((!!right && normalize(answers[id].text) === right) || tally(id, votes).ok));
}
