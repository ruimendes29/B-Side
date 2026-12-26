// Estado de uma partida: escolher, tocar e revelar músicas, e o sorteio das categorias.
// Os pedidos são assíncronos e podem acabar fora de ordem, por isso cada ação tem um id
// (playId, spinId) e a música pré-carregada guarda a "geração" das definições com que foi escolhida.
import { useEffect, useRef, useState } from 'react';
import type { ArtistRef, HistoryEntry, Phase, Settings, Track } from '../types';
import { coverSize, randInt, reducedMotion, sleep, store } from '../lib/util';
import { player } from '../services/AudioPlayer';
import { reverseClip } from '../services/reverseClip';
import { deezer } from '../services/DeezerService';
import { trackPicker, StaleError } from '../services/TrackPicker';
import { TrackPool } from '../services/TrackPool';
import type { Category, CategoryContext, PastSong, Question } from '../categories/Category';
import { contextFor, sideFor } from '../categories/sides';
import type { CategoryTone } from '../theme/colors';
import type { SetStatus } from './useStatus';

export interface CategoryView extends Question { key: string; name: string; color: string; speed?: boolean; hum?: boolean }
/** Modo Party: num queijinho, a cor dele e o artista escolhido; nas outras rondas é tudo ao acaso. */
export interface Turn {
  artist?: ArtistRef;
  tone?: CategoryTone;
  /** Mostra a música a quem a vai cantarolar, que a pode trocar `left` vezes: true = fica esta. Sem isto não se cantarola. */
  hum?: (t: Track, left: number) => Promise<boolean>;
}
/** Quantas músicas se experimentam até uma dar pergunta (num queijinho, da cor dele): do mesmo artista, ou de artistas ao acaso. */
const TONE_TRIES = { chosen: 4, random: 6 };
/** Party: quanto se espera pelo verso, se a cor do queijinho for a da letra ou se for ao acaso (aí sai outra categoria). */
const LYRIC_WAIT_MS = { tone: 20_000, random: 1500 };
/** Quantas vezes se pode trocar a música a cantarolar. */
const HUM_REROLLS = 3;
export interface Clip { startedAt: number; durationMs: number }

const view = (c: Category, q: Question = { ask: c.ask }): CategoryView => ({ key: c.key, name: c.name, color: c.color, ...(c.speed ? { speed: true } : {}), ...(c.hum ? { hum: true } : {}), ...q });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Só estas definições mudam a escolha das músicas; mudar as outras não descarta a próxima. */
const pickKey = (s: Settings) => JSON.stringify([
  s.mode, s.decades, Object.entries(s.languages).sort(), // o Firebase devolve as chaves por outra ordem
  s.dzPlaylist, s.artists.map((a) => a.id), s.noRepeat, s.blockedArtists, s.fame,
]);

/** Durante a ronda anterior, quanto se espera no máximo pela verificação da letra (Whisper) antes de pré-sortear. */
const LYRIC_PREP_MS = 45_000;
/** Ao passar à música seguinte, quanto se espera no máximo pela preparação (com a roleta já a rodar); depois sorteia-se logo. */
const PREP_WAIT_MS = 1500;
/** Categoria escolhida pelo anfitrião: quantas músicas se experimentam até uma dar para ela, e quanto se espera por isso. */
const CHOICE_TRIES = 6;
const CHOICE_WAIT_MS = 8000;
/** Roleta: passo enquanto ainda se escolhe a música; depois trava durante SPIN_MS até parar na categoria. */
const SPIN_WAIT_STEP_MS = 110;
const SPIN_MIN_STEP_MS = 45;
const SPIN_MS = 1000;
/** Modo Party: "3, 2, 1" antes de abrir as respostas. */
export const COUNTDOWN_S = 3;

/** Próxima ronda preparada durante a anterior: música, categoria já sorteada e pergunta (com as opções). */
interface Prepared { track: Track; sideKey: string; cat: Category | null; question: Question | null }
/** Categoria sorteada para a música (null se nenhuma servir). */
interface Draw { track: Track; cat: Category | null; question: Question | Promise<Question>; chosen?: boolean }
interface Next { gen: number; promise: Promise<Track>; prepared: Promise<Prepared> }
const sideKeyOf = (s: Settings) => `${s.mode}:${s.side}:${s.nextCategory ?? ''}`;

/** Mostra o sorteio nos ecrãs todos (com TV ou telemóveis) e acaba quando já se viu. `spin`: false se o anfitrião escolheu a categoria. */
export type Announce = (cats: Category[], cat: Category, spin: boolean) => Promise<void>;

