// Categorias: antes de cada música sorteia-se uma.
// Cada categoria sabe a pergunta, a cor, se a música tem dados para ela e a resposta certa.
import type { ArtistFacts, Chorus, LangKey, Plays, Rival, Track } from '../types';
import { normalize, shuffle, sleep } from '../lib/util';
import { type CategoryTone, toneVar } from '../theme/colors';
import { spotifyStreams } from '../services/SpotifyStreamsService';
import { titleDecoys } from '../services/TitleDecoyService';
import { EVENTS } from './events';

export interface PastSong { artist: string; lang?: LangKey; title?: string }

export interface CategoryContext {
  /** Nomes dos artistas escolhidos (modo por artista). */
  artistNames: string[];
  /** Décadas escolhidas (modo por década); vazio nos outros modos. */
  decades: number[];
  /** Músicas já tocadas (as mais recentes primeiro): dão opções erradas, e não voltam nos duelos. */
  past?: PastSong[];
  /** Party: há quem cantarole e quem adivinhe (pelo menos dois jogadores e sem equipas). */
  canHum?: boolean;
  /** A pergunta é para já (a ronda não chegou a preparar-se): nada de pedidos que possam esperar. */
  hurry?: boolean;
}

/**
 * Pergunta na frente da carta; `options` e `lyric` aparecem por baixo da carta, no cartão de vidro.
 * Com `picker`, as opções são muitas (anos, idades): no telemóvel escolhe-se num <select> nativo (a roda do iOS)
 * e não aparecem na carta. Vale a certa ou até `tolerance` opções ao lado (ex.: idade ±5);
 * com `closest`, dentro dessa distância só ganha quem ficar mais perto (empatados ganham todos).
 */
export interface Picker { tolerance: number; closest?: boolean }
export interface Question { ask: string; options?: string[]; lyric?: Chorus; picker?: Picker }

/** Como se ouve o excerto antes de revelar. Por omissão, normal e com a duração das definições. */
export interface ClipStyle { reverse?: boolean; seconds?: number; silent?: boolean }
const REVERSE: ClipStyle = { reverse: true };
const FLASH: ClipStyle = { seconds: 2 };

export abstract class Category {
  constructor(
    readonly key: string,
    readonly name: string,
    readonly ask: string,
    readonly tone: CategoryTone,
  ) {}

  /** Peso no sorteio: 2 sai duas vezes mais do que as outras. */
  readonly weight: number = 1;
  readonly clip: ClipStyle = {};
  /** Modo Party: quem acertar primeiro ganha mais pontos. */
  readonly speed: boolean = false;
  /** Modo Party: o jogador da vez cantarola e só os outros respondem. */
  readonly hum: boolean = false;

  /** Cor para CSS (variável --cat-*). */
  get color() { return toneVar(this.tone); }

  /** A música tem os dados de que esta categoria precisa? */
  isAvailable(_track: Track, _ctx: CategoryContext): boolean {
    return true;
  }

  /** Pergunta para esta música (pode ter opções, ex.: álbuns; as da IA chegam mais tarde). */
  question(_track: Track, _ctx: CategoryContext, _rng: () => number = Math.random): Question | Promise<Question> {
    return { ask: this.ask };
  }

  /** Resposta certa, para a carta revelada. */
  abstract answer(track: Track, ctx: CategoryContext): string | Promise<string>;

  /** Índice da opção certa (-1 se nenhuma). Por omissão, a opção igual à resposta. */
  correctOption(_track: Track, options: string[], answer: string) {
    return options.indexOf(answer);
  }
}

const NOW = new Date().getFullYear();
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/**
 * Anos para escolher: os das décadas escolhidas (outros davam a resposta); sem décadas, de 1950 até hoje.
 * Se o ano certo ficar de fora (raro), alarga até ele.
 */
export function yearOptions(ctx: CategoryContext, year: number | null) {
  const ds = ctx.decades;
  let from = ds.length ? Math.min(...ds) : 1950;
  let to = ds.length ? Math.min(Math.max(...ds) + 9, NOW) : NOW;
  if (year) { from = Math.min(from, year); to = Math.max(to, year); }
  return range(from, to).map(String);
}

// ---------- Categorias com o ano ----------

abstract class YearCategory extends Category {
  answer(t: Track, ctx?: CategoryContext) {
    return t.year ? this.answerFor(t.year, ctx) : 'Ano desconhecido';
  }
  protected abstract answerFor(year: number, ctx?: CategoryContext): string;
}

