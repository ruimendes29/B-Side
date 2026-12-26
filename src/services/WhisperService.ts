// Ouve o excerto de 30 s da Deezer com o Whisper (open source, num Web Worker) para saber que palavras se cantam nele.
// Com voz cantada o Whisper às vezes quase não ouve nada. Por isso, se ouvir poucas palavras,
// devolve null ("não sei") e quem chama não pode assumir que um verso ficou de fora.
import type { LangKey } from '../types';
import { normalize } from '../lib/util';

const RATE = 16000; // o Whisper quer mono a 16 kHz
const MIN_WORDS = 6;
const SERVER_WAIT_MS = 60_000;
const FAST_WAIT_MS = 10_000;
const FAST_PAUSE_MS = 60_000; // depois de falhar (sem chave, limite de pedidos…), quanto tempo não se volta a tentar
const LANGUAGE: Record<LangKey, string> = {
  en: 'english', pt: 'portuguese', br: 'portuguese', es: 'spanish', fr: 'french', it: 'italian', de: 'german',
};

type Reply = { id: number; text?: string; error?: string };
/** Quem ouve em vez deste aparelho (modo TV: o telemóvel do anfitrião). */
export type RemoteListener = (previewUrl: string, lang?: LangKey) => Promise<Set<string> | null>;

/**
 * O iOS mata a página quando ela gasta memória a mais (recarrega-a e, à segunda, mostra um erro), e o Whisper chega para isso.
 * Todos os browsers do iPhone têm este limite. O iPad apresenta-se como Mac, mas tem ecrã tátil.
 */
export const isIos = (ua: string, touchPoints: number) => /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);

class WhisperService {
  private worker: Worker | null = null;
  private nextId = 0;
  private waiting = new Map<number, (r: Reply) => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private remote: RemoteListener | null = null;

  /** No iOS o Whisper corre no servidor (api/hear.ts). */
  private readonly onServer = isIos(navigator.userAgent, navigator.maxTouchPoints);

  /** Modo TV: a TV é fraca (Google TV sem WebGPU), por isso o Whisper corre noutro aparelho. null volta ao local. */
  useRemote(listener: RemoteListener | null) {
    this.remote = listener;
  }

  private fastPausedUntil = 0;

  /** Palavras (normalizadas) que se ouvem no excerto, ou null se o Whisper não ouviu o suficiente ou falhou. */
  async heardWords(previewUrl: string, lang?: LangKey): Promise<Set<string> | null> {
    // Primeiro a Groq, em menos de 1 s e sem carregar o modelo; se não der, ouve-se aqui (ou no outro aparelho).
    if (Date.now() >= this.fastPausedUntil) {
      const text = await askFast(previewUrl, lang && LANGUAGE[lang]).catch(() => null);
      if (text != null) return enough(text);
      this.fastPausedUntil = Date.now() + FAST_PAUSE_MS;
    }
    if (this.remote) return this.remote(previewUrl, lang).catch(() => null);
    // Uma transcrição de cada vez: em paralelo ficavam todas mais lentas.
    const job = this.queue.then(() => this.listen(previewUrl, lang && LANGUAGE[lang]));
    this.queue = job.catch(() => {});
    return job.catch(() => null);
  }

  private async listen(url: string, language?: string) {
    const audio = await decode(url);
    return enough(await (this.onServer ? askServer(audio, language) : this.transcribe(audio, language)));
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

/** As palavras, ou null se forem poucas para se ter a certeza. */
function enough(text: string) {
  const words = new Set(normalize(text).split(' ').filter(Boolean));
  return words.size >= MIN_WORDS ? words : null;
}

const query = (params: Record<string, string | undefined>) => new URLSearchParams(Object.entries(params).filter((p): p is [string, string] => !!p[1]));

/** Transcrição na Groq (api/hear.ts), só com o link do excerto. */
async function askFast(url: string, language?: string) {
  const res = await fetch(`/api/hear?${query({ language, url })}`, { method: 'POST', signal: AbortSignal.timeout(FAST_WAIT_MS) });
  if (!res.ok) throw new Error(`Whisper rápido: ${res.status}`);
  return ((await res.json()) as { text: string }).text;
}

/** Transcrição no processador do servidor (api/hear.ts): envia o som em inteiros de 16 bits (menos de 1 MB). */
async function askServer(audio: Float32Array, language?: string) {
  const res = await fetch(`/api/hear?${query({ language })}`, {
    method: 'POST',
    body: Int16Array.from(audio.subarray(0, RATE * 30), (v) => Math.max(-1, Math.min(1, v)) * 32767), // há excertos maiores, mas só tocam 30 s
    headers: { 'Content-Type': 'application/octet-stream' },
    signal: AbortSignal.timeout(SERVER_WAIT_MS),
  });
  if (!res.ok) throw new Error(`Whisper no servidor: ${res.status}`);
  return ((await res.json()) as { text: string }).text;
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
