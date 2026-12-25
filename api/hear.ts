// Whisper no servidor (Vercel Function), para os iPhones: no browser deles o modelo gasta memória a mais e o iOS fecha a página.
// Recebe o excerto já em mono a 16 kHz (inteiros de 16 bits) e devolve o texto ouvido. Não guarda nada.
// O mesmo modelo e os mesmos blocos de src/services/whisper.worker.ts.
import { env, pipeline } from '@huggingface/transformers';

env.cacheDir = '/tmp/hf'; // a única pasta com escrita; o modelo (~76 MB) descarrega-se quando a função arranca de novo

const RATE = 16000;
const BLOCK = RATE * 10;
const MAX_BYTES = RATE * 30 * 2;
const LANGUAGES = new Set(['english', 'portuguese', 'spanish', 'french', 'italian', 'german']);

type Asr = (audio: Float32Array, options?: object) => Promise<{ text: string }>;
let asr: Promise<Asr> | null = null;
let queue: Promise<unknown> = Promise.resolve(); // uma transcrição de cada vez: cada uma já ocupa o processador todo

async function transcribe(audio: Float32Array, language: string | null) {
  asr ??= pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', { device: 'cpu', dtype: 'q8' }) as unknown as Promise<Asr>;
  const run = await asr.catch((e) => { asr = null; throw e; });
  const texts: string[] = [];
  for (let s = 0; s < audio.length; s += BLOCK) {
    texts.push((await run(audio.subarray(s, s + BLOCK), { task: 'transcribe', ...(language ? { language } : {}) })).text);
  }
  return texts.join(' ');
}

export async function POST(request: Request) {
  const { host, searchParams } = new URL(request.url);
  // Só páginas deste site: cada pedido gasta ~8 s de processador do plano grátis.
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== (request.headers.get('host') ?? host)) return new Response('Origem não permitida', { status: 403 });
  const language = searchParams.get('language');
  if (language && !LANGUAGES.has(language)) return new Response('Língua desconhecida', { status: 400 });
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return new Response('Excerto demasiado grande', { status: 413 });
  const body = await request.arrayBuffer();
  if (!body.byteLength || body.byteLength % 2 || body.byteLength > MAX_BYTES) return new Response('Excerto inválido', { status: 400 });

  const audio = Float32Array.from(new Int16Array(body), (v) => v / 32768);
  const job = queue.then(() => transcribe(audio, language));
  queue = job.catch(() => {});
  try {
    return Response.json({ text: await job });
  } catch (e) {
    console.error('Whisper:', e);
    return new Response('O Whisper falhou', { status: 500 });
  }
}