/** Ano numa roda de anos. */
abstract class YearPickerCategory extends YearCategory {
  protected picker: Picker = { tolerance: 0 };
  async question(t: Track, ctx: CategoryContext) {
    return { ask: this.ask, options: yearOptions(ctx, await t.yearPromise), picker: this.picker };
  }
  correctOption(t: Track, options: string[]) { return t.year ? options.indexOf(String(t.year)) : -1; }
}

/** Todos arriscam um ano e ganha o palpite mais próximo, se não falhar por mais de MAX_MISS anos. */
export class ClosestYearCategory extends YearPickerCategory {
  static readonly MAX_MISS = 10;
  protected override picker = { tolerance: ClosestYearCategory.MAX_MISS, closest: true };
  constructor(color: CategoryTone) {
    super('closest', 'O mais perto ganha', 'Em que ano saiu? Ganha quem ficar mais perto.', color);
  }
  protected answerFor(y: number) { return String(y); }
}

export class ExactYearCategory extends YearPickerCategory {
  constructor(color: CategoryTone) { super('exact', 'Ano exato', 'Escolhe o ano. Só vale o ano certo.', color); }
  protected answerFor(y: number) { return String(y); }
}

// ---------- Cápsula do tempo ----------

/** O acontecimento do ano da música: sempre o mesmo para a mesma música. */
const eventOf = (year: number, t: Track) => EVENTS[year][t.deezerId % EVENTS[year].length];

/** O que aconteceu no ano em que a música saiu? No lado A os acontecimentos são de épocas afastadas; no B, de anos próximos. */
export class TimeCapsuleCategory extends Category {
  /** `gap`: anos entre acontecimentos (menos, se as décadas escolhidas não derem); `reach`: distância máxima à música. */
  constructor(private readonly count: number, private readonly gap: number, private readonly reach: number, color: CategoryTone) {
    super(`capsule${count}`, 'Cápsula do tempo', 'O que aconteceu no ano em que esta música saiu?', color);
  }

  /** Anos das opções: o da música e outros das décadas em jogo (os de fora denunciavam a resposta). */
  private years(year: number, ctx: CategoryContext, rng: () => number) {
    const others = Object.keys(EVENTS).map(Number)
      .filter((y) => Math.abs(y - year) <= this.reach && (!ctx.decades.length || ctx.decades.includes(Math.floor(y / 10) * 10)));
    for (let gap = this.gap; gap > 0; gap--) {
      const out = [year];
      for (const y of shuffle(others, rng)) {
        if (out.length < this.count && out.every((o) => Math.abs(o - y) >= gap)) out.push(y);
      }
      if (out.length === this.count) return out;
    }
    return null;
  }

  isAvailable(t: Track, ctx: CategoryContext) { return Boolean(t.year && EVENTS[t.year] && this.years(t.year, ctx, Math.random)); }
  question(t: Track, ctx: CategoryContext, rng: () => number = Math.random) {
    const years = this.years(t.year!, ctx, rng)!;
    return { ask: this.ask, options: shuffle(years.map((y) => eventOf(y, t)), rng) };
  }
  answer(t: Track) { return t.year && EVENTS[t.year] ? eventOf(t.year, t) : 'Ano desconhecido'; }
}

// ---------- Duelos (audições) ----------
// A pergunta diz sempre a fonte e o período. Primeiro o total de sempre no Spotify, que é um número concreto.
// Se faltar a alguma das músicas, o rank da Deezer: mede audições recentes (em dezembro as de Natal passam à
// frente de tudo) e a Deezer não publica o período exato, por isso diz "ultimamente" e não "no último ano".

interface Source { key: keyof Plays; intro: string }
interface Match { source: Source; rivals: Rival[] }
const SOURCES: Source[] = [
  { key: 'streams', intro: 'No Spotify, desde sempre,' },
  { key: 'rank', intro: 'Ultimamente, na Deezer,' },
];
const HOW = 'Conta o total de sempre no Spotify; sem esse número, o que se ouve ultimamente na Deezer. A pergunta diz qual.';
const MORE = 'Mais ouvida';
const LESS = 'Menos ouvida';

