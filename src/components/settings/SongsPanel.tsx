import type { Settings } from '../../types';
import { DECADES, type UpdateSettings } from '../../hooks/useSettings';
import type { SetStatus } from '../../hooks/useStatus';
import { Segmented } from '../Segmented';

export const decadeLabel = (d: number) => (d < 2000 ? `${String(d).slice(2)}s` : `${d}s`);

const MODES = [['decades', 'Décadas'], ['playlists', 'Playlist'], ['artists', 'Artistas']] as const;
const TV_MODES = [['party', 'Party'], ...MODES] as const;

/** `tv`: o modo Party precisa de telemóveis, por isso só aparece nas definições do jogo na TV. */
export function SongsPanel({ settings, update, setStatus, tv }: { settings: Settings; update: UpdateSettings; setStatus: SetStatus; tv?: boolean }) {
  const toggleDecade = (d: number) => {
    const has = settings.decades.includes(d);
    if (has && settings.decades.length === 1) return setStatus('Escolhe pelo menos uma década.');
    update({ decades: has ? settings.decades.filter((x) => x !== d) : [...settings.decades, d] });
  };

  return (
    <section className="panel">
      <h2>Músicas</h2>
      <Segmented value={settings.mode} options={tv ? TV_MODES : MODES} onChange={(mode) => update({ mode })} />
      {settings.mode === 'party' && (
        <p className="hint">Todos respondem a todas as perguntas, com a categoria e o artista sorteados (das décadas e línguas daqui). Quem acerta lança o dado e escolhe para que lado anda. Quem parar num queijinho escolhe um artista que ainda não tenha saído e joga por ele: tem de acertar e pelo menos um dos outros tem de falhar. Ganha quem juntar os 6. Com 4 ou mais jogadores, de 4 em 4 rondas joga-se em equipa.</p>
      )}
      {(settings.mode === 'decades' || settings.mode === 'party') && (
        <div className="stack">
          <div className="chips" role="group" aria-label="Décadas">
            {DECADES.map((d) => (
              <button key={d} type="button" className="chip" aria-pressed={settings.decades.includes(d)} onClick={() => toggleDecade(d)}>{decadeLabel(d)}</button>
            ))}
          </div>
        </div>
      )}
      {settings.mode === 'playlists' && (
        <label className="field">Link de uma playlist Deezer
          <input
            type="text"
            placeholder="https://www.deezer.com/playlist/…"
            autoComplete="off"
            defaultValue={settings.dzPlaylist}
            onBlur={(e) => update({ dzPlaylist: e.target.value.trim() })}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
        </label>
      )}
    </section>
  );
}
