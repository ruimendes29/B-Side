// Whisper no servidor (Vercel Function), para os iPhones: no browser deles o modelo gasta memória a mais e o iOS fecha a página.
// Devolve o texto ouvido e não guarda nada. Duas formas:
// - `?url=` (link do excerto na Deezer): Whisper large-v3-turbo na Groq. Precisa de GROQ_API_KEY no Vercel.
// - corpo com o som em mono a 16 kHz (inteiros de 16 bits): reserva, o whisper-base no processador da função (11 a 50 s),
//   com o mesmo modelo e os mesmos blocos de src/services/whisper.worker.ts.

const RATE = 16000;
const BLOCK = RATE * 10;
const MAX_BYTES = RATE * 30 * 2;
const ISO: Record<string, string> = { english: 'en', portuguese: 'pt', spanish: 'es', french: 'fr', italian: 'it', german: 'de' };
const GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';
const FAST_WAIT_MS = 8000;

type Asr = (audio: Float32Array, options?: object) => Promise<{ text: string }>;
let asr: Promise<Asr> | null = null;
let queue: Promise<unknown> = Promise.resolve(); // uma transcrição de cada vez: cada uma já ocupa o processador todo

async function transcribe(audio: Float32Array, language: string | null) {
  // Só se carrega aqui, para o caminho rápido não esperar pela biblioteca.
  asr ??= import('@huggingface/transformers').then(({ env, pipeline }) => {
    env.cacheDir = '/tmp/hf'; // a única pasta com escrita; o modelo (~76 MB) descarrega-se quando a função arranca de novo
    return pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', { device: 'cpu', dtype: 'q8' }) as unknown as Promise<Asr>;
  });
  const run = await asr.catch((e) => { asr = null; throw e; });
  const texts: string[] = [];
  for (let s = 0; s < audio.length; s += BLOCK) {
    texts.push((await run(audio.subarray(s, s + BLOCK), { task: 'transcribe', ...(language ? { language } : {}) })).text);
  }
  return texts.join(' ');
}

/** Só excertos da Deezer: a função não pode servir para ir buscar outros endereços. */
function isPreview(link: string) {
  try {
    const { protocol, hostname } = new URL(link);
    return protocol === 'https:' && hostname.endsWith('.dzcdn.net');
  } catch {
    return false;
  }
}

async function transcribeFast(link: string, language: string | null, key: string): Promise<string> {
  const signal = AbortSignal.timeout(FAST_WAIT_MS);
  const clip = await fetch(link, { signal, redirect: 'error' });
  if (!clip.ok) throw new Error(`Excerto: ${clip.status}`);
  const form = new FormData();
  form.append('file', await clip.blob(), 'excerto.mp3');
  form.append('model', 'whisper-large-v3-turbo');
  if (language) form.append('language', ISO[language]);
  const res = await fetch(GROQ, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal });
  if (!res.ok) throw new Error(`Groq: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return ((await res.json()) as { text: string }).text;
}

export async function POST(request: Request) {
  const { host, searchParams } = new URL(request.url);
  // Só páginas deste site: cada pedido gasta ~8 s de processador do plano grátis.
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== (request.headers.get('host') ?? host)) return new Response('Origem não permitida', { status: 403 });
  const language = searchParams.get('language');
  if (language && !Object.hasOwn(ISO, language)) return new Response('Língua desconhecida', { status: 400 });
  const link = searchParams.get('url');
  if (link !== null) {
    if (!isPreview(link)) return new Response('Link inválido', { status: 400 });
    const key = process.env.GROQ_API_KEY?.trim();
    if (!key) return new Response('Sem GROQ_API_KEY', { status: 501 });
    try {
      return Response.json({ text: await transcribeFast(link, language, key) });
    } catch (e) {
      console.error('Whisper rápido:', e);
      return new Response('A Groq falhou', { status: 502 });
    }
  }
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