/** Diferença de pelo menos 5%: menos do que isso é empate técnico. */
export const clear = (a: number, b: number) => Math.abs(a - b) >= 0.05 * Math.max(a, b);
const compact = new Intl.NumberFormat('pt-PT', { notation: 'compact', compactDisplay: 'long', maximumSignificantDigits: 3 });
/** Os números para a carta revelada; o rank da Deezer não é um número de audições, por isso não se mostra. */
const totals = (key: keyof Plays, songs: Plays[]) => (key === 'streams' ? ` (${songs.map((s) => compact.format(s.streams!)).join(' contra ')})` : '');

const [STREAMS, RANK] = SOURCES;
/** Quanto se espera pelos totais do Spotify das adversárias; sem eles compara-se pelo rank da Deezer. */
const TOTALS_WAIT_MS = 4000;
const songKey = (title: string, artist: string) => `${normalize(title)}|${normalize(artist)}`;

/** Compara a música com outras ao acaso que ainda não tocaram (Track.rivals), sem empates técnicos. */
abstract class HitCategory extends Category {
  protected abstract readonly rivals: number;
  // As adversárias escolhem-se uma só vez por música: a pergunta pode ser pedida outra vez e a resposta tem de bater certo.
  private readonly asked = new WeakMap<Track, Promise<Match>>();
  private readonly chosen = new WeakMap<Track, Match>();

  private byRank(t: Track, ctx: CategoryContext): Match | null {
    if (!t.rank) return null;
    const played = new Set((ctx.past ?? []).map((p) => songKey(p.title ?? '', p.artist)));
    const rivals: Rival[] = [];
    for (const o of t.rivals ?? []) {
      if (rivals.length < this.rivals && o.rank && !played.has(songKey(o.title, o.artist))
        && [t.rank, ...rivals.map((r) => r.rank!)].every((x) => clear(x, o.rank!))) rivals.push(o);
    }
    return rivals.length === this.rivals ? { source: RANK, rivals } : null;
  }

  /** Os totais do Spotify só se pedem quando a categoria sai, para não pesar nas outras rondas. */
  private async match(t: Track, ctx: CategoryContext): Promise<Match> {
    const ranked = this.byRank(t, ctx)!;
    const totals = async (): Promise<Match | null> => {
      await t.streamsCheck;
      if (!t.streams) return null;
      const rivals = await Promise.all(ranked.rivals.map(async (r) => ({ ...r, streams: (await spotifyStreams.artist(r.artist))(r.title) })));
      const all = [t.streams, ...rivals.map((r) => r.streams)];
      return all.every((x, i) => x && all.slice(i + 1).every((y) => y && clear(x, y))) ? { source: STREAMS, rivals } : null;
    };
    return (await Promise.race([totals().catch(() => null), sleep(TOTALS_WAIT_MS).then(() => null)])) ?? ranked;
  }

  isAvailable(t: Track, ctx: CategoryContext) { return this.byRank(t, ctx) !== null; }
  async question(t: Track, ctx: CategoryContext): Promise<Question> {
    if (ctx.hurry && !this.chosen.has(t)) this.asked.set(t, Promise.resolve(this.byRank(t, ctx)!));
    else if (!this.asked.has(t)) this.asked.set(t, this.match(t, ctx));
    const asked = this.asked.get(t)!;
    const match = await asked;
    if (this.asked.get(t) === asked) this.chosen.set(t, match); // uma preparação atrasada não troca as adversárias
    return this.versus(match.source.intro, match.rivals.map((r) => `«${r.title}» (${r.artist})`));
  }
  answer(t: Track, ctx: CategoryContext) {
    const { source: { key }, rivals } = this.chosen.get(t) ?? this.byRank(t, ctx)!;
    return this.place(rivals.filter((r) => r[key]! > t[key]!).length) + totals(key, [t, ...rivals]);
  }
  // A resposta traz os números a seguir à opção.
  override correctOption(_t: Track, options: string[], answer: string) { return options.findIndex((o) => answer.startsWith(o)); }

  protected abstract versus(intro: string, names: string[]): Question;
  /** Opção certa quando `above` adversárias são mais ouvidas. */
  protected abstract place(above: number): string;
}

export class HitDuelCategory extends HitCategory {
  protected readonly rivals = 1;
  constructor(color: CategoryTone) { super('duel', 'Duelo de êxitos', `É mais ou menos ouvida do que outra música? ${HOW}`, color); }
  protected versus(intro: string, [rival]: string[]) { return { ask: `${intro} é mais ou menos ouvida do que ${rival}?`, options: [MORE, LESS] }; }
  protected place(above: number) { return above ? LESS : MORE; }
}

