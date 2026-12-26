// Página do telemóvel (/j/CODIGO): entrar na sessão da TV, esperar pelo anfitrião e responder em cada ronda.
import { useEffect, useRef, useState } from 'react';
import { store } from '../lib/util';
import type { Settings } from '../types';
import { loadSettings, type UpdateSettings } from '../hooks/useSettings';
import { type SetStatus, useStatus } from '../hooks/useStatus';
import { GlassCard } from '../components/GlassCard';
import { CategoriesPanel } from '../components/settings/CategoriesPanel';
import { SongsPanel } from '../components/settings/SongsPanel';
import { FamePanel } from '../components/settings/FamePanel';
import { ArtistSearch, ArtistsPanel } from '../components/settings/ArtistsPanel';
import { LanguagesPanel } from '../components/settings/LanguagesPanel';
import { ClipPanel } from '../components/settings/ClipPanel';
import { Whiteboard } from './Whiteboard';
import { VotePanel } from './VotePanel';
import { PlayersPanel } from './PlayersPanel';
import { Countdown, TeamList, TimeBar, WedgePie } from './PartyBits';
import { WedgeAward } from './WedgeAward';
import { CategoryDraw } from './CategoryDraw';
import { DIE_MS, TEAM_NAMES, WALK_MS, canAnswer, standing } from './party';
import { BONUS_TEXT, PartyBoard, squareName, turnText } from './PartyBoard';
import { FlickDie, FlyingDie } from './Die';
import { Results, partyOutcome } from './Results';
import { sortPlayers } from './players';
import { contextFor, sideFor } from '../categories/sides';
import { RESULT_DELAY_MS, correctIndex } from './roundCategory';
import { CheckIcon, GearIcon } from '../components/icons';
import { modals } from '../modals/ModalService';
import { whisper } from '../services/WhisperService';
import {
  type Answer, type Command, type Hum, type Session, answerHum, castVotes, chooseSquare, isCode, joinSession, leaveSession, myNameIn, normalizeCode, pickArtist, rollDie, sendCommand, sendHeard, setHost, setNextCategory,
  setSessionSettings, submitAnswer, watchConnection, watchHum, watchMyAnswer, watchPlayerView, watchResults,
} from './session';

type View = Omit<Session, 'answers' | 'pick' | 'hum'>;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Os mesmos painéis de definições do site. */
function SettingsPanels({ settings, update, setStatus }: { settings: Settings; update: UpdateSettings; setStatus: SetStatus }) {
  return (
    <div className="host-settings">
      <CategoriesPanel settings={settings} update={update} />
      <SongsPanel settings={settings} update={update} setStatus={setStatus} tv />
      {settings.mode !== 'playlists' && <FamePanel settings={settings} update={update} />}
      {settings.mode === 'artists' && <ArtistsPanel settings={settings} update={update} setStatus={setStatus} />}
      {(settings.mode === 'decades' || settings.mode === 'party') && <LanguagesPanel settings={settings} update={update} />}
      <ClipPanel settings={settings} update={update} />
    </div>
  );
}

const patched = (s: Settings, patch: Parameters<UpdateSettings>[0]): Settings => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) });

/** Antes do jogo: as definições da sessão mudam logo (só o anfitrião as vê). */
function HostSettings({ code, saved, setStatus }: { code: string; saved?: Partial<Settings>; setStatus: SetStatus }) {
  const settings = loadSettings(saved ?? {});
  const update: UpdateSettings = (patch) => {
    setSessionSettings(code, patched(settings, patch)).catch((e) => setStatus(message(e), 'error'));
  };
  return <SettingsPanels settings={settings} update={update} setStatus={setStatus} />;
}

/** Durante o jogo: as definições abrem num modal e só vão para a sessão ao guardar. */
function openGameSettings(code: string, saved: Partial<Settings> | undefined, setStatus: SetStatus) {
  void modals.open({
    title: 'Definições do jogo',
    value: loadSettings(saved ?? {}),
    render: (draft, setDraft) => (
      <SettingsPanels settings={draft} update={(patch) => setDraft((d) => patched(d, patch))} setStatus={setStatus} />
    ),
    onSave: (s) => setSessionSettings(code, s),
  });
}

