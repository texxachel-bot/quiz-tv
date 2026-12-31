import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { io, Socket } from 'socket.io-client';
import Soundfont from 'soundfont-player';
import { Midi } from '@tonejs/midi';
import { selectGameCategories } from './questions';

type Player = { id: string; nickname: string; score: number };
type RoomSnapshot = { code: string; players: Player[]; gameMode?: 'quiz' | 'music' };
type Ack = { ok: boolean; room?: RoomSnapshot; error?: string; hostToken?: string };
type MusicState = {started:boolean;finished:boolean;trackIndex:number;totalTracks:number;category:string;active:boolean;firstBuzz:string|null;submittedAnswer:string|null;attempted:string[];revealed:boolean;title:string|null;artist:string|null};
type MusicTrack = {title:string;artist:string;slug:string};
type AuctionState = { players:string[]; passed:string[]; currentTurn:string; currentBid:number; highestBidder:string|null };
type GameState = { started:boolean; finished?:boolean; pickerId:string|null; pickerName:string|null; question:{category:number;question:number;text:string;answer:string;value:number;kind?:'frame'|'quote';imageUrl?:string;firstBuzz:string|null;submittedAnswer:string|null;attempted:string[];endsAt:number;judgeStatus?:'judging'|'judged'|'error';judgeCorrect?:boolean;judgeReason?:string}|null; used:string[]; auction:AuctionState|null };
const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin.replace(':5173', ':3001');
const MUSIC_LIBRARY: Record<string, MusicTrack[]> = {
  'Кино и мультфильмы': [
    {title:'Лебединое озеро',artist:'Пётр Чайковский',slug:'swan-lake-theme'},
    {title:'Танец феи Драже',artist:'Пётр Чайковский',slug:'dance-of-the-sugar-plum-fairy'},
    {title:'Лунная соната',artist:'Людвиг ван Бетховен',slug:'moonlight-sonata'},
    {title:'Канон ре мажор',artist:'Иоганн Пахельбель',slug:'canon-in-d'},
    {title:'Утро (Пер Гюнт)',artist:'Эдвард Григ',slug:'morning-mood'},
    {title:'В пещере горного короля',artist:'Эдвард Григ',slug:'in-the-hall-of-the-mountain-king'},
    {title:'Турецкий марш',artist:'Вольфганг Амадей Моцарт',slug:'turkish-march'},
    {title:'Весна (Времена года)',artist:'Антонио Вивальди',slug:'spring'},
    {title:'Хабанера (Кармен)',artist:'Жорж Бизе',slug:'habanera'},
    {title:'Маленькая ночная серенада',artist:'Вольфганг Амадей Моцарт',slug:'eine-kleine-nachtmusik'},
    {title:'Менуэт соль мажор',artist:'Кристиан Петцольд',slug:'minuet-in-g'},
    {title:'Пятая симфония — начало',artist:'Людвиг ван Бетховен',slug:'beethovens-fifth'}
  ],
  'Детские и семейные': [
    {title:'Мерцай, звёздочка',artist:'Традиционная французская мелодия',slug:'twinkle-twinkle-little-star'},
    {title:'Братец Жак',artist:'Французская народная песня',slug:'frere-jacques'},
    {title:'У старого Макдональда была ферма',artist:'Народная песня',slug:'old-macdonald-had-a-farm'},
    {title:'Греби, греби, лодочка',artist:'Народная песня',slug:'row-row-row-your-boat'},
    {title:'Мэри и ягнёнок',artist:'Сара Джозефа Хейл',slug:'mary-had-a-little-lamb'},
    {title:'Лондонский мост',artist:'Английская народная песня',slug:'london-bridge'},
    {title:'Паучок',artist:'Народная песенка',slug:'itsy-bitsy-spider'},
    {title:'Этот старик',artist:'Английская народная песня',slug:'this-old-man'},
    {title:'Лёгкая лодка (Lightly Row)',artist:'Немецкая народная песня',slug:'lightly-row'},
    {title:'Французская лунная песенка',artist:'Народная мелодия',slug:'au-clair-de-la-lune'},
    {title:'Поп идёт за лаской',artist:'Английская народная песня',slug:'pop-goes-the-weasel'},
    {title:'Сакура',artist:'Японская народная мелодия',slug:'sakura-sakura'}
  ],
  'Знакомые мелодии': [
    {title:'К Элизе',artist:'Людвиг ван Бетховен',slug:'fur-elise'},
    {title:'Ода к радости',artist:'Людвиг ван Бетховен',slug:'ode-to-joy'},
    {title:'Зелёные рукава',artist:'Английская народная мелодия',slug:'greensleeves'},
    {title:'Дом восходящего солнца',artist:'Американская народная песня',slug:'house-of-the-rising-sun'},
    {title:'Аллилуйя (Amazing Grace)',artist:'Традиционный гимн',slug:'amazing-grace'},
    {title:'Регтайм «Артист»',artist:'Скотт Джоплин',slug:'the-entertainer'},
    {title:'Скарборо-фэйр',artist:'Английская народная песня',slug:'scarborough-fair'},
    {title:'Ла Кукарача',artist:'Мексиканская народная песня',slug:'la-cucaracha'},
    {title:'Янки Дудл',artist:'Американская народная песня',slug:'yankee-doodle'},
    {title:'О, Сюзанна',artist:'Стивен Фостер',slug:'oh-susanna'},
    {title:'Когда святые маршируют',artist:'Американская народная песня',slug:'when-the-saints-go-marching-in'},
    {title:'Клементина',artist:'Перси Монтроуз',slug:'oh-my-darling-clementine'},
    {title:'Лавандовый синий',artist:'Английская народная песня',slug:'lavenders-blue'},
    {title:'Старое доброе время',artist:'Шотландская народная песня',slug:'auld-lang-syne'},
    {title:'Колыбельная Брамса',artist:'Иоганнес Брамс',slug:'brahms-lullaby'},
    {title:'Моя Бонни над океаном',artist:'Шотландская народная песня',slug:'my-bonnie-lies-over-the-ocean'},
    {title:'Боже, храни короля',artist:'Традиционная мелодия',slug:'god-save-the-king'}
  ],
  'Праздничные и народные': [
    {title:'Jingle Bells',artist:'Джеймс Лорд Пьерпонт',slug:'jingle-bells'},
    {title:'С днём рождения',artist:'Милдред и Патти Хилл',slug:'happy-birthday'},
    {title:'Тихая ночь',artist:'Франц Грубер',slug:'silent-night'},
    {title:'Радуйся, мир',artist:'Лоуэлл Мейсон',slug:'joy-to-the-world'},
    {title:'Deck the Halls',artist:'Уэльская народная мелодия',slug:'deck-the-halls'},
    {title:'We Wish You a Merry Christmas',artist:'Английская народная песня',slug:'we-wish-you-a-merry-christmas'},
    {title:'O Christmas Tree',artist:'Немецкая народная песня',slug:'o-christmas-tree'},
    {title:'Carol of the Bells',artist:'Николай Леонтович',slug:'carol-of-the-bells'},
    {title:'God Rest Ye Merry, Gentlemen',artist:'Английская народная песня',slug:'god-rest-ye-merry-gentlemen'},
  ],
  'Караоке-аранжировки — тест': [
    {title:'No Woman, No Cry',artist:'Bob Marley',slug:'kara-no-woman-no-cry'},
    {title:'Oh, Pretty Woman',artist:'Roy Orbison',slug:'kara-oh-pretty-woman'},
    {title:'New Rules',artist:'Dua Lipa',slug:'kara-new-rules'}
  ],
  'Русские хиты — тест': [
    {title:'Beat Boom',artist:'Мумий Тролль',slug:'ru-beat-boom'},
    {title:'А ты не лётчик',artist:'Олег Газманов',slug:'ru-a-ty-ne-letchik'},
    {title:'20 лет спустя',artist:'Юрий Антонов',slug:'ru-20-let-spustya'},
    {title:'Али-Баба',artist:'Самоцветы',slug:'ru-ali-baba'},
    {title:'5 минут',artist:'Людмила Гурченко',slug:'ru-5-minut'}
  ],
  'Смешанная подборка': []
};
MUSIC_LIBRARY['Смешанная подборка'] = [...MUSIC_LIBRARY['Кино и мультфильмы'], ...MUSIC_LIBRARY['Детские и семейные'], ...MUSIC_LIBRARY['Знакомые мелодии'], ...MUSIC_LIBRARY['Праздничные и народные'], ...MUSIC_LIBRARY['Русские хиты — тест'], ...MUSIC_LIBRARY['Караоке-аранжировки — тест']];