export class HitPodiumCategory extends HitCategory {
  protected readonly rivals = 2;
  private readonly places = ['1.º: a mais ouvida', '2.º: fica no meio', '3.º: a menos ouvida'];
  constructor(color: CategoryTone) { super('podium', 'Pódio de êxitos', `Entre três músicas, em que lugar fica esta nas mais ouvidas? ${HOW}`, color); }
  protected versus(intro: string, [a, b]: string[]) { return { ask: `${intro} em que lugar fica entre as mais ouvidas, contra ${a} e ${b}?`, options: this.places }; }
  protected place(above: number) { return this.places[above]; }
}

// ---------- Letra ----------

export class ChorusCategory extends Category {
  override readonly weight = 2; // o Rui quer a letra mais vezes
  // O verso nunca é um que se ouve no excerto (TrackPicker), por isso pode não ser o refrão.
  constructor(color: CategoryTone) { super('chorus', 'Completar a letra', 'Escreve as palavras que faltam neste verso.', color); }
  isAvailable(t: Track) { return Boolean(t.chorus); }
  question(t: Track) { return { ask: this.ask, lyric: t.chorus ?? undefined }; }
  answer(t: Track) { return t.chorus?.hidden.join(' ') ?? '—'; }
}

// ---------- Título e artista ----------

export class TitleCategory extends Category {
  constructor(color: CategoryTone, key = 'title', name = 'Título da música', ask = 'Como se chama a música? Título completo.') { super(key, name, ask, color); }
  answer(t: Track) { return t.title; }
}

/** Título entre quatro: o certo e três falsos parecidos, inventados pela IA. Sem IA, passa a escrever o título. */
export class TitleChoiceCategory extends Category {
  constructor(color: CategoryTone) { super('title_choice', 'Qual é o título?', 'Escolhe o título certo.', color); }
  async question(t: Track, _ctx: CategoryContext, rng: () => number = Math.random) {
    const wrong = await titleDecoys.decoys(t);
    return wrong.length === 3 ? { ask: this.ask, options: shuffle([t.title, ...wrong], rng) } : { ask: 'Como se chama a música?' };
  }
  answer(t: Track) { return t.title; }
}

export class SingerCategory extends Category {
  constructor(color: CategoryTone) { super('artist', 'Escreve quem canta', 'Quem canta? Num dueto basta o artista principal.', color); }
  answer(t: Track) { return t.artists.join(', '); }
}

/** Quem canta, entre três artistas: o certo e dois de músicas já tocadas na mesma língua. */
export class ArtistChoiceCategory extends Category {
  constructor(color: CategoryTone, key = 'artist_choice', name = 'Quem canta?', ask = 'Escolhe entre três artistas.') { super(key, name, ask, color); }

