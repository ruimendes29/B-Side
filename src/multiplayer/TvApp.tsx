// Página da TV (/tv). Cabe toda no ecrã, sem scroll (o comando da TV mal deixa fazer scroll):
// carta e controlos ao centro, músicas já tocadas numa coluna estreita à direita.
// As definições vêm da sessão no Firebase e quem as muda é o anfitrião, no telemóvel.
// Em /host (HostApp) não há TV: isto corre no telemóvel do anfitrião e desenha-se dentro do PlayerApp.
// Ao revelar mostra "Results are in!" com o quadro de cada jogador e, logo a seguir, a resposta certa por baixo.
import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { useGame } from '../hooks/useGame';
import { useStatus } from '../hooks/useStatus';
import { useShortcuts } from '../hooks/useShortcuts';
import { loadSettings } from '../hooks/useSettings';
import type { Track } from '../types';
import { player } from '../services/AudioPlayer';
import { whisper } from '../services/WhisperService';
import { Card } from '../components/Card';
import { Controls } from '../components/Controls';
import { Progress } from '../components/Progress';
import { History } from '../components/History';
import { GlassCard } from '../components/GlassCard';
import { CheckIcon, CloseIcon } from '../components/icons';
import { RESULT_DELAY_MS, type RoundCategory, publicCategory, roundWinners, tally } from './roundCategory';
import { type Player, nextHost, sortPlayers } from './players';
import { PlayerName } from './PlayerName';
import { GameOver, Leaderboard } from './Leaderboard';
import PlayerApp from './PlayerApp';
import { Countdown, TeamList, TimeBar, WedgePie } from './PartyBits';
import { TEAM_NAMES, type Turn, hasWon, limitOf, missingTones, nextPlayer, partyResult, teamsFor } from './party';
import { PARTY_TONES } from '../categories/sides';
import { toneVar } from '../theme/colors';
import {
  type Answer, type RoundInfo, type Session, awardPoints, awardWedge, castVotes, createSession, endSession, joinUrl, lockRound, offerHum, onCommand, remoteHeard, removePlayer, resetGame,
  revealRound, setHost, setState, setTurn, startRound, watchSession,
} from './session';

const EMPTY_GRACE_MS = 60_000;
const HOST_GRACE_MS = 30_000; // anfitrião desligado: tempo para voltar antes de passar o papel a outro
const AWAY_MS = 10 * 60_000; // jogador desligado: tempo para voltar antes de sair da lista (os pontos ficam guardados)
const TURN_AWAY_MS = 15_000; // Party: o jogador da vez desligou-se; tempo para voltar antes de passar a vez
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

/** Modo Party: quem está a escolher o artista. */
function TurnScreen({ turn, players, wedges }: { turn: Turn; players: [string, Player][]; wedges: Session['wedges'] }) {
  const name = players.find(([id]) => id === turn.player)?.[1].name ?? '…';
  return (
    <section className="tv-results tv-turn" role="status">
      <p className="tv-gameover-kicker">Ronda {turn.n}{turn.teams ? ' · em equipa' : ''}</p>
      <h1>É a vez de {name}</h1>
      <WedgePie wedges={wedges?.[turn.player]} />
      <p>Escolhe um artista no telemóvel.</p>
      {turn.failed && <p className="status error">Não consegui fazer uma pergunta sobre {turn.failed}. Escolhe outro artista.</p>}
      {turn.teams
        ? <><TeamList teams={turn.teams} players={players} /><p className="hint">Combinem a resposta e enviem todos: ganha o lado com maior parte a acertar.</p></>
        : <p className="hint">Se {name} acertar, ganha o queijinho. Se falhar, leva-o quem acertar primeiro.</p>}
    </section>
  );
}

/** Modo Party: quem ganhou o quê nesta ronda. */
function partyOutcome(round: RoundInfo, players: [string, Player][]) {
  const { teams } = round;
  const ids = Object.keys(round.wedge ?? {});
  if (!ids.length) return 'Ninguém acertou: o queijinho fica na mesa.';
  if (teams) {
    const won = [...new Set(ids.map((id) => TEAM_NAMES[teams[id]]))].sort();
    return `${won.join(' e ')}: queijinho e 2 pontos para todos!`;
  }
  if (round.hummer) return `${players.filter(([id]) => ids.includes(id)).map(([, p]) => p.name).join(' e ')} ganham o queijinho!`;
  const name = players.find(([id]) => id === ids[0])?.[1].name ?? '';
  return ids[0] === round.player ? `${name} ganha o queijinho!` : `${name} rouba o queijinho!`;
}

/** Resposta certa da ronda, por baixo dos quadros dos jogadores. */
interface Solution { year: number | null; artist: string; title: string; category?: { name: string; color: string; answer: string; correct?: number } }

