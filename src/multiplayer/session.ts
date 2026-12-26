// Sessões com TV e telemóveis no Firebase Realtime Database (projeto b-side-c1322, conta pessoal do Rui).
// Guarda só o necessário: a TV, as definições (o anfitrião muda-as no telemóvel), os jogadores,
// a ronda atual e as respostas dessa ronda. A sessão é apagada quando a TV se desliga (onDisconnect)
// ou quando fica sem jogadores (a TV apaga-a, ver TvApp). Quem fecha o separador fica como desligado (`offline`)
// e volta ao mesmo lugar ao reabrir a página; só sai se carregar em Sair ou se a TV desistir de esperar.
// A configuração web do Firebase não é secreta: o acesso é controlado por database.rules.json.
import {
  browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, signInAnonymously,
} from 'firebase/auth';
import {
  connectDatabaseEmulator, get, getDatabase, increment, onChildAdded, onDisconnect, onValue, push, ref, remove, serverTimestamp, set, update,
} from 'firebase/database';
import type { ArtistRef, LangKey, Settings } from '../types';
import type { RoundCategory } from './roundCategory';
import type { Player } from './players';
import { BOARD, BONUS_POINTS, type Challenge, type Help, type Positions, type Roll, type Teams, type Turn, type Wedges } from './party';
import { app, emulator } from './firebaseApp';

const auth = initializeAuth(app, { persistence: emulator ? browserSessionPersistence : [indexedDBLocalPersistence, browserLocalPersistence] });
const db = getDatabase(app);

if (emulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
}

export interface RoundInfo {
  n: number;
  cat: RoundCategory | null;
  /** "Results are in!" na TV: já não se pode responder, mas a resposta certa ainda não se vê. */
  locked?: boolean;
  revealed: boolean;
  answer?: string | null;
  /** Índice da opção certa (categorias com opções). */
  correct?: number | null;
  year?: number | null;
  title?: string;
  artist?: string;
  /** Quem respondeu por escrito/desenho (os outros votam nessas respostas depois de revelar). */
  answered?: Record<string, true> | null;
  /** Quem ganhou o ponto, nas categorias com opções (os telemóveis não veem as respostas dos outros). */
  won?: Record<string, true> | null;
  // ---------- Modo Party ----------
  /** Quem joga por um queijinho nesta ronda. */
  player?: string;
  /** Quem acertou e lança o dado, pela ordem de quem foi mais rápido. */
  rollers?: string[];
  /** Numa pergunta de queijinho: os outros que também estão em queijinhos, para jogarem a seguir. */
  queue?: Challenge[];
  /** O jogador já tinha este queijinho: joga na mesma, mas só por pontos. */
  owned?: boolean;
  /** Ajudas gastas nesta pergunta. */
  help?: Record<string, Help>;
  /** Quem cantarola nesta ronda (não responde). */
  hummer?: string;
  teams?: Teams | null;
  /** "3, 2, 1": as opções ainda não foram enviadas. */
  countdown?: boolean | null;
  /** Segundos para responder. */
  limit?: number;
  points?: Record<string, number> | null;
  /** Quem ganhou o queijinho desta cor. */
  wedge?: Record<string, true> | null;
}

/** `choice`: índice da opção escolhida, nas categorias com opções (aí não há quadro). */
/** `at`: hora do servidor, para o modo Party saber quem foi mais rápido. */
export interface Answer { round: number; text?: string; drawing?: string; choice?: number; at?: number }

/** O sorteio da categoria a passar em todos os ecrãs: as fatias da roleta e a que saiu. `spin`: false se foi o anfitrião a escolhê-la. */
export interface Draw { cats: { key: string; name: string; color: string }[]; i: number; spin: boolean }

