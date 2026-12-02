// Ouve o excerto de 30 s da Deezer com o Whisper (open source, num Web Worker) para saber que palavras se cantam nele.
// Com voz cantada o Whisper às vezes quase não ouve nada. Por isso, se ouvir poucas palavras,
// devolve null ("não sei") e quem chama não pode assumir que um verso ficou de fora.
import type { LangKey } from '../types';
import { normalize } from '../lib/util';

const RATE = 16000; // o Whisper quer mono a 16 kHz
const MIN_WORDS = 6;
const LANGUAGE: Record<LangKey, string> = {
  en: 'english', pt: 'portuguese', br: 'portuguese', es: 'spanish', fr: 'french', it: 'italian', de: 'german',
};

type Reply = { id: number; text?: string; error?: string };
/** Quem ouve em vez deste aparelho (modo TV: o telemóvel do anfitrião). */
export type RemoteListener = (previewUrl: string, lang?: LangKey) => Promise<Set<string> | null>;

class WhisperService {
  private worker: Worker | null = null;
  private nextId = 0;
  private waiting = new Map<number, (r: Reply) => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private remote: RemoteListener | null = null;

  /** Modo TV: a TV é fraca (Google TV sem WebGPU), por isso o Whisper corre noutro aparelho. null volta ao local. */
  useRemote(listener: RemoteListener | null) {
    this.remote = listener;
  }

  /** Palavras (normalizadas) que se ouvem no excerto, ou null se o Whisper não ouviu o suficiente ou falhou. */
  heardWords(previewUrl: string, lang?: LangKey): Promise<Set<string> | null> {
    if (this.remote) return this.remote(previewUrl, lang).catch(() => null);
    // Uma transcrição de cada vez: em paralelo ficavam todas mais lentas.
    const job = this.queue.then(() => this.listen(previewUrl, lang && LANGUAGE[lang]));
    this.queue = job.catch(() => {});
    return job.catch(() => null);
  }

  private async listen(url: string, language?: string) {
    const text = await this.transcribe(await decode(url), language);
    const words = new Set(normalize(text).split(' ').filter(Boolean));
    return words.size >= MIN_WORDS ? words : null;
  }

  private transcribe(audio: Float32Array, language?: string) {
    this.worker ??= this.start();
    const id = ++this.nextId;
    return new Promise<string>((resolve, reject) => {
      this.waiting.set(id, (r) => (r.error != null ? reject(new Error(r.error)) : resolve(r.text ?? '')));
      this.worker!.postMessage({ id, audio, language }, [audio.buffer]);
    });
  }

  private start() {
    const w = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<Reply>) => {
      this.waiting.get(e.data.id)?.(e.data);
      this.waiting.delete(e.data.id);
    };
    w.onerror = () => {
      this.waiting.forEach((done, id) => done({ id, error: 'O Whisper falhou.' }));
      this.waiting.clear();
      this.worker = null;
    };
    return w;
  }
}

/** MP3 -> mono a 16 kHz (o decodeAudioData reamostra para o ritmo do contexto). */
async function decode(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Excerto: ${res.status}`);
  const buf = await new OfflineAudioContext(1, RATE * 30, RATE).decodeAudioData(await res.arrayBuffer());
  const mono = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / buf.numberOfChannels;
  }
  return mono;
}

export const whisper = new WhisperService();
