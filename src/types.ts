export type LangKey = 'en' | 'pt' | 'br' | 'es' | 'fr' | 'it' | 'de';
export type Mode = 'decades' | 'playlists' | 'artists' | 'party';
export type Fame = 'any' | 'known' | 'hits';
export type SideChoice = 'beginner' | 'expert';
export type SideKey = SideChoice;
export type StartPoint = 'begin' | 'random';
export type Phase = 'idle' | 'loading' | 'buffering' | 'playing' | 'ready';

export interface ArtistRef { id: number; name: string; picture?: string }

export interface Settings {
  mode: Mode;
  decades: number[];
  /** Percentagens (somam 100); a ordem define a cor na barra. pt = Portugal, br = Brasil. */
  languages: Partial<Record<LangKey, number>>;
  dzPlaylist: string;
  artists: ArtistRef[];
  duration: number;
  start: StartPoint;
  noRepeat: boolean;
  /** Nomes como foram escritos; a comparação ignora maiúsculas e acentos. */
  blockedArtists: string[];
  fame: Fame;
  side: SideChoice;
  /** TV: categoria que o anfitrião escolheu para a próxima ronda (chave); sem ela, sorteia-se. A TV apaga-a ao usar. */
  nextCategory?: string;
  ptSplit?: boolean;
}

export interface Chorus { shown: string; hidden: string[] }

/** Audições de uma música, para a comparar com outras. */
export interface Plays {
  /** Rank da Deezer (0 a 1 000 000): audições recentes. */
  rank?: number;
  /** Total de sempre no Spotify, quando se sabe. */
  streams?: number;
}

/** Outra música, para comparar audições. */
export interface Rival extends Plays { title: string; artist: string }

/** Dados do modo por artista, para as categorias. */
export interface ArtistFacts {
  source: string;
  albumName: string;
  albumOrder: number;
  studioTitles: string[];
  /** Ano de nascimento do artista (ou de fundação do grupo), do MusicBrainz. */
  born: number | null;
  group: boolean | null;
  /** Outra música do artista e as suas audições, para comparar. */
  rival: ({ title: string } & Plays) | null;
}

/** Dados do modo Party (TV): perguntas sobre o artista que o jogador da vez escolheu. */
export interface PartyFacts {
  /** O álbum com mais fãs na Deezer e outros três com menos; vazio se não houver que chegue. */
  albums: { title: string; fans: number }[];
  /** Três músicas do artista menos ouvidas do que esta, segundo `source`; vazio se não houver. */
  lesser: ({ title: string } & Plays)[];
  source: keyof Plays;
  /** Um verso que não diz o título. */
  line: string | null;
}

export interface Track extends Plays {
  id: string;
  deezerId: number;
  title: string;
  artists: string[];
  album?: string;
  albumId?: number;
  year: number | null;
  /** Ano final (MusicBrainz + Deezer); resolve-se em segundo plano. */
  yearPromise: Promise<number | null>;
  image?: string;
  link?: string;
  preview: string;
  lang?: LangKey;
  facts?: ArtistFacts;
  party?: PartyFacts;
  /** Títulos de outras músicas do mesmo artista (modos por artista e Party), para opções erradas. */
  others?: string[];
  /** Músicas ao acaso, por tocar, para o Duelo e o Pódio: da mesma playlist (língua e década) ou do mesmo artista. */
  rivals?: Rival[];
  /** Refrão do LRCLIB, para a categoria da letra (null sem refrão claro). */
  chorus?: Chorus | null;
  /** Acaba quando se sabe se há verso para a letra (o Whisper corre em segundo plano). */
  lyricCheck?: Promise<void>;
  /** Acaba quando se sabe (ou não) o total do Spotify. */
  streamsCheck?: Promise<void>;
}

export interface HistoryEntry {
  id: string;
  title: string;
  artist: string;
  year: number | null;
  image?: string;
  link?: string;
  lang?: LangKey;
  cat?: string;
}