export interface Session {
  tv: string;
  /** 'ended': o anfitrião terminou o jogo; a TV mostra a classificação final até carregarem OK. */
  state: 'lobby' | 'playing' | 'ended';
  host?: string;
  /** Sem listas vazias: o Firebase não as guarda. Ler sempre com loadSettings. */
  settings?: Partial<Settings>;
  players?: Record<string, Player>;
  round?: RoundInfo;
  /** Só enquanto dura o sorteio, antes de a ronda começar. */
  draw?: Draw | null;
  answers?: Record<string, Answer>;
  /** Pontos de cada jogador (só a TV escreve). Sem entrada = 0. */
  scores?: Record<string, number>;
  /** Modo Party: o que se passa entre duas perguntas (null durante a pergunta), a escolha do artista, os queijinhos e os peões. */
  turn?: Turn | null;
  pick?: ArtistRef | null;
  wedges?: Record<string, Wedges>;
  pos?: Positions;
  /** Artistas já escolhidos nos queijinhos deste jogo (id -> nome): não se repetem. */
  used?: Record<string, string>;
  /** Quem tem uma ajuda guardada. */
  helps?: Record<string, true>;
  hum?: Hum | null;
  /** votes[quemVota][emQuem] = true (aprova) / false (rejeita), da ronda atual. */
  votes?: Record<string, Record<string, boolean>>;
  /** Excertos que a TV pede ao telemóvel do anfitrião para ouvir com o Whisper (pergunta da letra). */
  lyricJobs?: Record<string, LyricJob>;
  /** heard[pedido] = palavras ouvidas separadas por espaços ('' = não ouviu o suficiente). */
  heard?: Record<string, string>;
}

/**
 * Modo Party: a música a cantarolar. Só o telemóvel de quem cantarola a lê (watchHum), até a ronda acabar.
 * `left`: trocas que restam; `ok`: a resposta do jogador (false = quer outra).
 */
export interface Hum { title: string; left: number; ok?: boolean }

export interface LyricJob { preview: string; lang?: LangKey }

/** O "jogador" que recebe os pedidos para lançar o dado. */
export const DIE = 'dado';
/** O mesmo, para escolher a casa. */
export const squareKey = (square: number) => `casa${square}`;

export type Command = 'start' | 'play' | 'reveal' | 'next' | 'replay' | 'end';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O e 1/I, que se confundem
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
export const isCode = (s: string) => /^[A-Z0-9]{4}$/.test(s);
export const joinUrl = (code: string) => `${location.origin}/j/${code}${emulator ? '?emulator' : ''}`;

const at = (code: string, path = '') => ref(db, `sessions/${code}${path && `/${path}`}`);

let uid: Promise<string> | null = null;
/** Login anónimo: cada browser fica com um id que se mantém se recarregares a página. */
export const signIn = () => (uid ??= signInAnonymously(auth).then((c) => c.user.uid));

// ---------- TV ----------

/** O Firebase não aceita `undefined`. */
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

let created: Promise<string> | null = null;
/** Cria a sessão da TV (uma de cada vez, mesmo com o StrictMode a correr os efeitos duas vezes). */
export function createSession(settings: Settings) {
  return (created ??= (async () => {
    const tv = await signIn();
    for (let i = 0; i < 10; i++) {
      const code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
      if ((await get(at(code, 'tv'))).exists()) continue;
      await set(at(code), { tv, state: 'lobby', settings: plain(settings) });
      await onDisconnect(at(code)).remove();
      return code;
    }
    throw new Error('Não consegui criar a sessão. Recarrega a página.');
  })());
}

/** Apaga a sessão; a próxima chamada a createSession cria outra, com outro código. */
export async function endSession(code: string) {
  created = null;
  await onDisconnect(at(code)).cancel();
  await remove(at(code));
}

/**
 * Segue a sessão. Se a rede da TV falhar por momentos, o servidor apaga a sessão (onDisconnect):
 * quando a ligação volta, a TV repõe-na como estava, menos as respostas da ronda.
 */
