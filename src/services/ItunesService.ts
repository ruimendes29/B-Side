// iTunes: ano original de uma música. A pesquisa da Apple é grátis, sem chave e com CORS, e responde em menos de 1 s;
// o MusicBrainz só aceita um pedido por segundo e muitas vezes responde 503, por isso fica para quando a Apple não sabe.
// Loja portuguesa: a americana não tem muitas músicas portuguesas ou só dá o ano das reedições.
import { RequestQueue } from '../lib/RequestQueue';
import { cleanTitle, isBadVersion, minYear, normalize, yearOf } from '../lib/util';

export interface ItunesSong { artistName?: string; trackName?: string; releaseDate?: string }

/**
 * Ano mais antigo que apareça em mais de 1 em cada 8 edições desta música deste artista; null sem edições.
 * Há registos soltos com o ano errado: "Holding Out for a Hero" aparece uma vez como 1975 e 25 como 1984.
 */
export function itunesYear(songs: ItunesSong[], artist: string, title: string) {
  const na = normalize(artist);
  const nt = normalize(cleanTitle(title));
  if (!na || !nt) return null;
  const years = songs
    .filter((s) => ` ${normalize(s.artistName)} `.includes(` ${na} `) && !isBadVersion(s.trackName ?? '') && !/\bmix\b/i.test(s.trackName ?? '') && normalize(cleanTitle(s.trackName ?? '')) === nt)
    .map((s) => yearOf(s.releaseDate));
  return minYear(years.filter((y) => years.filter((x) => x === y).length > years.length / 8));
}

class ItunesService {
  // ~20 pedidos por minuto; ao passar disso recusa (403) e quem chama usa o MusicBrainz.
  private readonly http = new RequestQueue({ name: 'iTunes', gapMs: 500, retryStatus: 429, retries: 0, retryDelayMs: () => 0 });

  async firstReleaseYear(artist: string, title: string): Promise<number | null> {
    try {
      const qs = new URLSearchParams({ term: `${artist} ${title}`, entity: 'song', country: 'PT', limit: '50' });
      const json = await this.http.fetchJson<{ results?: ItunesSong[] }>(`https://itunes.apple.com/search?${qs}`, { signal: AbortSignal.timeout(5000) });
      return itunesYear(json.results ?? [], artist, title);
    } catch {
      return null;
    }
  }
}

export const itunes = new ItunesService();
