// Whisper no servidor (Vercel Function), para os iPhones: no browser deles o modelo gasta memória a mais e o iOS fecha a página.
// Devolve o texto ouvido e não guarda nada. Duas formas:
// - `?url=` (link do excerto na Deezer): um modelo alojado, pelo AI Gateway do Vercel. Sem chave: o Vercel junta o token a cada pedido.
// - corpo com o som em mono a 16 kHz (inteiros de 16 bits): reserva, o whisper-base no processador da função (11 a 50 s),
//   com o mesmo modelo e os mesmos blocos de src/services/whisper.worker.ts.

const RATE = 16000;
const BLOCK = RATE * 10;
const MAX_BYTES = RATE * 30 * 2;
const LANGUAGES = new Set(['english', 'portuguese', 'spanish', 'french', 'italian', 'german']);
const GATEWAY = 'https://ai-gateway.vercel.sh/v4/ai/transcription-model';
const FAST_MODEL = 'microsoft/mai-transcribe-2.5'; // ~0,0008 $ por excerto, dos créditos do AI Gateway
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

async function transcribeFast(link: string, token: string): Promise<string> {
  const signal = AbortSignal.timeout(FAST_WAIT_MS);
  const clip = await fetch(link, { signal, redirect: 'error' });
  if (!clip.ok) throw new Error(`Excerto: ${clip.status}`);
  const audio = Buffer.from(await clip.arrayBuffer()).toString('base64');
  const res = await fetch(GATEWAY, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'ai-gateway-protocol-version': '0.0.1',
      'ai-transcription-model-specification-version': '4',
      'ai-model-id': FAST_MODEL,
    },
    body: JSON.stringify({ audio, mediaType: 'audio/mpeg' }),
    signal,
  });
  if (!res.ok) throw new Error(`AI Gateway: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return ((await res.json()) as { text: string }).text;
}

export async function POST(request: Request) {
  const { host, searchParams } = new URL(request.url);
  // Só páginas deste site: cada pedido gasta ~8 s de processador do plano grátis.
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== (request.headers.get('host') ?? host)) return new Response('Origem não permitida', { status: 403 });
  const language = searchParams.get('language');
  if (language && !LANGUAGES.has(language)) return new Response('Língua desconhecida', { status: 400 });
  const link = searchParams.get('url');
  if (link !== null) {
    if (!isPreview(link)) return new Response('Link inválido', { status: 400 });
    const token = request.headers.get('x-vercel-oidc-token');
    if (!token) return new Response('Sem token do Vercel', { status: 501 });
    try {
      return Response.json({ text: await transcribeFast(link, token) });
    } catch (e) {
      console.error('AI Gateway:', e);
      return new Response('O AI Gateway falhou', { status: 502 });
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