export function watchSession(code: string, cb: (s: Session | null) => void) {
  let last: Session | null = null;
  return onValue(at(code), (snap) => {
    const s: Session | null = snap.val();
    // Sem `tv` também conta como apagada: no /host a TV é jogadora, e ao cair a ligação sobra só o `offline` dela.
    if (s?.tv || !last) { last = s ?? last; cb(s); return; }
    const { tv, state, host, settings, players, round, scores, turn, wedges, pos, used, helps } = last;
    void set(at(code), plain({ tv, state, host, settings, players, round, scores, turn, wedges, pos, used, helps }))
      .then(() => onDisconnect(at(code)).remove());
  });
}

/** Comandos do anfitrião: a TV executa cada um e apaga-o. */
export const onCommand = (code: string, cb: (action: Command) => void) =>
  onChildAdded(at(code, 'commands'), (snap) => {
    void remove(snap.ref);
    cb(snap.val()?.action);
  });

/** Há um só campo `host`, por isso nunca há dois anfitriões. Escrevem-no a TV e o próprio anfitrião, ao passar o papel. */
export const setHost = (code: string, host: string | null) => set(at(code, 'host'), host);
export const removePlayer = (code: string, id: string) => remove(at(code, `players/${id}`));
export const setState = (code: string, state: Session['state']) => set(at(code, 'state'), state);
/** Nova ronda: apaga as respostas e os votos da anterior, e a categoria escolhida, que só vale uma vez. */
export const startRound = (code: string, round: RoundInfo, used?: { id: number; name: string }) => update(at(code), { ...(used ? { [`used/${used.id}`]: used.name } : {}), round: plain(round), answers: null, votes: null, turn: null, pick: null, draw: null, 'settings/nextCategory': null });
/** Mostra o sorteio da categoria; acaba quando a ronda começa (ou antes, se for preciso mostrar outra coisa). */
export const setDraw = (code: string, draw: Draw) => set(at(code, 'draw'), draw);
/** Modo Party: passo entre perguntas. */
export const setTurn = (code: string, turn: Turn) => update(at(code), { turn: plain(turn), pick: null, hum: null, draw: null });
/** O dado e as casas passam a poder receber votos: é por aí que cada telemóvel lança e escolhe (ver rollDie). */
export const openRolls = (code: string, turn: Turn) => update(at(code), {
  turn: plain(turn), pick: null, hum: null, [`round/answered/${DIE}`]: true,
  ...Object.fromEntries(BOARD.map((_, i) => [`round/answered/${squareKey(i)}`, true])),
});
/** O que saiu a um jogador ou, com `square`, a casa que escolheu e o bónus que lá havia. */
export const setRoll = (code: string, id: string, roll: Roll, square?: number) => update(at(code), {
  [`turn/rolls/${id}`]: plain(roll), [`votes/${id}`]: null,
  ...(square == null ? {} : { [`pos/${id}`]: square }),
  ...(roll.bonus === 'help' ? { [`helps/${id}`]: true } : {}),
  ...(roll.bonus === 'points' ? { [`scores/${id}`]: increment(BONUS_POINTS) } : {}),
});
/** Acabou o "3, 2, 1": a pergunta, com as ajudas de quem as tinha guardadas. */
export const openQuestion = (code: string, cat: RoundCategory | null, help: Record<string, Help>) => update(at(code), {
  'round/cat': plain(cat), 'round/countdown': null, 'round/help': plain(help),
  ...Object.fromEntries(Object.keys(help).map((id) => [`helps/${id}`, null])),
});
/** Jogo novo: todos com 0 pontos e sem a ronda do jogo anterior. */
export const resetGame = (code: string) => update(at(code), { scores: null, round: null, answers: null, votes: null, turn: null, pick: null, wedges: null, pos: null, used: null, helps: null, hum: null, draw: null });
export const awardPoints = (code: string, points: Record<string, number>) =>
  update(at(code, 'scores'), Object.fromEntries(Object.entries(points).map(([u, n]) => [u, increment(n)])));
export const awardWedge = (code: string, uids: string[], tone: string) =>
  update(at(code, 'wedges'), Object.fromEntries(uids.map((u) => [`${u}/${tone}`, true])));
export const revealRound = (code: string, patch: Partial<RoundInfo>) => update(at(code, 'round'), patch);
export const lockRound = (code: string) => update(at(code, 'round'), { locked: true });