/** Anos e idades: <select> nativo (no iOS abre a roda). Começa a meio da lista, para não sugerir nada. */
function Picker({ options, sent, onSubmit }: { options: string[]; sent?: number; onSubmit: (i: number) => void }) {
  const [i, setI] = useState(sent ?? Math.floor(options.length / 2));
  return (
    <form className="picker" onSubmit={(e) => { e.preventDefault(); onSubmit(i); }}>
      <select value={i} onChange={(e) => setI(Number(e.target.value))} aria-label="A tua resposta">
        {options.map((o, k) => <option key={k} value={k}>{o}</option>)}
      </select>
      <button type="submit" className="btn btn-green">{sent === i ? <><CheckIcon />Enviada</> : 'Enviar'}</button>
    </form>
  );
}

/** Anfitrião: escolhe a categoria da próxima ronda, se quiser. Sem escolha, sorteia-se. */
function NextCategory({ saved, disabled, onChange }: { saved?: Partial<Settings>; disabled: boolean; onChange: (key: string | null) => void }) {
  const settings = loadSettings(saved ?? {});
  const categories = sideFor(settings.mode, settings.side).categories(contextFor(settings));
  const chosen = categories.find((c) => c.key === settings.nextCategory);
  return (
    <label className="next-cat" style={chosen ? { '--cat': chosen.color } as React.CSSProperties : undefined}>
      <span>Próxima categoria</span>
      <select value={chosen?.key ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Sorteada</option>
        {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
      </select>
    </label>
  );
}

/** Modo Party: a música que tenho de cantarolar. */
const HumSong = ({ title }: { title: string }) => (
  <div className="hum-song"><span>Cantarola, sem nunca abrir a boca:</span><b>{title}</b></div>
);

/** Sem TV (/host): o que a TV mostraria, para o telemóvel do anfitrião juntar ao seu ecrã de jogador. */
export interface PhoneTv {
  name: string;
  join: React.ReactNode;
  /** Progresso do excerto e avisos. */
  now: React.ReactNode;
  gameOver: React.ReactNode;
  /** Sair daqui acaba o jogo para todos. */
  onLeave: () => void;
}

/** Mostra o conteúdo só depois de o dado ou o peão pararem. */
function AfterRoll({ ms, children }: { ms: number; children: React.ReactNode }) {
  const [done, setDone] = useState(!ms);
  useEffect(() => {
    const timer = window.setTimeout(() => setDone(true), ms);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return done ? children : null;
}

export default function PlayerApp({ initialCode, tv }: { initialCode: string; tv?: PhoneTv }) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(() => store.get('playerName', ''));
  const [me, setMe] = useState<string | null>(null);
  const [view, setView] = useState<View | null | undefined>(undefined); // undefined = a carregar, null = sessão acabou
  const [status, setStatus] = useStatus();
  const setError = (text: string) => setStatus(text, 'error');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [online, setOnline] = useState(true);
  const [resuming, setResuming] = useState(isCode(initialCode));

  useEffect(() => (me ? watchPlayerView(code, setView) : undefined), [me, code]);
  useEffect(() => (me ? watchMyAnswer(code, me, setAnswer) : undefined), [me, code]);
  // Só quem cantarola ouve a música: a escolhê-la (a minha vez) e durante a ronda.
  const humming = !!me && (view?.turn ? !!view.turn.teams && view.turn.player === me : view?.round?.hummer === me);
  const [hum, setHum] = useState<Hum | null>(null);
  useEffect(() => {
    if (!humming) { setHum(null); return; }
    return watchHum(code, setHum);
  }, [humming, code]);
  useEffect(() => (me ? watchConnection(setOnline) : undefined), [me]);
  // Sem TV (quem faz de TV é um dos jogadores), cada telemóvel mostra as respostas de todos.
  const noTv = !!view?.players?.[view.tv];
  const showAll = !!me && noTv && !!(view?.round?.locked || view?.round?.revealed);
  const [all, setAll] = useState<Pick<Session, 'answers' | 'votes'>>({});
  useEffect(() => {
    if (!showAll) { setAll({}); return; }
    return watchResults(code, setAll);
  }, [showAll, code]);

  // Fechou o browser a meio do jogo e voltou: entra logo, sem formulário.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !isCode(initialCode)) return; // uma vez (o StrictMode corre os efeitos duas vezes)
    resumed.current = true;
    void (tv ? Promise.resolve(tv.name) : myNameIn(initialCode)).then((n) => (n ? enter(n) : undefined)).catch(() => {}).finally(() => setResuming(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function join(e: React.FormEvent) {
    e.preventDefault();
    void enter(name.trim().slice(0, 24));
  }

  async function enter(n: string) {
    if (!isCode(code) || !n) return;
    setBusy(true);
    setError('');
    try {
      store.set('playerName', n);
      setMe(await joinSession(code, n));
      if (!tv) history.replaceState(null, '', `/j/${code}${location.search}`);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  /** Volta ao formulário, para entrar outra vez ou noutra sessão. */
  function backToForm() {
    setMe(null);
    setView(undefined);
    setAnswer(null);
    setError('');
  }

  function leave() {
    if (tv) {
      if (confirm('Sair do jogo? A música e as respostas estão neste telemóvel: o jogo acaba para todos.')) tv.onLeave();
      return;
    }
    if (!confirm('Sair do jogo? Para só fazer uma pausa podes fechar o browser: ficas com o teu lugar.')) return;
    leaveSession(code).then(backToForm, (err) => setError(message(err)));
  }

  const send = (a: Answer) => { submitAnswer(code, a, !!view?.round?.limit).catch((err) => setError(message(err))); };

  const replyHum = (ok: boolean) => { answerHum(code, ok).catch((err) => setError(message(err))); };

  // Depois de pedir outra música, os botões esperam por ela (ou 12 s, se a TV não encontrar nenhuma).
  const [nextFrom, setNextFrom] = useState<number | null>(null);
  useEffect(() => {
    if (nextFrom == null) return;
    const timer = window.setTimeout(() => setNextFrom(null), 12_000);
    return () => clearTimeout(timer);
  }, [nextFrom]);
  const next = () => { setNextFrom(view?.round?.n ?? null); command('next'); };
  const makeHost = (id: string) => { setHost(code, id).catch((err) => setError(message(err))); };
  const command = (action: Command) => { sendCommand(code, action).catch((err) => setError(message(err))); };

  const hostPlaying = !!me && !!view && view.host === me && view.state === 'playing';

  // O meu lugar na classificação: vibra quando muda (curto a subir, longo a descer).
  const myScore = (me && view?.scores?.[me]) || 0;
  const party = view?.settings?.mode === 'party';
  const rankOf = (id: string) => standing(view?.scores?.[id], party ? view?.wedges?.[id] : undefined);
  const myRank = me && view ? 1 + Object.keys(view.players ?? {}).filter((id) => rankOf(id) > rankOf(me)).length : 0;
  const lastRank = useRef(0);
  useEffect(() => {
    if (lastRank.current && myRank && myRank !== lastRank.current) navigator.vibrate?.(myRank < lastRank.current ? [20, 40, 20] : 80);
    lastRank.current = myRank;
  }, [myRank]);
  // Anfitrião: ouve com o Whisper os excertos que a TV pede (a TV é fraca demais). Um de cada vez, cada um só uma vez.
  const isHost = !!me && view?.host === me;
  // Passaram-me o papel a meio (não conta ser anfitrião logo ao entrar).
  const lastHost = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (isHost && lastHost.current && lastHost.current !== me) {
      navigator.vibrate?.([30, 50, 30]);
      setStatus('Agora és o anfitrião: comandas o jogo neste telemóvel.');
    }
    lastHost.current = view?.host;
  }, [isHost, view?.host]); // eslint-disable-line react-hooks/exhaustive-deps
  const lyricJobs = view?.lyricJobs;
  const doneJobs = useRef(new Set<string>());
  useEffect(() => {
    if (!isHost || !lyricJobs) return;
    for (const [id, job] of Object.entries(lyricJobs)) {
      if (doneJobs.current.has(id)) continue;
      doneJobs.current.add(id);
      void whisper.heardWords(job.preview, job.lang).then((words) => sendHeard(code, id, words)).catch(() => {});
    }
  }, [isHost, lyricJobs, code]);

  // Deixou de ser anfitrião ou o jogo acabou: o modal das definições já não faz sentido.
  useEffect(() => { if (!hostPlaying) modals.closeAll(); }, [hostPlaying]);

  let body: React.ReactNode;
  if (!me && resuming) {
    body = <p className="player-wait"><i className="spinner" aria-hidden="true" />A ligar…</p>;
  } else if (!me) {
    body = (
      <form className="join" onSubmit={join}>
        <h1>Entrar no jogo</h1>
        <label>Código do jogo
          <input value={code} onChange={(e) => setCode(normalizeCode(e.target.value))} inputMode="text" autoCapitalize="characters"
            autoComplete="off" placeholder="ABCD" maxLength={4} className="code-input" />
        </label>
        <label>O teu nome
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="nickname" autoFocus={isCode(code)} />
        </label>
        <button type="submit" className="btn btn-green" disabled={busy || !isCode(code) || !name.trim()}>{busy ? 'A entrar…' : 'Entrar'}</button>
      </form>
    );
  } else if (view === undefined) {
    body = <p className="player-wait"><i className="spinner" aria-hidden="true" />A ligar…</p>;
  } else if (view === null) {
    body = (
      <div className="player-lobby">
        <h1>O jogo desligou-se</h1>
        <p className="hint">Se voltar, continuas no jogo sem fazer nada.</p>
        <button type="button" className="btn btn-outline" onClick={backToForm}>Entrar noutro jogo</button>
      </div>
    );
  } else {
    const players = sortPlayers(view.players);
    const hostName = view.host ? view.players?.[view.host]?.name : undefined;
    const round = view.round;
    if (view.state !== 'playing') {
      body = (
        <div className="player-lobby">
          {view.state === 'ended' ? tv?.gameOver ?? (
            <>
              <h1>Fim do jogo!</h1>
              <p className="big-count">Ficaste em {myRank}.º lugar com {myScore} {myScore === 1 ? 'ponto' : 'pontos'}</p>
            </>
          ) : <h1>Estás dentro, {view.players?.[me]?.name ?? name}!</h1>}
          {isHost
            ? <button type="button" className="btn btn-green host-start" onClick={() => command('start')}>{view.state === 'ended' ? 'Novo jogo' : 'Começar jogo'}</button>
            : <p className="hint">À espera que {hostName ?? 'o anfitrião'} comece {view.state === 'ended' ? 'um jogo novo' : 'o jogo'}.</p>}
          {tv?.join}
          <PlayersPanel players={players} me={me} host={view.host} scores={view.state === 'ended' ? view.scores ?? {} : undefined} onMakeHost={makeHost} />
          {isHost && <HostSettings code={code} saved={view.settings} setStatus={setStatus} />}
          <button type="button" className="btn-link" onClick={leave}>Sair do jogo</button>
        </div>
      );
    } else if (view.draw) {
      body = <CategoryDraw draw={view.draw} />;
    } else if (view.turn) {
      const { player, artist, failed, teams, tone, rolls, queue } = view.turn;
      const myRoll = rolls?.[me];
      const challenger = tone ? player : undefined;
      const [myMoves, choose] = [myRoll?.moves ?? [], (i: number) => { navigator.vibrate?.(12); chooseSquare(code, i).catch((err) => setError(message(err))); }];
      body = (
        <div className="player-round">
          <div className="player-round-head"><span>Ronda {view.turn.n} · {myScore} {myScore === 1 ? 'ponto' : 'pontos'}</span><WedgePie wedges={view.wedges?.[me]} /></div>
          {(noTv || myRoll) && (
            <div className="board-stage">
              <PartyBoard rolls={rolls} pos={view.pos} players={players} playing={rolls ? Object.keys(rolls) : challenger ? [challenger] : []} wedges={view.wedges?.[challenger ?? me]} moves={myMoves} onMove={choose} />
              {myRoll && !myRoll.done && !myMoves.length && (
                <AfterRoll key={myRoll.n} ms={myRoll.n ? WALK_MS : 0}>
                  <FlickDie launch={() => rollDie(code).catch(err => { setError(message(err)); throw err; })} />
                </AfterRoll>
              )}
              {myMoves.length > 0 && myRoll?.die && (
                <div className="flying-dice" key={myRoll.n} style={{ '--flight': `${DIE_MS}ms` } as React.CSSProperties}>
                  <FlyingDie value={myRoll.die} id={me} />
                </div>
              )}
            </div>
          )}
          {teams && <TeamList teams={teams} players={players} />}
          {artist && hum ? (
            <>
              <HumSong title={hum.title} />
              <p className="hint">A tua equipa tem de adivinhar. Não mostres o ecrã a ninguém!</p>
              <div className="hum-actions">
                <button type="button" className="btn btn-green" disabled={hum.ok != null} onClick={() => replyHum(true)}>Conheço, começar</button>
                <button type="button" className="btn btn-outline" disabled={hum.ok != null || !hum.left} onClick={() => replyHum(false)}>Não conheço, trocar ({hum.left})</button>
              </div>
              <p className="hint" role="status">{hum.ok === false ? 'A escolher outra música…' : 'Se não escolheres em 45 segundos, começa com esta.'}</p>
            </>
          ) : myMoves.length ? (
            <AfterRoll key={`casa${myRoll!.n}`} ms={DIE_MS}>
              <h1>Saiu {myRoll?.die}! Para onde queres andar?</h1>
              <div className="move-list">
                {myMoves.map((i, k) => <button key={i} type="button" className="btn btn-outline" onClick={() => choose(i)}><b>{k + 1}</b>{squareName(i, view.wedges?.[me])}</button>)}
              </div>
            </AfterRoll>
          ) : myRoll && !myRoll.done ? (
            <AfterRoll key={myRoll.n} ms={myRoll.n ? WALK_MS : 0}>
              <h1>{myRoll.n ? 'Casa do dado: outra vez!' : 'Acertaste!'}</h1>
              <p className="hint">Desliza o dedo rapidamente sobre o dado e solta. Depois escolhe a casa.</p>
            </AfterRoll>
          ) : challenger === me && !artist ? (
            <>
              <h1>Estás no queijinho!</h1>
              <p className="player-ask">{view.wedges?.[me]?.[tone!] ? 'Já tens este: jogas só por pontos.' : 'Para o ganhares tens de acertar e pelo menos um dos outros tem de falhar.'} Escolhe um artista.</p>
              {failed && <p className="status error" role="alert">Não consegui fazer uma pergunta sobre {failed}. Escolhe outro.</p>}
              <ArtistSearch setStatus={setStatus} used={view.used} onPick={(a) => { pickArtist(code, a).catch((err) => setError(message(err))); }} />
            </>
          ) : <p className="player-wait">{!(failed && !artist) && <i className="spinner" aria-hidden="true" />}{turnText(view.turn, players)}</p>}
          {myRoll?.bonus && <p className="verdict won">{BONUS_TEXT[myRoll.bonus]}{myRoll.bonus === 'help' && ' Fica guardada para a próxima pergunta em que sirva.'}</p>}
          {!!queue?.length && <p className="hint">A seguir no queijinho: {queue.map((c) => view.players?.[c.player]?.name).join(', ')}</p>}
        </div>
      );
    } else if (!round) {
      body = <p className="player-wait"><i className="spinner" aria-hidden="true" />A escolher a primeira música…</p>;
    } else if (round.countdown) {
      body = (
        <div className="player-round player-countdown">
          <span className="player-cat" style={{ '--cat': round.cat?.color } as React.CSSProperties}>{round.cat?.name}</span>
          <Countdown />
          {hum && <HumSong title={hum.title} />}
          <p className="hint">{humming ? 'Prepara a garganta…' : round.teams ? `Jogas no ${TEAM_NAMES[round.teams[me]] ?? 'próximo jogo'}: combinem a resposta.` : round.cat?.speed ? 'Conta a rapidez!' : 'Prepara-te…'}</p>
        </div>
      );
    } else {
      const cat = round.cat;
      const answerWords = round.revealed && round.answer ? round.answer.split(' ') : null;
      // Com opções escolhe-se com um toque, sem quadro.
      const picking = !!cat?.options?.length && !!cat.picker;
      const choosing = !!cat?.options?.length && !cat.lyric && !picking;
      const open = !round.revealed && !round.locked;
      const watching = !humming && !canAnswer(round, me); // cantarola a outra equipa
      const sent = answer?.round === round.n;
      const picked = sent ? answer.choice : undefined;
      const won = !!round.won?.[me];
      const points = round.limit ? round.points?.[me] ?? 0 : won ? 1 : 0;
      const verdict = humming ? (points ? `Adivinharam! +${points} pontos` : 'Ninguém adivinhou')
        : won || points ? `${won ? 'Certo!' : 'O teu lado ganhou!'}${points ? ` +${points} ${points === 1 ? 'ponto' : 'pontos'}` : ''}`
        : !sent ? 'Não respondeste' : cat?.lyric ? 'Os outros decidem se conta' : 'Não foi desta';
      const miss = picking && cat.picker!.closest && picked != null ? Math.abs(picked - correctIndex(round)) : 0;
      const answers = all.answers ?? {};
      const results = noTv && !open && (
        <Results phone me={me} round={round.n} cat={cat} answers={answers} votes={all.votes} won={round.won}
          players={players.filter(([id, p]) => canAnswer(round, id) && (!p.offline || answers[id]?.round === round.n))}
          solution={round.revealed ? {
            year: round.year ?? null, artist: round.artist ?? '', title: round.title ?? '',
            category: cat && round.answer ? { name: cat.name, color: cat.color, answer: round.answer, correct: correctIndex(round) } : undefined,
          } : undefined}
          outcome={round.limit && round.revealed ? partyOutcome(round, players) : undefined}
          onVote={(v) => { navigator.vibrate?.(12); castVotes(code, v).catch((err) => setError(message(err))); }} />
      );
      // Respostas dos outros para votar (as minhas não).
      const voteTargets = players.filter(([id]) => id !== me && round.answered?.[id]).map(([id, p]) => ({ id, name: p.name }));
      body = (
        <div className="player-round">
          <div className="player-round-head">
            <span>Ronda {round.n} · {myScore} {myScore === 1 ? 'ponto' : 'pontos'}</span>
            {party && <WedgePie wedges={view.wedges?.[me]} />}
            {cat && <span className="player-cat" style={{ '--cat': cat.color } as React.CSSProperties}>{cat.name}</span>}
          </div>
          {open && round.limit && <TimeBar key={`time${round.n}`} seconds={round.limit} />}
          {humming && !round.revealed ? hum && <HumSong title={hum.title} /> : cat && <p className="player-ask">{cat.ask}</p>}
          {/* As respostas já trazem as opções, com quem escolheu cada uma. */}
          {(choosing || picking) && results}
          {cat && (!humming || round.revealed) && !(results && choosing) && ((cat.options && !picking) || cat.lyric) && (
            <GlassCard color={cat.color} options={cat.options} revealed={round.revealed} delayMs={RESULT_DELAY_MS}
              correct={round.revealed ? correctIndex(round) : -1}
              hidden={round.help?.[me]?.hide} picked={picked} onPick={choosing && open && !watching ? (i) => void send({ round: round.n, choice: i }) : undefined}
              lyric={cat.lyric && { shown: cat.lyric.shown, hidden: answerWords ?? Array<string>(cat.lyric.blanks).fill('') }} />
          )}
          {round.revealed && !noTv && !choosing && voteTargets.length > 0 && (
            <VotePanel code={code} me={me} targets={voteTargets} color={cat?.color ?? 'var(--green)'} onError={(e) => setError(message(e))} />
          )}
          {round.revealed ? (
            <div className="player-reveal">
              <WedgeAward key={round.n} round={round} players={players} me={me} />
              {((cat?.options && !cat.lyric) || (cat?.lyric && round.limit)) && !watching && (
                <p className={`verdict${won || points ? ' won' : ''}`}>{verdict}</p>
              )}
              {round.rollers?.includes(me) && <p className="verdict won">Acertaste: lanças o dado!</p>}
              {round.wedge?.[me] && <p className="verdict won" style={{ background: cat?.color }}>Ganhaste o queijinho!</p>}
              <b className="b-year">{round.year ?? '????'}</b>
              <span>{round.artist} · <i>{round.title}</i></span>
              {round.answer && !choosing && <span>Resposta: <b>{round.answer}</b></span>}
              {picking && picked != null && (
                <span>Escolheste <b>{cat.options![picked]}</b>{miss > 0 && `, a ${miss} ${miss === 1 ? 'ano' : 'anos'}`}</span>
              )}
              {!noTv && <p className="hint">Vê as respostas de todos na TV.</p>}
            </div>
          ) : round.locked ? !noTv && (
            <p className="player-wait"><b>Results are in!</b><br />Olha para a TV.</p>
          ) : picking ? (
            <Picker key={round.n} options={cat.options!} sent={picked} onSubmit={(i) => void send({ round: round.n, choice: i })} />
          ) : choosing ? null : (
            <Whiteboard key={round.n} round={round.n} onSubmit={send} sent={sent} seconds={round.limit} />
          )}
          {/* Escritas: primeiro a resposta certa, depois os quadros com os votos. */}
          {!choosing && !picking && results}
          {sent && open && <p className="hint">Resposta enviada. Podes mudá-la até revelarem.</p>}
          {open && round.help?.[me] && <p className="hint">{round.help[me].letters ? `Ajuda: começa por ${round.help[me].letters}` : 'Ajuda: metade das respostas erradas saiu.'}</p>}
          {open && view.helps?.[me] && <p className="hint">Tens uma ajuda guardada.</p>}
          {open && round.player && <p className="hint">{round.owned ? 'Este queijinho já está ganho: joga-se só por pontos.' : round.player === me ? 'Jogas pelo queijinho: acerta, e que alguém falhe.' : `${view.players?.[round.player]?.name ?? 'Outro jogador'} joga pelo queijinho. Se todos acertarem, não o leva.`}</p>}
          {open && watching && <p className="hint">É o {TEAM_NAMES[round.teams![round.hummer!]]} a adivinhar.</p>}
          {choosing && open && !sent && !humming && !watching && <p className="hint">Toca na tua resposta.</p>}
        </div>
      );
    }

    if (view.state === 'playing') {
      const closed = !!round && !view.draw && (round.revealed || !!round.locked);
      const loading = !round || !!view.draw || !!round.countdown || nextFrom === round.n;
      const endButton = (
        <button type="button" className="btn btn-outline"
          onClick={() => { if (confirm('Terminar o jogo e mostrar a classificação final?')) command('end'); }}>Terminar</button>
      );
      body = (
        <>
          {body}
          <details className="players-details">
            <summary>Jogadores <span>{players.length}</span></summary>
            <PlayersPanel players={players} me={me} host={view.host} scores={view.scores ?? {}} onMakeHost={makeHost} />
            <button type="button" className="btn-link" onClick={leave}>Sair do jogo</button>
          </details>
          {isHost && view.turn && (
            <div className="host-controls" role="group" aria-label="Comandos do anfitrião">
              <button type="button" className="btn btn-outline" disabled={!!view.turn.artist} onClick={() => command('next')}>{view.turn.failed ? 'Tentar outra vez' : 'Seguir sem esperar'}</button>
              {endButton}
            </div>
          )}
          {isHost && !view.turn && (
            <div className="host-controls" role="group" aria-label="Comandos do anfitrião">
              {!party && (
                <NextCategory saved={view.settings} disabled={loading}
                  onChange={(key) => { setNextCategory(code, key).catch((err) => setError(message(err))); }} />
              )}
              {/* Um só botão grande: o passo seguinte da ronda. */}
              <button type="button" className={`btn host-main ${closed ? 'btn-green' : 'host-reveal'}`} disabled={loading} onClick={() => (closed ? next() : command('reveal'))}>
                {loading ? 'A escolher a música…' : closed ? (party ? 'Continuar' : 'Próxima música') : 'Revelar'}
              </button>
              <button type="button" className="btn btn-outline" disabled={loading} onClick={() => command('play')}>Tocar / parar</button>
              {closed && !tv
                ? <button type="button" className="btn btn-outline" onClick={() => command('reveal')}>Ver a carta</button>
                : <button type="button" className="btn btn-outline" disabled={loading || closed} onClick={next}>Saltar</button>}
              {endButton}
            </div>
          )}
        </>
      );
    }
  }

  return (
    <div className={`player-app${tv || noTv ? ' phone-tv' : ''}`} style={me && view?.state === 'playing' && !view.draw && view.round?.cat ? { '--tint': view.round.cat.color } as React.CSSProperties : undefined}>
      <header className="player-top">
        <span className="brand-name">B-<b>Side</b></span>
        {me && <span className="pill">{code}</span>}
        {hostPlaying && (
          <button type="button" className="icon-btn" aria-label="Definições do jogo"
            onClick={() => openGameSettings(code, view?.settings ?? undefined, setStatus)}><GearIcon /></button>
        )}
      </header>
      {me && !online && <p className="offline-bar" role="status"><i className="spinner" aria-hidden="true" />Sem ligação. A tentar voltar ao jogo…</p>}
      {me && tv && view?.state === 'playing' && tv.now}
      {body}
      {status.text && <p className={`status${status.kind === 'error' ? ' error' : ''}`} role="status">{status.text}</p>}
    </div>
  );
}
