import { wheelStop } from './multiplayer/CategoryDraw';
import { categoryIcon } from './categories/categoryIcons';
import { describe, expect, it, vi } from 'vitest';
import type { Track } from './types';
import { languages } from './languages/LanguageService';
import { addShare, languageShares, removeShare, setShare } from './lib/shares';
import { BlockList } from './services/BlockList';
import { chorusFromLyrics, lyricLines, unheardLine } from './services/LyricsService';
import { cleanDecoys, decoyPrompt } from './services/TitleDecoyService';
import { ARTIST_SIDES, PARTY_SIDE, PARTY_TONES, SIDES } from './categories/sides';
import { famousAlbums, lesserHits } from './services/PartyService';
import { wav } from './services/reverseClip';
import { BOARD, CELLS, CENTER, afterRolls, canAnswer, hasWon, helpFor, branches, missingAt, movesFor, partyResult, standing, routeTo, teamsFor } from './multiplayer/party';
import { AgeCategory, ClosestYearCategory, ExactYearCategory, HitPodiumCategory, PopularityCategory, TimeCapsuleCategory } from './categories/Category';
import { EVENTS } from './categories/events';
import { coverSize, shuffle } from './lib/util';
import { itunesYear } from './services/ItunesService';
import { TrackPool } from './services/TrackPool';
import { spotifyStreams, streamsIn } from './services/SpotifyStreamsService';
import { nextHost, sortPlayers } from './multiplayer/players';
import { partyOutcome } from './multiplayer/Results';
import { writtenWinners } from './multiplayer/roundCategory';
import { isIos } from './services/WhisperService';
import { RequestQueue } from './lib/RequestQueue';
import { ArtistModeService } from './services/ArtistModeService';
import { deezer } from './services/DeezerService';
import { musicBrainz } from './services/MusicBrainzService';

const track = (over: Partial<Track> = {}): Track => ({
  id: 'dz1', deezerId: 1, title: 'Song', artists: ['Artist'], year: 1987, yearPromise: Promise.resolve(1987), preview: '', ...over,
});

describe('languages', () => {
  it('detects clear titles only', () => {
    expect(languages.detect('O meu amor é para sempre')).toBe('pt');
    expect(languages.detect('Hello')).toBeNull();
  });
  it('separates Portugal and Brazil by country', () => {
    expect(languages.titleConfirms('pt', 'O meu amor é para sempre')).toBe(false);
    expect(languages.artistFits('pt', 'PT')).toBe(true);
    expect(languages.artistFits('pt', 'BR')).toBe(false);
    expect(languages.artistFits('pt', null)).toBe(false);
    expect(languages.artistFits('en', 'SE')).toBe(true);
    expect(languages.artistFits('en', 'ES')).toBe(false);
  });
});

describe('shares', () => {
  it('always sums to 100', () => {
    const s = addShare({ en: 50, pt: 50 }, 'br');
    expect(languageShares(s).reduce((a, l) => a + l.pct, 0)).toBe(100);
    expect(Math.round(s.br!)).toBe(33);
    expect(setShare(s, 'en', 100)).toMatchObject({ en: 100, pt: 0, br: 0 });
    expect(removeShare({ en: 50, pt: 25, br: 25 }, 'en')).toEqual({ pt: 50, br: 50 });
  });
});

describe('BlockList', () => {
  it('catches duets, feat. and connector words', () => {
    const b = new BlockList(['Shakira', 'Xutos & Pontapés']);
    expect(b.has('Shakira & Wyclef Jean')).toBe(true);
    expect(b.has('Pitbull', 'Rain Over Me (feat. Shakira)')).toBe(true);
    expect(b.has('Xutos e Pontapés')).toBe(true);
    expect(b.has('Rui Veloso')).toBe(false);
  });
});