/**
 * Pede ao telemóvel do anfitrião que ouça o excerto e espera pelas palavras (null se não ouvir o suficiente
 * ou se ninguém responder a tempo). O pedido e a resposta apagam-se no fim.
 */
export async function remoteHeard(code: string, preview: string, lang?: LangKey, timeoutMs = 120_000): Promise<Set<string> | null> {
  const job = push(at(code, 'lyricJobs'));
  const id = job.key!;
  await set(job, plain({ preview, lang }));
  try {
    return await new Promise((resolve) => {
      const timer = window.setTimeout(() => { off(); resolve(null); }, timeoutMs);
      const off = onValue(at(code, `heard/${id}`), (s) => {
        if (!s.exists()) return;
        clearTimeout(timer);
        off();
        const words = String(s.val()).split(' ').filter(Boolean);
        resolve(words.length ? new Set(words) : null);
      });
    });
  } finally {
    void update(at(code), { [`lyricJobs/${id}`]: null, [`heard/${id}`]: null }).catch(() => {});
  }
}

/**
 * Modo Party: mostra a música a quem a vai cantarolar e espera pela resposta (true = fica com esta).
 * Sem resposta a tempo fica esta, para o jogo não parar; também acaba se o jogo recomeçar entretanto (apaga `hum`).
 */
export async function offerHum(code: string, hum: Hum, timeoutMs = 45_000): Promise<boolean> {
  await update(at(code), { hum, draw: null });
  return new Promise((resolve) => {
    let off = () => {};
    const done = (ok: boolean) => { clearTimeout(timer); off(); resolve(ok); };
    const timer = window.setTimeout(() => done(true), timeoutMs);
    off = onValue(at(code, 'hum'), (s) => {
      const ok = s.exists() ? (s.val() as Hum).ok : true;
      if (ok != null) window.setTimeout(() => done(ok)); // fora do callback, que pode correr antes de haver `off`
    });
  });
}

// ---------- Telemóvel ----------

let stopPresence = () => {};

export async function joinSession(code: string, name: string) {
  const me = await signIn();
  if (!(await get(at(code, 'tv'))).exists()) throw new Error(`Não há nenhuma sessão ${code}. Confirma o código.`);
  const node = at(code, `players/${me}`);
  const offline = at(code, `players/${me}/offline`);
  // Quem volta mantém a ordem de entrada.
  let joinedAt: object | number = (await get(node)).val()?.joinedAt ?? serverTimestamp();
  const add = async () => {
    await set(node, { name, joinedAt });
    await onDisconnect(offline).set(true);
  };
  await add();
  joinedAt = (await get(node)).val().joinedAt;
  stopPresence();
  const subs = [
    // Ecrã bloqueado ou rede em baixo: fica como desligado; quando a ligação volta, volta também o jogador.
    watchConnection((on) => { if (on) add().catch(() => {}); }),
    // O servidor pode dar pela queda da ligação antiga já depois de a nova estar aberta.
    onValue(offline, (s) => { if (s.val()) remove(offline).catch(() => {}); }),
  ];
  stopPresence = () => subs.forEach((off) => off());
  return me;
}

/** O meu nome nesta sessão, se já lá estou (fechei o browser a meio e voltei). */
export async function myNameIn(code: string): Promise<string | null> {
  return (await get(at(code, `players/${await signIn()}/name`))).val();
}

/** Sair de vez: deixa de contar como jogador. */
export async function leaveSession(code: string) {
  const node = at(code, `players/${await signIn()}`);
  stopPresence();
  await onDisconnect(node).cancel();
  await remove(node);
}

/** Estado da ligação deste browser ao Firebase. */
export const watchConnection = (cb: (online: boolean) => void) => onValue(ref(db, '.info/connected'), (s) => cb(!!s.val()));

/** A minha resposta (volta a aparecer se recarregar a página a meio da ronda). */
export const watchMyAnswer = (code: string, me: string, cb: (a: Answer | null) => void) =>
  onValue(at(code, `answers/${me}`), (s) => cb(s.val()));

