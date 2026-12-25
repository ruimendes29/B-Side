import { sleep } from './util';

/**
 * Faz os pedidos um de cada vez, com uma pausa entre eles, e repete quando a API
 * responde com "demasiados pedidos" (MusicBrainz: 503, Wikidata: 429), com um erro do servidor ou não responde.
 * Com `pauseMs`, depois de esgotar as tentativas recusa logo os pedidos durante esse tempo: com o serviço em baixo, ninguém espera.
 */
export class RequestQueue {
  private queue: Promise<unknown> = Promise.resolve();

  private pausedUntil = 0;

  constructor(private readonly opts: { gapMs: number; retryStatus: number; retries: number; retryDelayMs: (attempt: number) => number; name: string; pauseMs?: number }) {}

  fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
    const { gapMs, retryStatus, retries, retryDelayMs, name, pauseMs = 0 } = this.opts;
    const paused = () => Date.now() < this.pausedUntil;
    if (paused()) return Promise.reject(new Error(`${name} em baixo`));
    const run = this.queue.then(async () => {
      if (paused()) throw new Error(`${name} em baixo`);
      for (let attempt = 0; ; attempt++) {
        // Os 502/503 sem CORS chegam aqui como falha de rede (res null).
        const res = await fetch(url, init).catch(() => null);
        if (res?.ok) return (await res.json()) as T;
        const busy = !res || res.status === retryStatus || res.status >= 500;
        if (!busy || attempt === retries) {
          if (busy) this.pausedUntil = Date.now() + pauseMs;
          throw new Error(`${name} ${res?.status ?? 'sem resposta'}`);
        }
        await sleep(retryDelayMs(attempt));
      }
    });
    this.queue = run.catch(() => {}).then(() => (paused() ? undefined : sleep(gapMs)));
    return run;
  }
}
