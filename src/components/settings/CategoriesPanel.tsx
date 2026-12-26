import type { Settings } from '../../types';
import type { UpdateSettings } from '../../hooks/useSettings';
import { contextFor, sideFor } from '../../categories/sides';
import { SIDE_OPTIONS, Segmented } from '../Segmented';

export function CategoriesPanel({ settings, update }: { settings: Settings; update: UpdateSettings }) {
  const side = sideFor(settings.mode, settings.side);
  const categories = side?.categories(contextFor(settings)) ?? [];
  return (
    <section className="panel">
      <h2>Categorias</h2>
      {settings.mode !== 'party' && <Segmented value={settings.side} options={SIDE_OPTIONS} onChange={(side) => update({ side })} />}
      {side && (
        <details className="cat-details">
          <summary>
            <span className="cat-dots" aria-hidden="true">{categories.map((c) => <i key={c.key} style={{ background: c.color }} />)}</span>
            Ver as {categories.length} categorias
          </summary>
          <ul className="cat-list">
            {categories.map((c) => (
              <li key={c.key}><i style={{ background: c.color }} /><span><b>{c.name}</b>{c.ask}</span></li>
            ))}
          </ul>
        </details>
      )}
      <p className="hint">Antes de cada música é sorteada uma destas categorias.{settings.mode === 'party' && ' Num queijinho, sai a da cor dele.'}</p>
    </section>
  );
}
