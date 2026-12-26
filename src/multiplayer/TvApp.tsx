// Página da TV (/tv). Cabe toda no ecrã, sem scroll (o comando da TV mal deixa fazer scroll):
// carta e controlos ao centro, músicas já tocadas numa coluna estreita à direita.
// As definições vêm da sessão no Firebase e quem as muda é o anfitrião, no telemóvel.
// Em /host (HostApp) não há TV: isto corre no telemóvel do anfitrião e desenha-se dentro do PlayerApp.
// Ao revelar mostra "Results are in!" com o quadro de cada jogador e, logo a seguir, a resposta certa por baixo.
import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { type Announce, useGame } from '../hooks/useGame';
import { useStatus } from '../hooks/useStatus';
import { useShortcuts } from '../hooks/useShortcuts';
import { loadSettings } from '../hooks/useSettings';
import type { ArtistRef, Track } from '../types';
import { player } from '../services/AudioPlayer';
import { whisper } from '../services/WhisperService';
import { Card } from '../components/Card';
import { Controls } from '../components/Controls';
import { Progress } from '../components/Progress';
import { History } from '../components/History';
import { CheckIcon } from '../components/icons';
import { publicCategory, roundWinners, writtenWinners } from './roundCategory';
import { Results, type Solution, partyOutcome } from './Results';
import { type Player, nextHost, sortPlayers } from './players';
import { PlayerName } from './PlayerName';
import { GameOver, Leaderboard } from './Leaderboard';
import PlayerApp from './PlayerApp';
import { Countdown, TeamList, TimeBar, WedgePie } from './PartyBits';
import { WedgeAward } from './WedgeAward';
import { CategoryDraw, drawMs } from './CategoryDraw';
import { BOARD, type Challenge, type Help, RANDOM_ARTIST, type Positions, type Turn, WALK_MS, afterRolls, canAnswer, hasWon, helpFor, limitOf, movesFor, partyResult, teamsFor } from './party';
import { BONUS_TEXT, PartyBoard, turnText } from './PartyBoard';
import { Die, FlyingDie } from './Die';
import { pick, randInt, sleep } from '../lib/util';
import { PARTY_TONES } from '../categories/sides';
import { toneVar } from '../theme/colors';
import {
  DIE, type RoundInfo, type Session, awardPoints, awardWedge, createSession, endSession, joinUrl, lockRound, offerHum, onCommand, remoteHeard, removePlayer, resetGame, openQuestion, openRolls, setDraw, setRoll, squareKey,
  revealRound, setHost, setState, setTurn, startRound, watchSession,
} from './session';

const EMPTY_GRACE_MS = 60_000;
const HOST_GRACE_MS = 30_000; // anfitrião desligado: tempo para voltar antes de passar o papel a outro
const AWAY_MS = 10 * 60_000; // jogador desligado: tempo para voltar antes de sair da lista (os pontos ficam guardados)
const TURN_AWAY_MS = 15_000; // Party: quem ia escolher o artista desligou-se; tempo para voltar antes de seguir sem ele
const ROLL_WAIT_MS = 15_000; // Party: quem não lançar o dado ou não escolher a casa neste tempo, fá-lo a TV por ele
const noBlock = () => false; // fora do componente, para o History com memo não se redesenhar
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** QR, endereço e código para entrar na sessão. */
function JoinInfo({ code }: { code: string }) {
  const [qr, setQr] = useState('');
  useEffect(() => { void QRCode.toDataURL(joinUrl(code), { margin: 1, width: 360 }).then(setQr); }, [code]);
  return (
    <div className="tv-join">
      {qr && <img className="tv-qr" src={qr} alt={`QR para entrar: ${joinUrl(code)}`} />}
      <div>
        <p>Lê o QR com a câmara do telemóvel ou abre</p>
        <p className="tv-url">{joinUrl(code).replace(/^https?:\/\//, '').replace(/\/[^/]*$/, '')}</p>
        <p>e escreve o código</p>
        <p className="tv-code">{code}</p>
      </div>
    </div>
  );
}

/** Mantém o ecrã ligado: se o telemóvel que faz de TV bloquear, o jogo para para todos. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let stopped = false;
    // O browser larga-o sempre que a página se esconde.
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((l) => { if (stopped) void l.release(); else lock = l; }, () => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { stopped = true; document.removeEventListener('visibilitychange', ask); void lock?.release(); };
  }, [on]);
}

function Lobby({ code, players, host, sound, onSound, error }: {
  code?: string; players: [string, Player][]; host?: string; sound: boolean; onSound: () => void; error: string;
}) {
  const hostName = players.find(([id]) => id === host)?.[1].name;
  return (
    <section className="tv-lobby">
      {error ? <p className="status error">{error}</p> : !code ? <p>A criar a sessão…</p> : (
        <>
          <JoinInfo code={code} />
          <p className="big-count">{!players.length ? 'À espera de jogadores…' : `${players.length} ${players.length === 1 ? 'jogador' : 'jogadores'}`}</p>
          <ul className="player-names">{players.map(([id, p]) => <li key={id}><PlayerName id={id} player={p} host={id === host} /></li>)}</ul>
          <p className="hint">{hostName ? `${hostName} escolhe as definições e começa o jogo no telemóvel.` : 'O primeiro a entrar é o anfitrião.'}</p>
          {/* O browser só deixa tocar som depois de um clique ou tecla nesta página. */}
          <button type="button" className={`btn ${sound ? 'btn-outline' : 'btn-green'}`} autoFocus onClick={onSound}>
            {sound ? <><CheckIcon />Som ativado</> : 'Carrega OK no comando para ativar o som'}
          </button>
        </>
      )}
    </section>
  );
}