describe('categories', () => {
  it('draws only categories the track supports in artist mode', () => {
    const facts = { source: 'A', albumName: 'X', albumOrder: 1, studioTitles: ['X'], born: null, group: null, rival: null };
    const t = track({ facts, chorus: null });
    const ctx = { artistNames: ['A'], decades: [] };
    const keys = new Set(Array.from({ length: 50 }, () => ARTIST_SIDES.beginner.draw(ctx, t)!.key));
    expect([...keys].sort()).toEqual(['capsule3', 'closest']);
    expect(SIDES.beginner.categories(ctx)).toHaveLength(8);
  });
  it('keeps the same question per colour, tighter on side B', () => {
    for (const sides of [SIDES, ARTIST_SIDES]) {
      const ctx = { artistNames: [], decades: [] };
      const tones = (k: 'beginner' | 'expert') => sides[k].categories(ctx).map((c) => c.tone);
      expect(tones('expert')).toEqual(tones('beginner'));
    }
  });
  it('asks the artist age and compares popularity', () => {
    const facts = { source: 'Xutos', albumName: 'X', albumOrder: 1, studioTitles: ['X'], born: 1978, group: true, rival: { title: 'Contentores', rank: 500 } };
    const t = track({ facts, rank: 900 });
    const age = new AgeCategory(2, 'orange');
    expect(age.question(t).ask).toBe('Há quantos anos existiam os Xutos quando saiu? Vale ±2.');
    expect(age.answer(t)).toBe('9 anos (desde 1978)');
    expect(age.isAvailable(track({ facts: { ...facts, born: null } }))).toBe(false);
    const pop = new PopularityCategory('red');
    expect(pop.question(t).ask).toBe('Ultimamente, na Deezer, é mais ou menos ouvida do que «Contentores»?');
    expect(pop.answer(t)).toBe('Mais ouvida');
    expect(pop.question(t).options).toContain(pop.answer(t));
    expect(pop.isAvailable(track({ facts: { ...facts, rival: null }, rank: 900 }))).toBe(false);
    // Com os totais do Spotify das duas, vale o Spotify, mesmo que a Deezer diga o contrário.
    const s = track({ facts: { ...facts, rival: { title: 'Contentores', rank: 500, streams: 20_000_000 } }, rank: 900, streams: 5_000_000 });
    expect(pop.question(s).ask).toBe('No Spotify, desde sempre, é mais ou menos ouvida do que «Contentores»?');
    expect(pop.answer(s)).toBe('Menos ouvida (5 milhões contra 20 milhões)');
    expect(pop.correctOption(s, pop.question(s).options!, pop.answer(s))).toBe(1);
  });
  it('answers fixed-choice questions with one of the options (taps or wheel, no whiteboard)', async () => {
    const near = new ClosestYearCategory('yellow');
    const exact = new ExactYearCategory('yellow');
    for (const [year, decades] of [[1987, [1980, 1990]], [2004, []], [1951, [1950]], [2024, [2020]], [1942, [1950]]] as const) {
      const t = track({ year, yearPromise: Promise.resolve(year) });
      const ctx = { artistNames: [], decades: [...decades] };
      for (const c of [near, exact]) {
        const y = await c.question(t, ctx);
        expect(c.correctOption(t, y.options!)).toBeGreaterThanOrEqual(0);
        if (decades.length && year >= decades[0]) expect(y.options![0]).toBe(String(decades[0])); // só os anos das décadas
      }
    }
    const aged = track({ facts: { source: 'A', albumName: 'X', albumOrder: 1, studioTitles: ['X'], born: 1960, group: false, rival: null } });
    const age = new AgeCategory(2, 'orange');
    const aq = age.question(aged);
    expect(aq.options![age.correctOption(aged, aq.options!)]).toBe('27');
  });
  it('offers "Quem canta?" on side A', async () => {
    const h = (artist: string, lang: 'pt' | 'en' = 'pt') => ({ artist, lang });
    const choice = SIDES.beginner.categories({ artistNames: [], decades: [1980] }).find((c) => c.key === 'artist_choice')!;
    const t = track({ artists: ['Xutos & Pontapés'], lang: 'pt' });
    // Só um artista diferente na mesma língua (o dueto com o próprio e o inglês não contam): não serve.
    const few = { artistNames: [], decades: [1980], past: [h('Rui Veloso'), h('Xutos & Pontapés'), h('Madonna', 'en')] };
    expect(choice.isAvailable(t, few)).toBe(false);
    const ok = { ...few, past: [...few.past, h('GNR'), h('GNR')] };
    const q = await choice.question(t, ok);
    expect([...q.options!].sort()).toEqual(['GNR', 'Rui Veloso', 'Xutos & Pontapés']);
    expect(choice.answer(t, ok)).toBe('Xutos & Pontapés');
  });
  it('draws lyrics twice as often as the others', async () => {
    const chorus = { shown: 'a b', hidden: ['c', 'd'] };
    const ctx = { artistNames: [], decades: [] };
    // Sem músicas anteriores não há pódio: 7 categorias, a letra (quinta) com peso 2, total 8.
    expect(SIDES.expert.draw(ctx, track({ chorus }), () => 5.9 / 8)!.key).toBe('chorus');
    expect(SIDES.expert.draw(ctx, track({ chorus }), () => 4.1 / 8)!.key).toBe('chorus');
    expect(SIDES.expert.draw(ctx, track({ chorus: null }), () => 0.99)!.key).not.toBe('chorus');
    const q = await SIDES.expert.categories(ctx).find((c) => c.key === 'chorus')!.question(track({ chorus }), ctx);
    expect(q.lyric).toEqual(chorus);
  });
});

