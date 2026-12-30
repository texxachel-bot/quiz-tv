import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { io, Socket } from 'socket.io-client';

type Player = { id: string; nickname: string; score: number };
type RoomSnapshot = { code: string; players: Player[]; gameMode?: 'quiz' | 'music' };
type Ack = { ok: boolean; room?: RoomSnapshot; error?: string };
type MusicState = {started:boolean;finished:boolean;trackIndex:number;totalTracks:number;category:string;active:boolean;firstBuzz:string|null;submittedAnswer:string|null;attempted:string[];revealed:boolean;title:string|null;artist:string|null};
type MusicTrack = {title:string;artist:string;url:string};
type AuctionState = { players:string[]; passed:string[]; currentTurn:string; currentBid:number; highestBidder:string|null };
type GameState = { started:boolean; finished?:boolean; question:{category:number;question:number;text:string;answer:string;value:number;firstBuzz:string|null;submittedAnswer:string|null;attempted:string[];endsAt:number}|null; used:string[]; auction:AuctionState|null };
const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin.replace(':5173', ':3001');
const CATEGORIES = [
  { name: 'Наука', questions: [
    {value:100,text:'Какая планета ближе всех к Солнцу?',answer:'Меркурий'},
    {value:200,text:'Как называется центр атома?',answer:'Ядро'},
    {value:300,text:'Какой газ поглощают растения при фотосинтезе?',answer:'Углекислый газ'},
    {value:400,text:'Как называется переход вещества из твёрдого состояния сразу в газообразное?',answer:'Сублимация'},
    {value:500,text:'Какой элемент имеет химический символ W?',answer:'Вольфрам'},
    {value:200,text:'Какая звезда находится ближе всего к Земле?',answer:'Солнце'},
    {value:400,text:'Как называется прибор для измерения температуры?',answer:'Термометр'},
    {value:600,text:'Сколько камер у сердца человека?',answer:'Четыре'},
    {value:800,text:'Как называется наука о грибах?',answer:'Микология'},
    {value:1000,text:'Какой газ составляет большую часть атмосферы Земли?',answer:'Азот'},
    {value:0,text:'Как называется линия, соединяющая на карте точки с одинаковой температурой?',answer:'Изотерма'}
  ]},
  { name: 'История', questions: [
    {value:100,text:'Как назывался корабль, на котором Колумб достиг Америки?',answer:'Санта-Мария (один из кораблей экспедиции)'},
    {value:200,text:'В каком городе находятся пирамиды Гизы?',answer:'Гиза'},
    {value:300,text:'Кто был первым человеком в космосе?',answer:'Юрий Гагарин'},
    {value:400,text:'Как назывался древний торговый путь из Китая в Европу?',answer:'Шёлковый путь'},
    {value:500,text:'Какой договор завершил Первую мировую войну для Германии?',answer:'Версальский договор'},
    {value:200,text:'В какой стране находится Великая Китайская стена?',answer:'Китай'},
    {value:400,text:'Как звали первого российского императора?',answer:'Пётр Первый'},
    {value:600,text:'Какой город был столицей Византийской империи?',answer:'Константинополь'},
    {value:800,text:'Кто написал роман «Война и мир»?',answer:'Лев Толстой'},
    {value:1000,text:'В каком году началась Первая мировая война?',answer:'1914'}
  ]},
  { name: 'География', questions: [
    {value:100,text:'Какой океан самый большой?',answer:'Тихий океан'},
    {value:200,text:'Столица Австралии?',answer:'Канберра'},
    {value:300,text:'Какая река протекает через Египет?',answer:'Нил'},
    {value:400,text:'Какое государство полностью окружено территорией Южной Африки?',answer:'Лесото'},
    {value:500,text:'Какое озеро самое глубокое в мире?',answer:'Байкал'},
    {value:200,text:'На каком материке расположена пустыня Сахара?',answer:'Африка'},
    {value:400,text:'Как называется самая высокая гора Африки?',answer:'Килиманджаро'},
    {value:600,text:'Какой пролив разделяет Европу и Африку?',answer:'Гибралтарский'},
    {value:800,text:'Столица Канады?',answer:'Оттава'},
    {value:1000,text:'Какое государство имеет наибольшее число часовых поясов с учётом заморских территорий?',answer:'Франция'}
  ]},
  { name: 'Кино и музыка', questions: [
    {value:100,text:'Сколько струн у стандартной гитары?',answer:'Шесть'},
    {value:200,text:'Как зовут снеговика из мультфильма «Холодное сердце»?',answer:'Олаф'},
    {value:300,text:'Какой композитор написал «Лунную сонату»?',answer:'Людвиг ван Бетховен'},
    {value:400,text:'Какая группа выпустила альбом «Abbey Road»?',answer:'The Beatles'},
    {value:500,text:'Кто режиссёр фильма «Начало» (Inception)?',answer:'Кристофер Нолан'},
    {value:200,text:'Как зовут волшебника из книг о Гарри Поттере с именем Альбус?',answer:'Дамблдор'},
    {value:400,text:'Какой инструмент имеет клавиши, педали и струны?',answer:'Фортепиано'},
    {value:600,text:'Кто исполнил песню «Billie Jean»?',answer:'Майкл Джексон'},
    {value:800,text:'Как называется премия Американской киноакадемии?',answer:'Оскар'},
    {value:1000,text:'Какой художник написал картину «Звёздная ночь»?',answer:'Винсент ван Гог'}
  ]},
  { name: 'Вокруг света', questions: [
    {value:100,text:'Сколько дней в високосном году?',answer:'366'},
    {value:200,text:'Как называется боязнь замкнутых пространств?',answer:'Клаустрофобия'},
    {value:300,text:'Сколько континентов принято выделять в модели семи континентов?',answer:'Семь'},
    {value:400,text:'Как называется самое быстрое наземное животное?',answer:'Гепард'},
    {value:500,text:'Какой металл жидкий при комнатной температуре?',answer:'Ртуть'},
    {value:200,text:'Сколько минут в одном часе?',answer:'60'},
    {value:400,text:'Как называется детёныш лошади?',answer:'Жеребёнок'},
    {value:600,text:'Какой орган человека отвечает за перекачивание крови?',answer:'Сердце'},
    {value:800,text:'Сколько граней у стандартного кубика?',answer:'Шесть'},
    {value:1000,text:'Как называется самая твёрдая природная форма углерода?',answer:'Алмаз'}
  ]}
];

