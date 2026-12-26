// Modo Party: uma música (ao acaso, ou do artista escolhido num queijinho) e os dados para as perguntas.
// Todos esperam à frente da TV, por isso só usa pedidos rápidos (nada de discografias do MusicBrainz).
import type { ArtistRef, PartyFacts, Plays, Track } from '../types';
import { clear } from '../categories/Category';
import { cleanTitle, normalize, otherTitles, pick, shuffle, sleep } from '../lib/util';
import type { BlockList } from './BlockList';
import { deezer, rankThreshold, type DzArtistAlbum } from './DeezerService';
import { spotifyStreams } from './SpotifyStreamsService';

const STREAMS_WAIT_MS = 5000;
const TOP_SONGS = 40; // das 100 que a Deezer dá, as últimas ninguém conhece
// Dois discos num ("A/B"), compilações, ao vivo e bandas sonoras: a Deezer marca-os também como 'album'.
const NOT_STUDIO = /\w ?\/ ?\w|\b(live|ao vivo|en vivo|unplugged|greatest|best|hits|collection|essentials?|anthology|platinum|gold|soundtrack|singles|remix(es|ed)?|karaoke|tour|concert|sessions|b-sides|o melhor|antologia|coleção|êxitos|grandes)\b/i;

const three = <T,>(xs: T[]) => (xs.length >= 3 ? shuffle(xs).slice(0, 3) : []);

/**
 * O álbum mais ouvido no Spotify e outros três dos conhecidos, com menos (sem empates técnicos); vazio se não houver que chegue.
 * `plays`: totais do kworb, que mistura edições e discos de outros em que o artista entra; `list`, da Deezer, diz quais são álbuns dele.
 */
export function famousAlbums(list: DzArtistAlbum[], plays: [title: string, streams: number][]): PartyFacts['albums'] {
  const best = new Map<string, PartyFacts['albums'][number]>(); // as edições do mesmo álbum contam como uma: a mais ouvida
  // "Viva La Vida" e "Viva La Vida or Death…" são o mesmo álbum; "Led Zeppelin" e "Led Zeppelin II" não.
  const isEdition = (long: string, short: string) => long.startsWith(`${short} `) && !/^([ivx]+|\d)$/.test(long.slice(short.length + 1));
  const own = list.filter((a) => a.record_type === 'album' && !NOT_STUDIO.test(a.title)).map((a) => normalize(a.title));
  for (const [title, streams] of plays) {
    const name = normalize(title);
    if (!name || NOT_STUDIO.test(title) || !own.some((o) => o === name || isEdition(o, name) || isEdition(name, o))) continue;
    const k = [...best.keys()].find((x) => isEdition(name, x) || isEdition(x, name)) ?? name;
    if (streams > (best.get(k)?.streams ?? 0)) best.set(k, { title: best.get(k)?.title ?? (title.replace(/\s*[([].*$/, '') || title), streams });
  }
  const [top, ...rest] = [...best.values()].sort((a, b) => b.streams - a.streams);
  const wrong = top ? three(rest.filter((a) => clear(a.streams, top.streams)).slice(0, 7)) : [];
  return wrong.length ? [top, ...wrong] : [];
}

/** Três músicas claramente menos ouvidas no Spotify do que `t`; vazio se não houver. */
export const lesserHits = (t: Plays, others: { title: string; streams?: number }[]): PartyFacts['lesser'] =>
  three(others.filter((o) => o.streams && t.streams && o.streams < t.streams && clear(o.streams, t.streams)));

class PartyService {
  /** `song`: já escolhida (rondas ao acaso); sem ela, uma das conhecidas do artista. */
  async pickTrack(artist: ArtistRef, exclude: Set<string>, blocked: BlockList, top: number, song?: Track): Promise<Track> {
    const [songs, albums, plays, streamsOf] = await Promise.all([
      deezer.artistTop(artist.id),
      deezer.artistAlbums(artist.id).catch(() => []),
      Promise.race([spotifyStreams.albums(artist.name).catch(() => []), sleep(STREAMS_WAIT_MS).then((): [string, number][] => [])]),
      Promise.race([spotifyStreams.artist(artist.name).catch(() => null), sleep(STREAMS_WAIT_MS).then(() => null)]),
    ]);
    const usable = songs.filter((t) => deezer.isUsable(t, blocked)).slice(0, TOP_SONGS);
    const min = rankThreshold(usable.map((t) => t.rank || 0), top);
    const known = usable.filter((t) => (t.rank || 0) >= min);
    const fresh = known.filter((t) => !exclude.has(`dz${t.id}`));
    if (!known.length && !song) throw new Error(`Não encontrei músicas de ${artist.name}.`);
    const track = song ?? deezer.toTrack(pick(fresh.length ? fresh : known));
    track.artists = [artist.name];
    track.streams = streamsOf?.(track.title);
    track.others = otherTitles(track.title, known.map((t) => t.title));
    const others = track.others.map((title) => ({ title, streams: streamsOf?.(title) }));
    // De preferência músicas que ainda não tocaram.
    const freshTitles = new Set(fresh.map((t) => cleanTitle(t.title)));
    const unplayed = lesserHits(track, others.filter((o) => freshTitles.has(o.title)));
    track.party = { albums: famousAlbums(albums, plays), lesser: unplayed.length ? unplayed : lesserHits(track, others) };
    return track;
  }
}

export const party = new PartyService();