describe('new categories', () => {
  const ctx = { artistNames: [], decades: [] };
  it('asks what happened in the year of the song, with one right option', () => {
    const a = new TimeCapsuleCategory(3, 8, Infinity, 'blue');
    const b = new TimeCapsuleCategory(4, 2, 8, 'blue');
    const yearOf = (e: string) => Number(Object.keys(EVENTS).find((y) => EVENTS[Number(y)].includes(e)));
    for (const year of Object.keys(EVENTS).map(Number)) {
      const t = track({ year, deezerId: year * 7 });
      for (const [c, n] of [[a, 3], [b, 4]] as const) {
        expect(c.isAvailable(t, ctx)).toBe(true);
        const { options } = c.question(t, ctx);
        expect(new Set(options).size).toBe(n);
        expect(options.filter((o) => yearOf(o) === year)).toEqual([c.answer(t)]);
      }
      // Só uma década escolhida: as opções são todas dessa década.
      const decade = Math.floor(year / 10) * 10;
      for (const o of b.question(t, { ...ctx, decades: [decade] }).options) expect(Math.floor(yearOf(o) / 10) * 10).toBe(decade);
    }
    expect(a.isAvailable(track({ year: null }), ctx)).toBe(false);
    expect(new Set(Object.values(EVENTS).flat()).size).toBe(Object.values(EVENTS).flat().length);
  });
  it('compares popularity with songs not played yet, and keeps the rivals until the answer', async () => {
    const podium = new HitPodiumCategory('red');
    const song = (title: string, rank: number) => ({ title, artist: 'X', rank });
    const t = track({ rank: 500, rivals: [song('Tocada', 700), song('A', 900), song('Empate', 510), song('D', 100)] });
    const past = [{ title: 'Tocada', artist: 'X' }];
    expect(podium.isAvailable(track({ rank: 500, rivals: t.rivals!.slice(0, 3) }), { ...ctx, past })).toBe(false); // uma já tocou e outra é empate técnico
    const q = await podium.question(t, { ...ctx, past });
    expect(q.ask).toMatch(/^Ultimamente, na Deezer,.*«A».*«D»/);
    expect(podium.answer(t, ctx)).toBe(q.options![1]);
    t.rivals = [song('Z', 1), song('Y', 2)];
    expect((await podium.question(t, ctx)).ask).toBe(q.ask); // pedida outra vez: as mesmas adversárias
  });
  it('uses all-time Spotify totals only when every song has one', async () => {
    const totals: Record<string, number> = { A: 1_500_000_000, C: 40_000_000 };
    const spy = vi.spyOn(spotifyStreams, 'artist').mockResolvedValue((title) => totals[title]);
    const podium = new HitPodiumCategory('red');
    const song = (title: string, rank: number) => ({ title, artist: 'X', rank });
    const t = track({ rank: 950, streams: 2_000_000, rivals: [song('A', 800), song('C', 300)] });
    const q = await podium.question(t, ctx);
    expect(q.ask).toMatch(/^No Spotify, desde sempre,.*«A».*«C»/);
    const answer = podium.answer(t, ctx);
    expect(answer).toBe('3.º: a menos ouvida (2 milhões contra 1,5 mil milhões contra 40 milhões)');
    expect(podium.correctOption(t, q.options!, answer)).toBe(2);
    // Sem tempo para preparar: não espera pelo Spotify, e a preparação atrasada não muda a resposta.
    const rushed = track({ rank: 950, streams: 2_000_000, rivals: t.rivals });
    const late = podium.question(rushed, ctx);
    expect((await podium.question(rushed, { ...ctx, hurry: true })).ask).toMatch(/^Ultimamente, na Deezer,/);
    await late;
    expect(podium.answer(rushed, ctx)).toBe('1.º: a mais ouvida');
    const noTotal = track({ rank: 950, streams: 2_000_000, rivals: [song('A', 800), song('B', 300)] });
    expect((await podium.question(noTotal, ctx)).ask).toMatch(/^Ultimamente, na Deezer,/);
    spy.mockRestore();
  });
  it('finds a song in the Spotify totals across editions', () => {
    const of = streamsIn([['99 Luftballons - Remastered 2024', 684], ['99 Luftballons', 12], ['Hello - Live', 9], ['*Tusa (feat. Nicki Minaj)', 5], ['!!!', 3]]);
    expect(of('99 Luftballons')).toBe(684);
    expect(of('Tusa')).toBe(5);
    expect(of('Hello')).toBeUndefined();
    expect(of('???')).toBeUndefined();
  });
  it('gives the point only to the closest year', async () => {
    const { roundWinners } = await import('./multiplayer/roundCategory');
    const options = Array.from({ length: 40 }, (_, i) => String(1980 + i));
    const round = { revealed: true, n: 1, correct: 10, cat: { name: 'n', color: 'c', ask: 'a', options, picker: { tolerance: 10, closest: true } } };
    const a = (choice: number) => ({ round: 1, choice });
    expect(roundWinners(round, { a: a(7), b: a(13), c: a(5) }).sort()).toEqual(['a', 'b']);
    expect(roundWinners(round, { a: a(25) })).toEqual([]);
    expect(roundWinners(round, {})).toEqual([]);
  });
  it('shuffles fairly', () => {
    let first = 0;
    for (let i = 0; i < 6000; i++) if (shuffle(['x', 'y', 'z'])[0] === 'x') first++;
    expect(first / 6000).toBeGreaterThan(0.29);
    expect(first / 6000).toBeLessThan(0.38);
  });
});