/** Modo Party, entre perguntas: o tabuleiro e, ao lado, o que está a acontecer. */
function TurnScreen({ turn, players, wedges, pos, status }: { turn: Turn; players: [string, Player][]; wedges: Session['wedges']; pos?: Positions; status: string }) {
  const { player, rolls } = turn;
  return (
    <section className="tv-turn" role="status">
      <div className="board-stage">
        <PartyBoard rolls={rolls} pos={pos} players={players} playing={rolls ? Object.keys(rolls) : turn.tone && player ? [player] : []} wedges={turn.tone && player ? wedges?.[player] : undefined} />
        {rolls && <div className="flying-dice">
          {players.map(([id, p]) => {
            const roll = rolls[id];
            return roll?.moves && roll.die && <FlyingDie key={`${id}:${roll.n}`} value={roll.die} id={id} name={p.name} />;
          })}
        </div>}
      </div>
      <div className="turn-info">
        <p className="tv-gameover-kicker">Ronda {turn.n}{turn.teams ? ' · em equipa' : ''}</p>
        <h1>{turnText(turn, players)}</h1>
        {rolls && (
          <ul className="roll-list">
            {players.filter(([id]) => rolls[id]).map(([id, p]) => <li key={id}><Die key={rolls[id].n} value={rolls[id].die} /><span>{p.name}</span>{rolls[id].bonus && <small>{BONUS_TEXT[rolls[id].bonus!]}</small>}</li>)}
          </ul>
        )}
        {turn.tone && player && <WedgePie wedges={wedges?.[player]} />}
        {turn.teams && <TeamList teams={turn.teams} players={players} />}
        {status && <p>{status}</p>}
        {turn.failed && !turn.artist && player && <p className="status error">Não consegui fazer uma pergunta sobre {turn.failed}. Escolhe outro artista.</p>}
      </div>
    </section>
  );
}

/** O que o modo Party junta à ronda ao revelar. */
function partyPatch(round: RoundInfo, right: string[], answers: Session['answers'] = {}, players: [string, Player][]): Partial<RoundInfo> {
  const at = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, a.at]));
  const others = players.filter(([id, p]) => id !== round.player && (!p.offline || answers[id]?.round === round.n)).map(([id]) => id);
  const { points, wedge, rollers } = partyResult({ right, at, speed: round.cat?.speed, teams: round.teams, hummer: round.hummer, challenger: round.player, others });
  return { points, wedge: round.owned ? {} : Object.fromEntries(wedge.map((id) => [id, true as const])), rollers: round.owned ? [] : rollers };
}

