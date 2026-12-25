// Modo Party: uma música do artista que o jogador da vez escolheu e os dados para as perguntas.
// Todos esperam à frente da TV, por isso só usa pedidos rápidos (nada de Whisper nem de discografias do MusicBrainz).
import type { ArtistRef, PartyFacts, Plays, Track } from '../types';
import { clear } from '../categories/Category';
import { cleanTitle, normalize, otherTitles, pick, shuffle, sleep } from '../lib/util';
import type { BlockList } from './BlockList';
import { deezer, rankThreshold, type DzArtistAlbum } from './DeezerService';
import { lyrics } from './LyricsService';
import { spotifyStreams } from './SpotifyStreamsService';

const STREAMS_WAIT_MS = 4000;
const TOP_SONGS = 40; // das 100 que a Deezer dá, as últimas ninguém conhece
// Compilações, ao vivo e bandas sonoras: a Deezer marca-os também como 'album'.
const NOT_STUDIO = /\b(live|ao vivo|en vivo|unplugged|greatest|best|hits|collection|essentials?|anthology|platinum|gold|soundtrack|singles|remix(es|ed)?|karaoke|tour|concert|sessions|b-sides|o melhor|antologia|coleção|êxitos|grandes)\b/i;

const three = <T,>(xs: T[]) => (xs.length >= 3 ? shuffle(xs).slice(0, 3) : []);

/** O álbum com mais fãs e outros três dos conhecidos, com menos (sem empates técnicos); vazio se não houver que chegue. */
export function famousAlbums(list: DzArtistAlbum[]): PartyFacts['albums'] {
  const best = new Map<string, PartyFacts['albums'][number]>(); // as edições do mesmo álbum contam como uma: a que tem mais fãs
  // "Viva La Vida" e "Viva La Vida or Death…" são o mesmo álbum; "Led Zeppelin" e "Led Zeppelin II" não.
  const isEdition = (long: string, short: string) => long.startsWith(`${short} `) && !/^([ivx]+|\d)$/.test(long.slice(short.length + 1));
  for (const { title, fans = 0, record_type } of list) {
    if (record_type !== 'album' || !fans || NOT_STUDIO.test(title)) continue;
    const own = normalize(title);
    const k = [...best.keys()].find((x) => isEdition(own, x) || isEdition(x, own)) ?? own;
    if (k && fans > (best.get(k)?.fans ?? 0)) best.set(k, { title: title.replace(/\s*[([].*$/, '') || title, fans });
  }
  const [top, ...rest] = [...best.values()].sort((a, b) => b.fans - a.fans);
  const wrong = top ? three(rest.filter((a) => clear(a.fans, top.fans)).slice(0, 7)) : [];
  return wrong.length ? [top, ...wrong] : [];
}

/** Três músicas claramente menos ouvidas do que `t`: pelo total do Spotify se der, senão pelo rank da Deezer. */
export function lesserHits(t: Plays, others: ({ title: string } & Plays)[]): Pick<PartyFacts, 'lesser' | 'source'> {
  for (const source of ['streams', 'rank'] as const) {
    const lesser = three(others.filter((o) => o[source] && t[source] && o[source]! < t[source]! && clear(o[source]!, t[source]!)));
    if (lesser.length) return { lesser, source };
  }
  return { lesser: [], source: 'rank' };
}

class PartyService {
  async pickTrack(artist: ArtistRef, exclude: Set<string>, blocked: BlockList, top: number): Promise<Track> {
    const [songs, albums, streamsOf] = await Promise.all([
      deezer.artistTop(artist.id),
      deezer.artistAlbums(artist.id).catch(() => []),
      Promise.race([spotifyStreams.artist(artist.name).catch(() => null), sleep(STREAMS_WAIT_MS).then(() => null)]),
    ]);
    const usable = songs.filter((t) => deezer.isUsable(t, blocked)).slice(0, TOP_SONGS);
    const min = rankThreshold(usable.map((t) => t.rank || 0), top);
    const known = usable.filter((t) => (t.rank || 0) >= min);
    const fresh = known.filter((t) => !exclude.has(`dz${t.id}`));
    if (!known.length) throw new Error(`Não encontrei músicas de ${artist.name}.`);
    const track = deezer.toTrack(pick(fresh.length ? fresh : known));
    track.artists = [artist.name];
    track.streams = streamsOf?.(track.title);
    track.others = otherTitles(track.title, known.map((t) => t.title));
    const others = track.others.map((title) => ({
      title, rank: known.find((t) => cleanTitle(t.title) === title)?.rank, streams: streamsOf?.(title),
    }));
    const lines = (await lyrics.lines(artist.name, track.title)) ?? [];
    const line = lines.find((l) => !normalize(l).includes(normalize(track.title))) ?? null;
    // De preferência músicas que ainda não tocaram.
    const freshTitles = new Set(fresh.map((t) => cleanTitle(t.title)));
    const unplayed = lesserHits(track, others.filter((o) => freshTitles.has(o.title)));
    track.party = { albums: famousAlbums(albums), line, ...(unplayed.lesser.length ? unplayed : lesserHits(track, others)) };
    return track;
  }
}

export const party = new PartyService();