describe('host', () => {
  const p = (joinedAt: number, offline?: boolean) => ({ name: `p${joinedAt}`, joinedAt, ...(offline ? { offline } : {}) });
  it('stays with a connected host and moves only to someone connected', () => {
    const list = (ps: Record<string, ReturnType<typeof p>>) => sortPlayers(ps);
    expect(nextHost(list({ b: p(2), a: p(1) }))).toEqual({ id: 'a', now: true });
    expect(nextHost(list({ a: p(1), b: p(2) }), 'b')).toBeNull();
    expect(nextHost(list({ a: p(1, true), b: p(2, true), c: p(3) }), 'a')).toEqual({ id: 'c', now: false }); // desligou-se: espera
    expect(nextHost(list({ a: p(1, true), b: p(2, true) }), 'a')).toBeNull(); // ninguém para o substituir
    expect(nextHost(list({ b: p(2) }), 'a')).toEqual({ id: 'b', now: true }); // saiu
    expect(nextHost([], 'a')).toEqual({ id: null, now: true });
    expect(nextHost([], null)).toBeNull();
  });
});

describe('scoring', () => {
  it('accepts wheel picks within the tolerance', async () => {
    const { roundWinners } = await import('./multiplayer/roundCategory');
    const cat = { name: 'n', color: 'c', ask: 'a', options: ['1985', '1986', '1987', '1988', '1989', '1990', '1991', '1992'], picker: { tolerance: 4 } };
    const round = { revealed: true, n: 3, answer: 'Vale de 1983 a 1991', correct: 2, cat };
    const answers = { a: { round: 3, choice: 6 }, b: { round: 3, choice: 7 }, c: { round: 2, choice: 2 } };
    expect(roundWinners(round, answers)).toEqual(['a']);
    expect(roundWinners({ ...round, cat: { ...cat, picker: { tolerance: 0 } } }, { a: { round: 3, choice: 2 }, b: { round: 3, choice: 3 } })).toEqual(['a']);
  });
});

describe('varied draw', () => {
  it('never repeats the last category and brings back the ones not seen for a while', () => {
    const chorus = { shown: 'a b', hidden: ['c', 'd'] };
    const ctx = { artistNames: [], decades: [] };
    const t = track({ chorus });
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const side of [SIDES.beginner, SIDES.expert]) {
      const recent: string[] = [];
      const longest = new Map<string, number>();
      for (let i = 0; i < 300; i++) {
        const c = side.draw(ctx, t, rng, recent)!;
        expect(c.key).not.toBe(recent[0]);
        const since = recent.indexOf(c.key);
        longest.set(c.key, Math.max(longest.get(c.key) ?? 0, since < 0 ? i : since));
        recent.unshift(c.key);
      }
      expect(longest.size).toBe(side.categories(ctx).filter((c) => c.isAvailable(t, ctx)).length);
      for (const gap of longest.values()) expect(gap).toBeLessThan(24); // nenhuma fica 24+ rondas sem sair
    }
  });
});

describe('chorus', () => {
  it('never asks a line that is heard in the clip', () => {
    const text = 'first verse goes here\nla la sing it loud now\nsecond verse goes slowly\nla la sing it loud now';
    const lines = lyricLines(text);
    expect(lines[0]).toBe('la la sing it loud now');
    // Nada ouvido: fica o refrão.
    expect(unheardLine(lines, new Set(['drums', 'yeah']))).toEqual({ shown: 'la la sing it', hidden: ['loud', 'now'] });
    // O refrão ouve-se no excerto: passa ao primeiro verso que não se ouve.
    const heard = new Set(['sing', 'it', 'loud', 'now', 'first', 'here']);
    expect(unheardLine(lines, heard)).toEqual({ shown: 'second verse', hidden: ['goes', 'slowly'] });
    // As palavras escondidas ouvidas também contam como ouvido.
    expect(unheardLine(['nothing matches except hidden words'], new Set(['hidden', 'words']))).toBeNull();
  });
  it('hides the end of the most repeated line', () => {
    const text = 'first verse line here\nla la sing it loud now!\nanother verse line here\nla la sing it loud now';
    expect(chorusFromLyrics(text)).toEqual({ shown: 'la la sing it', hidden: ['loud', 'now'] });
    expect(chorusFromLyrics('one two three four\nfive six seven eight')).toBeNull();
    expect(chorusFromLyrics("It's getting hot in here (so hot)\nverse one two three\nIt's getting hot in here (so hot)"))
      .toEqual({ shown: "It's getting hot", hidden: ['in', 'here'] });
  });
});

describe('settings', () => {
  it('keeps the side saved under the old "bingo" key', async () => {
    const { loadSettings } = await import('./hooks/useSettings');
    expect(loadSettings({ bingo: 'expert' } as never).side).toBe('expert');
    expect(loadSettings({}).side).toBe('beginner');
    expect(loadSettings({ side: 'off' } as never).side).toBe('beginner');
  });
});

describe('tooltip placement', () => {
  it('flips below near the top and stays inside the screen', async () => {
    const { placeTooltip } = await import('./tooltips/placement');
    const viewport = { width: 375, height: 800 };
    const tip = { width: 120, height: 30 };
    expect(placeTooltip({ top: 400, bottom: 440, left: 100, width: 40 }, tip, viewport)).toEqual({ top: 362, left: 60, placement: 'top' });
    expect(placeTooltip({ top: 10, bottom: 50, left: 100, width: 40 }, tip, viewport).placement).toBe('bottom');
    expect(placeTooltip({ top: 400, bottom: 440, left: 0, width: 20 }, tip, viewport).left).toBe(8);
    expect(placeTooltip({ top: 400, bottom: 440, left: 360, width: 15 }, tip, viewport).left).toBe(247);
  });
  it('has a theme for every category colour', async () => {
    const { TOOLTIP_THEMES } = await import('./tooltips/themes');
    const { CATEGORY_TONES } = await import('./theme/colors');
    for (const t of CATEGORY_TONES) expect(TOOLTIP_THEMES[t].background).toBe(`var(--cat-${t})`);
  });
});