export function useGame(settings: Settings, setStatus: SetStatus, announce?: Announce) {
  const [phase, setPhaseState] = useState<Phase>('idle');
  const [track, setTrack] = useState<Track | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [year, setYear] = useState<number | null | undefined>(undefined); // undefined = ainda a confirmar
  const [round, setRound] = useState(0);
  const [front, setFront] = useState<{ cat: CategoryView; rolling: boolean } | null>(null);
  /** `correct`: índice da opção certa, nas categorias com opções. */
  const [answer, setAnswer] = useState<CategoryView & { answer: string; correct?: number } | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [countdown, setCountdown] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>(() => store.get('history', []));

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const announceRef = useRef(announce);
  announceRef.current = announce;
  const [r] = useState(() => ({ // com função: useRef lia as listas do localStorage em cada render
    phase: 'idle' as Phase,
    track: null as Track | null,
    preview: '',
    clipStart: null as number | null,
    revealed: false,
    category: null as Category | null,
    question: null as Question | null,
    recentCats: [] as string[], // categorias das últimas rondas, a mais recente primeiro (sorteio variado)
    playId: 0,
    spinId: 0,
    loadId: 0, // ronda a ser preparada; newGame cancela-a
    stopTimer: 0,
    gen: 0, // sobe sempre que muda algo que afeta a escolha das músicas
    next: null as Next | null,
    ahead: null as { gen: number; promise: Promise<Track> } | null, // Party: música ao acaso para a próxima ronda normal
    prepId: 0, // preparação atual; as anteriores param
    choice: settings.nextCategory,
    prefetchTimer: 0,
    played: new Set<string>(store.get<string[]>('played', [])),
    recent: [] as PastSong[],
    pickKey: pickKey(settings),
  }));
  const [pool] = useState(() => new TrackPool(r.pickKey, settings.noRepeat ? r.played : new Set()));

  const setPhase = (p: Phase) => { r.phase = p; setPhaseState(p); };
  const historyRef = useRef(history);
  historyRef.current = history;
  // Músicas tocadas nesta sessão (mesmo sem revelar) e depois o histórico guardado.
  const ctx = (): CategoryContext => contextFor(settingsRef.current, [...r.recent, ...historyRef.current]);

  const pick = (s = settingsRef.current, skip: string[] = []) => {
    const gen = r.gen;
    return trackPicker.pick(s, r.played, [r.track?.id, ...pool.ids, ...skip], () => gen !== r.gen);
  };

  /**
   * Prepara a ronda seguinte enquanto se joga esta: espera pela verificação da letra e sorteia já a categoria
   * e as opções (anos, títulos da IA…). O ecrã mostra na mesma a roleta, que para na categoria pré-sorteada.
   */
  async function prepare(next: Next): Promise<Prepared> {
    const id = ++r.prepId;
    const first = await next.promise;
    let t = first;
    let cat = chosenCategory();
    await checked(first, cat);
    if (cat) {
      // Procura uma música que dê para a categoria escolhida (ex.: a letra precisa de um verso que não se ouça).
      const tried: Track[] = [];
      while (!cat.isAvailable(t, ctx()) && tried.length < CHOICE_TRIES) {
        tried.push(t);
        const other = await upcoming(tried.map((x) => x.id)).catch(() => null);
        if (other) await checked(other, cat);
        if (id !== r.prepId) { // a escolha mudou ou a ronda começou: `first` já tem dono
          pool.giveBack([...tried, ...(other ? [other] : [])].filter((x) => x !== first));
          return { track: first, sideKey: '', cat: null, question: null };
        }
        if (!other) break;
        t = other;
      }
      if (!cat.isAvailable(t, ctx())) {
        pool.giveBack([...new Set([...tried, t])].filter((x) => x !== first));
        t = first;
        cat = null; // nenhuma serviu: sorteia-se
      } else if (t !== first) {
        pool.giveBack(tried);
        next.promise = Promise.resolve(t);
      }
      if (r.next === next) pool.hold(t);
    }
    const s = settingsRef.current;
    cat ??= sideFor(s.mode, s.side)?.draw(ctx(), t, Math.random, r.recentCats) ?? null;
    const question = cat ? await Promise.resolve(cat.question(t, ctx())).catch((): Question => ({ ask: cat.ask })) : null;
    return { track: t, sideKey: sideKeyOf(s), cat, question };
  }

  /** A categoria que o anfitrião escolheu, se existir neste lado. No Party não: aí as cores são os queijinhos em jogo. */
  function chosenCategory(s = settingsRef.current) {
    if (!s.nextCategory || s.mode === 'party') return null;
    return sideFor(s.mode, s.side).categories(ctx()).find((c) => c.key === s.nextCategory) ?? null;
  }

  /** Espera pelo que decide as categorias possíveis: a letra, as audições e o ano. Com `only`, só pelo que essa precisa. */
  async function checked(t: Track, only: Category | null) {
    // Nas playlists o ano resolve-se à parte: esperar por ele aqui deixa sair também a "Cápsula do tempo".
    const yearCheck = t.yearPromise.then((y) => { t.year = y; }).catch(() => {});
    await Promise.race([Promise.all(only && only.key !== 'chorus' ? [yearCheck] : [t.lyricCheck, t.streamsCheck, yearCheck]), sleep(LYRIC_PREP_MS)]);
  }

  /** Da reserva, se houver; senão escolhe agora. */
  async function upcoming(skip: string[] = []): Promise<Track> {
    const saved = pool.take();
    if (saved) saved.preview = await deezer.freshPreview(saved).catch(() => saved.preview); // o link expira
    const t = saved?.lyricCheck ? saved : trackPicker.enrich(saved ?? await pick(undefined, skip)); // devolvida à reserva: já foi ouvida
    void player.preload(t.preview);
    if (t.image) new Image().src = coverSize(t.image, 250); // a carta vira já com a capa
    return t;
  }

  function prefetch() {
    if (settingsRef.current.mode === 'party') { // os queijinhos não: falta saber o artista
      if (r.ahead?.gen === r.gen) return;
      const promise = pick({ ...settingsRef.current, artists: [] });
      promise.then((t) => player.preload(t.preview), () => {});
      r.ahead = { gen: r.gen, promise };
      return;
    }
    if (r.next?.gen === r.gen) return;
    const { gen } = r;
    const promise = upcoming();
    void promise.then(async (t) => {
      t.year = await t.yearPromise;
      if (gen !== r.gen) return;
      if (r.next?.promise === promise) pool.hold(t);
      void pool.fill(() => pick());
    }).catch(() => {});
    promise.catch(() => {});
    r.next = { gen, promise, prepared: Promise.reject(new Error('por preparar')) };
    startPrepare(r.next);
  }

  function startPrepare(next: Next) {
    next.prepared.catch(() => {});
    next.prepared = prepare(next);
    next.prepared.catch(() => {});
  }

  /** Descarta a próxima música já escolhida e escolhe outra com as definições novas. */
  function invalidateNext() {
    r.gen++;
    r.next = null;
    clearTimeout(r.prefetchTimer);
    r.prefetchTimer = window.setTimeout(prefetch, 400); // espera que acabes de clicar
  }

  // A primeira música fica escolhida enquanto a página está aberta; depois, a cada mudança relevante.
  const key = pickKey(settings);
  useEffect(() => {
    if (key === r.pickKey) prefetch();
    else { r.pickKey = key; pool.reset(key); invalidateNext(); }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // O anfitrião escolheu (ou desistiu de) uma categoria: prepara outra vez a próxima ronda, já para ela.
  useEffect(() => {
    if (settings.nextCategory === r.choice) return;
    r.choice = settings.nextCategory;
    if (r.next) startPrepare(r.next);
  }, [settings.nextCategory]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Reprodução ----------

  function stopClip() {
    r.playId++;
    clearTimeout(r.stopTimer);
    if (r.phase === 'playing' || r.phase === 'buffering') player.stop();
    if (r.phase !== 'loading') setPhase(r.track ? 'ready' : 'idle');
  }

  async function playClip() {
    const t = r.track;
    if (!t) return;
    stopClip();
    const id = ++r.playId;
    const s = settingsRef.current;
    const style = r.revealed ? {} : r.category?.clip ?? {};
    if (style.silent) { setPhase('ready'); return; }
    const seconds = style.seconds ?? s.duration;
    // Na letra começa sempre do início do excerto, para não tocar logo o refrão.
    const fromStart = s.start === 'begin' || r.category?.key === 'chorus';
    r.clipStart ??= fromStart ? 0 : randInt(0, Math.max(0, 30 - seconds)) * 1000;
    const start = r.clipStart;
    const dur = Math.min(seconds * 1000, 30000 - start);
    const source = () => (style.reverse ? reverseClip(r.preview) : r.preview);

    setPhase('buffering');
    setStatus('');
    try {
      try {
        await player.play(await source(), start / 1000);
      } catch {
        r.preview = await deezer.freshPreview(t); // o link pode ter expirado
        await player.play(await source(), start / 1000);
      }
    } catch (e) {
      if (id !== r.playId) return;
      setPhase('ready');
      setStatus(message(e), 'error');
      return;
    }
    if (id !== r.playId) return;
    setPhase('playing');
    setClip({ startedAt: performance.now(), durationMs: dur });
    // setTimeout para parar mesmo com o separador em segundo plano.
    r.stopTimer = window.setTimeout(() => { if (id === r.playId) stopClip(); }, dur);
  }

  // ---------- Categorias ----------

  /**
   * Animação do sorteio: começa logo no clique e roda enquanto se escolhe a música; quando se sabe a categoria,
   * trava e para nela. Com `show`, é a roleta de todos os ecrãs que o faz. Devolve false se entretanto começou outra ronda.
   */
  async function spinCategory(keys: Category[], target: Promise<Draw | null>, show?: Announce) {
    const id = ++r.spinId;
    const still = reducedMotion();
    const n = keys.length;
    let i = randInt(0, n - 1);
    const step = () => { if (!still) setFront({ cat: view(keys[i % n]), rolling: true }); i++; };
    let drawn: Draw | null | undefined;
    const settled = target.then((d) => { drawn = d; }, () => { drawn = null; }); // o erro trata-o nextTrack
    setSpinning(true);
    while (drawn === undefined) {
      step();
      await Promise.race([settled, sleep(SPIN_WAIT_STEP_MS)]);
      if (id !== r.spinId) return false;
    }
    if (!drawn?.cat) {
      setFront(null);
      setSpinning(false);
      return true;
    }
    const { cat, question, chosen } = drawn;
    r.category = cat;
    if (!still && !chosen && !show) { // escolhida pelo anfitrião: não se finge um sorteio
      // Uma volta + o que falta para parar logo antes da sorteada, cada vez mais devagar.
      const steps = n + (((keys.indexOf(cat) - i) % n) + n) % n;
      const total = (steps * (steps + 1) * (2 * steps + 1)) / 6; // 1² + 2² + … + steps²
      for (let k = 1; k <= steps; k++) {
        step();
        await sleep(SPIN_MIN_STEP_MS + (SPIN_MS * k * k) / total);
        if (id !== r.spinId) return false;
      }
    }
    const q = await question; // as opções da IA podem chegar depois da roleta
    if (id !== r.spinId) return false;
    if (show) {
      await show(keys, cat, !chosen);
      if (id !== r.spinId) return false;
    }
    r.question = q;
    setFront({ cat: view(cat, q), rolling: false });
    setSpinning(false);
    navigator.vibrate?.(15);
    await sleep(350);
    return id === r.spinId;
  }

  function clearCategory() {
    r.category = null;
    r.question = null;
    setFront(null);
  }

  // ---------- Rondas ----------

  /** Devolve true se a ronda começou. */
  async function nextTrack(turn?: Turn): Promise<boolean> {
    if (r.phase === 'loading') return false; // já vem uma a caminho (ex.: o anfitrião carregou duas vezes)
    const s = turn ? { ...settingsRef.current, artists: turn.artist ? [turn.artist] : [] } : settingsRef.current;
    if (s.mode === 'party' && !turn) return false; // quem começa as rondas é o TvApp
    const id = ++r.loadId;
    stopClip();
    r.revealed = false;
    setRevealed(false);
    setPhase('loading');
    setStatus('');
    const side = sideFor(s.mode, s.side);
    clearCategory();

    const prefetched = r.next?.gen === r.gen ? r.next : null;
    r.next = null;
    clearTimeout(r.prefetchTimer);
    const wanted = chosenCategory(s);
    /** Party: uma música que dê pergunta, da cor do queijinho se se jogar por um. */
    const drawTone = async (at: Turn): Promise<Draw | null> => {
      const seen: string[] = [];
      const tries = at.artist ? TONE_TRIES.chosen : TONE_TRIES.random;
      for (let i = 0; i < tries; i++) {
        const ahead = !at.artist && r.ahead?.gen === r.gen ? r.ahead.promise.then((x) => (r.played.has(x.id) ? null : x), () => null) : null;
        if (ahead) r.ahead = null;
        const t = await (ahead ?? pick(s, seen).catch((e) => { if (i === tries - 1) throw e; return null; }));
        if (id !== r.loadId) return null;
        if (!t) continue;
        seen.push(t.id);
        const lyricTone = side.categories(ctx()).some((c) => c.key === 'chorus' && c.tone === at.tone);
        if (!at.tone || lyricTone) await Promise.race([t.lyricCheck, sleep(LYRIC_WAIT_MS[lyricTone ? 'tone' : 'random'])]);
        if (id !== r.loadId) return null;
        const cat = side.draw({ ...ctx(), canHum: !!at.hum }, t, Math.random, r.recentCats, at.tone ? [at.tone] : []);
        if (!cat || (at.tone && cat.tone !== at.tone)) continue;
        void player.preload(t.preview);
        if (cat.clip.reverse) reverseClip(t.preview).catch(() => {});
        r.recentCats = [cat.key, ...r.recentCats].slice(0, 20);
        // A cantarolar, as opções só se sabem depois de o jogador aceitar a música.
        const question = cat.hum ? { ask: cat.ask } : cat.question(t, { ...ctx(), hurry: true });
        return id === r.loadId ? { track: t, cat, question, chosen: !!at.tone } : null;
      }
      throw new Error(at.tone ? 'Não encontrei uma pergunta desta cor.' : 'Não consegui preparar uma pergunta.');
    };
    /** A música e a categoria sorteada para ela; null se a ronda foi cancelada. */
    const draw = async (): Promise<Draw | null> => {
      // Normalmente já está pronta (preparou-se durante a ronda anterior); se não, não se espera muito.
      const prep = prefetched ? await Promise.race([prefetched.prepared.catch(() => null), sleep(wanted ? CHOICE_WAIT_MS : PREP_WAIT_MS).then(() => null)]) : null;
      r.prepId++; // se ainda procurava, para
      let t = prep?.track ?? (prefetched ? await prefetched.promise.catch(() => null) : null);
      // Se mudares as definições enquanto procura, recomeça com as definições novas.
      for (let i = 0; !t && i < 5; i++) {
        t = await pick(s).catch((e) => { if (e instanceof StaleError) return null; throw e; });
        if (t) trackPicker.enrich(t);
      }
      if (id !== r.loadId) return null;
      if (!t) throw new Error('As definições mudaram muitas vezes seguidas. Tenta outra vez.');
      void player.preload(t.preview); // fica pronto durante a roleta
      // A categoria sorteia-se depois da música, só entre as que ela permite (ex.: a letra precisa de verso).
      // Pré-sorteada se a preparação acabou e o lado não mudou entretanto; senão, sorteia-se agora.
      const ready = prep && prep.track === t && prep.sideKey === sideKeyOf(s) && prep.cat ? prep : null;
      const cat = ready?.cat ?? (wanted?.isAvailable(t, ctx()) ? wanted : null) ?? side.draw(ctx(), t, Math.random, r.recentCats);
      if (!cat) return { track: t, cat, question: { ask: '' } };
      r.recentCats = [cat.key, ...r.recentCats].slice(0, 20);
      if (cat.clip.reverse) reverseClip(t.preview).catch(() => {});
      return { track: t, cat, chosen: cat === wanted, question: ready?.question ?? cat.question(t, { ...ctx(), hurry: true }) };
    };
    try {
      const drawing = turn ? drawTone(turn) : draw();
      // Num queijinho já se sabe a cor: não há sorteio para mostrar. Cantarolar só entra na roleta se puder sair.
      const spin = spinCategory(side.categories(ctx()).filter((c) => (!turn?.tone || c.tone === turn.tone) && (!c.hum || !!turn?.hum)), drawing, turn?.tone ? undefined : announceRef.current);
      spin.catch(() => {}); // se `drawing` falhar primeiro, o erro que conta é o dele
      const drawn = await drawing;
      if (!drawn || !(await spin)) return false; // outra ronda começou entretanto
      let t = drawn.track;
      const humming = drawn.cat?.hum ? drawn.cat : null;
      if (humming && turn?.hum) {
        const seen = [t.id];
        for (let left = HUM_REROLLS; ; left--) {
          const keep = await turn.hum(t, left);
          if (id !== r.loadId) return false;
          if (keep || !left) break;
          const other: Track | null = await pick(s, seen).catch(() => null);
          if (id !== r.loadId) return false;
          if (other && humming.isAvailable(other, { ...ctx(), canHum: true })) t = other; // senão fica a mesma
          seen.push(t.id);
        }
        r.question = await humming.question(t, ctx());
        setFront({ cat: view(humming, r.question), rolling: false });
      }
      r.track = t;
      r.preview = t.preview;
      r.clipStart = null;
      setTrack(t);
      setYear(undefined);
      setAnswer(null);
      setClip(null);
      setRound((n) => n + 1);
      r.played.add(t.id);
      const past: PastSong = { artist: t.artists.join(', '), lang: t.lang, title: t.title };
      r.recent = [past, ...r.recent].slice(0, 100);
      store.set('played', [...r.played].slice(-3000));
      if (r.category) void r.category.answer(t, ctx()); // adianta pedidos (ex.: grupo ou solo)
      if (turn) {
        setCountdown(true);
        await sleep(COUNTDOWN_S * 1000);
        if (id !== r.loadId) return false;
        setCountdown(false);
      }
      setPhase('ready');
      await playClip();
      if (wanted && !drawn.chosen && r.phase !== 'ready') setStatus(`Nenhuma música deu para «${wanted.name}»: a categoria foi sorteada.`);
      prefetch();
      return true;
    } catch (e) {
      if (id !== r.loadId) return false;
      r.spinId++;
      setSpinning(false);
      clearCategory();
      setPhase(r.track ? 'ready' : 'idle');
      setStatus(message(e), 'error');
      return false;
    }
  }

  async function reveal() {
    const t = r.track;
    if (!t || r.revealed || r.phase === 'loading') return;
    const { reverse, seconds, silent } = r.category?.clip ?? {};
    r.revealed = true;
    setRevealed(true);
    if (reverse || seconds || silent) void playClip(); // agora ouve-se como deve ser
    const y = await t.yearPromise;
    if (r.track !== t) return;
    t.year = y;
    setYear(y);
    const cat = r.category;
    if (cat) {
      setAnswer({ ...view(cat), answer: '…' });
      const options = r.question?.options;
      Promise.resolve(cat.answer(t, ctx())).then((a) => {
        if (r.track === t) setAnswer({ ...view(cat), answer: a, ...(options ? { correct: cat.correctOption(t, options, a) } : {}) });
      });
    }
    setHistory((h) => {
      const next = [{
        id: t.id, title: t.title, artist: t.artists.join(', '), year: y, image: t.image, link: t.link, lang: t.lang, cat: cat?.key,
      }, ...h].slice(0, 200);
      store.set('history', next);
      return next;
    });
    prefetch();
  }

  function clearHistory() {
    setHistory([]);
    r.played = new Set(r.track ? [r.track.id] : []);
    store.set('history', []);
    store.set('played', [...r.played]);
  }

  // ---------- Ações (player.unlock() tem de acontecer dentro do clique, antes de qualquer await: iOS) ----------

  // Só usa refs e setters, por isso as da primeira render servem sempre: os componentes com memo não se redesenham.
  const [actions] = useState(() => ({
    play() {
      player.unlock();
      if (r.phase === 'loading') return; // o sorteio ainda está a passar
      if (!r.track) return void nextTrack();
      if (r.phase === 'playing' || r.phase === 'buffering') return stopClip();
      void playClip();
    },
    replay() {
      player.unlock();
      if (r.track && r.phase !== 'loading') void playClip();
    },
    next(turn?: Turn) {
      player.unlock();
      return nextTrack(turn);
    },
    stop: stopClip,
    /** A resposta certa da pergunta atual, antes de revelar (Party, para as ajudas). */
    async peek() {
      const [cat, t] = [r.category, r.track];
      if (!cat || !t) return null;
      const right = await cat.answer(t, ctx());
      return { answer: right, correct: r.question?.options ? cat.correctOption(t, r.question.options, right) : -1 };
    },
    reveal() {
      player.unlock();
      if (r.revealed) void nextTrack();
      else void reveal();
    },
    clearHistory,
    /** Jogo novo: a contagem das rondas volta ao início (as já tocadas ficam, para não se repetirem). */
    newGame() {
      if (r.phase === 'loading') { // o jogo acabou enquanto se escolhia a música: já não pode começar a tocar
        r.loadId++;
        r.spinId++;
        setSpinning(false);
        setCountdown(false);
        clearCategory();
        setPhase(r.track ? 'ready' : 'idle');
      }
      stopClip();
      setRound(0);
    },
  }));

  return { phase, track, revealed, year, round, front, answer, clip, spinning, countdown, history, actions };
}