const MUSIC_LIBRARY: Record<string, MusicTrack[]> = {
  'Ретро 90-х и 2000-х (в стиле)': [
    {title:'Slay The Evil (8-bit)',artist:'CC0 GameDev Music',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/8-bit_Music_for_GameDev_-_01._Slay_The_Evil.opus'},
    {title:'Perilous Dungeon (8-bit)',artist:'CC0 GameDev Music',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/8-bit_Music_for_GameDev_-_02._Perilous_Dungeon.opus'},
    {title:'Mechanical Complex (8-bit)',artist:'CC0 GameDev Music',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/8-bit_Music_for_GameDev_-_04._Mechanical_Complex.opus'},
    {title:'Last Mission (8-bit)',artist:'CC0 GameDev Music',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/8-bit_Music_for_GameDev_-_05._Last_Mission.opus'}
  ],
  'Мультяшная музыка (оригинальные треки)': [
    {title:'Happy Clappy',artist:'John Bartmann · CC0',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/John_Bartmann_-_09_-_Happy_Clappy.ogg'},
    {title:'Bouncy Gypsy Beats',artist:'John Bartmann · CC0',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/John_Bartmann_-_03_-_Bouncy_Gypsy_Beats.ogg'},
    {title:'Childhood Scene',artist:'Komiku · CC0',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/Komiku_-_01_-_Childhood_scene.ogg'}
  ],
  'Киношная музыка (инструменталы)': [
    {title:'Chill Out Theme',artist:'Komiku · CC0',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/Komiku_-_02_-_Chill_Out_Theme.ogg'},
    {title:'Arpeggio Dreamer',artist:'dolphinana · CC0',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/Arpeggio_Dreamer.ogg'},
    {title:'Last Mission',artist:'CC0 GameDev Music',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/8-bit_Music_for_GameDev_-_05._Last_Mission.opus'}
  ],
  'Музыка в стиле сериалов': [
    {title:'High Technologic Beat Explosion',artist:'Loyalty Freak Music · CC0',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/Loyalty_Freak_Music_-_02_-_High_Technologic_Beat_Explosion.ogg'},
    {title:'Bitpop',artist:'Laurel Wreath of Victors · CC0',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/Bitpop.wav'},
    {title:'Chill Beat',artist:'Maddy · CC0',url:'https://commons.wikimedia.org/wiki/Special:Redirect/file/Chill_Beat.ogg'}
  ]
};
MUSIC_LIBRARY['Смешанная подборка'] = Object.values(MUSIC_LIBRARY).flat();

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [selectedMode, setSelectedMode] = useState<'quiz' | 'music'>('quiz');
  const [musicTracks, setMusicTracks] = useState<MusicTrack[]>(MUSIC_LIBRARY['Смешанная подборка']);
  const [musicCategory, setMusicCategory] = useState('Смешанная подборка');
  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const [musicState, setMusicState] = useState<MusicState>({started:false,finished:false,trackIndex:-1,totalTracks:0,category:'',active:false,firstBuzz:null,submittedAnswer:null,attempted:[],revealed:false,title:null,artist:null});
  const audioRef = useRef<HTMLAudioElement>(null);
  const playTimerRef = useRef<number | undefined>(undefined);
  const [nickname, setNickname] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const [status, setStatus] = useState('Подключение к серверу…');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gameStarted, setGameStarted] = useState(false);
  const [selected, setSelected] = useState<{category:number;question:number}|null>(null);
  const [revealed, setRevealed] = useState(false);
  const [used, setUsed] = useState<string[]>([]);
  const [round, setRound] = useState(0);
  const [gameState, setGameState] = useState<GameState>({started:false,question:null,used:[],auction:null});
  const code = useMemo(() => {
    const m = location.pathname.match(/^\/join\/([A-Z0-9]+)$/i);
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
    s.on('music:state', (m:MusicState) => { setMusicState(m); setGameStarted(m.started); if (!m.firstBuzz) setAnswerText(''); });
    s.on('game:state', (g:GameState) => { setGameState(g); if (!g.question || !g.question.firstBuzz) setAnswerText(''); setGameStarted(g.started); setUsed(g.used || []); setRound((g.used || []).length >= 25 ? 1 : 0); if (!g.question) setSelected(null); else setSelected({category:g.question.category,question:g.question.question}); });
    return () => { s.disconnect(); };
  }, []);
  const toggleVoiceInput = () => {
    if (listening) { recognitionRef.current?.stop(); setListening(false); return; }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) { setError('Голосовой ввод не поддерживается этим браузером. Используй клавиатуру или микрофон на клавиатуре.'); return; }
    const recognition = new SpeechRecognition();
    recognition.lang = 'ru-RU';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onstart = () => { setListening(true); setError(''); };
    recognition.onresult = (event: any) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) transcript += event.results[i][0].transcript;
      setAnswerText(transcript.trim());
    };
    recognition.onerror = (event: any) => {
      setListening(false);
      setError(event.error === 'not-allowed' ? 'Разреши браузеру доступ к микрофону.' : 'Не удалось распознать речь. Попробуй ещё раз.');
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    try { recognition.start(); } catch { setListening(false); setError('Не удалось включить микрофон. Попробуй ещё раз.'); }
  };
  const create = () => {
    if (!socket?.connected || busy) return;
    setBusy(true); setError('');
    socket.emit('room:create', { gameMode: selectedMode }, (r: Ack) => {
      setBusy(false);
      if (!r.ok || !r.room) setError(r.error || 'Не удалось создать комнату');
      else setRoom(r.room);
    });
  };
  const playMusicTrack = () => {
    const track=musicTracks[activeTrackIndex]; if (!track || !socket?.connected) return;
    const audio=audioRef.current; if (!audio) return;
    if (playTimerRef.current) window.clearTimeout(playTimerRef.current);
    audio.pause(); audio.src=track.url; audio.currentTime=0;
    audio.play().then(()=>{playTimerRef.current=window.setTimeout(()=>audio.pause(),8000);}).catch(()=>setError('Браузер не разрешил воспроизведение. Нажми кнопку ещё раз.'));
    socket.emit('music:play',{index:activeTrackIndex,title:track.title,artist:track.artist,category:musicCategory},(r:Ack)=>{
      if (!r.ok) {audio.pause();setError(r.error||'Не удалось начать фрагмент');}
    });
  };
  const nextMusicTrack = () => {
    if (playTimerRef.current) window.clearTimeout(playTimerRef.current); audioRef.current?.pause();
    setActiveTrackIndex(i=>Math.min(i+1,Math.max(0,musicTracks.length-1)));
    socket?.emit('music:next',(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось переключить фрагмент');});
  };
  const startMusicGame = () => {
    socket?.emit('music:start',{totalTracks:musicTracks.length,category:musicCategory},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось начать музыкальную игру');});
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
    <div className="eyebrow">ШЕВЧЕНКО LIFE</div><h1>Войти в игру</h1><p className="muted">Комната <b>{code}</b></p>
    {!room ? <><label htmlFor="nickname">Твоё имя</label><input id="nickname" value={nickname} maxLength={20} onChange={e => setNickname(e.target.value)} placeholder="Например, Катя"/><button disabled={!nickname.trim() || !socket?.connected || busy} onClick={join}>{busy ? 'Подключаем…' : 'Присоединиться'}</button></> :
      <div className="joined"><div className="success-mark">✓</div><h2>Ты в игре, {nickname}!</h2>{room.gameMode==='music' ? (musicState.started ? <div className="music-phone"><h2>УГАДАЙ МЕЛОДИЮ</h2>{musicState.finished ? <p>Игра окончена. Смотри результаты на телевизоре.</p> : musicState.revealed ? <div className="answer-reveal">Ответ: <b>{musicState.title}</b>{musicState.artist ? ' — '+musicState.artist : ''}</div> : musicState.active ? musicState.firstBuzz===socket?.id ? <><p>Ты первым нажал кнопку! Напиши название песни или исполнителя:</p><textarea className="answer-input" value={answerText} maxLength={200} onChange={e=>setAnswerText(e.target.value)} placeholder="Название или исполнитель"/><button disabled={!answerText.trim()} onClick={()=>socket?.emit('music:answer',{answer:answerText.trim()},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось отправить ответ');else setError('Ответ отправлен ведущему.');})}>ОТПРАВИТЬ</button></> : musicState.firstBuzz ? <p>Первым отвечает другой игрок. Ждите следующего фрагмента.</p> : <><p>Слушай фрагмент и угадывай!</p><button disabled={musicState.attempted.includes(socket?.id||'')} onClick={()=>socket?.emit('music:buzz',(r:Ack)=>{if(!r.ok)setError(r.error||'Кнопка недоступна');})}>ЗНАЮ!</button></> : <p>Ведущий готовит следующий фрагмент.</p>}</div> : <p>Ведущий готовит следующий фрагмент. Скоро начнём.</p>) : gameState.auction ? <div className="auction-phone"><h2>АУКЦИОН</h2><p>Текущая ставка: <b>{gameState.auction.currentBid} баллов</b></p>{gameState.auction.currentTurn===socket?.id ? <><p>Ваш ход. Повысить на 100 баллов или выйти?</p><button disabled={(room?.players.find(p=>p.id===socket?.id)?.score ?? 0)<gameState.auction.currentBid+100} onClick={()=>socket?.emit('game:auction:bid',(r:Ack)=>{if(!r.ok)setError(r.error||'Ставка не принята');})}>ПОВЫСИТЬ НА 100</button><button className="secondary-button" onClick={()=>socket?.emit('game:auction:pass',(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось выйти');})}>ПАС</button></> : <p>Ходит: {room?.players.find(p=>p.id===gameState.auction?.currentTurn)?.nickname || 'игрок'}. Ждите своей очереди.</p>}</div> : gameState.started && gameState.question ? <><p className="phone-question">{gameState.question.text}</p>{gameState.question.firstBuzz === socket?.id ? <><p>Ты отвечаешь! Введи ответ:</p><textarea className="answer-input" value={answerText} maxLength={200} onChange={e=>setAnswerText(e.target.value)} placeholder="Напиши свой ответ…"/><button type="button" className="voice-button" onClick={toggleVoiceInput}>{listening ? "ОСТАНОВИТЬ МИКРОФОН" : "🎙️ ОТВЕТИТЬ ГОЛОСОМ"}</button><button disabled={!socket?.connected || !answerText.trim()} onClick={()=>socket?.emit('game:answer',{answer:answerText.trim()},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось отправить ответ');else setError('Ответ отправлен. Жди решения на телевизоре.');})}>ОТПРАВИТЬ ОТВЕТ</button></> : gameState.question.firstBuzz ? <p>Игрок уже отвечает. Жди следующего вопроса или перехвата.</p> : <><p>Знаешь ответ? Нажми кнопку!</p><button disabled={!socket?.connected || gameState.question.attempted.includes(socket.id || '')} onClick={()=>socket?.emit('game:buzz')}>ЗНАЮ!</button></>}</> : <p>Ожидай вопрос на телевизоре.</p>}<div className="player-list">{room.players.map(p => <div className="player" key={p.id}>{p.nickname}<span>{p.score ?? 0} баллов</span></div>)}</div></div>}
    {error && <p className="error">{error}</p>}<p className="connection">{status}</p>
  </section></main>;
  const invite = room ? location.origin + '/join/' + room.code : '';
  const speakWrongAnswer = () => { const spoken = gameState.question?.submittedAnswer || 'Такой версии мы ещё не слышали'; const lines = ['Смелая версия! Но сегодня наука решила поспорить.','Ответ интересный. Жаль, правильный ответ живёт в другой вселенной.','Почти попали… если считать от обратного.','Звучало уверенно! Осталось договориться с правильным ответом.']; const joke = lines[Math.floor(Math.random()*lines.length)] + ' Ваш ответ: ' + spoken; if ('speechSynthesis' in window) { window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(joke); utterance.lang='ru-RU'; utterance.rate=0.95; window.speechSynthesis.speak(utterance); } setError(joke); };
  if (room?.gameMode==='music' && gameStarted) return <main className="tv-shell game-shell music-shell">
    <header className="topbar"><div className="brand">ШЕВЧЕНКО <span>life</span></div><div className="connection">КОМНАТА {room.code}</div></header>
    <div className="game-heading"><div className="eyebrow">СЕМЕЙНАЯ МУЗЫКАЛЬНАЯ ИГРА</div><h1>Угадай мелодию</h1><p className="muted">{musicState.category} · фрагмент {Math.max(0,musicState.trackIndex+1)} из {musicTracks.length}</p></div>
    <section className="score-strip">{room.players.map((p,i)=><div className="score-chip" key={p.id}><span>{i+1}. {p.nickname}</span><b>{p.score}</b></div>)}</section>
    <section className="music-host-card"><audio ref={audioRef} preload="auto"/>
      <h2>{musicState.revealed ? 'Ответ' : musicState.active ? 'Слушаем фрагмент' : 'Подготовка следующего фрагмента'}</h2>
      {musicState.firstBuzz && <div className="submitted-answer"><div>{room.players.find(p=>p.id===musicState.firstBuzz)?.nickname} отвечает</div>{musicState.submittedAnswer || 'Игрок вводит ответ на телефоне…'}</div>}
      {musicState.revealed && <div className="answer-reveal">{musicState.title}{musicState.artist ? ' — '+musicState.artist : ''}</div>}
      <div className="muted">Выбран файл: {musicTracks[activeTrackIndex]?.title || 'не выбран'}</div>
      <div className="question-actions"><button disabled={!musicTracks.length} onClick={playMusicTrack}>Воспроизвести 8 секунд</button>
        {musicState.firstBuzz && musicState.submittedAnswer && <><button onClick={()=>socket?.emit('music:judge',{result:'correct'},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось принять ответ');})}>Верно · +100</button><button className="secondary-button" onClick={()=>socket?.emit('music:judge',{result:'wrong'},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось отклонить ответ');})}>Неверно · −50</button></>}
        <button className="secondary-button" onClick={()=>socket?.emit('music:reveal',(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось открыть ответ');})}>Показать ответ</button>
        <button className="secondary-button" disabled={activeTrackIndex>=musicTracks.length-1} onClick={nextMusicTrack}>Следующий фрагмент</button><button className="secondary-button" onClick={()=>socket?.emit('music:finish',(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось завершить игру');})}>Завершить игру</button></div>
      {error && <p className="error">{error}</p>}<p className="muted">Игроки нажимают «Знаю!» на телефонах. Верный ответ: +100 баллов, неверный: −50 баллов.</p>
    </section></main>;
  if (gameStarted && room && gameState.finished) { const best=Math.max(...room.players.map(p=>p.score)); const winners=room.players.filter(p=>p.score===best); return <main className="tv-shell final-shell"><div className="confetti">{Array.from({length:36},(_,i)=><i key={i} style={{left:(i*17)%100+'%',animationDelay:(i%9)*0.18+'s',transform:'rotate('+(i*37)+'deg)'}}/>)}</div><div className="final-card"><div className="eyebrow">ШЕВЧЕНКО LIFE · ИГРА ОКОНЧЕНА</div><div className="trophy">🏆</div><h1>{winners.length===1?'Победитель!':'У нас ничья!'}</h1><h2>{winners.map(p=>p.nickname).join(' и ')}</h2><div className="final-score">{best} баллов</div><div className="final-list">{[...room.players].sort((a,b)=>b.score-a.score).map(p=><div className="player" key={p.id}>{p.nickname}<span>{p.score} баллов</span></div>)}</div><p className="muted">{winners.length>1?'Победу разделили несколько игроков.':'Поздравляем с победой!'}</p></div></main>; }
  if (gameStarted && room) return <main className="tv-shell game-shell">
    <header className="topbar"><div className="brand">ШЕВЧЕНКО <span>life</span></div><div className="connection">КОМНАТА {room.code}</div></header>
    <div className="game-heading"><div className="eyebrow">БОЛЬШАЯ ИГРА</div><h1>{round===0?'Первый круг':'Второй круг'}</h1></div>
    <section className="score-strip">{room.players.map((p,i)=><div className="score-chip" key={p.id}><span>{i+1}. {p.nickname}</span><b>{p.score ?? 0}</b></div>)}</section>
    {used.length>=50 && !gameState.question && !gameState.auction && !gameState.finished && <section className="auction-panel"><h2>ФИНАЛЬНЫЙ АУКЦИОН</h2><p>Ничья! Игроки с одинаковым наибольшим счётом участвуют в торгах.</p><button onClick={()=>socket?.emit('game:auction:start',(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось начать аукцион');})}>НАЧАТЬ АУКЦИОН</button></section>}
    {gameState.auction && <section className="auction-panel"><div className="eyebrow">ФИНАЛЬНЫЙ АУКЦИОН</div><h2>Текущая ставка: {gameState.auction.currentBid} баллов</h2><p>Ход: <b>{room.players.find(p=>p.id===gameState.auction?.currentTurn)?.nickname || 'игрок'}</b></p><p>Участники: {gameState.auction.players.map(id=>room.players.find(p=>p.id===id)?.nickname).filter(Boolean).join(', ')}</p><p className="muted">С телефона игрок может повысить ставку на 100 или выйти из торгов.</p></section>}
    <section className="game-board">{CATEGORIES.map((cat,ci)=><div className="category-column" key={cat.name}><div className="category-title">{cat.name}</div>{cat.questions.slice(round*5,round*5+5).map((q,qi)=>{const actualQi=qi+round*5;const key=ci+'-'+actualQi;return <button className="question-cell" key={key} disabled={used.includes(key)} onClick={()=>{setSelected({category:ci,question:actualQi});setRevealed(false);setError('');socket?.emit('game:open',{category:ci,question:actualQi,text:cat.questions[actualQi].text,answer:cat.questions[actualQi].answer,value:q.value},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось открыть вопрос');});}}>{used.includes(key)?'—':q.value}</button>;})}</div>)}</section>
    {selected && <div className="question-overlay"><section className="question-card"><div className="eyebrow">{CATEGORIES[selected.category].name} · {gameState.question?.value ?? CATEGORIES[selected.category].questions[selected.question].value} БАЛЛОВ</div><h2>{CATEGORIES[selected.category].questions[selected.question].text}</h2>{gameState.question?.firstBuzz ? <div className="answer-reveal"><div>Отвечает: {room.players.find(p=>p.id===gameState.question?.firstBuzz)?.nickname || 'Игрок'}</div>{gameState.question.submittedAnswer ? <div className="submitted-answer">Ответ: {gameState.question.submittedAnswer}</div> : <div className="muted">Игрок вводит ответ на телефоне…</div>}</div> : <div className="muted">Ожидаем нажатия игрока «Знаю» · 15 секунд</div>}{error && <p className="error">{error}</p>}<div className="question-actions"><button onClick={()=>setRevealed(true)}>Показать ответ</button>{revealed && <div className="answer-reveal">Правильный ответ: {CATEGORIES[selected.category].questions[selected.question].answer}</div>}{gameState.question?.firstBuzz && <><button onClick={()=>socket?.emit('game:judge',{result:'correct'})}>Верно · начислить баллы</button><button className="secondary-button" onClick={()=>{speakWrongAnswer();socket?.emit('game:judge',{result:'wrong'});}}>{selected.category===0 && selected.question===10 ? 'Неверно · завершить аукцион' : 'Неверно · перехват'}</button></>}<button className="secondary-button" onClick={()=>socket?.emit('game:judge',{result:'skip'})}>Пропустить вопрос</button></div></section></div>}
    <footer>Шевченко life · Игровое поле</footer>
  </main>;
  return <main className="tv-shell">
    <header className="topbar"><div className="brand">ШЕВЧЕНКО <span>life</span></div><div className="connection">{status}</div></header>
    <section className="hero"><div className="eyebrow">ВИКТОРИНА ДЛЯ ДРУЗЕЙ И СЕМЬИ</div><h1>Проверь, кто здесь<br/><span>самый эрудированный</span></h1><p className="muted">Подключите телефоны и играйте вместе на большом экране.</p></section>
    {!room ? <section className="panel create-panel"><div className="qr-placeholder">?</div><div><h2>Выберите игру</h2><div className="mode-picker"><button className={selectedMode==='quiz'?'mode-option active':'mode-option'} onClick={()=>setSelectedMode('quiz')}>Викторина</button><button className={selectedMode==='music'?'mode-option active':'mode-option'} onClick={()=>setSelectedMode('music')}>Угадай мелодию</button></div>{selectedMode==='quiz' ? <p className="muted">Вопросы, ответы и соревнование на знания.</p> : <><p className="muted">В игре готовые бесплатные треки CC0 в стиле ретро, мультфильмов, кино и сериалов. Это не оригинальные хиты и саундтреки.</p><label className="music-file-label">Категория<select value={musicCategory} onChange={e=>{setMusicCategory(e.target.value);setMusicTracks(MUSIC_LIBRARY[e.target.value] || MUSIC_LIBRARY['Смешанная подборка']);setActiveTrackIndex(0);}}><option>Смешанная подборка</option><option>Ретро 90-х и 2000-х (в стиле)</option><option>Мультяшная музыка (оригинальные треки)</option><option>Киношная музыка (инструменталы)</option><option>Музыка в стиле сериалов</option></select></label><p className="muted">В подборке: {musicTracks.length} фрагментов. Для воспроизведения нужен интернет.</p></>}<button disabled={!socket?.connected || busy} onClick={create}>{busy ? 'Создаём…' : 'Создать комнату'}</button>{error && <p className="error">{error}</p>}</div></section> :
      <section className="lobby"><div className="panel invite-panel"><div><div className="eyebrow">КОД КОМНАТЫ</div><div className="room-code">{room.code}</div><p className="muted">Наведите камеру телефона на QR-код</p></div><div className="qr-card"><QRCodeSVG value={invite} size={190} level="M"/></div><div className="invite-link">{invite}</div></div>
      <div className="panel players-panel"><div className="players-heading"><div><div className="eyebrow">ИГРОВОЕ ТАБЛО</div><h2>Участники и счёт</h2></div><div className="player-count">{room.players.length}/10</div></div>
      {room.players.length === 0 ? <div className="empty-state">Пока никто не подключился. Отсканируйте QR-код телефоном.</div> : <div className="player-grid">{room.players.map((p,i)=><div className="player-card" key={p.id}><div className="player-name"><span className="player-number">{i+1}</span>{p.nickname}</div><div className="player-score"><strong>{p.score ?? 0}</strong><span>баллов</span></div></div>)}</div>}
      {room.gameMode==='music' ? <><div className="waiting-note">{room.players.length>=2?'Игроки подключились. Можно начинать.':'Для начала нужно минимум 2 игрока.'} В подборке: {musicTracks.length} треков.</div><button className="start-game-button" disabled={room.players.length<2 || musicTracks.length===0} onClick={startMusicGame}>Начать «Угадай мелодию»</button></> : <><div className="waiting-note">{room.players.length >= 2 ? 'Минимум игроков набран. Можно начинать викторину.' : 'Для начала игры нужно минимум 2 игрока.'}</div><button className="start-game-button" disabled={room.players.length<2} onClick={()=>socket?.emit('game:start', {}, (r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось начать игру');})}>Начать викторину</button></>}</div></section>}
    <footer>Шевченко life · Игровое табло</footer>
  </main>;
}