/** Quadro de cada jogador com o nome por baixo e, a aparecer devagar, a resposta certa. */
function Results({ players, answers, round, cat, solution, votes, outcome, phone, me, onVote }: {
  players: [string, Player][]; answers: Record<string, Answer>; round: number; cat: RoundCategory | null; solution?: Solution;
  votes?: Session['votes'];
  outcome?: string;
  /** Dentro do ecrã do jogador, que já mostra a música e a resposta certa. */
  phone?: boolean;
  /** Sem TV vota-se logo aqui, por baixo de cada quadro. */
  me?: string;
  onVote?: (votes: Record<string, boolean>) => void;
}) {
  const answerOf = (id: string) => (answers[id]?.round === round ? answers[id] : undefined);
  // Categorias com opções: em vez dos quadros, as opções com quem escolheu cada uma.
  const options = cat?.options?.length && !cat.lyric && !cat.picker ? cat.options : null;
  // Rodas (anos, idades): o que cada um escolheu, a verde ou vermelho depois de revelar.
  const picks = cat?.options?.length && cat.picker ? cat.options : null;
  const correct = solution?.category?.correct;
  const winners = roundWinners({ revealed: !!solution, n: round, answer: solution?.category?.answer, correct, cat }, answers);
  /** No "mais perto ganha", por quantos anos falhou. */
  const miss = (c: number) => (cat?.picker?.closest && correct != null && correct >= 0 && c !== correct ? Math.abs(c - correct) : 0);
  // No telemóvel não há espaço para quadros vazios: quem não respondeu fica numa linha.
  const silent = phone ? players.filter(([id]) => !answerOf(id)) : [];
  const silentLine = silent.length > 0 && <p className="hint">Sem resposta: {silent.map(([, p]) => p.name).join(', ')}</p>;
  const shown = phone ? players.filter(([id]) => answerOf(id)) : players;
  const voteAll = (v: boolean) => onVote?.(Object.fromEntries(shown.filter(([id]) => id !== me).map(([id]) => [id, v])));
  const cols = players.length <= 4 ? Math.max(players.length, 1) : players.length <= 8 ? 4 : 5;
  const rows = Math.ceil(players.length / cols);
  return (
    <section className="tv-results" role={phone ? undefined : 'dialog'} aria-label="Respostas">
      <h1>Results are in!</h1>
      {picks ? (
        <>
        <ul className="tv-picks">
          {shown.map(([id, p]) => {
            const c = answerOf(id)?.choice;
            const state = !solution || c == null ? '' : winners.includes(id) ? 'right' : 'wrong';
            return (
              <li key={id} className={state || undefined}>
                <span>{p.name}</span>
                <b>{c == null ? 'Sem resposta' : picks[c]}{c != null && miss(c) > 0 && <small> a {miss(c)} {miss(c) === 1 ? 'ano' : 'anos'}</small>}{state && <span className="pick-mark">{state === 'right' ? <CheckIcon /> : <CloseIcon />}</span>}</b>
              </li>
            );
          })}
        </ul>
        {silentLine}
        </>
      ) : options ? (
        <div className="tv-results-choices">
          <GlassCard color={cat!.color} options={options} delayMs={RESULT_DELAY_MS}
            correct={correct ?? -1}
            votes={options.map((_, i) => players.filter(([id]) => answerOf(id)?.choice === i).map(([, p]) => p.name))} />
          {players.some(([id]) => answerOf(id)?.choice == null) && (
            <p className="hint">Sem resposta: {players.filter(([id]) => answerOf(id)?.choice == null).map(([, p]) => p.name).join(', ')}</p>
          )}
        </div>
      ) : <>
        {onVote && solution && shown.some(([id]) => id !== me) && (
          <div className="vote-all">
            <button type="button" className="vote-btn yes" onClick={() => voteAll(true)}>Aprovar todos</button>
            <button type="button" className="vote-btn no" onClick={() => voteAll(false)}>Rejeitar todos</button>
          </div>
        )}
        <div className="tv-results-grid" style={{ '--cols': cols, '--rows': rows } as React.CSSProperties}>
        {shown.map(([id, p]) => {
          const a = answerOf(id);
          // Depois de revelar, os telemóveis votam: aqui vê-se a contagem a mudar.
          const t = solution && a ? tally(id, votes) : null;
          return (
            <figure key={id}>
              <div className={`board-shot${a ? '' : ' none'}${t && t.approve + t.reject > 0 ? (t.ok ? ' approved' : ' rejected') : ''}`}>
                {a?.drawing?.startsWith('data:image/png;base64,') && <img src={a.drawing} alt={`Desenho de ${p.name}`} />}
                {a?.text && <p>{a.text}</p>}
                {!a && <p>Sem resposta</p>}
              </div>
              <figcaption>
                <span className="shot-name">{p.name}</span>
                {t && onVote && id !== me ? (
                  <span className="shot-votes">
                    <button type="button" className="vote-icon yes" aria-pressed={votes?.[me!]?.[id] === true} aria-label={`Aprovar a resposta de ${p.name} (${t.approve})`} onClick={() => onVote({ [id]: true })}><CheckIcon />{t.approve}</button>
                    <button type="button" className="vote-icon no" aria-pressed={votes?.[me!]?.[id] === false} aria-label={`Rejeitar a resposta de ${p.name} (${t.reject})`} onClick={() => onVote({ [id]: false })}><CloseIcon />{t.reject}</button>
                  </span>
                ) : t && <span className="vote-count"><span className="yes"><CheckIcon /><span className="sr-only">Aprovam: </span>{t.approve}</span> <span className="no"><CloseIcon /><span className="sr-only">Rejeitam: </span>{t.reject}</span></span>}
              </figcaption>
            </figure>
          );
        })}
        </div>
        {silentLine}
      </>}
      {phone && solution && outcome && <p className="tv-outcome" role="status">{outcome}</p>}
      {solution && !phone && (
        <div className="tv-solution" role="status">
          {solution.category && (
            <p className="tv-solution-cat" style={{ '--cat': solution.category.color } as React.CSSProperties}>
              <span>{solution.category.name}</span> <b>{solution.category.answer}</b>
            </p>
          )}
          <p><b className="tv-solution-year">{solution.year ?? '????'}</b> {solution.artist} · <i>{solution.title}</i></p>
          {outcome && <p className="tv-outcome">{outcome}</p>}
        </div>
      )}
      {!phone && <p className="hint">Carrega OK para fechar</p>}
    </section>
  );
}

