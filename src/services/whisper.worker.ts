// Web Worker do Whisper (modelo open source, via transformers.js): transcreve o áudio sem bloquear a página.
// Com WebGPU usa o whisper-base em fp16 (~146 MB, ~1–6 s por excerto); sem WebGPU, o tiny em WASM (~41 MB, mais lento
// e ouve menos). O modelo descarrega-se na primeira vez e fica na cache do browser.
import { env, pipeline } from '@huggingface/transformers';

env.allowLocalModels = false; // sem isto procura /models/ no próprio site e recebe o index.html

const RATE = 16000;
const BLOCK = RATE * 10; // em blocos de 10 s ouve muito mais palavras cantadas do que nos 30 s de uma vez

type Asr = (audio: Float32Array, options?: object) => Promise<{ text: string } | { text: string }[]>;
let asr: Promise<Asr> | null = null;

async function load(): Promise<Asr> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (gpu && (await gpu.requestAdapter().catch(() => null))) {
    try {
      return await pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', { device: 'webgpu', dtype: 'fp16' }) as unknown as Asr;
    } catch { /* WebGPU sem fp16 ou outro problema: cai para o tiny em WASM */ }
  }
  return await pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny', { device: 'wasm', dtype: 'q8' }) as unknown as Asr;
}

self.onmessage = async (e: MessageEvent<{ id: number; audio: Float32Array; language?: string }>) => {
  const { id, audio, language } = e.data;
  try {
    asr ??= load();
    const run = await asr;
    const texts: string[] = [];
    for (let s = 0; s < audio.length; s += BLOCK) {
      // Sem língua, assume inglês e traduz o que ouve: com a língua certa ouve as palavras da letra.
      const out = await run(audio.subarray(s, s + BLOCK), { task: 'transcribe', ...(language ? { language } : {}) });
      texts.push(...(Array.isArray(out) ? out : [out]).map((o) => o.text));
    }
    self.postMessage({ id, text: texts.join(' ') });
  } catch (err) {
    asr = null; // volta a tentar carregar na próxima
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