describe('multiplayer', () => {
  it('never sends the hidden lyric words to the phones', async () => {
    const { publicCategory } = await import('./multiplayer/roundCategory');
    const view = { key: 'chorus', name: 'Completar o refrão', color: 'var(--cat-purple)', ask: '?', lyric: { shown: 'la la', hidden: ['loud', 'now'] } };
    const pub = publicCategory(view);
    expect(pub).toEqual({ name: 'Completar o refrão', color: 'var(--cat-purple)', ask: '?', lyric: { shown: 'la la', blanks: 2 } });
    expect(JSON.stringify(pub)).not.toContain('loud');
  });
});

describe('party', () => {
  const p = (joinedAt: number, offline?: boolean) => ({ name: `p${joinedAt}`, joinedAt, ...(offline ? { offline } : {}) });
  const list = sortPlayers({ a: p(1), b: p(2, true), c: p(3), d: p(4), e: p(5) });
  const facts = { albums: [{ title: 'Best', streams: 9 }, { title: 'X', streams: 3 }, { title: 'Y', streams: 2 }, { title: 'Z', streams: 1 }], lesser: [{ title: 'l1' }, { title: 'l2' }, { title: 'l3' }] };
  const full = track({ streams: 100, chorus: { shown: 'um verso', hidden: ['qualquer', 'aqui'] }, party: facts, others: ['o1', 'o2', 'o3', 'o4'] });
  const ctx = { artistNames: [], decades: [], canHum: true };

  it('has a category for every wedge, with the right one among the options', async () => {
    const cats = PARTY_SIDE.categories(ctx);
    expect([...new Set(cats.map((c) => c.tone))]).toEqual(PARTY_TONES);
    for (const c of cats) {
      expect(c.isAvailable(full, ctx)).toBe(true);
      const { options, lyric } = await c.question(full, ctx);
      if (lyric) { expect(await c.answer(full, ctx)).toBe('qualquer aqui'); continue; }
      const right = c.correctOption(full, options!, await c.answer(full, ctx));
      expect(options![right]).toBe({ party_album: 'Best', closest: '1987' }[c.key] ?? 'Song');
    }
  });
  it('prefers the colour of the wedge, if the song allows it', () => {
    for (let i = 0; i < 20; i++) expect(PARTY_SIDE.draw(ctx, full, Math.random, ['party_hit'], ['purple'])!.tone).toBe('purple');
    expect(PARTY_SIDE.draw(ctx, track(), Math.random, [], ['purple'])!.key).toBe('closest');
  });
  it('has a ring with two ways in to each wedge and squares that do not overlap', () => {
    expect(BOARD.map((q) => q.tone).filter(Boolean)).toEqual(PARTY_TONES);
    const all = CELLS;
    all.forEach(([x, y], i) => {
      expect(Math.min(x, y, 100 - x, 100 - y)).toBeGreaterThan(5);
      all.slice(0, i).forEach(([a, b]) => expect(Math.hypot(a - x, b - y)).toBeGreaterThan(8.8));
    });
  });
  it('starts everyone at the center with six exits and counts the first step', () => {
    expect(movesFor(undefined, 1)).toEqual(branches.map(b => b.hub));
    for (let die = 1; die <= 6; die++) {
      const moves = movesFor(undefined, die);
      expect(moves.length).toBeGreaterThan(0);
      for (const to of moves) {
        const path = routeTo(CENTER, to, die);
        expect(path.length).toBe(die);
        expect(BOARD[path[0]].tone).toBeTruthy();
        expect(path).not.toContain(CENTER);
      }
    }
  });
  it('never returns to or crosses the starting center', () => {
    for (const from of BOARD.keys()) for (let die = 1; die <= 6; die++) {
      for (const to of movesFor(from, die)) {
        expect(to).not.toBe(CENTER);
        expect(routeTo(from, to, die)).not.toContain(CENTER);
      }
    }
  });
  it('lets every roll stay near the same wedge without revisiting a square', () => {
    expect(routeTo(28, 2, 4)).toEqual([29, 0, 1, 2]);
    for (const { tone, hub, loop, junction } of branches) {
      expect(movesFor(junction, 4)).toContain(hub);
      expect(movesFor(junction, 5)).not.toContain(hub);
      expect(missingAt(hub, { [tone]: true })).toBeUndefined();
      for (const from of loop) for (let die = 1; die <= 6; die++) {
        const moves = movesFor(from, die);
        expect(moves.some(to => loop.includes(to))).toBe(true);
        expect(moves).not.toContain(from);
        for (const to of moves) {
          const path = routeTo(from, to, die);
          expect(path.length).toBe(die);
          expect(new Set([from, ...path]).size).toBe(die + 1);
        }
      }
    }
    expect(['help', 'points'].map((b) => BOARD.filter((q) => q.bonus === b).length)).toEqual([3, 3]);
  });
  it('gives help only where it makes sense, never hiding the right answer', () => {
    const options = ['a', 'b', 'c', 'd'];
    for (let i = 0; i < 20; i++) {
      const { hide } = helpFor({ options }, 'c', 2)!;
      expect(hide).toHaveLength(2);
      expect(hide).not.toContain(2);
    }
    expect(helpFor({ lyric: {} }, 'stop explaining', -1)).toEqual({ letters: 's… e…' });
    expect(helpFor({ options, picker: {} }, 'c', 2)).toBeNull();
    expect(helpFor(null, '', -1)).toBeNull();
  });
  it('plays in balanced teams every fourth round, with four or more', () => {
    expect(teamsFor(3, list)).toBeNull();
    expect(teamsFor(4, list.slice(0, 4))).toBeNull();
    expect(Object.values(teamsFor(4, list)!).sort()).toEqual([0, 0, 1, 1]);
  });
  const at = { a: 30, b: 10, c: 20 };
  it('gives the die to the first to get it right', () => {
    expect(partyResult({ right: ['a', 'b', 'c'], at, speed: true })).toEqual({ points: { b: 3, c: 2, a: 1 }, wedge: [], rollers: ['b', 'c', 'a'] });
    expect(partyResult({ right: ['c', 'a'], at }).rollers).toEqual(['c', 'a']);
    expect(partyResult({ right: [], at }).rollers).toEqual([]);
  });
  it('gives the wedge only if the challenger is right and someone else is not', () => {
    const play = (right: string[]) => partyResult({ right, at, challenger: 'a', others: ['b', 'c'] });
    expect(play(['a'])).toEqual({ points: { a: 1 }, wedge: ['a'], rollers: ['a'] });
    expect(play(['a', 'b']).wedge).toEqual(['a']);
    expect(play(['a', 'b', 'c']).wedge).toEqual([]);
    expect(play(['b']).wedge).toEqual([]);
    expect(play(['b']).rollers).toEqual([]);
    expect(play(['a', 'b', 'c']).rollers).toEqual([]);
    expect(play(['a', 'b']).rollers).toEqual(['a']);
  });
  it('keeps waiting challengers ahead of a new arrival and skips owned wedges', () => {
    const queue = [{ player: 'b', tone: PARTY_TONES[1] }];
    const tone = PARTY_TONES[0];
    const pos = { a: BOARD.findIndex((square) => square.tone === tone) };
    const turn = { n: 2, queue, rolls: { a: { n: 1, done: true } } };
    expect(afterRolls(turn, ['a'], pos)).toEqual([...queue, { player: 'a', tone }]);
    expect(afterRolls(turn, ['a'], pos, { a: { [tone]: true } })).toEqual(queue);
    expect(afterRolls({ ...turn, rolls: { a: { n: 0 } } }, ['a'], pos)).toEqual(queue);
  });
  it('hums only in teams, for the own team, and the hummer gets the die', () => {
    const hum = PARTY_SIDE.categories(ctx).find((c) => c.hum)!;
    expect(hum.isAvailable(full, ctx)).toBe(true);
    expect(hum.isAvailable(full, { ...ctx, canHum: false })).toBe(false);
    const teams = { a: 0, b: 0, c: 1, d: 1 };
    expect(['a', 'b', 'c'].map((id) => canAnswer({ hummer: 'a', teams }, id))).toEqual([false, true, false]);
    expect(partyResult({ right: ['b', 'c'], at, teams, hummer: 'a' })).toEqual({ points: { a: 2, b: 2 }, wedge: [], rollers: ['a'] });
    expect(partyResult({ right: ['c'], at, teams, hummer: 'a' }).rollers).toEqual([]);
  });
  it('gives the team round to the side with the larger share right', () => {
    const teams = { a: 0, b: 0, c: 1 };
    expect(partyResult({ right: ['a', 'c'], at, teams })).toEqual({ points: { c: 2 }, wedge: [], rollers: ['c'] });
    expect(partyResult({ right: ['a', 'b', 'c'], at, teams }).rollers).toEqual(['b', 'c', 'a']); // empate: os dois lados
    expect(partyResult({ right: [], at: {}, teams }).rollers).toEqual([]);
  });
  it('says what each round gave', () => {
    const players = sortPlayers({ a: p(1), b: p(2) });
    const round = { n: 1, cat: null, revealed: true };
    expect(partyOutcome({ ...round, rollers: ['b'] }, players)).toBe('p2 acertou e lança o dado!');
    expect(partyOutcome({ ...round, rollers: ['a', 'b'] }, players)).toBe('p1 e p2 acertaram e lançam o dado!');
    expect(partyOutcome({ ...round, player: 'a', wedge: { a: true } }, players)).toBe('p1 ganha o queijinho!');
    expect(partyOutcome({ ...round, player: 'a', won: { a: true } }, players)).toBe('Todos acertaram: p1 não leva o queijinho.');
    expect(partyOutcome({ ...round, player: 'a' }, players)).toBe('p1 falhou: o queijinho fica na mesa.');
  });
  it('ranks by wedges first and wins with all six', () => {
    expect(standing(1, { pink: true })).toBeGreaterThan(standing(99));
    const five = { pink: true, yellow: true, blue: true, orange: true, purple: true } as const;
    expect(hasWon(five)).toBe(false);
    expect(hasWon({ ...five, red: true })).toBe(true);
  });
  it('picks the most played studio album of the artist, counting editions once', () => {
    const own = ['Greatest Hits', 'Top', 'Tie', 'X', 'Y', 'Z', 'Led', 'Led II'].map((title) => ({ title, record_type: 'album' }));
    const plays: [string, number][] = [['Greatest Hits', 999], ['Outro Disco', 500], ['Top', 100], ['Top (Deluxe)', 120], ['Tie', 118], ['X', 50], ['Y', 40]];
    expect(famousAlbums(own, plays)).toEqual([]); // sem o empate técnico só ficam dois errados
    const [best, ...wrong] = famousAlbums(own, [...plays, ['Z', 30]]);
    expect(best).toEqual({ title: 'Top', streams: 120 });
    expect(wrong.map((x) => x.title).sort()).toEqual(['X', 'Y', 'Z']);
    const sequels = famousAlbums(own, [['Led', 90], ['Led II', 50], ['X', 20], ['X Tour Edition', 30], ['Y', 10]]);
    expect(sequels.map((x) => x.title).sort()).toEqual(['Led', 'Led II', 'X', 'Y']); // a edição conta com o próprio disco; o "II" não
  });
  it('accepts a written lyric that matches, or that the others approve', () => {
    const round = { n: 2, answer: "stop explainin'", answered: { a: true as const, b: true as const, c: true as const } };
    const answers = { a: { round: 2, text: 'Stop Explainin' }, b: { round: 2, text: 'tell me' }, c: { round: 2, text: 'stop explaining' }, d: { round: 1, text: 'stop explainin' } };
    expect(writtenWinners(round, answers)).toEqual(['a']);
    expect(writtenWinners(round, answers, { a: { c: true }, b: { c: true, a: false } })).toEqual(['a', 'c']);
  });
  it('compares hits only with Spotify totals', () => {
    const o = (title: string, streams?: number) => ({ title, streams });
    expect(lesserHits({ streams: 100 }, [o('a', 1), o('b', 2), o('c', 3), o('d', 99), o('e')]).map((x) => x.title).sort()).toEqual(['a', 'b', 'c']);
    expect(lesserHits({ streams: 100 }, [o('a', 1), o('b')])).toEqual([]);
    expect(lesserHits({ rank: 9 }, [o('a', 1), o('b', 2), o('c', 3)])).toEqual([]);
  });
  it('writes a playable wav', () => {
    const w = wav(new Float32Array([1, -1, 0]), 44100);
    expect(w.byteLength).toBe(50);
    expect([w.getInt16(44, true), w.getInt16(46, true), w.getUint32(40, true)]).toEqual([32767, -32767, 6]);
  });
});

