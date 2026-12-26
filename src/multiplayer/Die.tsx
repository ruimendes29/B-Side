import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { DIE_MS } from './party';
import { avatarColor } from './PlayerName';
import './die.css';

// Face voltada para o jogador, rotação X/Y e posições das pintas numa grelha 3 × 3.
const faces: [number, number, number[]][] = [
  [0, 0, [4]], [0, 90, [0, 8]], [-90, 0, [0, 4, 8]],
  [90, 0, [0, 2, 6, 8]], [0, -90, [0, 2, 4, 6, 8]], [0, 180, [0, 2, 3, 5, 6, 8]],
];

export function Die({ value }: { value?: number }) {
  const [x, y] = faces[(value ?? 5) - 1];
  return (
    <span className={`die cube-view${value ? '' : ' idle'}`} role="img" aria-label={value ? `Saiu ${value}` : 'Dado por lançar'}>
      <span className="cube-body" style={{ '--rx': `${-x}deg`, '--ry': `${-y}deg` } as CSSProperties}>
        {faces.map(([a, b, dots], i) => (
          <span key={i} style={{ transform: `rotateX(${a}deg) rotateY(${b}deg) translateZ(.5em)` }}>
            {dots.map(d => <i key={d} style={{ gridArea: `${1 + Math.floor(d / 3)} / ${1 + d % 3}` }} />)}
          </span>
        ))}
        {/* Planos interiores opacos fecham os cantos arredondados durante a rotação. */}
        {faces.map(([a, b], i) => (
          <span key={`core-${i}`} className="cube-core" style={{ transform: `rotateX(${a}deg) rotateY(${b}deg) translateZ(.48em)` }} />
        ))}
      </span>
    </span>
  );
}

export function FlyingDie({ value, id, name }: { value: number; id: string; name?: string }) {
  return (
    <div className="flying-die" style={{ '--flight': `${DIE_MS}ms`, '--accent': avatarColor(id) } as CSSProperties}>
      <Die value={value} />
      {name && <small>{name}</small>}
    </div>
  );
}

export function FlickDie({ launch }: { launch: () => Promise<unknown> }) {
  const start = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const send = () => {
    if (busy) return;
    setBusy(true);
    navigator.vibrate?.(20);
    void launch().catch(() => setBusy(false));
  };
  function release(e: PointerEvent<HTMLButtonElement>) {
    const p = start.current;
    if (p?.id !== e.pointerId) return;
    start.current = null;
    const distance = Math.hypot(e.clientX - p.x, e.clientY - p.y);
    if (distance >= 32 && distance >= .28 * (e.timeStamp - p.t)) send();
    else if (e.pointerType !== 'mouse') setRetry(true);
  }
  return (
    <button className="flick-die" type="button" disabled={busy} aria-label="Lançar o dado"
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
      }}
      onPointerCancel={() => { start.current = null; }}
      onPointerUp={release}
      onClick={e => {
        // Teclado, leitor de ecrã ou clique de rato. Um toque gera também um click.
        if (!e.detail || (e.nativeEvent as PointerEventInit).pointerType === 'mouse') send();
      }}>
      <Die />
      <strong>{busy ? 'A lançar…' : retry ? 'Desliza mais depressa ↑' : 'Desliza o dado ↑'}</strong>
    </button>
  );
}
