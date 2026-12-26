// "Results are in!": as respostas de todos. Na TV num ecrã só para isto; sem TV, dentro do ecrã de cada telemóvel.
import { GlassCard } from '../components/GlassCard';
import { CheckIcon, CloseIcon } from '../components/icons';
import type { Player } from './players';
import { TEAM_NAMES } from './party';
import { RESULT_DELAY_MS, type RoundCategory, roundWinners, tally } from './roundCategory';
import type { Answer, RoundInfo, Session } from './session';

/** Modo Party: o que deu esta ronda. */
export function partyOutcome({ teams, hummer, rollers = [], player, owned, wedge, won, points }: RoundInfo, players: [string, Player][]) {
  const nameOf = (id?: string | null) => players.find(([p]) => p === id)?.[1].name ?? '';
  if (player) {
    if (owned) return `${nameOf(player)} ${won?.[player] ? 'acertou' : 'falhou'}, mas já tinha este queijinho.`;
    if (wedge?.[player]) return `${nameOf(player)} ganha o queijinho!`;
    return won?.[player] ? `Todos acertaram: ${nameOf(player)} não leva o queijinho.` : `${nameOf(player)} falhou: o queijinho fica na mesa.`;
  }
  if (hummer && teams && !rollers.length) return `Ninguém do ${TEAM_NAMES[teams[hummer]]} adivinhou.`;
  if (!rollers.length) return 'Ninguém acertou: ninguém lança o dado.';
  const names = rollers.map(nameOf).join(', ').replace(/, ([^,]*)$/, ' e $1');
  const sides = teams ? [...new Set(Object.keys(points ?? {}).map((id) => TEAM_NAMES[teams[id]]))].sort().join(' e ') : '';
  return sides ? `${sides}: 2 pontos para cada um! ${rollers.length > 1 ? 'Lançam' : 'Lança'} o dado: ${names}.` : `${names} ${rollers.length > 1 ? 'acertaram' : 'acertou'} e ${rollers.length > 1 ? 'lançam' : 'lança'} o dado!`;
}

/** Resposta certa da ronda, por baixo dos quadros dos jogadores. */
export interface Solution { year: number | null; artist: string; title: string; category?: { name: string; color: string; answer: string; correct?: number } }

/** Quadro de cada jogador com o nome por baixo e, a aparecer devagar, a resposta certa. */
export function Results({ players, answers, round, cat, solution, votes, won, outcome, phone, me, onVote }: {
  players: [string, Player][]; answers: Record<string, Answer>; round: number; cat: RoundCategory | null; solution?: Solution;
  votes?: Session['votes'];
  /** Party: quem acertou por escrito, mesmo sem votos. */
  won?: RoundInfo['won'];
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
              <div className={`board-shot${a ? '' : ' none'}${solution && won?.[id] ? ' approved' : t && t.approve + t.reject > 0 ? (t.ok ? ' approved' : ' rejected') : ''}`}>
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