describe('title decoys', () => {
  it('keeps three distinct fake titles that are not the real one', () => {
    expect(cleanDecoys('Chuva', ['chuva', '"Chuva Miúda"', 'Chuva Miuda', 'Sol', 3, '', 'Trovoada', 'Extra'])).toEqual(['Chuva Miúda', 'Sol', 'Trovoada']);
    expect(cleanDecoys('X', 'nope')).toEqual([]);
    expect(decoyPrompt({ title: 'Chuva', artists: ['Mariza'], year: 2004, lang: 'pt' })).toContain('European Portuguese');
  });
});

describe('scoring', () => {
  it('counts approvals against rejections, ignoring self-votes', async () => {
    const { tally, roundWinners } = await import('./multiplayer/roundCategory');
    const votes = { a: { b: true, c: false, a: true }, b: { c: false }, c: { b: true } };
    expect(tally('b', votes)).toEqual({ approve: 2, reject: 0, ok: true });
    expect(tally('c', votes)).toEqual({ approve: 0, reject: 2, ok: false });
    expect(tally('a', votes).ok).toBe(false); // ninguém votou: não ganha
    const cat = { name: 'x', color: 'c', ask: 'q' };
    const round = { n: 2, revealed: true, cat, answer: 'Y', answered: { b: true, c: true } as Record<string, true> };
    expect(roundWinners(round, {}, votes)).toEqual(['b']);
    expect(roundWinners({ ...round, revealed: false }, {}, votes)).toEqual([]);
    const choice = { ...round, cat: { ...cat, options: ['X', 'Y', 'Z'] } };
    const answers = { a: { round: 2, choice: 1 }, b: { round: 2, choice: 0 }, c: { round: 1, choice: 1 } };
    expect(roundWinners(choice, answers, votes)).toEqual(['a']);
  });
});