/** O telemóvel ouve só o que precisa (não as respostas dos outros, que podem ter desenhos). */
export function watchPlayerView(code: string, cb: (s: Omit<Session, 'answers'> | null) => void) {
  const view: Partial<Session> = {};
  let exists = true;
  const emit = () => cb(exists ? { ...(view as Session) } : null);
  const subs = [
    onValue(at(code, 'tv'), (s) => { exists = s.exists(); view.tv = s.val() ?? undefined; emit(); }),
    ...(['state', 'host', 'settings', 'players', 'round', 'scores', 'lyricJobs', 'turn', 'wedges', 'pos', 'used', 'helps', 'draw'] as const).map((key) =>
      onValue(at(code, key), (s) => { (view as Record<string, unknown>)[key] = s.val() ?? undefined; emit(); })),
  ];
  return () => subs.forEach((off) => off());
}

/** Anfitrião: as palavras que o Whisper ouviu num excerto pedido pela TV ('' se não ouviu o suficiente). */
export const sendHeard = (code: string, job: string, words: Set<string> | null) =>
  set(at(code, `heard/${job}`), words ? [...words].join(' ').slice(0, 4000) : '');

/** Só o anfitrião pode (database.rules.json). */
export const setSessionSettings = (code: string, { nextCategory: _, ...settings }: Settings) =>
  update(at(code, 'settings'), plain(settings)); // sem mexer na categoria escolhida, que muda à parte
/** Categoria da próxima ronda; null = sorteada. */
export const setNextCategory = (code: string, key: string | null) => set(at(code, 'settings/nextCategory'), key);
export const sendCommand = (code: string, action: Command) => push(at(code, 'commands'), { action });
export const submitAnswer = async (code: string, answer: Answer, timed = false) =>
  set(at(code, `answers/${await signIn()}`), timed ? { ...answer, at: serverTimestamp() } : answer);
/** Modo Party: o artista que escolhi, no queijinho. */
export const pickArtist = (code: string, { id, name }: ArtistRef) => set(at(code, 'pick'), { id, name: name.slice(0, 100) });
/**
 * Modo Party: lançar o dado, quando acerto. O número sai na TV. Vai como um voto num jogador que não existe, porque os votos são o único
 * sítio em que as regras da base de dados deixam todos escrever ao mesmo tempo depois de revelar: assim não é preciso publicar outras.
 */
export const rollDie = (code: string) => castVotes(code, { [DIE]: true });
/** Modo Party: a casa para onde quero andar. */
export const chooseSquare = (code: string, square: number) => castVotes(code, { [squareKey(square)]: true });
/** Sem TV: as respostas e os votos de todos. Só depois de fechar a ronda, para não se verem antes (e os desenhos pesam). */
export function watchResults(code: string, cb: (r: Pick<Session, 'answers' | 'votes'>) => void) {
  const all: Pick<Session, 'answers' | 'votes'> = {};
  const subs = (['answers', 'votes'] as const).map((key) => onValue(at(code, key), (s) => { all[key] = s.val() ?? undefined; cb({ ...all }); }));
  return () => subs.forEach((off) => off());
}
/** Modo Party: a música que vou cantarolar. */
export const watchHum = (code: string, cb: (h: Hum | null) => void) => onValue(at(code, 'hum'), (s) => cb(s.val()));
/** Fico com esta música (true) ou quero outra (false). */
export const answerHum = (code: string, ok: boolean) => set(at(code, 'hum/ok'), ok);
/** Aprovar (true) ou rejeitar (false) as respostas de outros jogadores, de uma vez. */
export const castVotes = async (code: string, votes: Record<string, boolean>) =>
  update(at(code, `votes/${await signIn()}`), votes);
/** Os meus votos desta ronda. */
export const watchMyVotes = (code: string, me: string, cb: (v: Record<string, boolean>) => void) =>
  onValue(at(code, `votes/${me}`), (s) => cb(s.val() ?? {}));
