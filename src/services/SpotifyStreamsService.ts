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

  private async load(name: string) {
    let ids = await wikidata.spotifyIds(name);
    if (!ids.length) ids = await musicBrainz.spotifyIds(name); // mais lento (1 pedido por segundo), mas tem mais brasileiros
    const pages = await Promise.all(ids.map((id) => this.page(id)));
    return streamsIn(pages.flat());
  }

  private async page(id: string): Promise<[string, number][]> {
    const res = await fetch(`/streams/${id}_songs.html`);
    if (res.status === 404) return []; // artista que o kworb não segue
    if (!res.ok) throw new Error(`kworb ${res.status}`);
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    return [...doc.querySelectorAll('td a[href*="open.spotify.com/track/"]')].map((a) => [
      a.textContent ?? '',
      Number(a.closest('td')?.nextElementSibling?.textContent?.replace(/,/g, '')) || 0,
    ]);
  }
}

export const spotifyStreams = new SpotifyStreamsService();
