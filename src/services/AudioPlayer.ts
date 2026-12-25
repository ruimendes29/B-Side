const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

/** Um único <audio> para os excertos. */
export class AudioPlayer {
  private readonly audio = new Audio();
  private unlocked = false;
  /** Excertos já descarregados (link -> blob): tocam sem esperar pela rede. Só o atual e o próximo. */
  private readonly ready = new Map<string, string>();

  constructor() {
    this.audio.preload = 'auto';
  }

  /** Chamar dentro de um clique, antes de qualquer await, para o iOS deixar tocar som depois. */
  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    this.audio.src = SILENT;
    this.audio.play().catch(() => {});
  }

  /** Descarrega o excerto antes de ser preciso. Se falhar, `play` usa o link. */
  async preload(url: string) {
    if (this.ready.has(url)) return;
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const blob = URL.createObjectURL(await res.blob());
      if (this.ready.has(url)) { URL.revokeObjectURL(blob); return; } // dois pedidos ao mesmo tempo
      this.ready.set(url, blob);
      for (const [old, oldBlob] of this.ready) {
        if (this.ready.size <= 2) break;
        if (oldBlob === this.audio.src) continue; // está a tocar
        URL.revokeObjectURL(oldBlob);
        this.ready.delete(old);
      }
    } catch { /* sem rede: play tenta outra vez */ }
  }

  async play(link: string, startSeconds: number) {
    const { audio } = this;
    const url = this.ready.get(link) ?? link;
    if (audio.src !== url) {
      audio.src = url;
      await new Promise<void>((resolve, reject) => {
        const ok = () => { off(); resolve(); };
        const fail = () => { off(); reject(new Error('Não foi possível carregar o excerto.')); };
        const off = () => { audio.removeEventListener('loadedmetadata', ok); audio.removeEventListener('error', fail); };
        audio.addEventListener('loadedmetadata', ok);
        audio.addEventListener('error', fail);
        audio.load();
      });
    }
    audio.currentTime = startSeconds;
    await audio.play();
  }

  stop() {
    this.audio.pause();
  }
}

export const player = new AudioPlayer();
