import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// O mesmo rewrite de vercel.json (totais do Spotify, ver SpotifyStreamsService).
const proxy = {
  '/streams': { target: 'https://kworb.net', changeOrigin: true, rewrite: (path: string) => path.replace('/streams', '/spotify/artist') },
};

export default defineConfig({ plugins: [react()], server: { proxy }, preview: { proxy } });