describe('track pool', () => {
  const fakeStorage = () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
  };
  const picker = () => { let n = 0; return async () => track({ id: `dz${++n}`, year: null, chorus: { shown: 'a', hidden: ['b'] } }); };

  it('survives a reload, without the lyrics and without songs already played', async () => {
    fakeStorage();
    const pool = new TrackPool('k', new Set());
    await pool.fill(picker());
    expect(pool.ids).toEqual(['dz1', 'dz2', 'dz3']);
    pool.hold(pool.take()!); // a próxima ronda, ainda por tocar
    pool.giveBack([pool.take()!]);
    expect(pool.ids).toEqual(['dz2', 'dz3']);
    pool.hold(track({ id: 'dz1' }));
    const again = new TrackPool('k', new Set(['dz2']));
    expect(again.ids).toEqual(['dz1', 'dz3']);
    const first = again.take()!;
    expect(first.chorus).toBeUndefined();
    expect(await first.yearPromise).toBe(1987);
    expect(new TrackPool('outras definições', new Set()).ids).toEqual([]);
  });
  it('drops songs picked with the old settings', async () => {
    fakeStorage();
    const pool = new TrackPool('k', new Set());
    const filling = pool.fill(picker());
    pool.reset('k2');
    await filling;
    expect(pool.ids).toEqual([]);
    await pool.fill(picker());
    expect(pool.ids).toHaveLength(3);
  });
});

