// Jogar sem TV (/host): o telemóvel do anfitrião faz também de TV (toca a música e mostra o QR e as respostas).
import { useState } from 'react';
import { store } from '../lib/util';
import { player } from '../services/AudioPlayer';
import TvApp from './TvApp';

export default function HostApp() {
  const [name, setName] = useState(() => store.get('playerName', ''));
  const [started, setStarted] = useState(false);
  if (started) return <TvApp phoneName={name.trim()} />;

  function start(e: React.FormEvent) {
    e.preventDefault();
    player.unlock(); // dentro do toque: sem isto o iOS não deixa tocar a música mais tarde
    setStarted(true);
  }

  return (
    <div className="player-app">
      <header className="player-top"><span className="brand-name">B-<b>Side</b></span></header>
      <form className="join" onSubmit={start}>
        <h1>Jogar só com telemóveis</h1>
        <p className="hint">Este telemóvel faz de TV: toca a música e mostra as respostas de todos. Também jogas nele.</p>
        <label>O teu nome
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="nickname" />
        </label>
        <button type="submit" className="btn btn-green" disabled={!name.trim()}>Criar jogo</button>
      </form>
    </div>
  );
}
