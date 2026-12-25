// Reserva de músicas já escolhidas (ano e língua confirmados), para "Próxima" não esperar pelas APIs.
// Fica no browser: ao voltar ao site a primeira música também já está escolhida.
// Só guarda os dados da escolha: a letra nunca se guarda e o excerto pede-se de novo, porque o link expira.
import type { Track } from '../types';
import { store } from '../lib/util';

const SIZE = 3;
type Saved = Omit<Track, 'yearPromise' | 'chorus' | 'lyricCheck' | 'streamsCheck'>;

export class TrackPool {
  private tracks: Track[] = [];
  /** A próxima ronda: já saiu da reserva, mas ainda não tocou; se a página fechar, não se perde. */
  private upcoming: Track | null = null;
  private filling = false;
  private epoch = 0; // sobe quando as definições mudam: o que vinha a caminho já não serve

  /** `key`: as definições com que as músicas foram escolhidas. */
  constructor(private key: string, played: Set<string>) {
    const saved = store.get<{ key: string; tracks: Saved[] } | null>('pool', null);
    if (saved?.key !== key || !Array.isArray(saved.tracks)) return;
    this.tracks = saved.tracks.filter((t) => !played.has(t.id)).map((t) => ({ ...t, yearPromise: Promise.resolve(t.year) }));
  }

  get ids() { return [...(this.upcoming ? [this.upcoming] : []), ...this.tracks].map((t) => t.id); }

  /** Definições novas: esvazia. */
  reset(key: string) {
    this.key = key;
    this.epoch++;
    this.tracks = [];
    this.upcoming = null;
    this.filling = false;
    this.save();
  }

  /** A primeira da reserva, ou undefined se estiver vazia. */
  take() {
    this.upcoming = null;
    return this.tracks.shift();
  }

  /** Guarda a música da próxima ronda até ela começar. */
  hold(t: Track) {
    this.upcoming = t;
    this.save();
  }

  /** Devolve músicas tiradas que afinal não serviram para a próxima ronda. */
  giveBack(tracks: Track[]) {
    this.tracks.unshift(...tracks);
    this.save();
  }

  /** Enche a reserva, uma música de cada vez (o MusicBrainz só aceita um pedido por segundo). */
  async fill(pick: () => Promise<Track>) {
    if (this.filling) return;
    this.filling = true;
    const { epoch } = this;
    try {
      while (this.tracks.length < SIZE) {
        const t = await pick();
        t.year = await t.yearPromise;
        if (epoch !== this.epoch) return;
        this.tracks.push(t);
        this.save();
      }
    } catch { /* sem rede ou sem músicas: tenta outra vez na próxima ronda */ } finally {
      if (epoch === this.epoch) this.filling = false;
    }
  }

  private save() {
    const tracks = [...(this.upcoming ? [this.upcoming] : []), ...this.tracks]
      .map(({ yearPromise: _y, chorus: _c, lyricCheck: _l, streamsCheck: _s, ...t }): Saved => t);
    store.set('pool', { key: this.key, tracks });
  }
}
