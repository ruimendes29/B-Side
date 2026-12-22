// Excerto ao contrário, para a categoria "Ao contrário".
const reversed = new Map<string, Promise<string>>();

/** O excerto de trás para a frente, num WAV mono (o <audio> não toca ao contrário). Guarda só o último. */
export function reverseClip(url: string): Promise<string> {
  if (!reversed.has(url)) {
    for (const old of reversed.values()) old.then(URL.revokeObjectURL, () => {});
    reversed.clear();
    const p = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`excerto ${res.status}`);
      const audio = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await res.arrayBuffer());
      return URL.createObjectURL(new Blob([wav(audio.getChannelData(0).reverse(), audio.sampleRate)], { type: 'audio/wav' }));
    })();
    p.catch(() => reversed.delete(url));
    reversed.set(url, p);
  }
  return reversed.get(url)!;
}

/** WAV de 16 bits, mono. */
export function wav(samples: Float32Array, rate: number) {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); out.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  text(36, 'data'); out.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return out;
}