/** O que o modo Party junta à ronda ao revelar. */
function partyPatch(round: RoundInfo, right: string[], answers: Session['answers'] = {}): Partial<RoundInfo> {
  const at = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, a.at]));
  const { points, wedge } = partyResult({ right, at, player: round.player, speed: round.cat?.speed, teams: round.teams, hummer: round.hummer });
  return { points, wedge: Object.fromEntries(wedge.map((id) => [id, true as const])) };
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
  const game = useGame(settings, setStatus);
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
  /** Modo Party: passa a vez. `last`: quem jogou antes (nenhum = começa pelo primeiro a entrar). */
  function startTurn(n: number, last?: string) {
    const player = nextPlayer(players, last);
    if (code && player) void setTurn(code, { player, n, teams: teamsFor(n, players) });
  }

  /** Próxima música; no modo Party, a vez de outro jogador escolher o artista. */
  function next() {
    const s = sessionRef.current;
    if (!party) { void game.actions.next(); return; }
    if (!code || s?.state !== 'playing' || s.turn?.artist || game.phase === 'loading') return;
    if (s.turn) { startTurn(s.turn.n, s.turn.player); return; } // o anfitrião passou a vez
    game.actions.stop();
    resultsRef.current = false;
    setResults(false);
    if (awardPrevious()) endGame();
    else startTurn(game.round + 1, s.round?.player);
  }
  const begin = () => { if (party) startTurn(1); else next(); };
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
      countdown: true, limit: limitOf(game.front?.cat ?? null), player: turn.player, teams: turn.teams,
      hummer: game.front?.cat.hum ? turn.player : undefined,
    });
  }, [code, game.round]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Modo Party ----------

  // Acabou o "3, 2, 1": segue a pergunta com as opções, para todos ao mesmo tempo.
  useEffect(() => {
    if (!code || !party || !game.round || game.countdown || !sessionRef.current?.round?.countdown) return;
    openedAt.current = Date.now();
    void revealRound(code, { cat: game.front ? publicCategory(game.front.cat) : null, countdown: null });
  }, [code, game.countdown]); // eslint-disable-line react-hooks/exhaustive-deps

  // O jogador da vez escolheu: a TV procura a música. Se não der, volta a pedir-lhe um artista.
  const turn = session?.state === 'playing' ? session.turn : null;
  const pickId = session?.pick?.id;
  const picking = useRef(false);
  useEffect(() => {
    const choice = session?.pick;
    if (!code || !party || !turn || turn.artist || !choice || picking.current) return;
    picking.current = true;
    void setTurn(code, { ...turn, artist: choice.name, failed: undefined });
    // Cantarolar: precisa de quem adivinhe e não se joga em equipa.
    const hum = turn.teams || players.filter(([, p]) => !p.offline).length < 2 ? undefined : (t: Track, left: number) => {
      setStatus(`${session?.players?.[turn.player]?.name ?? 'O jogador da vez'} está a ver no telemóvel a música que vai cantarolar…`);
      return offerHum(code, { title: t.title, left }).finally(() => setStatus(''));
    };
    void Promise.resolve(game.actions.next({ artist: choice, wanted: turn.teams ? [] : missingTones(session?.wedges?.[turn.player]), hum })).then((ok) => {
      picking.current = false;
      const now = sessionRef.current;
      if (!ok && now?.state === 'playing' && now.turn?.artist) void setTurn(code, { ...turn, failed: choice.name });
    });
  }, [code, party, pickId, turn?.player, turn?.artist]); // eslint-disable-line react-hooks/exhaustive-deps

  // O jogador da vez saiu ou desligou-se: a vez passa ao seguinte.
  const turnPlayer = turn ? session?.players?.[turn.player] : undefined; // ligado = sem `offline`
  const turnAway = !!turn && !turn.artist && (!turnPlayer || !!turnPlayer.offline);
  useEffect(() => {
    if (!turn || !turnAway) return;
    const timer = window.setTimeout(() => startTurn(turn.n, turn.player), TURN_AWAY_MS);
    return () => clearTimeout(timer);
  }, [turnAway, turn?.player]); // eslint-disable-line react-hooks/exhaustive-deps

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
      ...(s?.round?.limit ? partyPatch(s.round, won, s.answers) : {}),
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
  // Não se espera por quem está desligado nem por quem cantarola.
  const guessers = players.filter(([id]) => id !== round?.hummer);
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
  const lobby = !ended && session?.state !== 'playing';
  const solution: Solution | undefined = game.revealed && game.year !== undefined && game.track && answerText !== '…'
    ? {
      year: game.year, artist: game.track.artists.join(', '), title: game.track.title,
      category: game.answer
        ? { name: game.answer.name, color: game.answer.color, answer: game.answer.answer, correct: game.answer.correct }
        : undefined,
    }
    : undefined;

  const resultsView = round && (
    <Results players={playing} answers={answers} round={round.n} cat={round.cat} solution={solution} votes={session?.votes} phone={phone}
      me={session?.tv} onVote={phone && code ? (v) => { navigator.vibrate?.(12); castVotes(code, v).catch((e) => setStatus(message(e), 'error')); } : undefined}
      outcome={round.limit && round.revealed ? partyOutcome(round, players) : undefined} />
  );

  const missing = playing.filter(([id]) => !hasAnswered(id)).map(([, p]) => p.name);
  if (phone) {
    if (!code) return <div className="player-app"><p className={error ? 'status error' : 'player-wait'} role="status">{error || 'A criar o jogo…'}</p></div>;
    return (
      <PlayerApp key={code} initialCode={code} tv={{
        name: phoneName,
        join: <JoinInfo code={code} />,
        now: (
          <div className={`phone-now${game.phase === 'playing' ? ' is-playing' : ''}`}>
            {!!game.round && !turn && <Progress clip={game.clip} playing={game.phase === 'playing'} defaultMs={settings.duration * 1000} />}
            {round && !turn && !round.revealed && !round.countdown && (
              <p className="phone-answers"><b>{missing.length ? `Respostas: ${answered}/${playing.length}` : 'Já responderam todos!'}</b>{missing.length > 0 && missing.length <= 3 && ` · falta ${missing.join(', ')}`}</p>
            )}
            {status.text && <p className={`status${status.kind === 'error' ? ' error' : ''}`} role="status">{status.text}</p>}
          </div>
        ),
        results: resultsView,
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
          <span className="tv-round">Ronda {game.round}{party && game.round > 0 && game.track && ` · ${game.track.artists[0]}`}</span>
          <span className="pill">{code ?? '…'} · {players.length} {players.length === 1 ? 'jogador' : 'jogadores'}</span>
        </header>
        <section className={`tv-stage${game.phase === 'playing' ? ' is-playing' : ''}`}>
          {round?.teams && <TeamList teams={round.teams} players={players} />}
          <Card {...game} front={game.front && game.countdown ? { cat: { ...game.front.cat, ask: '', options: undefined }, rolling: false } : game.front} onReveal={reveal} />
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
      {turn && !turn.artist && <div className="tv-overlay"><TurnScreen turn={turn} players={players} wedges={session?.wedges} /></div>}
      {game.countdown && <div className="tv-overlay tv-countdown"><p>{game.front?.cat.name}{game.front?.cat.speed && ' · conta a rapidez'}</p><Countdown /></div>}
      {ended && <div className="tv-overlay"><GameOver rows={board} /></div>}
      {!lobby && !ended && results && round && !turn && (
        <div className="tv-overlay">{resultsView}</div>
      )}
    </div>
  );
}
