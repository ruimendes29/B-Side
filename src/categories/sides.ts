// Lado A (iniciante) e lado B (experiente).
// As cores são inventadas (variáveis --cat-* em style.css). Cada cor é a mesma pergunta nos dois lados,
// e o lado B é a versão mais apertada (ex.: amarelo = o mais perto no A, ano exato no B).
// A letra (roxo) está em todos, com peso 2 no sorteio.
import type { Mode, Settings, SideKey, Track } from '../types';
import type { CategoryTone } from '../theme/colors';
import {
  AgeCategory, AlbumChoiceCategory, AlbumNameCategory, ArtistChoiceCategory, Category, type CategoryContext, BiggestHitCategory, ChorusCategory,
  ClosestYearCategory, EarArtistCategory, EarChoiceCategory, EarTitleCategory, ExactYearCategory, FamousAlbumCategory, HitDuelCategory, HitPodiumCategory, HumCategory, PopularityCategory, SingerCategory, TimeCapsuleCategory,
  TitleCategory, TitleChoiceCategory, VerseCategory,
} from './Category';

const PINK = 'pink';
const YELLOW = 'yellow';
const BLUE = 'blue';
const ORANGE = 'orange';
const PURPLE = 'purple';
const RED = 'red';
const TEAL = 'teal';

/** Rondas sem sair a partir das quais o peso de uma categoria deixa de crescer. */
const MAX_WAIT = 10;

// Instâncias fixas: o sorteio procura a categoria sorteada na lista do lado (indexOf).
const chorus = new ChorusCategory(PURPLE);
const closest = new ClosestYearCategory(YELLOW);
const exact = new ExactYearCategory(YELLOW);
const capsuleA = new TimeCapsuleCategory(3, 8, Infinity, BLUE);
const capsuleB = new TimeCapsuleCategory(4, 2, 8, BLUE);
const podium = new HitPodiumCategory(RED);

export class CategorySide {
  constructor(
    readonly letter: string,
    readonly name: string,
    private readonly list: Category[] | ((ctx: CategoryContext) => Category[]),
  ) {}

  categories(ctx: CategoryContext): Category[] {
    return typeof this.list === 'function' ? this.list(ctx) : this.list;
  }

  /**
   * Sorteia uma categoria pelo peso de cada uma (a letra sai mais vezes).
   * Com a música, só entre as que ela permite. Devolve null se nenhuma servir.
   * `recent`: chaves das últimas categorias (a mais recente primeiro). Para o jogo variar, a última não se repete
   * (se houver outra) e cada uma pesa mais quanto mais rondas passaram desde que saiu (até MAX_WAIT).
   * `wanted`: cores a preferir, se a música der para alguma (Party: as que faltam ao jogador da vez).
   */
  draw(ctx: CategoryContext, track: Track | null = null, rng: () => number = Math.random, recent: string[] = [], wanted: readonly CategoryTone[] = []): Category | null {
    const able = this.categories(ctx).filter((c) => !track || c.isAvailable(track, ctx));
    const liked = able.filter((c) => wanted.includes(c.tone));
    const all = liked.length ? liked : able;
    const options = all.length > 1 && recent.length ? all.filter((c) => c.key !== recent[0]) : all;
    const weight = (c: Category) => {
      const since = recent.indexOf(c.key);
      return c.weight * Math.min(since < 0 ? MAX_WAIT : since, MAX_WAIT);
    };
    const total = options.reduce((sum, c) => sum + weight(c), 0);
    if (!recent.length || !total) {
      let x = rng() * options.reduce((sum, c) => sum + c.weight, 0);
      return options.find((c) => (x -= c.weight) < 0) ?? options.at(-1) ?? null;
    }
    let x = rng() * total;
    return options.find((c) => (x -= weight(c)) < 0) ?? options.at(-1) ?? null;
  }
}

// Rosa: quem canta. Amarelo: ano. Azul: o que aconteceu nesse ano. Laranja: título. Roxo: letra. Vermelho: popularidade. Turquesa: ouvido.
export const SIDES: Record<SideKey, CategorySide> = {
  beginner: new CategorySide('A', 'Iniciante', [new ArtistChoiceCategory(PINK), closest, capsuleA, new TitleChoiceCategory(ORANGE), chorus, new HitDuelCategory(RED), new EarArtistCategory('reverse', TEAL), new EarArtistCategory('flash', TEAL)]),
  expert: new CategorySide('B', 'Experiente', [new SingerCategory(PINK), exact, capsuleB, new TitleCategory(ORANGE), chorus, podium, new EarTitleCategory('reverse', TEAL), new EarTitleCategory('flash', TEAL)]),
};

// Modo por artista: rosa passa a ser o álbum e laranja a idade do artista; o duelo é com outra música dele.
export const ARTIST_SIDES: Record<SideKey, CategorySide> = {
  beginner: new CategorySide('A', 'Iniciante', [new AlbumChoiceCategory(PINK), closest, capsuleA, new AgeCategory(5, ORANGE), chorus, new PopularityCategory(RED), new EarChoiceCategory('reverse', TEAL), new EarChoiceCategory('flash', TEAL)]),
  expert: new CategorySide('B', 'Experiente', [new AlbumNameCategory(PINK), exact, capsuleB, new AgeCategory(2, ORANGE), chorus, podium, new EarTitleCategory('reverse', TEAL), new EarTitleCategory('flash', TEAL)]),
};

// Party: cada cor é um queijinho (não há lados). O laranja tem duas categorias.
export const PARTY_TONES = [PINK, YELLOW, BLUE, ORANGE, PURPLE, RED] as const;
export const PARTY_SIDE = new CategorySide('P', 'Party', [
  new FamousAlbumCategory(PINK), closest, new EarChoiceCategory('reverse', BLUE),
  new EarChoiceCategory('flash', ORANGE, true), new HumCategory(ORANGE), new VerseCategory(PURPLE), new BiggestHitCategory(RED),
]);

/** Lado das categorias para este modo. */
export const sideFor = (mode: Mode, side: SideKey): CategorySide => (mode === 'party' ? PARTY_SIDE : (mode === 'artists' ? ARTIST_SIDES : SIDES)[side]);

/** Contexto das categorias a partir das definições. */
export const contextFor = (s: Settings, past: CategoryContext['past'] = []): CategoryContext => ({
  artistNames: s.artists.map((a) => a.name),
  decades: s.mode === 'decades' ? s.decades : [],
  past,
});

/** Todas as categorias por chave (para o histórico). */
export function categoryByKey(key: string): Category | undefined {
  const all = [...Object.values(SIDES), ...Object.values(ARTIST_SIDES), PARTY_SIDE]
    .flatMap((s) => s.categories({ artistNames: [], decades: [] }));
  return all.find((c) => c.key === key);
}
