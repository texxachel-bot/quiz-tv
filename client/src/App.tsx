import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { io, Socket } from 'socket.io-client';

type Player = { id: string; nickname: string; score: number };
type RoomSnapshot = { code: string; players: Player[] };
type Ack = { ok: boolean; room?: RoomSnapshot; error?: string };
const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin.replace(':5173', ':3001');

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [nickname, setNickname] = useState('');
  const [status, setStatus] = useState('Подключение к серверу…');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const code = useMemo(() => {
    const m = location.pathname.match(/^\\/join\\/([A-Z0-9]+)$/i);
    return m?.[1]?.toUpperCase() || new URLSearchParams(location.search).get('room')?.toUpperCase() || '';
  }, []);
  const joining = Boolean(code);

  useEffect(() => {
    const s = io(SERVER_URL, { transports: ['websocket', 'polling'] });
    setSocket(s);
    s.on('connect', () => setStatus('Соединение установлено'));
    s.on('disconnect', () => setStatus('Связь потеряна. Переподключаемся…'));
    s.on('connect_error', () => setStatus('Не удалось подключиться к серверу'));
    s.on('room:players', setRoom);
    return () => { s.disconnect(); };
  }, []);

  const create = () => {
    if (!socket?.connected || busy) return;
    setBusy(true); setError('');
    socket.emit('room:create', (r: Ack) => {
      setBusy(false);
      if (!r.ok || !r.room) setError(r.error || 'Не удалось создать комнату');
      else setRoom(r.room);
    });
  };
  const join = () => {
    const name = nickname.trim().slice(0, 20);
    if (!socket?.connected || !name || busy) return;
    setBusy(true); setError('');
    socket.emit('room:join', { code, nickname: name }, (r: Ack) => {
      setBusy(false);
      if (!r.ok || !r.room) setError(r.error || 'Не удалось войти');
      else { setRoom(r.room); sessionStorage.setItem('quiz-tv-player', JSON.stringify({ code, nickname: name })); }
    });
  };

  if (joining) return <main className="phone-shell"><section className="panel phone-panel">
    <div className="eyebrow">QUIZ TV</div><h1>Войти в игру</h1><p className="muted">Комната <b>{code}</b></p>
    {!room ? <><label htmlFor="nickname">Твоё имя</label><input id="nickname" value={nickname} maxLength={20} onChange={e => setNickname(e.target.value)} placeholder="Например, Катя"/><button disabled={!nickname.trim() || !socket?.connected || busy} onClick={join}>{busy ? 'Подключаем…' : 'Присоединиться'}</button></> :
      <div className="joined"><div className="success-mark">✓</div><h2>Ты в игре, {nickname}!</h2><p>Смотри на телевизор. Игра начнётся, когда все будут готовы.</p><div className="player-list">{room.players.map(p => <div className="player" key={p.id}>{p.nickname}<span>{p.score ?? 0} баллов</span></div>)}</div></div>}
    {error && <p className="error">{error}</p>}<p className="connection">{status}</p>
  </section></main>;

  const invite = room ? location.origin + '/join/' + room.code : '';
  return <main className="tv-shell">
    <header className="topbar"><div className="brand">QUIZ <span>TV</span></div><div className="connection">{status}</div></header>
    <section className="hero"><div className="eyebrow">ВИКТОРИНА ДЛЯ ДРУЗЕЙ И СЕМЬИ</div><h1>Проверь, кто здесь<br/><span>самый эрудированный</span></h1><p className="muted">Подключите телефоны и играйте вместе на большом экране.</p></section>
    {!room ? <section className="panel create-panel"><div className="qr-placeholder">?</div><div><h2>Создайте игровую комнату</h2><p className="muted">После создания появится QR-код для подключения игроков.</p><button disabled={!socket?.connected || busy} onClick={create}>{busy ? 'Создаём…' : 'Создать комнату'}</button>{error && <p className="error">{error}</p>}</div></section> :
      <section className="lobby"><div className="panel invite-panel"><div><div className="eyebrow">КОД КОМНАТЫ</div><div className="room-code">{room.code}</div><p className="muted">Наведите камеру телефона на QR-код</p></div><div className="qr-card"><QRCodeSVG value={invite} size={190} level="M"/></div><div className="invite-link">{invite}</div></div>
      <div className="panel players-panel"><div className="players-heading"><div><div className="eyebrow">ИГРОВОЕ ТАБЛО</div><h2>Участники и счёт</h2></div><div className="player-count">{room.players.length}/10</div></div>
      {room.players.length === 0 ? <div className="empty-state">Пока никто не подключился. Отсканируйте QR-код телефоном.</div> : <div className="player-grid">{room.players.map((p,i)=><div className="player-card" key={p.id}><div className="player-name"><span className="player-number">{i+1}</span>{p.nickname}</div><div className="player-score"><strong>{p.score ?? 0}</strong><span>баллов</span></div></div>)}</div>}
      <div className="waiting-note">{room.players.length >= 2 ? 'Минимум игроков набран. Можно переходить к викторине.' : 'Для начала игры нужно минимум 2 игрока.'}</div></div></section>}
    <footer>QUIZ TV · Игровое табло</footer>
  </main>;
}