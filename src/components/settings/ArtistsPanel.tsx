import { CloseIcon, SearchIcon } from '../icons';
import { Tooltip } from '../../tooltips/Tooltip';
import { useEffect, useId, useRef, useState } from 'react';
import type { ArtistRef, Settings } from '../../types';
import { MAX_ARTISTS, type UpdateSettings } from '../../hooks/useSettings';
import type { SetStatus } from '../../hooks/useStatus';
import { deezer } from '../../services/DeezerService';

/** Pesquisa de artistas na Deezer. `used`: os que já não se podem escolher (Party). */
export function ArtistSearch({ onPick, setStatus, used }: { onPick: (a: ArtistRef) => void; setStatus: SetStatus; used?: Record<string, string> }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ArtistRef[] | null>(null);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const clear = () => { setQuery(''); input.current?.focus(); };

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults(null); return; }
    let current = true; // a pesquisa pode mudar antes de a resposta chegar
    const timer = setTimeout(() => {
      deezer.searchArtists(q)
        .then((list) => current && setResults(list))
        .catch(() => current && (setResults([]), setStatus('Não foi possível pesquisar artistas na Deezer.', 'error')));
    }, 150);
    return () => { current = false; clearTimeout(timer); };
  }, [query, setStatus]);

  return (
    <>
      <div className="field">
        <label htmlFor={id}>Pesquisar artista</label>
        <span className="search">
          <input ref={input} id={id} type="search" placeholder="Ex.: Xutos & Pontapés" autoComplete="off" enterKeyHint="search" value={query}
            onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); clear(); } }} />
          {query
            ? <button type="button" aria-label="Limpar pesquisa" onClick={clear}><CloseIcon /></button>
            : <span className="search-lens"><SearchIcon /></span>}
        </span>
      </div>
      <ul className="artist-results">
        {results?.map((a) => (
          <li key={a.id}><button type="button" disabled={!!used?.[a.id]} onClick={() => { onPick(a); setQuery(''); }}>
            {a.picture && <img src={a.picture} alt="" />}<span>{a.name}{used?.[a.id] && ' (já saiu)'}</span>
          </button></li>
        ))}
        {results?.length === 0 && <li className="empty">Nenhum artista encontrado.</li>}
      </ul>
    </>
  );
}

export function ArtistsPanel({ settings, update, setStatus }: { settings: Settings; update: UpdateSettings; setStatus: SetStatus }) {
  const add = (a: ArtistRef) => {
    if (settings.artists.some((x) => x.id === a.id)) return setStatus(`${a.name} já está escolhido.`);
    if (settings.artists.length >= MAX_ARTISTS) return setStatus(`Podes escolher até ${MAX_ARTISTS} artistas.`);
    update({ artists: [...settings.artists, { id: a.id, name: a.name }] });
  };

  return (
    <section className="panel">
      <h2>Artistas</h2>
      <ArtistSearch onPick={add} setStatus={setStatus} />
      <ul className="blocked">
        {settings.artists.map((a) => (
          <li key={a.id}><span>{a.name}</span>
            <Tooltip content="Remover">
              <button type="button" aria-label={`Remover ${a.name}`} onClick={() => update({ artists: settings.artists.filter((x) => x.id !== a.id) })}><CloseIcon /></button>
            </Tooltip>
          </li>
        ))}
        {!settings.artists.length && <li className="empty">Ainda nenhum artista.</li>}
      </ul>
      <p className="hint">Escolhe um ou mais artistas (até 10). Só tocam músicas deles, e as perguntas são sobre os álbuns de estúdio e a carreira de cada um.</p>
    </section>
  );
}
