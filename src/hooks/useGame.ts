// Estado de uma partida: escolher, tocar e revelar músicas, e o sorteio das categorias.
// Os pedidos são assíncronos e podem acabar fora de ordem, por isso cada ação tem um id
// (playId, spinId) e a música pré-carregada guarda a "geração" das definições com que foi escolhida.
import { useEffect, useRef, useState } from 'react';
import type { HistoryEntry, Phase, Settings, Track } from '../types';
import { randInt, sleep, store } from '../lib/util';
import { player } from '../services/AudioPlayer';
import { deezer } from '../services/DeezerService';
import { trackPicker, StaleError } from '../services/TrackPicker';
import type { Category, CategoryContext, PastSong, Question } from '../categories/Category';
import { contextFor, sideFor } from '../categories/sides';
import type { SetStatus } from './useStatus';

export interface CategoryView extends Question { key: string; name: string; color: string }
export interface Clip { startedAt: number; durationMs: number }

const view = (c: Category, q: Question = { ask: c.ask }): CategoryView => ({ key: c.key, name: c.name, color: c.color, ...q });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Só estas definições mudam a escolha das músicas; mudar as outras não descarta a próxima. */
const pickKey = (s: Settings) => JSON.stringify([s.mode, s.decades, s.languages, s.dzPlaylist, s.artists, s.noRepeat, s.blockedArtists, s.fame]);

/** Durante a ronda anterior, quanto se espera no máximo pela verificação da letra (Whisper) antes de pré-sortear. */
const LYRIC_PREP_MS = 45_000;
/** Ao passar à música seguinte, quanto se espera no máximo pela preparação; depois sorteia-se logo. */
const PREP_WAIT_MS = 4000;

/** Próxima ronda preparada durante a anterior: música, categoria já sorteada e pergunta (com as opções). */
interface Prepared { track: Track; sideKey: string; cat: Category | null; question: Question | null }
const sideKeyOf = (s: Settings) => `${s.mode}:${s.side}`;

