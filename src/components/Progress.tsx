import { memo, useEffect, useRef, useState } from 'react';
import { fmtTime } from '../lib/util';
import type { Clip } from '../hooks/useGame';

/**
 * Barra de progresso do excerto; anima só enquanto toca e fica parada onde estava.
 * A barra é uma animação do browser (não passa pelo React em cada frame); o React só escreve os segundos.
 */
export const Progress = memo(function Progress({ clip, playing, defaultMs }: { clip: Clip | null; playing: boolean; defaultMs: number }) {
  const [elapsed, setElapsed] = useState(0);
  const fill = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!clip) { setElapsed(0); return; }
    if (!playing) return;
    // Arredondado ao segundo: com o mesmo valor o React não redesenha.
    const tick = () => setElapsed(Math.round(Math.min(performance.now() - clip.startedAt, clip.durationMs) / 1000) * 1000);
    tick();
    const timer = window.setInterval(tick, 250);
    const bar = fill.current!.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: clip.durationMs, fill: 'both' });
    bar.startTime = clip.startedAt; // o mesmo relógio do som, mesmo que o primeiro frame se atrase
    return () => {
      clearInterval(timer);
      bar.pause();
      bar.currentTime = Math.min(performance.now() - clip.startedAt, clip.durationMs);
    };
  }, [clip, playing]);

  const total = clip?.durationMs ?? defaultMs;
  return (
    <div className="progress">
      <span>{fmtTime(elapsed)}</span>
      <div className="bar"><div key={clip?.startedAt} ref={fill} className="fill" /></div>
      <span>{fmtTime(total)}</span>
    </div>
  );
});
