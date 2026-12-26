// Audições de sempre no Spotify, para o Duelo e o Pódio. A API do Spotify não dá este número; o kworb.net
// publica-o por artista, todos os dias. Só tem artistas que já entraram nas tabelas do Spotify: faltam muitos
// portugueses antigos, e aí as categorias usam o rank da Deezer.
// O kworb não aceita pedidos do browser: /streams é um rewrite (vercel.json e, em desenvolvimento, vite.config.ts).
import { cleanTitle, isBadVersion, normalize } from '../lib/util';
import { musicBrainz } from './MusicBrainzService';
import { wikidata } from './WikidataService';

export type StreamsOf = (title: string) => number | undefined;

/** Procura o total de uma música na página do artista. De várias edições, conta a mais ouvida (somar contava a dobrar). */
export function streamsIn(rows: [title: string, streams: number][]): StreamsOf {
  const key = (title: string) => normalize(cleanTitle(title));
  const best = new Map<string, number>();
  for (const [title, n] of rows) {
    const k = key(title);
    if (k && n > 0 && !isBadVersion(title)) best.set(k, Math.max(n, best.get(k) ?? 0));
  }
  return (title) => best.get(key(title));
}

class SpotifyStreamsService {
  private readonly artists = new Map<string, Promise<StreamsOf>>();
  private readonly ids = new Map<string, Promise<string[]>>();

  /** Totais das músicas de um artista. Sem dados devolve sempre undefined; uma falha de rede não fica guardada. */
  artist(name: string): Promise<StreamsOf> {
    const key = normalize(name);
    if (!this.artists.has(key)) {
      const p = this.load(name);
      this.artists.set(key, p);
      p.catch(() => this.artists.delete(key));
    }
    return this.artists.get(key)!;
  }

  /** Total de cada disco: a soma das audições das suas músicas. Vêm todas as edições, sem as compilações; [] = o kworb não segue o artista. */
  async albums(name: string): Promise<[title: string, streams: number][]> {
    return (await Promise.all((await this.idsOf(name)).map((id) => this.page(id, 'albums')))).flat();
  }

  private idsOf(name: string) {
    const key = normalize(name);
    if (!this.ids.has(key)) {
      // O MusicBrainz é mais lento (1 pedido por segundo), mas tem mais brasileiros.
      const p = wikidata.spotifyIds(name).then((ids) => (ids.length ? ids : musicBrainz.spotifyIds(name)));
      this.ids.set(key, p);
      p.catch(() => this.ids.delete(key));
    }
    return this.ids.get(key)!;
  }

  private async load(name: string) {
    const pages = await Promise.all((await this.idsOf(name)).map((id) => this.page(id, 'songs')));
    return streamsIn(pages.flat());
  }

  private async page(id: string, kind: 'songs' | 'albums'): Promise<[string, number][]> {
    const res = await fetch(`/streams/${id}_${kind}.html`);
    if (res.status === 404) return []; // artista que o kworb não segue
    if (!res.ok) throw new Error(`kworb ${res.status}`);
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    return [...doc.querySelectorAll(`td a[href*="open.spotify.com/${kind === 'songs' ? 'track' : 'album'}/"]`)].filter((a) => !a.previousSibling?.textContent?.includes('^')).map((a) => [ // ^ = compilação
      a.textContent ?? '',
      Number(a.closest('td')?.nextElementSibling?.textContent?.replace(/,/g, '')) || 0,
    ]);
  }
}

export const spotifyStreams = new SpotifyStreamsService();