export function useGame(settings: Settings, setStatus: SetStatus) {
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
  const [history, setHistory] = useState<HistoryEntry[]>(() => store.get('history', []));

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const r = useRef({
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
    next: null as { gen: number; promise: Promise<Track>; prepared: Promise<Prepared> } | null,
    prefetchTimer: 0,
    played: new Set<string>(store.get<string[]>('played', [])),
    recent: [] as PastSong[],
    pickKey: pickKey(settings),
  }).current;

  const setPhase = (p: Phase) => { r.phase = p; setPhaseState(p); };
  const historyRef = useRef(history);
  historyRef.current = history;
  // Músicas tocadas nesta sessão (mesmo sem revelar) e depois o histórico guardado.
  const ctx = (): CategoryContext => contextFor(settingsRef.current, [...r.recent, ...historyRef.current]);

  const pick = () => {
    const gen = r.gen;
    return trackPicker.pick(settingsRef.current, r.played, [r.track?.id], () => gen !== r.gen);
  };

  /**
   * Prepara a ronda seguinte enquanto se joga esta: espera pela verificação da letra e sorteia já a categoria
   * e as opções (anos, títulos da IA…). O ecrã mostra na mesma a roleta, que para na categoria pré-sorteada.
   */
  async function prepare(t: Track): Promise<Prepared> {
    // Nas playlists o ano resolve-se à parte: esperar por ele aqui deixa sair também a "Cápsula do tempo".
    const yearCheck = t.yearPromise.then((y) => { t.year = y; }).catch(() => {});
    await Promise.race([Promise.all([t.lyricCheck, t.streamsCheck, yearCheck]), sleep(LYRIC_PREP_MS)]);
    const s = settingsRef.current;
    const cat = sideFor(s.mode, s.side)?.draw(ctx(), t, Math.random, r.recentCats) ?? null;
    const question = cat ? await Promise.resolve(cat.question(t, ctx())).catch((): Question => ({ ask: cat.ask })) : null;
    return { track: t, sideKey: sideKeyOf(s), cat, question };
  }

  function prefetch() {
    if (r.next?.gen === r.gen) return;
    const promise = pick();
    const next = { gen: r.gen, promise, prepared: promise.then(prepare) };
    next.promise.catch(() => {});
    next.prepared.catch(() => {});
    r.next = next;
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
    else { r.pickKey = key; invalidateNext(); }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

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
    // Na letra começa sempre do início do excerto, para não tocar logo o refrão.
    const fromStart = s.start === 'begin' || r.category?.key === 'chorus';
    r.clipStart ??= fromStart ? 0 : randInt(0, Math.max(0, 30 - s.duration)) * 1000;
    const start = r.clipStart;
    const dur = Math.min(s.duration * 1000, 30000 - start);

    setPhase('buffering');
    setStatus('');
    try {
      try {
        await player.play(r.preview, start / 1000);
      } catch {
        r.preview = await deezer.freshPreview(t); // o link pode ter expirado
        await player.play(r.preview, start / 1000);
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
   * Animação do sorteio: passa pelas categorias do lado, cada vez mais devagar,
   * e para na sorteada. Devolve false se entretanto começou outra ronda.
   */
  async function spinCategory(cat: Category, keys: Category[], question: Question | Promise<Question>) {
    const id = ++r.spinId;
    r.category = cat;
    setSpinning(true);
    const n = keys.length;
    const at = keys.indexOf(cat);
    let i = at + randInt(1, n - 1);
    // Múltiplo do número de categorias + o que falta para parar logo antes da sorteada.
    const steps = 2 * n + (((at - i) % n) + n) % n;
    for (let k = 0; k < steps; k++, i++) {
      if (id !== r.spinId) return false;
      setFront({ cat: view(keys[i % n]), rolling: true });
      await sleep(60 + k * k * 1.6);
    }
    const q = await question; // as opções da IA podem chegar depois da roleta
    if (id !== r.spinId) return false;
    r.question = q;
    setFront({ cat: view(cat, q), rolling: false });
    setSpinning(false);
    await sleep(500);
    return id === r.spinId;
  }

  function clearCategory() {
    r.category = null;
    r.question = null;
    setFront(null);
  }

  // ---------- Rondas ----------

  async function nextTrack() {
    if (r.phase === 'loading') return; // já vem uma a caminho (ex.: o anfitrião carregou duas vezes)
    const id = ++r.loadId;
    stopClip();
    r.revealed = false;
    setRevealed(false);
    setPhase('loading');
    setStatus('');
    const s = settingsRef.current;
    const side = sideFor(s.mode, s.side);
    let spin: Promise<boolean> | null = null;
    clearCategory();

    const prefetched = r.next?.gen === r.gen ? r.next : null;
    r.next = null;
    clearTimeout(r.prefetchTimer);
    try {
      // Normalmente já está pronta (preparou-se durante a ronda anterior); se não, não se espera muito.
      const prep = prefetched ? await Promise.race([prefetched.prepared.catch(() => null), sleep(PREP_WAIT_MS).then(() => null)]) : null;
      let t = prep?.track ?? (prefetched ? await prefetched.promise.catch(() => null) : null);
      // Se mudares as definições enquanto procura, recomeça com as definições novas.
      for (let i = 0; !t && i < 5; i++) {
        t = await pick().catch((e) => { if (e instanceof StaleError) return null; throw e; });
      }
      if (id !== r.loadId) return;
      if (!t) throw new Error('As definições mudaram muitas vezes seguidas. Tenta outra vez.');
      // A categoria sorteia-se depois da música, só entre as que ela permite (ex.: a letra precisa de verso).
      // Pré-sorteada se a preparação acabou e o lado não mudou entretanto; senão, sorteia-se agora.
      if (side) {
        const ready = prep && prep.track === t && prep.sideKey === sideKeyOf(s) && prep.cat ? prep : null;
        const c = ready ? ready.cat! : side.draw(ctx(), t, Math.random, r.recentCats);
        if (c) r.recentCats = [c.key, ...r.recentCats].slice(0, 20);
        if (c) spin = spinCategory(c, side.categories(ctx()), ready?.question ?? c.question(t, ctx()));
      }
      if (spin && !(await spin)) return; // outra ronda começou entretanto
      r.track = t;
      r.preview = t.preview;
      r.clipStart = null;
      setTrack(t);
      setYear(undefined);
      setAnswer(null);
      setClip(null);
      setRound((n) => n + 1);
      r.played.add(t.id);
      const past: PastSong = { artist: t.artists.join(', '), lang: t.lang, title: t.title, rank: t.rank, streams: t.streams };
      r.recent = [past, ...r.recent].slice(0, 100);
      void t.streamsCheck?.then(() => { past.streams = t.streams; }); // o total pode chegar já com a música a tocar
      store.set('played', [...r.played].slice(-3000));
      if (r.category) void r.category.answer(t, ctx()); // adianta pedidos (ex.: grupo ou solo)
      setPhase('ready');
      await playClip();
      prefetch();
    } catch (e) {
      if (id !== r.loadId) return;
      r.spinId++;
      setSpinning(false);
      if (!r.track) clearCategory();
      setPhase(r.track ? 'ready' : 'idle');
      setStatus(message(e), 'error');
    }
  }

  async function reveal() {
    const t = r.track;
    if (!t || r.revealed || r.phase === 'loading') return;
    r.revealed = true;
    setRevealed(true);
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
        id: t.id, title: t.title, artist: t.artists.join(', '), year: y, image: t.image, link: t.link, lang: t.lang, cat: cat?.key, rank: t.rank, streams: t.streams,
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

  const actions = {
    play() {
      player.unlock();
      if (!r.track) return void nextTrack();
      if (r.phase === 'playing' || r.phase === 'buffering') return stopClip();
      void playClip();
    },
    replay() {
      player.unlock();
      if (r.track) void playClip();
    },
    next() {
      player.unlock();
      void nextTrack();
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
        clearCategory();
        setPhase(r.track ? 'ready' : 'idle');
      }
      stopClip();
      setRound(0);
    },
  };

  return { phase, track, revealed, year, round, front, answer, clip, spinning, history, actions };
}
