// Categoria "Completar a letra" (todos os modos): um verso com as últimas palavras escondidas, para escrever
// (sem opções, o Rui não as quer). A letra vem do LRCLIB no momento em que a música é escolhida e nunca é guardada.
// Prefere o verso que mais se repete (o refrão), mas nunca um que se ouça no excerto que vai tocar:
// o TrackPicker ouve o excerto com o Whisper e escolhe o primeiro verso que lá não está (unheardLine).
// Se nenhum verso se repetir, a música não tem esta categoria.
import type { Chorus } from '../types';
import { normalize } from '../lib/util';

const API = 'https://lrclib.net/api';
const MIN_WORDS = 4;

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

interface LrcResult { artistName: string; instrumental?: boolean; plainLyrics?: string | null; syncedLyrics?: string | null }

/** Versos com 4+ palavras, sem repetidos, do mais repetido para o menos; vazio se nenhum se repetir. */
export function lyricLines(text: string): string[] {
  // Sem coros entre parênteses nem pontuação no fim: não fazem parte da resposta.
  const lines = text.split('\n').map((l) => l.replace(/\s*[([][^)\]]*[)\]]/g, '').trim().replace(/[\s,.;:!?…]+$/, '')).filter((l) => wordsOf(l).length >= MIN_WORDS);
  const count = new Map<string, { line: string; n: number }>();
  for (const l of lines) {
    const k = normalize(l);
    const c = count.get(k);
    if (c) c.n++; else count.set(k, { line: l, n: 1 });
  }
  const sorted = [...count.values()].sort((a, b) => b.n - a.n); // sort estável: empates pela ordem na letra
  return sorted[0]?.n >= 2 ? sorted.map((c) => c.line) : []; // nenhum verso se repete: sem refrão claro
}

/** Esconde as 2-3 últimas palavras do verso. */
export function hideEnd(line: string): Chorus {
  const words = wordsOf(line);
  const hide = words.length >= 7 ? 3 : 2;
  return { shown: words.slice(0, -hide).join(' '), hidden: words.slice(-hide) };
}

const contentWords = (s: string) => [...new Set(normalize(s).split(' ').filter((w) => w.length >= 3))];

/**
 * O verso parece ouvir-se no excerto? Sim se metade das palavras (3+ letras) foram ouvidas,
 * ou se todas as palavras escondidas foram ouvidas. Na dúvida diz que sim: é preferível trocar de verso.
 */
export function isHeard(c: Chorus, heard: Set<string>) {
  const all = contentWords(`${c.shown} ${c.hidden.join(' ')}`);
  const hidden = contentWords(c.hidden.join(' '));
  if (!all.length) return true;
  if (all.filter((w) => heard.has(w)).length / all.length >= 0.5) return true;
  return hidden.length > 0 && hidden.every((w) => heard.has(w));
}

/** O primeiro verso (o mais repetido primeiro) que não se ouve no excerto; null se todos se ouvem. */
export function unheardLine(lines: string[], heard: Set<string>): Chorus | null {
  return lines.map(hideEnd).find((c) => !isHeard(c, heard)) ?? null;
}

/** O verso mais repetido, sem olhar para o excerto. */
export function chorusFromLyrics(text: string): Chorus | null {
  const [best] = lyricLines(text);
  return best ? hideEnd(best) : null;
}

export class LyricsService {
  /** Versos candidatos (ver lyricLines); null sem letra. */
  async lines(artist: string, title: string): Promise<string[] | null> {
    try {
      const res = await fetch(`${API}/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`);
      if (!res.ok) return null;
      const na = normalize(artist);
      // Só a letra do próprio artista (não de versões de outros).
      const hit = ((await res.json()) as LrcResult[]).find((r) => !r.instrumental && (r.plainLyrics || r.syncedLyrics)
        && (normalize(r.artistName).includes(na) || na.includes(normalize(r.artistName))));
      if (!hit) return null;
      return lyricLines(hit.plainLyrics || hit.syncedLyrics!.replace(/\[[^\]]*\]/g, ''));
    } catch {
      return null; // sem rede ou sem letra: a música fica sem esta categoria
    }
  }
}

export const lyrics = new LyricsService();