  /** Artistas diferentes das últimas músicas tocadas, sem o desta (nem duetos com ele). */
  private others(t: Track, ctx: CategoryContext) {
    const own = normalize(t.artists[0] || '');
    const seen = new Set<string>();
    return (ctx.past ?? []).slice(0, 100)
      .filter((h) => !t.lang || h.lang === t.lang) // outra língua denunciava a resposta
      .map((h) => h.artist)
      .filter((a) => {
        const k = normalize(a);
        if (!own || !k || k.includes(own) || own.includes(k) || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }

  isAvailable(t: Track, ctx: CategoryContext) { return this.others(t, ctx).length >= 2; }
  question(t: Track, ctx: CategoryContext, rng: () => number = Math.random) {
    const wrong = shuffle(this.others(t, ctx), rng).slice(0, 2);
    return { ask: this.ask, options: shuffle([this.answer(t), ...wrong], rng) };
  }
  answer(t: Track) { return t.artists.join(', '); }
}

/** Tipo do artista no MusicBrainz -> grupo (true), solo (false) ou desconhecido (null). */
export function isGroupType(type: string | null): boolean | null {
  if (!type) return null;
  return type !== 'Person' && type !== 'Character'; // Group, Orchestra, Choir
}

// ---------- Ouvido apurado ----------
// As perguntas de cima com o excerto ao contrário ou com 2 segundos. Ao revelar toca normalmente (useGame).

const EAR = {
  reverse: { name: 'Ao contrário', clip: REVERSE, how: 'O excerto toca de trás para a frente.' },
  flash: { name: 'Dois segundos', clip: FLASH, how: 'Só se ouvem dois segundos.' },
};
type Ear = keyof typeof EAR;

export class EarArtistCategory extends ArtistChoiceCategory {
  override readonly clip: ClipStyle;
  constructor(ear: Ear, color: CategoryTone) {
    super(color, `${ear}_artist`, EAR[ear].name, `${EAR[ear].how} Quem canta?`);
    this.clip = EAR[ear].clip;
  }
}

export class EarTitleCategory extends TitleCategory {
  override readonly clip: ClipStyle;
  constructor(ear: Ear, color: CategoryTone) {
    super(color, `${ear}_title`, EAR[ear].name, `${EAR[ear].how} Como se chama a música?`);
    this.clip = EAR[ear].clip;
  }
}

/** Título entre quatro músicas do mesmo artista. */
abstract class OwnTitleCategory extends Category {
  isAvailable(t: Track, _ctx: CategoryContext) { return (t.others?.length ?? 0) >= 3; }
  question(t: Track, _ctx: CategoryContext, rng: () => number = Math.random): Question {
    return { ask: this.ask, options: shuffle([t.title, ...shuffle(t.others!, rng).slice(0, 3)], rng) };
  }
  answer(t: Track) { return t.title; }
}

export class EarChoiceCategory extends OwnTitleCategory {
  override readonly clip: ClipStyle;
  constructor(ear: Ear, color: CategoryTone, override readonly speed = false) {
    super(`${ear}_choice`, EAR[ear].name, `${EAR[ear].how} Que música é?`, color);
    this.clip = EAR[ear].clip;
  }
}

// ---------- Modo Party ----------
// Perguntas sobre o artista que o jogador da vez escolheu, sempre com opções. Precisam de track.party.

/** O álbum com mais fãs, entre quatro. */
export class FamousAlbumCategory extends Category {
  override readonly speed = true;
  constructor(color: CategoryTone) { super('party_album', 'O álbum mais famoso', 'Qual destes álbuns tem mais fãs na Deezer?', color); }
  isAvailable(t: Track) { return t.party?.albums.length === 4; }
  question(t: Track, _ctx: CategoryContext, rng: () => number = Math.random) {
    return { ask: `Qual destes álbuns de ${t.artists[0]} tem mais fãs na Deezer?`, options: shuffle(t.party!.albums.map((a) => a.title), rng) };
  }
  answer(t: Track) { return `${t.party!.albums[0].title} (fãs: ${compact.format(t.party!.albums[0].fans)})`; }
  override correctOption(t: Track, options: string[]) { return options.indexOf(t.party!.albums[0].title); }
}

/** A música mais ouvida, entre quatro do artista. Não toca nada: a que vai tocar ao revelar é a certa. */
export class BiggestHitCategory extends Category {
  override readonly speed = true;
  override readonly clip: ClipStyle = { silent: true };
  constructor(color: CategoryTone) { super('party_hit', 'O maior êxito', `Qual destas músicas é a mais ouvida? ${HOW}`, color); }
  isAvailable(t: Track) { return t.party?.lesser.length === 3; }
  question(t: Track, _ctx: CategoryContext, rng: () => number = Math.random) {
    const { intro } = SOURCES.find((s) => s.key === t.party!.source)!;
    return { ask: `${intro} qual destas músicas de ${t.artists[0]} é a mais ouvida?`, options: shuffle([t.title, ...t.party!.lesser.map((x) => x.title)], rng) };
  }
  answer(t: Track) { return t.title + (t.party!.source === 'streams' ? ` (audições: ${compact.format(t.streams!)})` : ''); }
  override correctOption(t: Track, options: string[]) { return options.indexOf(t.title); }
}

/** De que música é o verso? Também não toca nada antes de revelar. */
export class VerseCategory extends OwnTitleCategory {
  override readonly clip: ClipStyle = { silent: true };
  constructor(color: CategoryTone) { super('party_verse', 'De onde é este verso?', 'De que música é este verso?', color); }
  override isAvailable(t: Track, ctx: CategoryContext) { return Boolean(t.party?.line) && super.isAvailable(t, ctx); }
  override question(t: Track, ctx: CategoryContext, rng?: () => number) { return { ...super.question(t, ctx, rng), ask: `De que música é este verso? «${t.party!.line}»` }; }
}

/** O jogador da vez cantarola a música de boca fechada e os outros adivinham. A TV só a toca ao revelar. */
export class HumCategory extends OwnTitleCategory {
  override readonly weight = 2; // partilha o queijinho com outra e nem sempre pode sair
  override readonly speed = true;
  override readonly hum = true;
  override readonly clip: ClipStyle = { silent: true };
  constructor(color: CategoryTone) { super('party_hum', 'Boca fechada', 'Que música está a ser cantarolada de boca fechada?', color); }
  override isAvailable(t: Track, ctx: CategoryContext) { return Boolean(ctx.canHum) && super.isAvailable(t, ctx); }
}

// ---------- Modo por artista ----------
// Perguntas sobre o artista e os seus álbuns de estúdio. Precisam de track.facts.

abstract class ArtistCategory extends Category {
  protected facts(t: Track): ArtistFacts {
    if (!t.facts) throw new Error(`A categoria "${this.name}" só existe no modo por artista.`);
    return t.facts;
  }
  isAvailable(t: Track, _ctx: CategoryContext) { return Boolean(t.facts); }
}

export class AlbumNameCategory extends ArtistCategory {
  constructor(color: CategoryTone) { super('album_name', 'Nome do álbum', 'Em que álbum de estúdio está?', color); }
  answer(t: Track) { return this.facts(t).albumName; }
}

export class AlbumChoiceCategory extends ArtistCategory {
  constructor(color: CategoryTone) { super('album_choice', 'Qual é o álbum?', 'Escolhe entre três álbuns de estúdio.', color); }
  isAvailable(t: Track) { return Boolean(t.facts && t.facts.studioTitles.length >= 3); }
  question(t: Track, _ctx: CategoryContext, rng: () => number = Math.random) {
    if (!t.facts) return { ask: this.ask };
    const { albumName, studioTitles } = t.facts;
    const wrong = shuffle(studioTitles.filter((x) => x !== albumName), rng).slice(0, 2);
    return { ask: 'Em que álbum de estúdio está?', options: shuffle([albumName, ...wrong], rng) };
  }
  answer(t: Track) { return this.facts(t).albumName; }
}

/** Idade do artista (ou anos do grupo) quando saiu o álbum. Vale ±range. */
export class AgeCategory extends ArtistCategory {
  constructor(readonly range: number, color: CategoryTone) {
    super(`age${range}`, 'Idade do artista', `Que idade tinha o artista quando saiu? Vale ±${range}.`, color);
  }
  isAvailable(t: Track) { return Boolean(t.facts?.born && t.year && t.year > t.facts.born); }
  question(t: Track) {
    const f = t.facts;
    if (!f) return { ask: this.ask };
    return {
      ask: f.group
        ? `Há quantos anos existiam os ${f.source} quando saiu? Vale ±${this.range}.`
        : `Que idade tinha ${f.source} quando saiu? Vale ±${this.range}.`,
      options: range(f.group ? 0 : 10, 99).map(String), // idades numa roda
      picker: { tolerance: this.range },
    };
  }
  correctOption(t: Track, options: string[]) {
    const born = t.facts?.born;
    return born && t.year ? options.indexOf(String(t.year - born)) : -1;
  }
  answer(t: Track) {
    const { born, group } = this.facts(t);
    return `${t.year! - born!} anos (${group ? 'desde' : 'nasceu em'} ${born})`;
  }
}

/** Mais ou menos ouvida do que outra música do mesmo artista. */
export class PopularityCategory extends ArtistCategory {
  constructor(color: CategoryTone) { super('popularity', 'Mais ou menos ouvida?', `É mais ou menos ouvida do que outra música do artista? ${HOW}`, color); }
  // A fonte fica escolhida na pergunta: o total do Spotify pode chegar depois.
  private readonly chosen = new WeakMap<Track, Source>();
  private source(t: Track) {
    const rival = t.facts?.rival;
    return this.chosen.get(t) ?? SOURCES.find(({ key }) => rival?.[key] && t[key] && clear(t[key]!, rival[key]!));
  }
  isAvailable(t: Track) { return Boolean(this.source(t)); }
  question(t: Track) {
    const source = this.source(t);
    if (!source) return { ask: this.ask };
    this.chosen.set(t, source);
    return { ask: `${source.intro} é mais ou menos ouvida do que «${this.facts(t).rival!.title}»?`, options: [MORE, LESS] };
  }
  answer(t: Track) {
    const { key } = this.source(t)!;
    const rival = this.facts(t).rival!;
    return (t[key]! > rival[key]! ? MORE : LESS) + totals(key, [t, rival]);
  }
  override correctOption(_t: Track, options: string[], answer: string) { return options.findIndex((o) => answer.startsWith(o)); }
}
