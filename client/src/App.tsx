import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { io, Socket } from 'socket.io-client';
import Soundfont from 'soundfont-player';

type Player = { id: string; nickname: string; score: number };
type RoomSnapshot = { code: string; players: Player[]; gameMode?: 'quiz' | 'music' };
type Ack = { ok: boolean; room?: RoomSnapshot; error?: string };
type MusicState = {started:boolean;finished:boolean;trackIndex:number;totalTracks:number;category:string;active:boolean;firstBuzz:string|null;submittedAnswer:string|null;attempted:string[];revealed:boolean;title:string|null;artist:string|null};
type MusicTrack = {title:string;artist:string;slug:string};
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
  'Смешанная подборка': []
};
MUSIC_LIBRARY['Смешанная подборка'] = [...MUSIC_LIBRARY['Кино и мультфильмы'], ...MUSIC_LIBRARY['Детские и семейные'], ...MUSIC_LIBRARY['Знакомые мелодии'], ...MUSIC_LIBRARY['Праздничные и народные']];


type MidiNote = { pitch:number; start:number; duration:number; velocity:number; instrument:number };
const GM_INSTRUMENTS = 'acoustic_grand_piano bright_acoustic_piano electric_grand_piano honkytonk_piano electric_piano_1 electric_piano_2 harpsichord clavinet celesta glockenspiel music_box vibraphone marimba xylophone tubular_bells dulcimer drawbar_organ percussive_organ rock_organ church_organ reed_organ accordion harmonica tango_accordion acoustic_guitar_nylon acoustic_guitar_steel electric_guitar_jazz electric_guitar_clean electric_guitar_muted overdriven_guitar distortion_guitar guitar_harmonics acoustic_bass electric_bass_finger electric_bass_pick fretless_bass slap_bass_1 slap_bass_2 synth_bass_1 synth_bass_2 violin viola cello contrabass tremolo_strings pizzicato_strings orchestral_harp timpani string_ensemble_1 string_ensemble_2 synthstrings_1 synthstrings_2 choir_aahs voice_oohs synth_choir orchestra_hit trumpet trombone tuba muted_trumpet french_horn brass_section synthbrass_1 synthbrass_2 soprano_sax alto_sax tenor_sax baritone_sax oboe english_horn bassoon clarinet piccolo flute recorder pan_flute blown_bottle shakuhachi whistle ocarina lead_1_square lead_2_sawtooth lead_3_calliope lead_4_chiff lead_5_charang lead_6_voice lead_7_fifths lead_8_bass_and_lead pad_1_new_age pad_2_warm pad_3_polysynth pad_4_choir pad_5_bowed pad_6_metallic pad_7_halo pad_8_sweep fx_1_rain fx_2_soundtrack fx_3_crystal fx_4_atmosphere fx_5_brightness fx_6_goblins fx_7_echoes fx_8_scifi sitar banjo shamisen koto kalimba bag_pipe fiddle shanai tinklebell agogo steel_drums woodblock taiko_drum melodic_tom synth_drum reverse_cymbal guitar_fret_noise breath_noise seashore bird_tweet telephone_ring helicopter applause gunshot'.split(' ');
const soundfontCache = new Map<number, Promise<{play:(note:number,when?:number,options?:{duration?:number;gain?:number})=>AudioBufferSourceNode}>>();
function readMidiNotes(buffer:ArrayBuffer): MidiNote[] {
  const b=new Uint8Array(buffer); let p=0;
  const u32=()=>{const v=(b[p]*0x1000000)+(b[p+1]<<16)+(b[p+2]<<8)+b[p+3];p+=4;return v>>>0;};
  const u16=()=>{const v=(b[p]<<8)|b[p+1];p+=2;return v;};
  const str=(n:number)=>{let s='';for(let i=0;i<n;i++)s+=String.fromCharCode(b[p++]);return s;};
  if(str(4)!=='MThd') throw new Error('Неверный MIDI-файл');
  const headerLen=u32(); const format=u16(); const tracks=u16(); const division=u16(); p=8+headerLen;
  if(!division || division&0x8000) throw new Error('Неподдерживаемый формат MIDI');
  const notes:MidiNote[]=[];
  for(let t=0;t<tracks && p<b.length;t++){
    if(str(4)!=='MTrk') throw new Error('Повреждён MIDI-трек');
    const len=u32(), end=p+len; let tick=0, tempo=500000, running=0, seconds=0, lastTick=0;
    const active=new Map<string,{pitch:number;start:number;velocity:number;instrument:number}>();
     const programs=new Map<number,number>();
    const variable=()=>{let v=0,c=0;do{c=b[p++];v=(v<<7)|(c&127);}while(c&128&&p<end);return v;};
    while(p<end){
      const delta=variable(); tick+=delta; seconds+=(tick-lastTick)*tempo/1000000/division; lastTick=tick;
      let status=b[p++];
      if(status<0x80){p--;status=running;} else if(status<0xf0) running=status;
      if(status===0xff){const type=b[p++],n=variable();if(type===0x51&&n===3)tempo=(b[p]<<16)|(b[p+1]<<8)|b[p+2];p+=n;continue;}
      if(status===0xf0||status===0xf7){const n=variable();p+=n;continue;}
      const kind=status&0xf0,channel=status&15,a=b[p++],c=(kind===0xc0||kind===0xd0)?0:b[p++];
      if(kind===0xc0){programs.set(channel,a);}
       else if(kind===0x90&&c>0){active.set(channel+':'+a,{pitch:a,start:seconds,velocity:c,instrument:programs.get(channel)??0});}
      else if(kind===0x80||(kind===0x90&&c===0)){const key=channel+':'+a,old=active.get(key);if(old){notes.push({pitch:old.pitch,start:old.start,duration:Math.max(.06,seconds-old.start),velocity:old.velocity,instrument:old.instrument});active.delete(key);}}
    }
    for(const old of active.values())notes.push({pitch:old.pitch,start:old.start,duration:.18,velocity:old.velocity,instrument:old.instrument});
    p=end;
  }
  return notes.sort((a,b)=>a.start-b.start);
}

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [selectedMode, setSelectedMode] = useState<'quiz' | 'music'>('quiz');
  const [musicTracks, setMusicTracks] = useState<MusicTrack[]>(MUSIC_LIBRARY['Смешанная подборка']);
  const [musicCategory, setMusicCategory] = useState('Смешанная подборка');
  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const [musicState, setMusicState] = useState<MusicState>({started:false,finished:false,trackIndex:-1,totalTracks:0,category:'',active:false,firstBuzz:null,submittedAnswer:null,attempted:[],revealed:false,title:null,artist:null});
  const audioContextRef = useRef<AudioContext|null>(null);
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
      const startAt=ctx.currentTime+0.18, clipSeconds=8;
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
      <div className="joined"><div className="success-mark">✓</div><h2>Ты в игре, {nickname}!</h2>{room.gameMode==='music' ? (musicState.started ? <div className="music-phone"><h2>УГАДАЙ МЕЛОДИЮ</h2>{musicState.finished ? <p>Игра окончена. Смотри результаты на телевизоре.</p> : musicState.revealed ? <div className="answer-reveal">Ответ: <b>{musicState.title}</b>{musicState.artist ? ' — '+musicState.artist : ''}</div> : musicState.active ? musicState.firstBuzz===socket?.id ? <><p>Ты первым нажал кнопку! Напиши название песни или исполнителя:</p><textarea className="answer-input" value={answerText} maxLength={200} onChange={e=>setAnswerText(e.target.value)} placeholder="Название или исполнитель"/><button disabled={!answerText.trim()} onClick={()=>socket?.emit('music:answer',{answer:answerText.trim()},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось отправить ответ');else setError('Ответ отправлен ведущему.');})}>ОТПРАВИТЬ</button></> : musicState.firstBuzz ? <p>Первым отвечает другой игрок. Ждите следующего фрагмента.</p> : <><p>Слушай фрагмент и угадывай!</p><button disabled={musicState.attempted.includes(socket?.id||'')} onClick={()=>socket?.emit('music:buzz',(r:Ack)=>{if(!r.ok)setError(r.error||'Кнопка недоступна');})}>ЗНАЮ!</button></> : <p>Ведущий готовит следующий фрагмент.</p>}</div> : <p>Ведущий готовит следующий фрагмент. Скоро начнём.</p>) : gameState.auction ? <div className="auction-phone"><h2>АУКЦИОН</h2><p>Текущая ставка: <b>{gameState.auction.currentBid} баллов</b></p>{gameState.auction.currentTurn===socket?.id ? <><p>Ваш ход. Повысить на 100 баллов или выйти?</p><button disabled={(room?.players.find(p=>p.id===socket?.id)?.score ?? 0)<gameState.auction.currentBid+100} onClick={()=>socket?.emit('game:auction:bid',(r:Ack)=>{if(!r.ok)setError(r.error||'Ставка не принята');})}>ПОВЫСИТЬ НА 100</button><button className="secondary-button" onClick={()=>socket?.emit('game:auction:pass',(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось выйти');})}>ПАС</button></> : <p>Ходит: {room?.players.find(p=>p.id===gameState.auction?.currentTurn)?.nickname || 'игрок'}. Ждите своей очереди.</p>}</div> : gameState.started && gameState.question ? <><p className="phone-question">{gameState.question.text}</p>{gameState.question.firstBuzz === socket?.id ? <><p>Ты отвечаешь! Введи ответ:</p><textarea className="answer-input" value={answerText} maxLength={200} onChange={e=>setAnswerText(e.target.value)} placeholder="Напиши свой ответ…"/><button type="button" className="voice-button" onClick={toggleVoiceInput}>{listening ? "ОСТАНОВИТЬ МИКРОФОН" : "🎙️ ОТВЕТИТЬ ГОЛОСОМ"}</button><button disabled={!socket?.connected || !answerText.trim()} onClick={()=>socket?.emit('game:answer',{answer:answerText.trim()},(r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось отправить ответ');else setError('Ответ отправлен. Жди решения на телевизоре.');})}>ОТПРАВИТЬ ОТВЕТ</button></> : gameState.question.firstBuzz ? <p>Игрок уже отвечает. Жди следующего вопроса или перехвата.</p> : <><p>Знаешь ответ? Нажми кнопку!</p><button disabled={!socket?.connected || gameState.question.attempted.includes(socket.id || '')} onClick={()=>socket?.emit('game:buzz')}>ЗНАЮ!</button></>}</> : <p>Ожидай вопрос на телевизоре.</p>}<div className="player-list">{room.players.map(p => <div className="player" key={p.id}>{p.nickname}<span>{p.score ?? 0} баллов</span></div>)}</div></div>}
    {error && <p className="error">{error}</p>}<p className="connection">{status}</p>
  </section></main>;
  const invite = room ? location.origin + '/join/' + room.code : '';
  const speakWrongAnswer = () => { const spoken = gameState.question?.submittedAnswer || 'Такой версии мы ещё не слышали'; const lines = ['Смелая версия! Но сегодня наука решила поспорить.','Ответ интересный. Жаль, правильный ответ живёт в другой вселенной.','Почти попали… если считать от обратного.','Звучало уверенно! Осталось договориться с правильным ответом.']; const joke = lines[Math.floor(Math.random()*lines.length)] + ' Ваш ответ: ' + spoken; if ('speechSynthesis' in window) { window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(joke); utterance.lang='ru-RU'; utterance.rate=0.95; window.speechSynthesis.speak(utterance); } setError(joke); };
  if (room?.gameMode==='music' && gameStarted) return <main className="tv-shell game-shell music-shell">
    <header className="topbar"><div className="brand">ШЕВЧЕНКО <span>life</span></div><div className="connection">КОМНАТА {room.code}</div></header>
    <div className="game-heading"><div className="eyebrow">СЕМЕЙНАЯ МУЗЫКАЛЬНАЯ ИГРА</div><h1>Угадай мелодию</h1><p className="muted">{musicState.category} · фрагмент {Math.max(0,musicState.trackIndex+1)} из {musicTracks.length}</p></div>
    <section className="score-strip">{room.players.map((p,i)=><div className="score-chip" key={p.id}><span>{i+1}. {p.nickname}</span><b>{p.score}</b></div>)}</section>
    <section className="music-host-card">
      <h2>{musicState.revealed ? 'Ответ' : musicState.active ? 'Слушаем фрагмент' : 'Подготовка следующего фрагмента'}</h2>
      {musicState.firstBuzz && <div className="submitted-answer"><div>{room.players.find(p=>p.id===musicState.firstBuzz)?.nickname} отвечает</div>{musicState.submittedAnswer || 'Игрок вводит ответ на телефоне…'}</div>}
      {musicState.revealed && <div className="answer-reveal">{musicState.title}{musicState.artist ? ' — '+musicState.artist : ''}</div>}
      <div className="muted">Мелодия: {musicTracks[activeTrackIndex]?.title || 'не выбрана'}</div>
      <div className="question-actions"><button disabled={!musicTracks.length} onClick={playMusicTrack}>Сыграть ноты · 8 секунд</button>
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
    {!room ? <section className="panel create-panel"><div className="qr-placeholder">?</div><div><h2>Выберите игру</h2><div className="mode-picker"><button className={selectedMode==='quiz'?'mode-option active':'mode-option'} onClick={()=>setSelectedMode('quiz')}>Викторина</button><button className={selectedMode==='music'?'mode-option active':'mode-option'} onClick={()=>setSelectedMode('music')}>Угадай мелодию</button></div>{selectedMode==='quiz' ? <p className="muted">Вопросы, ответы и соревнование на знания.</p> : <><p className="muted">Мелодии звучат отдельными нотами на синтезаторе. После ответа показываем название и автора.</p><label className="music-file-label">Категория<select value={musicCategory} onChange={e=>{setMusicCategory(e.target.value);setMusicTracks(MUSIC_LIBRARY[e.target.value] || MUSIC_LIBRARY['Смешанная подборка']);setActiveTrackIndex(0);}}>{Object.keys(MUSIC_LIBRARY).map(name=><option key={name}>{name}</option>)}</select></label><p className="muted">В подборке: {musicTracks.length} мелодий. Для загрузки нот нужен интернет.</p></>}<button disabled={!socket?.connected || busy} onClick={create}>{busy ? 'Создаём…' : 'Создать комнату'}</button>{error && <p className="error">{error}</p>}</div></section> :
      <section className="lobby"><div className="panel invite-panel"><div><div className="eyebrow">КОД КОМНАТЫ</div><div className="room-code">{room.code}</div><p className="muted">Наведите камеру телефона на QR-код</p></div><div className="qr-card"><QRCodeSVG value={invite} size={190} level="M"/></div><div className="invite-link">{invite}</div></div>
      <div className="panel players-panel"><div className="players-heading"><div><div className="eyebrow">ИГРОВОЕ ТАБЛО</div><h2>Участники и счёт</h2></div><div className="player-count">{room.players.length}/10</div></div>
      {room.players.length === 0 ? <div className="empty-state">Пока никто не подключился. Отсканируйте QR-код телефоном.</div> : <div className="player-grid">{room.players.map((p,i)=><div className="player-card" key={p.id}><div className="player-name"><span className="player-number">{i+1}</span>{p.nickname}</div><div className="player-score"><strong>{p.score ?? 0}</strong><span>баллов</span></div></div>)}</div>}
      {room.gameMode==='music' ? <><div className="waiting-note">{room.players.length>=2?'Игроки подключились. Можно начинать.':'Для начала нужно минимум 2 игрока.'} В подборке: {musicTracks.length} мелодий.</div><button className="start-game-button" disabled={room.players.length<2 || musicTracks.length===0} onClick={startMusicGame}>Начать «Угадай мелодию»</button></> : <><div className="waiting-note">{room.players.length >= 2 ? 'Минимум игроков набран. Можно начинать викторину.' : 'Для начала игры нужно минимум 2 игрока.'}</div><button className="start-game-button" disabled={room.players.length<2} onClick={()=>socket?.emit('game:start', {}, (r:Ack)=>{if(!r.ok)setError(r.error||'Не удалось начать игру');})}>Начать викторину</button></>}</div></section>}
    <footer>Шевченко life · Игровое табло</footer>
  </main>;
}
