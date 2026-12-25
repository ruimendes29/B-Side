import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sameName, useSettings } from './hooks/useSettings';
import { useStatus } from './hooks/useStatus';
import { useGame } from './hooks/useGame';
import { useShortcuts } from './hooks/useShortcuts';
import { languages } from './languages/LanguageService';
import { languageShares } from './lib/shares';
import { normalize } from './lib/util';
import { BlockList } from './services/BlockList';
import { DECADES } from './hooks/useSettings';
import { SIDES } from './categories/sides';
import type { Settings } from './types';
import { Sidebar } from './components/Sidebar';
import { Card } from './components/Card';
import { Controls } from './components/Controls';
import { Progress } from './components/Progress';
import { History } from './components/History';
import { SIDE_OPTIONS, Segmented } from './components/Segmented';
import { decadeLabel } from './components/settings/SongsPanel';
import { BlockIcon, MenuIcon, PhoneIcon, TvIcon } from './components/icons';

/** Resumo das definições na barra do topo. */
function sourceLabel(s: Settings) {
  let pill = 'Playlist da Deezer';
  if (s.mode === 'artists') pill = s.artists.length ? s.artists.map((a) => a.name).join(', ') : 'Sem artistas';
  if (s.mode === 'decades') {
    const langs = languageShares(s.languages).filter((l) => l.pct > 0).map((l) => `${languages.get(l.key).code} ${l.pct}%`).join(' · ');
    const ds = [...s.decades].sort();
    pill = `${langs} · ${ds.length === DECADES.length ? 'todas as décadas' : ds.map(decadeLabel).join(' ')}`;
  }
  const side = SIDES[s.side];
  return `${side.letter} · ${side.name} · ${pill}`;
}

export default function App() {
  const [settings, update] = useSettings();
  const [status, setStatus] = useStatus();
  const game = useGame(settings, setStatus);
  const { phase, track, revealed, round, actions } = game;
  const [menuOpen, setMenuOpen] = useState(false);
  const blocked = useMemo(() => new BlockList(settings.blockedArtists), [settings.blockedArtists]);

  const blockArtist = useCallback((raw: string) => {
    const name = String(raw || '').trim();
    if (!normalize(name)) return false;
    if (settings.blockedArtists.some((b) => sameName(b, name))) {
      setStatus(`${name} já está na lista de bloqueados.`);
      return false;
    }
    update({ blockedArtists: [...settings.blockedArtists, name] }); // a próxima música já escolhida pode ser deste artista
    setStatus(`${name} está na lista de bloqueados: estas músicas não voltam a aparecer. Podes desfazer nas definições.`);
    return true;
  }, [settings.blockedArtists, update, setStatus]);
  const unblockArtist = useCallback((name: string) => update((s) => ({ blockedArtists: s.blockedArtists.filter((b) => !sameName(b, name)) })), [update]);

  // Telemóvel: ao abrir as definições o foco vai para lá; ao fechar volta ao botão.
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useEffect(() => {
    if (!menuOpen) return;
    document.querySelector<HTMLElement>('.sidebar-close')?.focus();
    return () => menuButton.current?.focus();
  }, [menuOpen]);
  useShortcuts(actions, closeMenu);

  const artist = track?.artists[0];

  return (
    <div className={menuOpen ? 'menu-open' : undefined}>
      <div className="app">
        <Sidebar settings={settings} update={update} setStatus={setStatus} onBlock={blockArtist} onUnblock={unblockArtist} onClose={closeMenu} />

        {/* A cor da categoria sorteada pinta o fundo e o disco. */}
        <main className="main" style={game.front && !game.front.rolling ? { '--tint': game.front.cat.color } as React.CSSProperties : undefined}>
          <header className="topbar">
            <button ref={menuButton} type="button" className="icon-btn menu-btn" aria-label="Definições" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
              <MenuIcon />
            </button>
            <h2 className="round">{round ? `Ronda ${round}` : 'Nova partida'}</h2>
            <div className="pill">{sourceLabel(settings)}</div>
            <a className="pill tv-link" href="/tv" title="Jogar na TV"><TvIcon /><span>Jogar na TV</span></a>
            <a className="pill tv-link" href="/host" title="Jogar só com telemóveis"><PhoneIcon /><span>Só telemóveis</span></a>
          </header>

          <section className={`stage${phase === 'playing' ? ' is-playing' : ''}`}>
            <Card {...game} onReveal={actions.reveal} />
            {/* Por baixo da carta, no lugar das opções: ao desaparecer não a empurra. */}
            {round === 0 && phase === 'idle' && (
              <div className="side-pick">
                <span>Categorias</span>
                <Segmented value={settings.side} options={SIDE_OPTIONS} onChange={(side) => update({ side })} />
              </div>
            )}
            {revealed && game.year !== undefined && artist && (
              <div className="after-reveal">
                {track?.link && <a className="open-link" href={track.link} target="_blank" rel="noopener">Abrir na Deezer</a>}
                <button type="button" className="block-artist" disabled={blocked.has(artist)} onClick={() => blockArtist(artist)}>
                  <BlockIcon /><span>{blocked.has(artist) ? 'Na lista de bloqueados' : `Bloquear ${artist}`}</span>
                </button>
              </div>
            )}
            <p className={`status${status.kind === 'error' ? ' error' : ''}`} role="status" aria-live="polite">{status.text}</p>
          </section>

          <History history={game.history} onBlock={blockArtist} onClear={actions.clearHistory} />

          {/* Presos ao fundo, como num leitor de música: as opções e a resposta aparecem sem mexer nos botões. */}
          <div className={`dock${phase === 'playing' ? ' is-playing' : ''}`}>
            <Progress clip={game.clip} playing={phase === 'playing'} defaultMs={settings.duration * 1000} />
            <div className="dock-row">
              <Controls phase={phase} hasTrack={!!track} revealed={revealed}
                onPlay={actions.play} onReplay={actions.replay} onNext={() => void actions.next()} onReveal={actions.reveal} />
            </div>
          </div>
        </main>
      </div>
      <div className="scrim" onClick={closeMenu} />
    </div>
  );
}