/** `phoneName`: sem TV; é este telemóvel que faz de TV e este é o nome de quem joga nele. */
export default function TvApp({ phoneName }: { phoneName?: string }) {
  const phone = phoneName !== undefined;
  useWakeLock(phone);
  const [status, setStatus] = useStatus();
  const [code, setCode] = useState<string>();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [sound, setSound] = useState(false);
  const [results, setResults] = useState(false);
  const openedAt = useRef(0); // Party: quando abriram as respostas
  const [gen, setGen] = useState(0); // sobe quando a sessão acaba, para criar outra

  // A pergunta da letra precisa do Whisper, que na Google TV (TV Bro, sem WebGPU) é lento demais:
  // quem ouve o excerto é o telemóvel do anfitrião. Fica antes do useGame, que pede a primeira música logo.
  const codeRef = useRef<string | undefined>(undefined);
  codeRef.current = code;
  // Efeito declarado antes do useGame: os efeitos correm por ordem, por isso já vale para a primeira música.
  useEffect(() => {
    if (phone) return; // já é o telemóvel do anfitrião
    whisper.useRemote(async (url, lang) => {
      for (let i = 0; i < 240 && !codeRef.current; i++) await new Promise((r) => setTimeout(r, 500)); // a sessão ainda a nascer
      return codeRef.current ? remoteHeard(codeRef.current, url, lang) : null;
    });
    return () => whisper.useRemote(null);
  }, [phone]);

  const saved = JSON.stringify(session?.settings ?? null);
  const settings = useMemo(() => (session?.settings ? loadSettings(session.settings) : loadSettings()), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const announce: Announce = async (cats, cat, spin) => {
    if (!code) return;
    void setDraw(code, { cats: cats.map((c) => ({ key: c.key, name: c.name, color: c.color })), i: cats.indexOf(cat), spin });
    await sleep(drawMs(spin));
  };
  const game = useGame(settings, setStatus, announce);
  const gameRef = useRef(game);
  gameRef.current = game;

  useEffect(() => { createSession(loadSettings()).then(setCode, (e) => setError(message(e))); }, [gen]);
  useEffect(() => (code ? watchSession(code, setSession) : undefined), [code]);

  const players = sortPlayers(session?.players);
  const party = settings.mode === 'party';

  // OK: acabam as respostas, a carta vira e aparece "Results are in!" com a resposta certa. Outro OK fecha.
  const resultsRef = useRef(false);
  function reveal() {
    const g = gameRef.current;
    if (code && sessionRef.current?.state === 'ended') { void setState(code, 'lobby'); return; } // fecha a classificação final
    if (resultsRef.current) {
      resultsRef.current = false;
      setResults(false);
      return;
    }
    if (!g.track || g.revealed || g.phase === 'loading' || !code) return;
    resultsRef.current = true;
    setResults(true);
    void lockRound(code);
    g.actions.reveal();
  }
  /** Modo Party: prepara a pergunta seguinte, com categoria e artista ao acaso. */
  function startQuestion(n: number) {
    const teams = teamsFor(n, players);
    const hummer = teams ? pick(Object.keys(teams)) : undefined; // se sair o cantarolar
    void prepare({ n, player: hummer, teams }, null);
  }
  const isOn = (id: string) => { const p = sessionRef.current?.players?.[id]; return !!p && !p.offline; };
  /** Modo Party: joga o primeiro dos que estão em queijinhos; sem nenhum, segue uma pergunta normal. */
  function nextChallenge(n: number, queue: Challenge[] = []) {
    const [first, ...rest] = queue.filter((c) => isOn(c.player));
    if (first) void setTurn(code!, { n, ...first, queue: rest });
    else startQuestion(n);
  }

  /** Próxima música; no modo Party, antes dela quem acertou lança o dado. */
  function next() {
    const s = sessionRef.current;
    if (!party) { void game.actions.next(); return; }
    if (!code || s?.state !== 'playing' || s.turn?.artist || game.phase === 'loading') return;
    if (s.turn) { // o anfitrião não esperou por quem ia jogar
      if (s.turn.rolls) {
        // Acelera a jogada como o temporizador, sem saltar o movimento obrigatório.
        const waiting = Object.entries(s.turn.rolls).filter(([, roll]) => !roll.done);
        if (waiting.length) waiting.forEach(([id]) => play(id));
        else endRolls();
      } else nextChallenge(s.turn.n, s.turn.queue);
      return;
    }
    game.actions.stop();
    resultsRef.current = false;
    setResults(false);
    if (awardPrevious()) { endGame(); return; }
    const n = game.round + 1;
    const rollers = (s.round?.rollers ?? []).filter(isOn);
    if (!rollers.length) { nextChallenge(n, s.round?.queue); return; }
    const rolls = Object.fromEntries(rollers.map((id) => [id, { n: 0 }]));
    void openRolls(code, { n, rolls, queue: s.round?.queue });
  }
  /** Já todos andaram: quem está num queijinho joga por ele, à vez, pela ordem de quem acertou primeiro. */
  function endRolls() {
    const s = sessionRef.current;
    if (!s?.turn?.rolls) return;
    nextChallenge(s.turn.n, afterRolls(s.turn, s.round?.rollers, s.pos, s.wedges));
  }
  const begin = () => { if (party) startQuestion(1); else next(); };
  const actions = { ...game.actions, reveal, next, begin };
  useShortcuts(actions);

  // Comandos do anfitrião (só o anfitrião pode escrevê-los: database.rules.json).
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  useEffect(() => (code ? onCommand(code, (action) => {
    if (action === 'start') {
      actionsRef.current.newGame();
      void resetGame(code);
      void setState(code, 'playing');
      actionsRef.current.begin();
    } else if (action === 'end') endGame();
    else if (action in actionsRef.current) actionsRef.current[action as 'play' | 'reveal' | 'next' | 'replay']();
  }) : undefined), [code]);

  // Anfitrião: o primeiro a entrar. Se sair, passa logo a outro; se se desligar, só passado HOST_GRACE_MS.
  const heir = session ? nextHost(players, session.host) : null;
  useEffect(() => {
    if (!code || !heir) return;
    const timer = window.setTimeout(() => { setHost(code, heir.id).catch(() => {}); }, heir.now ? 0 : HOST_GRACE_MS);
    return () => clearTimeout(timer);
  }, [code, heir?.id, heir?.now]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quem se desligou há muito tempo sai da lista. Um temporizador por jogador, para um não reiniciar o dos outros.
  const away = useRef(new Map<string, number>());
  const offlineIds = players.filter(([, p]) => p.offline).map(([id]) => id).join(',');
  useEffect(() => {
    if (!code) return;
    const now = new Set(offlineIds.split(',').filter(Boolean));
    for (const [id, timer] of away.current) if (!now.has(id)) { clearTimeout(timer); away.current.delete(id); }
    for (const id of now) {
      if (!away.current.has(id)) away.current.set(id, window.setTimeout(() => { away.current.delete(id); void removePlayer(code, id); }, AWAY_MS));
    }
  }, [code, offlineIds]);

  // Sessão que já teve jogadores e ficou sem nenhum: apaga-a e mostra outro código.
  const hadPlayers = useRef(false);
  useEffect(() => {
    if (!code || !session) return;
    if (players.length) { hadPlayers.current = true; return; }
    if (!hadPlayers.current) return;
    const timer = window.setTimeout(() => {
      hadPlayers.current = false;
      setCode(undefined);
      setSession(null);
      endSession(code).then(() => setGen((g) => g + 1), (e) => setError(message(e)));
    }, EMPTY_GRACE_MS);
    return () => clearTimeout(timer);
  }, [code, players.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pontos da ronda que acabou: dados quando começa a seguinte (até lá ainda se pode votar).
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const awarded = useRef(0);
  /** Devolve true se alguém completou os queijinhos (modo Party). */
  function awardPrevious(): boolean {
    const s = sessionRef.current;
    const prev = s?.round;
    if (!code || !prev?.revealed || awarded.current >= prev.n) return false;
    awarded.current = prev.n; // uma vez por ronda (o StrictMode corre os efeitos duas vezes)
    if (!prev.limit) {
      void awardPoints(code, Object.fromEntries(roundWinners(prev, s?.answers, s?.votes).map((id) => [id, 1])));
      return false;
    }
    void awardPoints(code, prev.points ?? {});
    const tone = PARTY_TONES.find((t) => toneVar(t) === prev.cat?.color);
    const winners = Object.keys(prev.wedge ?? {});
    if (!tone) return false;
    void awardWedge(code, winners, tone);
    return winners.some((id) => hasWon({ ...s?.wedges?.[id], [tone]: true }));
  }

  /** O anfitrião terminou: conta a ronda atual (se já foi revelada) e mostra a classificação final. */
  function endGame() {
    if (!code || sessionRef.current?.state !== 'playing') return;
    gameRef.current.actions.newGame();
    awardPrevious();
    void setState(code, 'ended');
  }

  // Nova ronda: a categoria já ficou escolhida antes de o número da ronda subir (useGame).
  useEffect(() => {
    resultsRef.current = false;
    setResults(false);
    awardPrevious();
    if (!game.round) awarded.current = 0; // jogo novo: as rondas voltam a contar do 1
    if (!code || !game.round) return;
    const cat = game.front && !game.front.rolling ? publicCategory(game.front.cat) : null;
    const turn = sessionRef.current?.turn;
    if (!party || !turn) { void startRound(code, { n: game.round, cat, revealed: false }); return; }
    // Party: durante o "3, 2, 1" os telemóveis só sabem a categoria; a pergunta e as opções seguem quando acabar.
    void startRound(code, {
      n: game.round, cat: cat && { name: cat.name, color: cat.color, ask: '', speed: cat.speed }, revealed: false,
      owned: !!turn.tone && !!sessionRef.current?.wedges?.[turn.player!]?.[turn.tone],
      countdown: true, limit: limitOf(game.front?.cat ?? null), player: turn.tone ? turn.player : undefined, teams: turn.teams, queue: turn.queue,
      hummer: game.front?.cat.hum ? turn.player : undefined,
    }, turn.tone && turn.artistId ? { id: turn.artistId, name: turn.artist! } : undefined);
  }, [code, game.round]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Modo Party ----------

  // Acabou o "3, 2, 1": segue a pergunta com as opções, para todos ao mesmo tempo.
  useEffect(() => {
    if (!code || !party || !game.round || game.countdown || !sessionRef.current?.round?.countdown) return;
    openedAt.current = Date.now();
    const cat = game.front ? publicCategory(game.front.cat) : null;
    const { helps, round: r } = sessionRef.current;
    const helped = Object.keys(helps ?? {}).filter((id) => isOn(id) && canAnswer(r!, id));
    const peeked = helped.length ? game.actions.peek() : Promise.resolve(null);
    void peeked.catch(() => null).then((p) => {
      const help = p ? helped.map((id): [string, Help | null] => [id, helpFor(cat, p.answer, p.correct)]).filter((h): h is [string, Help] => !!h[1]) : [];
      void openQuestion(code, cat, Object.fromEntries(help));
    });
  }, [code, game.countdown]); // eslint-disable-line react-hooks/exhaustive-deps

  const turn = session?.state === 'playing' ? session.turn : null;
  const pickId = session?.pick?.id;
  const picking = useRef(false);
  const prepareId = useRef(0); // só a última conta: o jogo pode acabar e recomeçar durante o sorteio
  /** Procura a música e começa a ronda. Sem `choice`, o artista é ao acaso. */
  async function prepare(t: Turn, choice: ArtistRef | null) {
    if (!code) return;
    const id = ++prepareId.current;
    picking.current = true;
    void setTurn(code, { ...t, artist: choice?.name ?? RANDOM_ARTIST, artistId: choice?.id, failed: undefined });
    // Cantarolar só em equipa: quem cantarola fá-lo para a sua.
    const hum = !t.teams ? undefined : (song: Track, left: number) => {
      setStatus(`${sessionRef.current?.players?.[t.player!]?.name ?? 'Um jogador'} está a ver no telemóvel a música que vai cantarolar…`);
      return offerHum(code, { title: song.title, left }).finally(() => setStatus(''));
    };
    const ok = await game.actions.next({ artist: choice ?? undefined, tone: t.tone, hum });
    if (id !== prepareId.current) return;
    picking.current = false;
    const now = sessionRef.current;
    if (!ok && now?.state === 'playing' && now.turn?.artist) void setTurn(code, { ...t, player: choice ? t.player : undefined, failed: choice?.name ?? RANDOM_ARTIST });
  }
  // Quem está no queijinho escolheu o artista. Um repetido não vale (o telemóvel também não o deixa escolher).
  useEffect(() => {
    const choice = session?.pick;
    if (!code || !party || !turn?.tone || turn.artist || !choice || picking.current) return;
    if (session?.used?.[choice.id]) void setTurn(code, turn);
    else void prepare(turn, choice);
  }, [code, party, pickId, turn?.player, turn?.artist]); // eslint-disable-line react-hooks/exhaustive-deps

  // Os dados: cada telemóvel pede para lançar o seu, o número sai aqui e ele escolhe a casa.
  const rolls = turn?.rolls;
  const handled = useRef(new Set<string>()); // cada pedido só conta uma vez
  /** Lança o dado de um jogador ou, se já o lançou, anda para a casa (sem `square`, a primeira das possíveis). */
  function play(id: string, square?: number) {
    const s = sessionRef.current;
    const mine = s?.turn?.rolls?.[id];
    const key = `${s?.turn?.n}:${id}:${mine?.n}:${!!mine?.moves}`;
    if (!code || !mine || mine.done || handled.current.has(key)) return;
    if (!mine.moves) {
      handled.current.add(key);
      const die = randInt(1, 6);
      void setRoll(code, id, { n: mine.n + 1, die, moves: movesFor(s?.pos?.[id], die, s?.wedges?.[id]) });
      return;
    }
    const to = square ?? mine.moves[0];
    if (!mine.moves.includes(to)) return;
    handled.current.add(key);
    void setRoll(code, id, { n: mine.n, die: mine.die, done: !BOARD[to].dice, bonus: BOARD[to].bonus }, to);
  }
  const asked = rolls ? JSON.stringify(Object.keys(rolls).map((id) => [id, session?.votes?.[id] ?? null])) : '';
  useEffect(() => {
    for (const id of Object.keys(rolls ?? {})) {
      const vote = session?.votes?.[id];
      const moves = rolls![id].moves;
      const square = moves?.find((i) => vote?.[squareKey(i)]);
      if (moves ? square != null : vote?.[DIE]) play(id, square);
    }
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const rollsKey = JSON.stringify(rolls ?? null);
  useEffect(() => {
    if (!rolls) { handled.current.clear(); return; }
    const waiting = Object.keys(rolls).filter((id) => !rolls[id].done);
    const moved = Object.values(rolls).some((x) => x.die);
    const timer = window.setTimeout(() => (waiting.length ? waiting.forEach((id) => play(id)) : endRolls()), waiting.length ? ROLL_WAIT_MS : moved ? WALK_MS : 0);
    return () => clearTimeout(timer);
  }, [rollsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quem ia escolher o artista saiu ou desligou-se: joga o seguinte.
  const turnPlayer = turn?.player ? session?.players?.[turn.player] : undefined; // ligado = sem `offline`
  const turnAway = !!turn?.tone && !turn.artist && (!turnPlayer || !!turnPlayer.offline);
  useEffect(() => {
    if (!turn || !turnAway) return;
    const timer = window.setTimeout(() => nextChallenge(turn.n, turn.queue), TURN_AWAY_MS);
    return () => clearTimeout(timer);
  }, [turnAway, turn?.player]); // eslint-disable-line react-hooks/exhaustive-deps

  // Party, a letra: quem acertou por escrito conta logo; os outros dependem dos votos, que ainda podem mudar.
  const votesKey = JSON.stringify(session?.votes ?? null);
  const writing = party && !!session?.round?.revealed && !!session.round.cat?.lyric && !turn;
  useEffect(() => {
    const s = sessionRef.current;
    if (!code || !writing || !s?.round) return;
    const won = writtenWinners(s.round, s.answers, s.votes);
    void revealRound(code, { ...partyPatch(s.round, won, s.answers, players), won: Object.fromEntries(won.map((id) => [id, true as const])) });
  }, [code, writing, votesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const answerText = game.answer?.answer;
  useEffect(() => {
    const t = game.track;
    if (!code || !game.round || !game.revealed || game.year === undefined || !t || answerText === '…') return;
    // Quem respondeu por escrito ou a desenhar: os outros votam nessas respostas.
    const s = sessionRef.current;
    const answeredIds = Object.entries(s?.answers ?? {})
      .filter(([, a]) => a.round === game.round && (a.text || a.drawing))
      .map(([id]) => [id, true] as const);
    const correct = game.answer?.correct ?? null;
    const cat = s?.round?.cat ?? null;
    const won = cat?.options ? roundWinners({ revealed: true, n: game.round, answer: answerText, correct, cat }, s?.answers) : [];
    void revealRound(code, {
      ...(s?.round?.limit ? partyPatch(s.round, won, s.answers, players) : {}),
      won: won.length ? Object.fromEntries(won.map((id) => [id, true as const])) : null,
      revealed: true, answer: answerText ?? null, correct, year: game.year, title: t.title, artist: t.artists.join(', '),
      answered: answeredIds.length ? Object.fromEntries(answeredIds) : null,
    });
  }, [code, game.round, game.revealed, game.year, answerText]); // eslint-disable-line react-hooks/exhaustive-deps

  const round = game.round && session?.round?.n === game.round ? session.round : undefined;
  const answers = session?.answers ?? {};
  // Classificação: pontos guardados + os desta ronda enquanto se vota (ainda podem mudar).
  const pending = new Set(round && awarded.current < round.n ? (round.limit ? Object.keys(round.points ?? {}) : roundWinners(round, answers, session?.votes)) : []);
  const board = players.map(([id, p]) => ({
    id, name: p.name, offline: p.offline,
    score: (session?.scores?.[id] ?? 0) + (pending.has(id) ? round?.limit ? round.points?.[id] ?? 0 : 1 : 0),
    ...(party ? { wedges: session?.wedges?.[id] ?? {} } : {}),
  }));
  const hasAnswered = (id: string) => !!round && answers[id]?.round === round.n;
  // Não se espera por quem está desligado nem por quem não responde nesta ronda (a cantarolar).
  const guessers = players.filter(([id]) => !round || canAnswer(round, id));
  const playing = guessers.filter(([id, p]) => !p.offline || hasAnswered(id));
  const answered = guessers.filter(([id]) => hasAnswered(id)).length;
  // Party: a ronda fecha sozinha quando acaba o tempo ou quando já responderam todos os que estão ligados.
  const open = !!round?.limit && !round.countdown && !round.locked && !round.revealed;
  const everyone = playing.length > 0 && answered === playing.length;
  useEffect(() => {
    if (!open || !round) return;
    const close = () => { if (!gameRef.current.revealed) reveal(); };
    const timer = window.setTimeout(close, everyone ? 700 : round.limit! * 1000 - (Date.now() - openedAt.current));
    return () => clearTimeout(timer);
  }, [open, round?.n, everyone]); // eslint-disable-line react-hooks/exhaustive-deps
  const ended = session?.state === 'ended';
  const draw = session?.state === 'playing' ? session.draw : null;
  const lobby = !ended && session?.state !== 'playing';
  const solution: Solution | undefined = game.revealed && game.year !== undefined && game.track && answerText !== '…'
    ? {
      year: game.year, artist: game.track.artists.join(', '), title: game.track.title,
      category: game.answer
        ? { name: game.answer.name, color: game.answer.color, answer: game.answer.answer, correct: game.answer.correct }
        : undefined,
    }
    : undefined;

  const missing = playing.filter(([id]) => !hasAnswered(id)).map(([, p]) => p.name);
  if (phone) {
    if (!code) return <div className="player-app"><p className={error ? 'status error' : 'player-wait'} role="status">{error || 'A criar o jogo…'}</p></div>;
    return (
      <PlayerApp key={code} initialCode={code} tv={{
        name: phoneName,
        join: <JoinInfo code={code} />,
        now: (
          <div className={`phone-now${game.phase === 'playing' ? ' is-playing' : ''}`}>
            {!!game.round && !turn && !draw && <Progress clip={game.clip} playing={game.phase === 'playing'} defaultMs={settings.duration * 1000} />}
            {round && !turn && !draw && !round.revealed && !round.countdown && (
              <p className="phone-answers"><b>{missing.length ? `Respostas: ${answered}/${playing.length}` : 'Já responderam todos!'}</b>{missing.length > 0 && missing.length <= 3 && ` · falta ${missing.join(', ')}`}</p>
            )}
            {status.text && <p className={`status${status.kind === 'error' ? ' error' : ''}`} role="status">{status.text}</p>}
          </div>
        ),
        gameOver: <GameOver rows={board} phone />,
        onLeave: () => {
          setCode(undefined); // deixa de seguir a sessão, senão repunha-a
          setSession(null);
          void endSession(code).finally(() => location.assign('/'));
        },
      }} />
    );
  }

  return (
    <div className="tv" style={game.front && !game.front.rolling ? { '--tint': game.front.cat.color } as React.CSSProperties : undefined}>
      <aside className="tv-left"><Leaderboard rows={board} /></aside>
      <main className="tv-main">
        <header className="tv-top">
          <span className="brand-name">B-<b>Side</b></span>
          <span className="tv-round">Ronda {game.round}{party && game.round > 0 && game.track && ` · ${game.track.artists[0]}`}{round?.player && ` · Queijinho de ${session?.players?.[round.player]?.name}`}</span>
          <span className="pill">{code ?? '…'} · {players.length} {players.length === 1 ? 'jogador' : 'jogadores'}</span>
        </header>
        <section className={`tv-stage${game.phase === 'playing' ? ' is-playing' : ''}`}>
          {round?.teams && <TeamList teams={round.teams} players={players} />}
          <Card {...game} front={game.front && game.countdown ? { cat: { ...game.front.cat, ask: '', options: undefined, lyric: undefined }, rolling: false } : game.front} onReveal={reveal} />
          {open && round && <TimeBar key={round.n} seconds={round.limit!} />}
          <Progress clip={game.clip} playing={game.phase === 'playing'} defaultMs={settings.duration * 1000} />
          <Controls phase={game.phase} hasTrack={!!game.track} revealed={game.revealed}
            onPlay={actions.play} onReplay={actions.replay} onNext={next} onReveal={reveal} />
          {round && !round.revealed && !round.countdown && (
            <p className="tv-progress">
              <b>{answered === playing.length && answered > 0 ? 'Já responderam todos!' : `Respostas: ${answered}/${playing.length}`}</b>
              {guessers.map(([id, p]) => <span key={id} className={`chip${hasAnswered(id) ? ' done' : ''}`}><PlayerName id={id} player={p} /></span>)}
            </p>
          )}
          <p className={`status${status.kind === 'error' ? ' error' : ''}`} role="status" aria-live="polite">{status.text}</p>
        </section>
      </main>
      <aside className="tv-side">
        <History history={game.history} onBlock={noBlock} onClear={game.actions.clearHistory} />
      </aside>
      {lobby && (
        <div className="tv-overlay">
          <Lobby code={code} players={players} host={session?.host} sound={sound} error={error}
            onSound={() => { player.unlock(); setSound(true); }} />
        </div>
      )}
      {turn && <div className="tv-overlay"><TurnScreen turn={turn} players={players} wedges={session?.wedges} pos={session?.pos} status={status.text} /></div>}
      {draw && <div className="tv-overlay"><CategoryDraw draw={draw} /></div>}
      {game.countdown && <div className="tv-overlay tv-countdown"><p>{game.front?.cat.name}{game.front?.cat.speed && ' · conta a rapidez'}</p><Countdown /></div>}
      {ended && <div className="tv-overlay"><GameOver rows={board} /></div>}
      {!lobby && !ended && results && round && !turn && !draw && (
        <div className="tv-overlay"><Results players={playing} answers={answers} round={round.n} cat={round.cat} solution={solution} votes={session?.votes} won={round.won}
          outcome={round.limit && round.revealed ? partyOutcome(round, players) : undefined} />
          <WedgeAward key={round.n} round={round} players={players} />
        </div>
      )}
    </div>
  );
}