type MidiNote = { pitch:number; start:number; duration:number; velocity:number; instrument:number };
const GM_INSTRUMENTS = 'acoustic_grand_piano bright_acoustic_piano electric_grand_piano honkytonk_piano electric_piano_1 electric_piano_2 harpsichord clavinet celesta glockenspiel music_box vibraphone marimba xylophone tubular_bells dulcimer drawbar_organ percussive_organ rock_organ church_organ reed_organ accordion harmonica tango_accordion acoustic_guitar_nylon acoustic_guitar_steel electric_guitar_jazz electric_guitar_clean electric_guitar_muted overdriven_guitar distortion_guitar guitar_harmonics acoustic_bass electric_bass_finger electric_bass_pick fretless_bass slap_bass_1 slap_bass_2 synth_bass_1 synth_bass_2 violin viola cello contrabass tremolo_strings pizzicato_strings orchestral_harp timpani string_ensemble_1 string_ensemble_2 synthstrings_1 synthstrings_2 choir_aahs voice_oohs synth_choir orchestra_hit trumpet trombone tuba muted_trumpet french_horn brass_section synthbrass_1 synthbrass_2 soprano_sax alto_sax tenor_sax baritone_sax oboe english_horn bassoon clarinet piccolo flute recorder pan_flute blown_bottle shakuhachi whistle ocarina lead_1_square lead_2_sawtooth lead_3_calliope lead_4_chiff lead_5_charang lead_6_voice lead_7_fifths lead_8_bass_and_lead pad_1_new_age pad_2_warm pad_3_polysynth pad_4_choir pad_5_bowed pad_6_metallic pad_7_halo pad_8_sweep fx_1_rain fx_2_soundtrack fx_3_crystal fx_4_atmosphere fx_5_brightness fx_6_goblins fx_7_echoes fx_8_scifi sitar banjo shamisen koto kalimba bag_pipe fiddle shanai tinklebell agogo steel_drums woodblock taiko_drum melodic_tom synth_drum reverse_cymbal guitar_fret_noise breath_noise seashore bird_tweet telephone_ring helicopter applause gunshot'.split(' ');
const soundfontCache = new Map<number, Promise<{play:(note:number,when?:number,options?:{duration?:number;gain?:number})=>AudioBufferSourceNode}>>();
function readMidiNotes(buffer:ArrayBuffer): MidiNote[] {
  const midi = new Midi(buffer);
  const notes = midi.tracks.flatMap(track => track.notes.map(note => ({
    pitch: note.midi,
    start: note.time,
    duration: Math.max(0.06, note.duration),
    velocity: Math.max(1, Math.min(127, Math.round(note.velocity * 127))),
    instrument: track.instrument.number ?? 0
  })));
  return notes.sort((a,b)=>a.start-b.start);
}
export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const hostTokenRef = useRef<string|null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const CATEGORIES = useMemo(() => selectGameCategories(room?.code || ''), [room?.code]);
  const [musicTracks, setMusicTracks] = useState<MusicTrack[]>(MUSIC_LIBRARY['Смешанная подборка']);
  const [musicCategory, setMusicCategory] = useState('Смешанная подборка');
  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const [musicState, setMusicState] = useState<MusicState>({started:false,finished:false,trackIndex:-1,totalTracks:0,category:'',active:false,firstBuzz:null,submittedAnswer:null,attempted:[],revealed:false,title:null,artist:null});
  const audioContextRef = useRef<AudioContext|null>(null);
  const hostAudioRef = useRef<HTMLAudioElement|null>(null);
  const lastSpokenQuestionRef = useRef<string|null>(null);
  const lastReactionRef = useRef<string|null>(null);
  const activeOscillatorsRef = useRef<AudioBufferSourceNode[]>([]);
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
  const [closedAnswer, setClosedAnswer] = useState<string|null>(null);
  const lastClosedQuestionRef = useRef<GameState['question']>(null);
  const [used, setUsed] = useState<string[]>([]);
  const [round, setRound] = useState(0);
  const [gameState, setGameState] = useState<GameState>({started:false,pickerId:null,pickerName:null,question:null,used:[],auction:null});
  const latestGameQuestionRef = useRef<GameState['question']>(null);
  const pendingVerdictRef = useRef<string|null>(null);
  const lastVerdictRef = useRef<string|null>(null);
  latestGameQuestionRef.current = gameState.question;
  const [phoneCategory, setPhoneCategory] = useState<number|null>(null);
  const code = useMemo(() => {
    const m = location.pathname.match(/^\/join\/([A-Z0-9]+)$/i);
    return m?.[1]?.toUpperCase() || new URLSearchParams(location.search).get('room')?.toUpperCase() || '';
  }, []);
  const joining = Boolean(code);
  useEffect(() => {
    const s = io(SERVER_URL, { transports: ['websocket', 'polling'] });
    setSocket(s);
    s.on('connect', () => {
      setStatus('Соединение установлено');
      try {
        const saved=JSON.parse(sessionStorage.getItem('quiz-tv-host')||'null');
        if(saved?.code && saved?.token) {
          hostTokenRef.current=saved.token;
          s.emit('room:host:resume',{code:saved.code,token:saved.token},(r:Ack)=>{
            if(r.ok && r.room) setRoom(r.room);
            else if(r.error) setError(r.error);
          });
        }
      } catch { sessionStorage.removeItem('quiz-tv-host'); }
    });
    s.on('disconnect', () => setStatus('Связь потеряна. Переподключаемся…'));
    s.on('connect_error', () => setStatus('Не удалось подключиться к серверу'));
    s.on('room:players', setRoom);
    s.on('music:state', (m:MusicState) => { setMusicState(m); setGameStarted(m.started); if (!m.firstBuzz) setAnswerText(''); });
    s.on('game:state', (g:GameState) => { setGameState(g); if (!g.question || !g.question.firstBuzz) setAnswerText(''); setGameStarted(g.started); setUsed(g.used || []); setRound((g.used || []).length >= 30 ? 1 : 0); if (!g.question) { setSelected(null); setPhoneCategory(null); } else setSelected({category:g.question.category,question:g.question.question}); });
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
    socket.emit('room:create', { gameMode: 'quiz' }, (r: Ack) => {
      setBusy(false);
      if (!r.ok || !r.room) setError(r.error || 'Не удалось создать комнату');
      else {
        setRoom(r.room);
        if(r.hostToken) { hostTokenRef.current=r.hostToken; sessionStorage.setItem('quiz-tv-host',JSON.stringify({code:r.room.code,token:r.hostToken})); }
      }
    });
  };
  const stopMidiPlayback = () => {
    activeOscillatorsRef.current.forEach(o=>{try{o.stop();}catch{}});
    activeOscillatorsRef.current=[];
    if (playTimerRef.current) window.clearTimeout(playTimerRef.current);
  };
  const playMusicTrack = async () => {
    const track=musicTracks[activeTrackIndex]; if (!track || !socket?.connected) return;
    stopMidiPlayback(); setError('');
    try {
      const response=await fetch('/api/midi/'+encodeURIComponent(track.slug));
      if(!response.ok) throw new Error('Не удалось загрузить ноты этой мелодии.');
      const notes=readMidiNotes(await response.arrayBuffer());
      if(!notes.length) throw new Error('В MIDI-файле нет нот.');
      const Ctx=window.AudioContext || (window as any).webkitAudioContext;
      const ctx=audioContextRef.current || new Ctx(); audioContextRef.current=ctx;
      await ctx.resume();
      const startAt=ctx.currentTime+0.18, clipSeconds=10;
      const playable=notes.filter(n=>n.start<clipSeconds);
      const programs=[...new Set(playable.map(n=>n.instrument))];
      const loaded=await Promise.all(programs.map(async program=>{
        let cached=soundfontCache.get(program);
        if(!cached){
          const name=GM_INSTRUMENTS[program] || 'acoustic_grand_piano';
          cached=Soundfont.instrument(ctx,name,{soundfont:'FluidR3_GM'});
          soundfontCache.set(program,cached);
        }
        return [program,await cached] as const;
      }));
      const instruments=new Map(loaded);
      playable.forEach(n=>{
        const inst=instruments.get(n.instrument) || instruments.get(0);
        if(!inst) return;
        const when=startAt+n.start, duration=Math.min(n.duration,clipSeconds-n.start);
        const volume=Math.max(.025,Math.min(.9,n.velocity/127*.82));
        const source=inst.play(n.pitch,when,{duration:Math.max(.06,duration),gain:volume});
        if(source) activeOscillatorsRef.current.push(source);
      });
      playTimerRef.current=window.setTimeout(()=>{activeOscillatorsRef.current=[];},clipSeconds*1000+300);
      socket.emit('music:play',{index:activeTrackIndex,title:track.title,artist:track.artist,category:musicCategory},(r:Ack)=>{
        if (!r.ok) {stopMidiPlayback();setError(r.error||'Не удалось начать раунд');}
      });
    } catch(e) { stopMidiPlayback(); setError(e instanceof Error?e.message:'Не удалось воспроизвести ноты.'); }
  };
  const nextMusicTrack = () => {
    stopMidiPlayback();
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
      <div className="joined"><div className="success-mark">✓</div><h2>Ты в игре, {nickname}!</h2>{room.gameMode==='music' ? (musicState.started ? <div className="music-phone"><h2>УГАДАЙ МЕЛОДИЮ</h2>{musicState.finished ? <p>Игра окончена. Смотри результаты на телевизоре.</p> : musicState.revealed ? <div className="answer-reveal">Ответ: <b>{musicState.title}</b>{musicState.artist ? ' — '+musicState.artist : ''}</div> : musicState.active ? musicState.firstBuzz===socket?.id ? <><p>Ты первым нажал кнопку! Напиши название песни или исполнителя:</p><textarea className="answer-input" value={answerText} maxLength={200} onChange={e=>setAnswerText(e.target.value)} placeholder="Название или исполнитель"/><button disabled={!answerText.trim()} onClick={()=>socket?.emit('music:answer',{answer:answerText.trim()},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось отправить ответ');else setError('Ответ отправлен ведущему.');})}>ОТПРАВИТЬ</button></> : musicState.firstBuzz ? <p>Первым отвечает другой игрок. Ждите следующего фрагмента.</p> : <><p>Слушай фрагмент и угадывай!</p><button disabled={musicState.attempted.includes(socket?.id||'')} onClick={()=>socket?.emit('music:buzz',(r:Ack)=>{if(!r.ok)setError(r.error||'Кнопка недоступна');})}>ЗНАЮ!</button></> : <p>Ведущий готовит следующий фрагмент.</p>}</div> : <p>Ведущий готовит следующий фрагмент. Скоро начнём.</p>) : gameState.auction ? <div className="auction-phone"><h2>АУКЦИОН</h2><p>Текущая ставка: <b>{gameState.auction.currentBid} баллов</b></p>{gameState.auction.currentTurn===socket?.id ? <><p>Ваш ход. Повысить на 100 баллов или выйти?</p><button disabled={(room?.players.find(p=>p.id===socket?.id)?.score ?? 0)<gameState.auction.currentBid+100} onClick={()=>socket?.emit('game:auction:bid',(r:Ack)=>{if(!r.ok)setError(r.error||'Ставка не принята');})}>ПОВЫСИТЬ НА 100</button><button className="secondary-button" onClick={()=>socket?.emit('game:auction:pass',(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось выйти');})}>ПАС</button></> : <p>Ходит: {room?.players.find(p=>p.id===gameState.auction?.currentTurn)?.nickname || 'игрок'}. Ждите своей очереди.</p>}</div> : gameState.started && gameState.question ? <>{gameState.question.imageUrl && <img className="question-image phone-question-image" src={gameState.question.imageUrl} alt="Кадр из фильма или мультфильма"/>}<p className="phone-question">{gameState.question.text}</p>{gameState.question.firstBuzz === socket?.id ? gameState.question.submittedAnswer !== null ? <><p>Твой ответ отправлен:</p><p className="submitted-answer">{gameState.question.submittedAnswer}</p><p>Изменить ответ нельзя. Жди решения ведущего.</p></> : <><p>Ты отвечаешь! Введи ответ:</p><textarea className="answer-input" value={answerText} maxLength={200} onChange={e=>setAnswerText(e.target.value)} placeholder="Напиши свой ответ…"/><button type="button" className="voice-button" onClick={toggleVoiceInput}>{listening ? "ОСТАНОВИТЬ МИКРОФОН" : "🎙️ ОТВЕТИТЬ ГОЛОСОМ"}</button><button disabled={!socket?.connected || !answerText.trim()} onClick={()=>socket?.emit('game:answer',{answer:answerText.trim()},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось отправить ответ');else setError('Ответ отправлен. Жди решения на телевизоре.');})}>ОТПРАВИТЬ ОТВЕТ</button></> : gameState.question.firstBuzz ? <p>Игрок уже отвечает. Жди следующего вопроса или перехвата.</p> : <><p>Знаешь ответ? Нажми кнопку!</p><button disabled={!socket?.connected || gameState.question.attempted.includes(socket.id || '')} onClick={()=>socket?.emit('game:buzz')}>ЗНАЮ!</button></>}</> : gameState.pickerId===socket?.id ? <div className="phone-picker"><h2>Твой выбор!</h2><p>Ты выбираешь следующий вопрос. Сначала выбери категорию:</p>{phoneCategory===null ? <div className="picker-categories">{CATEGORIES.map((cat,ci)=><button key={cat.name} onClick={()=>setPhoneCategory(ci)}>{cat.name}</button>)}</div> : <><h3>{CATEGORIES[phoneCategory].name}</h3><button className="secondary-button" onClick={()=>setPhoneCategory(null)}>← К категориям</button><div className="picker-values">{CATEGORIES[phoneCategory].questions.slice(round*5,round*5+5).map((q,qi)=>{const actualQi=qi+round*5;const key=phoneCategory+'-'+actualQi;return <button key={key} disabled={used.includes(key)} onClick={()=>{const item=CATEGORIES[phoneCategory].questions[actualQi];socket?.emit('game:choose',{category:phoneCategory,question:actualQi,text:item.text,answer:item.answer,value:item.value,kind:item.kind,imageUrl:item.imageUrl},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось выбрать вопрос');else setPhoneCategory(null);});}}>{used.includes(key)?'Уже сыгран':q.value+' баллов'}</button>;})}</div></>}</div> : gameState.pickerId ? <p>Следующий вопрос выбирает {gameState.pickerName || 'игрок'}.</p> : <p>Ожидай выбор следующего игрока.</p>}<div className="player-list">{room.players.map(p => <div className="player" key={p.id}>{p.nickname}<span>{p.score ?? 0} баллов</span></div>)}</div></div>}
    {error && <p className="error">{error}</p>}<p className="connection">{status}</p>
  </section></main>;
  const invite = room ? location.origin + '/join/' + room.code : '';
  const speakHost = (text: string, onEnded?: () => void) => { hostAudioRef.current?.pause(); const audio = new Audio(`${SERVER_URL}/api/speech?text=${encodeURIComponent(text)}&v=3`); audio.preload='auto'; audio.onended=()=>onEnded?.(); audio.onerror=()=>setError('Не удалось загрузить голос ведущего. Проверь подключение к интернету.'); hostAudioRef.current=audio; void audio.play().catch(()=>setError('Браузер телевизора заблокировал звук. Нажми «Включить голос ведущего» и повтори озвучивание.')); };
  useEffect(() => {
    if (gameStarted && gameState.pickerId && !gameState.question) speakHost(`Следующий выбирает вопрос — ${gameState.pickerName || 'наш игрок'}!`);
  }, [gameState.pickerId, gameState.pickerName, gameStarted]);
  const speakAnswerReaction = () => {
    const q=gameState.question;
    if (!q?.submittedAnswer) return;
    const key=`${q.category}-${q.question}-${q.firstBuzz}-${q.submittedAnswer}`;
    if (lastReactionRef.current===key) return;
    lastReactionRef.current=key;
    const player=room?.players.find(p=>p.id===q.firstBuzz);
    const jokes=['Смелая версия! Уверенность есть — осталось подружить её с фактами.','Так, интрига закручивается. Даже таблица умножения сейчас нервничает.','Ответ яркий! Но у нас сегодня викторина, а не конкурс импровизации.','Вот это заявка! Смелость засчитана, посмотрим, что скажет наука.','Звучит красиво. Жаль, правильный ответ пока не узнал себя.','Аплодисменты за скорость! Точность, кажется, немного отстала.','Такой поворот мы любим. Особенно когда он ведёт к правильному ответу.','Версия интересная. Сейчас проверим, не живёт ли она в параллельной вселенной.','Ого, какая подача! Осталось, чтобы факты тоже вышли на сцену.','Неожиданно! Наш ИИ-судья уже надел очки и внимательно смотрит.'];
    speakHost(`${player?.nickname || 'Игрок'}, твой ответ: ${q.submittedAnswer}. ${jokes[Math.floor(Math.random()*jokes.length)]}`, () => speakHost(`Правильный ответ: ${q.answer}`, () => {
      const latest=latestGameQuestionRef.current;
      if (!latest || latest.category!==q.category || latest.question!==q.question) return;
      if (latest.judgeStatus==='judged') {
        const verdictKey=`${latest.category}-${latest.question}-${latest.firstBuzz}-${latest.submittedAnswer}`;
        if (lastVerdictRef.current!==verdictKey) {
          lastVerdictRef.current=verdictKey;
          speakHost(latest.judgeCorrect ? `Правильно! Плюс ${latest.value} баллов. ${latest.judgeReason||''}` : `Неправильно! Минус ${latest.value} баллов. ${latest.judgeReason||''}`);
        }
      } else pendingVerdictRef.current=`${q.category}-${q.question}-${q.firstBuzz}-${q.submittedAnswer}`;
    }));
  };
  useEffect(() => {
    const q=gameState.question;
    if (!q) {
      const closed=lastClosedQuestionRef.current;
      if (closed) { setClosedAnswer(closed.answer); speakHost(`Правильный ответ: ${closed.answer}`); }
      lastClosedQuestionRef.current=null;
      lastSpokenQuestionRef.current=null;
      lastReactionRef.current=null;
      return;
    }
    lastClosedQuestionRef.current=q;
    setClosedAnswer(null);
    const key=`${q.category}-${q.question}`;
    if (lastSpokenQuestionRef.current!==key) { lastSpokenQuestionRef.current=key; speakHost(q.text); }
    if (q.submittedAnswer) speakAnswerReaction();
  }, [gameState.question?.category, gameState.question?.question, gameState.question?.text, gameState.question?.submittedAnswer, gameState.question?.firstBuzz]);
  useEffect(() => {
    const q=gameState.question;
    if (!q || q.judgeStatus!=='judged' || !q.submittedAnswer) return;
    const key=`${q.category}-${q.question}-${q.firstBuzz}-${q.submittedAnswer}`;
    if (pendingVerdictRef.current===key && lastVerdictRef.current!==key) {
      pendingVerdictRef.current=null;
      lastVerdictRef.current=key;
      speakHost(q.judgeCorrect ? `Правильно! Плюс ${q.value} баллов. ${q.judgeReason||''}` : `Неправильно! Минус ${q.value} баллов. ${q.judgeReason||''}`);
    }
  }, [gameState.question?.judgeStatus, gameState.question?.judgeCorrect, gameState.question?.judgeReason]);
  const judgeQuestion = () => { socket?.emit('game:judge',{result:'skip'},(r:Ack)=>{ if(!r.ok){setError(r.error||'Не удалось пропустить вопрос');return;} setSelected(null);setError(''); }); };
  if (room?.gameMode==='music' && gameStarted) return <main className="tv-shell game-shell music-shell">
    <header className="topbar"><div className="brand">ШЕВЧЕНКО <span>life</span></div><div className="connection">КОМНАТА {room.code}</div></header>
    <div className="game-heading"><div className="eyebrow">СЕМЕЙНАЯ МУЗЫКАЛЬНАЯ ИГРА</div><h1>Угадай мелодию</h1><p className="muted">{musicState.category} · фрагмент {Math.max(0,musicState.trackIndex+1)} из {musicTracks.length}</p></div>
    <section className="score-strip">{room.players.map((p,i)=><div className="score-chip" key={p.id}><span>{i+1}. {p.nickname}</span><b>{p.score}</b></div>)}</section>
    <section className="music-host-card">
      <h2>{musicState.revealed ? 'Ответ' : musicState.active ? 'Слушаем фрагмент' : 'Подготовка следующего фрагмента'}</h2>
      {musicState.firstBuzz && <div className="submitted-answer"><div>{room.players.find(p=>p.id===musicState.firstBuzz)?.nickname} отвечает</div>{musicState.submittedAnswer || 'Игрок вводит ответ на телефоне…'}</div>}
      {musicState.revealed && <div className="answer-reveal">{musicState.title}{musicState.artist ? ' — '+musicState.artist : ''}</div>}
      <div className="muted">Мелодия: {musicTracks[activeTrackIndex]?.title || 'не выбрана'}</div>
      <div className="question-actions"><button disabled={!musicTracks.length} onClick={playMusicTrack}>Сыграть фрагмент · 10 секунд</button>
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
    {used.length>=60 && !gameState.question && !gameState.auction && !gameState.finished && <section className="auction-panel"><h2>ФИНАЛЬНЫЙ АУКЦИОН</h2><p>Ничья! Игроки с одинаковым наибольшим счётом участвуют в торгах.</p><button onClick={()=>socket?.emit('game:auction:start',(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось начать аукцион');})}>НАЧАТЬ АУКЦИОН</button></section>}
    {gameState.auction && <section className="auction-panel"><div className="eyebrow">ФИНАЛЬНЫЙ АУКЦИОН</div><h2>Текущая ставка: {gameState.auction.currentBid} баллов</h2><p>Ход: <b>{room.players.find(p=>p.id===gameState.auction?.currentTurn)?.nickname || 'игрок'}</b></p><p>Участники: {gameState.auction.players.map(id=>room.players.find(p=>p.id===id)?.nickname).filter(Boolean).join(', ')}</p><p className="muted">С телефона игрок может повысить ставку на 100 или выйти из торгов.</p></section>}
    <section className="picker-announcement">{gameState.question ? <p>Идёт вопрос из категории <b>{CATEGORIES[gameState.question.category]?.name}</b>.</p> : gameState.pickerName ? <><h2>Следующий выбирает вопрос</h2><div className="room-code">{gameState.pickerName}</div><p className="muted">Ждём выбор категории и стоимости на телефоне игрока.</p></> : <p>Подготавливаем следующий выбор…</p>}{closedAnswer && !gameState.question && <div className="answer-reveal"><div>Правильный ответ:</div><strong>{closedAnswer}</strong></div>}<button className="secondary-button" onClick={()=>speakHost("Голос ведущего включён. Продолжаем игру!")}>Включить голос ведущего</button></section>
    {selected && <div className="question-overlay"><section className="question-card"><div className="eyebrow">{CATEGORIES[selected.category].name} · {gameState.question?.value ?? CATEGORIES[selected.category].questions[selected.question].value} БАЛЛОВ</div>{CATEGORIES[selected.category].questions[selected.question].imageUrl && <img className="question-image" src={CATEGORIES[selected.category].questions[selected.question].imageUrl} alt="Кадр из фильма или мультфильма"/>}<h2>{CATEGORIES[selected.category].questions[selected.question].text}</h2><button className="secondary-button" onClick={()=>speakHost(CATEGORIES[selected.category].questions[selected.question].text)}>Повторить вопрос</button>{gameState.question?.firstBuzz ? <div className="answer-reveal"><div>Отвечает: {room.players.find(p=>p.id===gameState.question?.firstBuzz)?.nickname || 'Игрок'}</div>{gameState.question.submittedAnswer ? <><div className="submitted-answer">Ответ игрока: {gameState.question.submittedAnswer}</div><div className="answer-reveal"><div>Правильный ответ:</div><strong>{gameState.question.answer}</strong></div></> : <div className="muted">Игрок вводит ответ на телефоне…</div>}</div> : <div className="muted">Ожидаем нажатия игрока «Знаю» · 15 секунд</div>}{error && <p className="error">{error}</p>}<div className="question-actions">{gameState.question?.submittedAnswer && <div className="answer-reveal">{gameState.question.judgeStatus==='judging' ? 'ИИ проверяет ответ…' : gameState.question.judgeStatus==='judged' ? (gameState.question.judgeCorrect ? `Верно! +${gameState.question.value} баллов` : `Неверно! −${gameState.question.value} баллов`) : gameState.question.judgeStatus==='error' ? (gameState.question.judgeReason || 'Ошибка проверки. Счёт не изменён.') : 'Ответ отправлен.'}{gameState.question.judgeReason && gameState.question.judgeStatus==='judged' && <div className="muted">{gameState.question.judgeReason}</div>}</div>}{gameState.question && gameState.question.judgeStatus!=='judged' && <button className="secondary-button" onClick={judgeQuestion}>Пропустить вопрос</button>}</div></section></div>}
    <footer>Шевченко life · Игровое поле</footer>
  </main>;
  return <main className="tv-shell">
    <header className="topbar"><div className="brand">ШЕВЧЕНКО <span>life</span></div><div className="connection">{status}</div></header>
    <section className="hero"><div className="eyebrow">ВИКТОРИНА ДЛЯ ДРУЗЕЙ И СЕМЬИ</div><h1>Проверь, кто здесь<br/><span>самый эрудированный</span></h1><p className="muted">Подключите телефоны и играйте вместе на большом экране.</p></section>
    {!room ? <section className="panel create-panel"><div className="qr-placeholder">?</div><div><h2>Семейная викторина</h2><p className="muted">Создай комнату, подключи телефоны игроков и начинай соревнование на знания.</p><button disabled={!socket?.connected || busy} onClick={create}>{busy ? 'Создаём…' : 'Создать комнату'}</button>{error && <p className="error">{error}</p>}</div></section> :
      <section className="lobby"><div className="panel invite-panel"><div><div className="eyebrow">КОД КОМНАТЫ</div><div className="room-code">{room.code}</div><p className="muted">Наведите камеру телефона на QR-код</p></div><div className="qr-card"><QRCodeSVG value={invite} size={190} level="M"/></div><div className="invite-link">{invite}</div></div>
      <div className="panel players-panel"><div className="players-heading"><div><div className="eyebrow">ИГРОВОЕ ТАБЛО</div><h2>Участники и счёт</h2></div><div className="player-count">{room.players.length}/10</div></div>
      {room.players.length === 0 ? <div className="empty-state">Пока никто не подключился. Отсканируйте QR-код телефоном.</div> : <div className="player-grid">{room.players.map((p,i)=><div className="player-card" key={p.id}><div className="player-name"><span className="player-number">{i+1}</span>{p.nickname}</div><div className="player-score"><strong>{p.score ?? 0}</strong><span>баллов</span></div></div>)}</div>}
      {room.gameMode==='music' ? <><div className="waiting-note">{room.players.length>=2?'Игроки подключились. Можно начинать.':'Для начала нужно минимум 2 игрока.'} В подборке: {musicTracks.length} мелодий.</div><button className="start-game-button" disabled={room.players.length<2 || musicTracks.length===0} onClick={startMusicGame}>Начать «Угадай мелодию»</button></> : <><div className="waiting-note">{room.players.length >= 2 ? 'Минимум игроков набран. Можно начинать викторину.' : 'Для начала игры нужно минимум 2 игрока.'}</div><button className="start-game-button" disabled={room.players.length<2} onClick={()=>socket?.emit('game:start', {}, (r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось начать игру');})}>Начать викторину</button></>}</div></section>}
    <footer>Шевченко life · Игровое табло</footer>
  </main>;
}
