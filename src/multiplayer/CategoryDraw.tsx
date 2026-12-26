// O sorteio da categoria, em todos os aparelhos: a roleta (só com ícones) roda, para na que saiu e só então se lê o nome.
// Quem sorteia e marca o tempo é a TV (ou o telemóvel do anfitrião); aqui só se mostra.
import { NOTE, categoryIcon } from '../categories/categoryIcons';
import type { Draw } from './session';

const SPIN_MS = 3600;
const HOLD_MS = 2000;
const TURNS = 5;

/** Quanto dura o sorteio no ecrã. Sem roleta (o anfitrião escolheu a categoria) só se diz qual é. */
export const drawMs = (spin: boolean) => (spin ? SPIN_MS : 0) + HOLD_MS;

/** Graus que a roleta roda para a fatia `i` de `n` parar no ponteiro, que está à direita (90°): aí o ícone fica direito. */
export const wheelStop = (i: number, n: number) => TURNS * 360 + 90 - (i * 360) / n;

export function CategoryDraw({ draw }: { draw: Draw }) {
  const { cats, i, spin } = draw;
  const slice = 360 / cats.length;
  const stops = cats.map((c, k) => `#000 ${k * slice}deg ${k * slice + 1}deg, ${c.color} ${k * slice + 1}deg ${(k + 1) * slice}deg`);
  return (
    <section className="cat-draw" style={{ '--cat': cats[i].color, '--spin': `${spin ? SPIN_MS : 0}ms` } as React.CSSProperties}>
      {spin && (
        <div className="wheel" aria-hidden="true">
          <div className="wheel-disc" style={{ '--stop': `${wheelStop(i, cats.length)}deg`, background: `conic-gradient(from ${-slice / 2}deg, ${stops.join(', ')})` } as React.CSSProperties}>
            {cats.map((c, k) => <span key={k} style={{ transform: `rotate(${k * slice - 90}deg)` }}><svg viewBox="0 0 24 24"><path fillRule="evenodd" d={categoryIcon(c.key) ?? NOTE} /></svg></span>)}
          </div>
        </div>
      )}
      <div className="cat-draw-result" role="status">
        <p>Próxima categoria</p>
        <h1>{cats[i].name}</h1>
      </div>
    </section>
  );
}