it('takes the oldest iTunes edition of the same song by the same artist', () => {
  const songs = [
    { artistName: 'Rod Stewart', trackName: 'Sailing (2008 Remaster)', releaseDate: '1975-08-15T07:00:00Z' },
    { artistName: 'Rod Stewart', trackName: 'Sailing (Live)', releaseDate: '1970-01-01T00:00:00Z' },
    { artistName: 'Christopher Cross', trackName: 'Sailing', releaseDate: '1960-01-01T00:00:00Z' },
    { artistName: 'Rod Stewart', trackName: 'Sailing', releaseDate: '1989-01-01T00:00:00Z' },
  ];
  const stray = { artistName: 'Rod Stewart', trackName: 'Sailing', releaseDate: '1966-01-01T00:00:00Z' };
  expect(itunesYear([stray, ...Array(8).fill(songs[0])], 'Rod Stewart', 'Sailing')).toBe(1975); // um registo solto não conta
  expect(itunesYear(songs, 'Rod Stewart', 'Sailing')).toBe(1975);
  expect(itunesYear(songs, 'Outro', 'Sailing')).toBeNull();
});

it('asks Deezer for smaller covers', () => {
  expect(coverSize('https://cdn/images/cover/abc/1000x1000-000000-80-0-0.jpg', 120)).toBe('https://cdn/images/cover/abc/120x120-000000-80-0-0.jpg');
});

describe('whisper', () => {
  it('runs on the server for iPhone and iPad, where the page would be killed', () => {
    expect(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15', 5)).toBe(true);
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 5)).toBe(true);
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 0)).toBe(false);
    expect(isIos('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0', 10)).toBe(false);
  });
});

describe('services down', () => {
  it('retries network errors, then refuses at once while paused', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetch);
    const http = new RequestQueue({ name: 'X', gapMs: 0, retryStatus: 503, retries: 2, retryDelayMs: () => 0, pauseMs: 1000 });
    await expect(http.fetchJson('u')).rejects.toThrow('X sem resposta');
    expect(fetch).toHaveBeenCalledTimes(3);
    await expect(http.fetchJson('u')).rejects.toThrow('X em baixo');
    expect(fetch).toHaveBeenCalledTimes(3);
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000);
    fetch.mockResolvedValue({ ok: true, json: async () => 1 });
    await expect(http.fetchJson('u')).resolves.toBe(1);
    now.mockRestore();
    vi.unstubAllGlobals();
  });
  it('artist mode still picks a song without MusicBrainz, and tries it again later', async () => {
    const song = (id: number) => ({ id, title: `Song ${id}`, preview: 'p', rank: id * 1000, artist: { name: 'Coldplay' } });
    vi.spyOn(deezer, 'artistTop').mockResolvedValue([1, 2, 3, 4].map(song));
    const mb = vi.spyOn(musicBrainz, 'artist').mockRejectedValue(new Error('em baixo'));
    const mode = new ArtistModeService();
    const pickOne = () => mode.pickTrack({ artists: [{ id: 1, name: 'Coldplay' }], exclude: new Set(), blocked: new BlockList([]) });
    const t = await pickOne();
    expect(t.facts).toBeUndefined();
    expect(t.others).toHaveLength(3);
    expect(ARTIST_SIDES.beginner.draw({ artistNames: ['Coldplay'], decades: [] }, t)).toBeTruthy();
    await pickOne();
    expect(mb).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });
});

describe('category wheel', () => {
  it('stops every slice at the pointer, on the right', () => {
    for (const n of [1, 6, 7, 8]) for (let i = 0; i < n; i++) expect((wheelStop(i, n) + (i * 360) / n) % 360).toBeCloseTo(90);
  });
  it('has an icon for every category', () => {
    const all = [...Object.values(SIDES), ...Object.values(ARTIST_SIDES), PARTY_SIDE].flatMap((s) => s.categories({ artistNames: [], decades: [] }));
    expect(all.filter((c) => !categoryIcon(c.key)).map((c) => c.key)).toEqual([]);
  });
});
