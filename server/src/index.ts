import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { randomInt, randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EdgeTTS } from 'node-edge-tts';

type Player = { id: string; nickname: string; score: number };
type GameQuestion = { category: number; question: number; text: string; answer: string; value: number; kind?: 'frame' | 'quote'; imageUrl?: string; firstBuzz: string | null; submittedAnswer: string | null; attempted: string[]; endsAt: number; judgeStatus?: 'judging' | 'judged' | 'error'; judgeCorrect?: boolean; judgeReason?: string };
type AuctionState = { players: string[]; passed: string[]; currentTurn: string; currentBid: number; highestBidder: string | null };
type GameState = { started: boolean; finished: boolean; pickerId: string | null; pickerName: string | null; question: GameQuestion | null; used: string[]; auction: AuctionState | null };
const TIE_QUESTION = { category: 0, question: 10, text: 'Как называется линия, соединяющая на карте точки с одинаковой температурой?', answer: 'Изотерма' };
function chooseNextPicker(room: Room) {
  const previous = room.game.pickerId;
  const candidates = room.players.filter(p => p.id !== previous);
  const pool = candidates.length ? candidates : room.players;
  const next = pool[randomInt(pool.length)];
  room.game.pickerId = next?.id || null;
  room.game.pickerName = next?.nickname || null;
}
function advancePicker(room: Room) {
  if (!room.game.finished && room.game.used.length < 60) chooseNextPicker(room);
  else { room.game.pickerId = null; room.game.pickerName = null; }
}
function updateFinished(room: Room) {
  if (room.game.used.length > 60) { room.game.finished = true; return; }
  if (room.game.used.length === 60) {
    const best = Math.max(...room.players.map(p => p.score));
    room.game.finished = room.players.filter(p => p.score === best).length <= 1;
  }
}
function settleAuction(room: Room) {
  const a = room.game.auction;
  if (!a) return;
  const winner = a.highestBidder && !a.passed.includes(a.highestBidder) ? a.highestBidder : null;
  room.game.auction = null;
  if (!winner) { room.game.finished = true; publishGame(room); return; }
  room.game.question = { ...TIE_QUESTION, value: a.currentBid, firstBuzz: winner, submittedAnswer: null, attempted: [], endsAt: 0 };
  publishGame(room);
}
type MusicState = { started:boolean; finished:boolean; trackIndex:number; totalTracks:number; category:string; active:boolean; firstBuzz:string|null; submittedAnswer:string|null; attempted:string[]; revealed:boolean; answerTitle:string; answerArtist:string };
type Room = { code: string; hostId: string; hostToken: string; players: Player[]; gameMode: 'quiz' | 'music'; game: GameState; music: MusicState };
const app = express();
app.use(cors());
app.get('/health', (_req, res) => res.json({ ok: true, service: 'quiz-tv-server' }));

let lastAiCheckAt = 0;
app.get('/api/ai-check', async (_req, res) => {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) return res.status(503).json({ ok: false, error: 'Cloudflare AI variables are not available to the server.' });
  if (Date.now() - lastAiCheckAt < 30000) return res.status(429).json({ ok: false, error: 'Проверка уже выполнялась недавно. Подожди 30 секунд.' });
  lastAiCheckAt = Date.now();
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: '@cf/qwen/qwen3.8-27b',
        messages: [
          { role: 'system', content: 'Ответь ровно одним словом: ГОТОВО.' },
          { role: 'user', content: 'Проверка соединения.' }
        ],
        max_completion_tokens: 128,
        reasoning_effort: 'low',
        temperature: 0
      }),
      signal: AbortSignal.timeout(20000)
    });
    const rawBody = await response.text();
    let data: any = null;
    try { data = JSON.parse(rawBody); } catch { data = null; }
    const messageContent = data?.choices?.[0]?.message?.content;
    const reply = typeof messageContent === 'string'
      ? messageContent.trim()
      : Array.isArray(messageContent)
        ? messageContent.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('').trim()
        : '';
    if (!response.ok || !reply) {
      const providerErrors = Array.isArray(data?.errors) ? data.errors.map((e: any) => String(e?.message || e?.code || 'Cloudflare error').slice(0, 180)) : [];
      const diagnostic = {
        ok: false,
        error: 'Cloudflare вернул ответ, который сервер пока не смог обработать.',
        upstreamStatus: response.status,
        responseIsJson: data !== null,
        responseKeys: data && typeof data === 'object' ? Object.keys(data).slice(0, 12) : [],
        choicesCount: Array.isArray(data?.choices) ? data.choices.length : null,
        firstChoiceKeys: data?.choices?.[0] && typeof data.choices[0] === 'object' ? Object.keys(data.choices[0]).slice(0, 12) : [],
        messageKeys: data?.choices?.[0]?.message && typeof data.choices[0].message === 'object' ? Object.keys(data.choices[0].message).slice(0, 12) : [],
        contentType: typeof data?.choices?.[0]?.message?.content,
        finishReason: String(data?.choices?.[0]?.finish_reason || '').slice(0, 80),
        providerErrors
      };
      console.error('Cloudflare AI check diagnostic:', JSON.stringify(diagnostic));
      return res.status(502).json(diagnostic);
    }
    return res.json({ ok: true, model: '@cf/qwen/qwen3.8-27b', reply });
  } catch (error) {
    console.error('Cloudflare AI check failed:', error instanceof Error ? error.message : 'Unknown error');
    return res.status(502).json({ ok: false, error: 'Не удалось связаться с Cloudflare AI.' });
  }
});

const speechCache = new Map<string, Buffer>();
const speechPending = new Map<string, Promise<Buffer>>();
async function synthesizeHostSpeech(text: string): Promise<Buffer> {
  const cached = speechCache.get(text);
  if (cached) return cached;
  const pending = speechPending.get(text);
  if (pending) return pending;
  const task = (async () => {
    const tts = new EdgeTTS({
      voice: 'ru-RU-SvetlanaNeural',
      lang: 'ru-RU',
      outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
      rate: '+18%',
      timeout: 20000
    });
    const chunks: Buffer[] = [];
    for await (const chunk of tts.streamAudio(text)) {
      if (Buffer.isBuffer(chunk)) chunks.push(chunk);
    }
    const audio = Buffer.concat(chunks);
    if (!audio.length) throw new Error('TTS returned empty audio');
    if (speechCache.size >= 100) speechCache.delete(speechCache.keys().next().value!);
    speechCache.set(text, audio);
    return audio;
  })();
  speechPending.set(text, task);
  try { return await task; }
  finally { speechPending.delete(text); }
}
app.get('/api/speech', async (req, res) => {
  const text = String(req.query.text || '').trim();
  if (!text || text.length > 400) return res.status(400).json({ error: 'Текст должен содержать от 1 до 400 символов.' });
  try {
    const audio = await synthesizeHostSpeech(text);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.send(audio);
  } catch (error) {
    console.error('Host voice synthesis failed:', error);
    if (!res.headersSent) res.status(502).json({ error: 'Не удалось подготовить голос ведущего.' });
  }
});

const MIDI_URLS: Record<string,string> = {
  'swan-lake-theme':'https://midiplayeronline.com/songs/swan-lake-theme/melody.mid',
  'dance-of-the-sugar-plum-fairy':'https://midiplayeronline.com/songs/dance-of-the-sugar-plum-fairy/melody.mid',
  'moonlight-sonata':'https://midiplayeronline.com/songs/moonlight-sonata/melody.mid',
  'canon-in-d':'https://midiplayeronline.com/songs/canon-in-d/melody.mid',
  'morning-mood':'https://midiplayeronline.com/songs/morning-mood/melody.mid',
  'in-the-hall-of-the-mountain-king':'https://midiplayeronline.com/songs/in-the-hall-of-the-mountain-king/melody.mid',
  'turkish-march':'https://midiplayeronline.com/songs/turkish-march/melody.mid',
  'spring':'https://midiplayeronline.com/songs/spring/melody.mid',
  'habanera':'https://midiplayeronline.com/songs/habanera/melody.mid',
  'beethovens-fifth':'https://midiplayeronline.com/songs/beethovens-fifth/melody.mid',
  'twinkle-twinkle-little-star':'https://midiplayeronline.com/songs/twinkle-twinkle-little-star/melody.mid',
  'frere-jacques':'https://midiplayeronline.com/songs/frere-jacques/melody.mid',
  'old-macdonald-had-a-farm':'https://midiplayeronline.com/songs/old-macdonald-had-a-farm/melody.mid',
  'row-row-row-your-boat':'https://midiplayeronline.com/songs/row-row-row-your-boat/melody.mid',
  'mary-had-a-little-lamb':'https://midiplayeronline.com/songs/mary-had-a-little-lamb/melody.mid',
  'london-bridge':'https://midiplayeronline.com/songs/london-bridge/melody.mid',
  'itsy-bitsy-spider':'https://midiplayeronline.com/songs/itsy-bitsy-spider/melody.mid',
  'this-old-man':'https://midiplayeronline.com/songs/this-old-man/melody.mid',
  'lightly-row':'https://midiplayeronline.com/songs/lightly-row/melody.mid',
  'au-clair-de-la-lune':'https://midiplayeronline.com/songs/au-clair-de-la-lune/melody.mid',
  'fur-elise':'https://midiplayeronline.com/songs/fur-elise/melody.mid',
  'ode-to-joy':'https://midiplayeronline.com/songs/ode-to-joy/melody.mid',
  'greensleeves':'https://midiplayeronline.com/songs/greensleeves/melody.mid',
  'house-of-the-rising-sun':'https://midiplayeronline.com/songs/house-of-the-rising-sun/melody.mid',
  'amazing-grace':'https://midiplayeronline.com/songs/amazing-grace/melody.mid',
  'the-entertainer':'https://midiplayeronline.com/songs/the-entertainer/melody.mid',
  'scarborough-fair':'https://midiplayeronline.com/songs/scarborough-fair/melody.mid',
  'la-cucaracha':'https://midiplayeronline.com/songs/la-cucaracha/melody.mid',
  'yankee-doodle':'https://midiplayeronline.com/songs/yankee-doodle/melody.mid',
  'oh-susanna':'https://midiplayeronline.com/songs/oh-susanna/melody.mid',
  'when-the-saints-go-marching-in':'https://midiplayeronline.com/songs/when-the-saints-go-marching-in/melody.mid',
  'oh-my-darling-clementine':'https://midiplayeronline.com/songs/oh-my-darling-clementine/melody.mid',
  'lavenders-blue':'https://midiplayeronline.com/songs/lavenders-blue/melody.mid',
  'jingle-bells':'https://midiplayeronline.com/songs/jingle-bells/melody.mid',
  'happy-birthday':'https://midiplayeronline.com/songs/happy-birthday/melody.mid',
  'silent-night':'https://midiplayeronline.com/songs/silent-night/melody.mid',
  'joy-to-the-world':'https://midiplayeronline.com/songs/joy-to-the-world/melody.mid',
  'deck-the-halls':'https://midiplayeronline.com/songs/deck-the-halls/melody.mid',
  'we-wish-you-a-merry-christmas':'https://midiplayeronline.com/songs/we-wish-you-a-merry-christmas/melody.mid',
  'o-christmas-tree':'https://midiplayeronline.com/songs/o-christmas-tree/melody.mid',
  'carol-of-the-bells':'https://midiplayeronline.com/songs/carol-of-the-bells/melody.mid',
  'god-rest-ye-merry-gentlemen':'https://midiplayeronline.com/songs/god-rest-ye-merry-gentlemen/melody.mid',
  'eine-kleine-nachtmusik':'https://midiplayeronline.com/songs/eine-kleine-nachtmusik/melody.mid',
  'minuet-in-g':'https://midiplayeronline.com/songs/minuet-in-g/melody.mid',
  'pop-goes-the-weasel':'https://midiplayeronline.com/songs/pop-goes-the-weasel/melody.mid',
  'sakura-sakura':'https://midiplayeronline.com/songs/sakura-sakura/melody.mid',
  'auld-lang-syne':'https://midiplayeronline.com/songs/auld-lang-syne/melody.mid',
  'brahms-lullaby':'https://midiplayeronline.com/songs/brahms-lullaby/melody.mid',
  'my-bonnie-lies-over-the-ocean':'https://midiplayeronline.com/songs/my-bonnie-lies-over-the-ocean/melody.mid',
  'god-save-the-king':'https://midiplayeronline.com/songs/god-save-the-king/melody.mid',
  'ru-beat-boom':'https://mzxbox.ru/midi/midiru-archive-2022-02-25/music_files/449.mid',
  'ru-a-ty-ne-letchik':'https://mzxbox.ru/midi/midiru-archive-2022-02-25/music_files/344.mid',
  'ru-20-let-spustya':'https://mzxbox.ru/midi/midiru-archive-2022-02-25/music_files/138.mid',
  'ru-ali-baba':'https://mzxbox.ru/midi/midiru-archive-2022-02-25/music_files/377.mid',
  'ru-5-minut':'https://mzxbox.ru/midi/midiru-archive-2022-02-25/music_files/128.mid',
  'kara-no-woman-no-cry':'https://midkar.com/Pop_Rock/N-R/no_woman_no_cry_bz3.mid',
  'kara-oh-pretty-woman':'https://midkar.com/Pop_Rock/N-R/oh_pretty_woman_gr_kar.mid',
  'kara-new-rules':'https://midkar.com/Pop_Rock/N-R/new_rules-kar_gc9.mid'
};

app.get('/api/midi/:slug', async (req,res) => {
  const slug=String(req.params.slug||'');
  const midiUrl=MIDI_URLS[slug];
  if(!midiUrl) return res.status(404).send('Unknown melody');
  try {
    const upstream=await fetch(midiUrl);
    if(!upstream.ok) return res.status(502).send('MIDI source unavailable');
    const bytes=Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type','audio/midi');
    res.setHeader('Cache-Control','public, max-age=86400');
    res.send(bytes);
  } catch { res.status(502).send('MIDI source unavailable'); }
});

// In production the same Node.js service serves the built React app.
// This keeps the website and Socket.IO on one origin (no extra client URL config).
const clientDist = resolve(dirname(fileURLToPath(import.meta.url)), '../client-dist');
app.use(express.static(clientDist));
app.get('*', (_req, res) => {
  res.sendFile(resolve(clientDist, 'index.html'), (error) => {
    if (error) res.status(404).send('QUIZ TV client is not built yet.');
  });
});
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: '*', methods: ['GET','POST'] }, transports: ['websocket','polling'] });
const rooms = new Map<string, Room>();
const socketRoom = new Map<string, string>();
function makeCode() { const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from({length:5},()=>chars[randomInt(chars.length)]).join(''); }
function snapshot(room: Room) { return { code: room.code, gameMode: room.gameMode, players: room.players.map(({id,nickname,score})=>({id,nickname,score})) }; }
function publish(room: Room) { io.to(room.code).emit('room:players', snapshot(room)); }
function publishGame(room: Room) { io.to(room.code).emit('game:state', room.game); }
function publishMusic(room: Room) {
  const m=room.music;
  io.to(room.code).emit('music:state', {started:m.started,finished:m.finished,trackIndex:m.trackIndex,totalTracks:m.totalTracks,category:m.category,active:m.active,firstBuzz:m.firstBuzz,submittedAnswer:m.submittedAnswer,attempted:m.attempted,revealed:m.revealed,title:m.revealed?m.answerTitle:null,artist:m.revealed?m.answerArtist:null});
}
io.on('connection', socket => {
  socket.on('room:create', (payload: {gameMode?: 'quiz' | 'music'} = {}, ack?: (result: unknown)=>void) => {
    let code = makeCode(); while (rooms.has(code)) code = makeCode();
    const room: Room = { code, hostId: socket.id, hostToken: randomBytes(32).toString('hex'), players: [], gameMode: payload?.gameMode === 'music' ? 'music' : 'quiz', game: { started: false, finished: false, pickerId: null, pickerName: null, question: null, used: [], auction: null }, music: {started:false,finished:false,trackIndex:-1,totalTracks:0,category:'',active:false,firstBuzz:null,submittedAnswer:null,attempted:[],revealed:false,answerTitle:'',answerArtist:''} };
    rooms.set(code, room); socket.join(code); socketRoom.set(socket.id, code);
    ack?.({ok:true, room:snapshot(room), hostToken:room.hostToken});
  });
  socket.on('room:host:resume', (payload: {code?:string;token?:string}, ack?: (result:unknown)=>void) => {
    const code=String(payload?.code||'').toUpperCase();
    const room=rooms.get(code);
    if (!room || !payload?.token || payload.token!==room.hostToken) return ack?.({ok:false,error:'Не удалось восстановить права ведущего. Создайте новую комнату.'});
    room.hostId=socket.id;
    socket.join(code); socketRoom.set(socket.id,code);
    ack?.({ok:true,room:snapshot(room)});
    socket.emit('game:state',room.game);
    socket.emit('music:state',{started:room.music.started,finished:room.music.finished,trackIndex:room.music.trackIndex,totalTracks:room.music.totalTracks,category:room.music.category,active:room.music.active,firstBuzz:room.music.firstBuzz,submittedAnswer:room.music.submittedAnswer,attempted:room.music.attempted,revealed:room.music.revealed,title:room.music.revealed?room.music.answerTitle:null,artist:room.music.revealed?room.music.answerArtist:null});
    publish(room);
  });
  socket.on('room:join', (payload: {code?:string;nickname?:string}, ack?: (result:unknown)=>void) => {
    const code = String(payload?.code || '').toUpperCase();
    const nickname = String(payload?.nickname || '').trim().slice(0,20);
    const room = rooms.get(code);
    if (!room) return ack?.({ok:false,error:'Комната не найдена. Проверьте код или QR-код.'});
    if (!nickname) return ack?.({ok:false,error:'Введите имя.'});
    if (room.players.length >= 10) return ack?.({ok:false,error:'В комнате уже максимум 10 игроков.'});
    if (room.players.some(p=>p.nickname.toLowerCase()===nickname.toLowerCase())) return ack?.({ok:false,error:'Это имя уже занято. Выберите другое.'});
    room.players.push({id:socket.id,nickname,score:0}); socket.join(code); socketRoom.set(socket.id,code);
    ack?.({ok:true,room:snapshot(room)}); publish(room); publishMusic(room);
  });
  socket.on('game:start', (_payload: unknown, ack?: (result: unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || room.hostId !== socket.id) return ack?.({ok:false,error:'Только организатор может начать игру.'});
    if (room.gameMode !== 'quiz') return ack?.({ok:false,error:'Для этой комнаты выбран музыкальный режим.'});
    if (room.players.length < 2) return ack?.({ok:false,error:'Нужно минимум 2 игрока.'});
    room.game.started = true; room.game.finished = false; room.game.auction = null; chooseNextPicker(room); publishGame(room); ack?.({ok:true});
  });
  socket.on('game:choose', (payload: {category:number;question:number;text:string;answer:string;value:number;kind?:'frame'|'quote';imageUrl?:string}, ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || !room.game.started || room.game.pickerId !== socket.id) return ack?.({ok:false,error:'Сейчас выбирает другой игрок.'});
    if (room.game.question || room.game.finished) return ack?.({ok:false,error:'Сейчас нельзя выбрать вопрос.'});
    const category=Number(payload?.category), question=Number(payload?.question), value=Number(payload?.value);
    const text=String(payload?.text||'').trim().slice(0,1000), answer=String(payload?.answer||'').trim().slice(0,300);
    if (!Number.isInteger(category) || category<0 || category>5 || !Number.isInteger(question) || question<0 || question>9 || ![100,200,300,400,500,600,800,1000].includes(value) || !text || !answer) return ack?.({ok:false,error:'Некорректный вопрос.'});
    const key = category + '-' + question;
    if (room.game.used.includes(key)) return ack?.({ok:false,error:'Этот вопрос уже использован.'});
    room.game.question = {category,question,text,answer,value,kind:payload.kind==='frame'||payload.kind==='quote'?payload.kind:undefined,imageUrl:typeof payload.imageUrl==='string'?payload.imageUrl.slice(0,2000):undefined,firstBuzz:null,submittedAnswer:null,attempted:[],endsAt:Date.now()+15000};
    publishGame(room); ack?.({ok:true});
    setTimeout(() => {
      if (room.game.question && room.game.question.category===category && room.game.question.question===question && !room.game.question.firstBuzz) {
        room.game.used.push(key); room.game.question=null; updateFinished(room);
        advancePicker(room);
        publishGame(room);
      }
    },15000);
  });
  socket.on('game:auction:start', (ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || room.hostId !== socket.id) return ack?.({ok:false,error:'Только ведущий может начать аукцион.'});
    if (room.game.used.length < 60 || room.game.question || room.game.finished || room.game.auction) return ack?.({ok:false,error:'Аукцион пока недоступен.'});
    const best = Math.max(...room.players.map(p => p.score));
    const leaders = room.players.filter(p => p.score === best);
    if (leaders.length <= 1) { room.game.finished = true; publishGame(room); return ack?.({ok:true}); }
    room.game.auction = { players: leaders.map(p=>p.id), passed: [], currentTurn: leaders[0].id, currentBid: 0, highestBidder: null };
    publishGame(room); ack?.({ok:true});
  });
  socket.on('game:auction:bid', (ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    const a = room?.game.auction;
    if (!room || !a || a.currentTurn !== socket.id) return ack?.({ok:false,error:'Сейчас не ваша очередь делать ставку.'});
    const player = room.players.find(p=>p.id===socket.id); const nextBid = a.currentBid + 100;
    if (!player || player.score < nextBid) return ack?.({ok:false,error:'Ставка превышает ваш счёт.'});
    a.currentBid = nextBid; a.highestBidder = socket.id;
    const active = a.players.filter(id=>!a.passed.includes(id));
    if (active.length === 1 && active[0] === a.highestBidder) settleAuction(room);
    else { a.currentTurn = active[(active.indexOf(socket.id)+1)%active.length]; publishGame(room); }
    ack?.({ok:true});
  });
  socket.on('game:auction:pass', (ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    const a = room?.game.auction;
    if (!room || !a || a.currentTurn !== socket.id) return ack?.({ok:false,error:'Сейчас не ваша очередь.'});
    a.passed.push(socket.id);
    const active = a.players.filter(id=>!a.passed.includes(id));
    if (active.length === 0 || (active.length === 1 && active[0] === a.highestBidder)) settleAuction(room);
    else { a.currentTurn = active[(active.indexOf(socket.id)+1)%active.length]; publishGame(room); }
    ack?.({ok:true});
  });
  socket.on('game:buzz', (ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || !room.game.started || !room.game.question) return ack?.({ok:false,error:'Сейчас нет открытого вопроса.'});
    const q=room.game.question; const player=room.players.find(p=>p.id===socket.id);
    if (!player) return ack?.({ok:false,error:'Только игроки могут нажимать «Знаю».'});
    if (q.firstBuzz || q.attempted.includes(socket.id)) return ack?.({ok:false,error:'Кнопка сейчас недоступна.'});
    q.firstBuzz=socket.id; publishGame(room); ack?.({ok:true});
  });
  socket.on('game:pass', (payload: {targetId?:string}, ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    const q = room?.game.question;
    if (!room || !q || q.firstBuzz !== socket.id || q.submittedAnswer !== null || q.judgeStatus) return ack?.({ok:false,error:'Сейчас нельзя передать вопрос.'});
    const targetId = String(payload?.targetId || '');
    const target = room.players.find(p=>p.id===targetId);
    if (!target || targetId===socket.id || q.attempted.includes(targetId)) return ack?.({ok:false,error:'Выберите другого игрока, который ещё не отвечал.'});
    q.attempted.push(socket.id);
    q.firstBuzz = targetId;
    q.submittedAnswer = null;
    publishGame(room);
    ack?.({ok:true});
  });
async function requestAiVerdict(question: GameQuestion): Promise<{correct:boolean;reason:string}> {
  const accountId=process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken=process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) throw new Error('Cloudflare AI variables are not available.');
  const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`, {
    method:'POST',
    headers:{Authorization:`Bearer ${apiToken}`,'Content-Type':'application/json'},
    body:JSON.stringify({
      model:'@cf/qwen/qwen3.8-27b',
      messages:[
        {role:'system',content:'Ты строгий, но справедливый судья викторины. Сравни ответ игрока с правильным ответом по смыслу. Принимай синонимы, общеупотребительные варианты, транслитерацию и небольшие опечатки, если смысл однозначен. Не принимай ответ, который лишь частично совпадает или противоречит правильному. Верни только JSON без Markdown: {"correct":true или false,"reason":"короткое объяснение по-русски"}. Если сомневаешься — correct false.'},
        {role:'user',content:`Вопрос: ${question.text}\nПравильный ответ: ${question.answer}\nОтвет игрока: ${question.submittedAnswer}`}
      ],
      max_completion_tokens:256,
      reasoning_effort:'low',
      temperature:0
    }),
    signal:AbortSignal.timeout(25000)
  });
  const raw=await response.text();
  let data:any=null;
  try { data=JSON.parse(raw); } catch { throw new Error('Cloudflare вернул не JSON.'); }
  if (!response.ok) throw new Error(`Cloudflare HTTP ${response.status}`);
  const content=data?.choices?.[0]?.message?.content;
  const textContent=typeof content==='string' ? content : Array.isArray(content) ? content.map((part:any)=>typeof part?.text==='string'?part.text:'').join('') : '';
  const jsonMatch=textContent.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('ИИ не вернул структурированный вердикт.');
  let verdict:any;
  try { verdict=JSON.parse(jsonMatch[0]); } catch { throw new Error('Не удалось разобрать вердикт ИИ.'); }
  if (typeof verdict?.correct!=='boolean') throw new Error('В вердикте ИИ отсутствует поле correct.');
  return {correct:verdict.correct,reason:String(verdict.reason||'').trim().slice(0,180)};
}
async function judgeQuizAnswer(room: Room, question: GameQuestion) {
  let verdict:{correct:boolean;reason:string}|null=null;
  let lastError:unknown=null;
  for (let attempt=0;attempt<2;attempt++) {
    try { verdict=await requestAiVerdict(question); break; }
    catch (error) { lastError=error; console.error('AI judge attempt failed:',error instanceof Error?error.message:'Unknown error'); }
  }
  if (room.game.question!==question || question.judgeStatus!=='judging') return;
  if (!verdict) {
    question.judgeStatus='error';
    question.judgeReason='Не удалось получить решение ИИ. Счёт не изменён.';
    publishGame(room);
    return;
  }
  const player=room.players.find(p=>p.id===question.firstBuzz);
  if (!player) {
    question.judgeStatus='error';
    question.judgeReason='Игрок отключился. Счёт не изменён.';
    publishGame(room);
    return;
  }
  question.judgeStatus='judged';
  question.judgeCorrect=verdict.correct;
  question.judgeReason=verdict.reason;
  player.score += verdict.correct ? question.value : -question.value;
  room.game.used.push(question.category+'-'+question.question);
  if (question.category===0 && question.question===10) room.game.finished=true;
  else updateFinished(room);
  publish(room);
  publishGame(room);
  setTimeout(()=>{
    if (room.game.question!==question || question.judgeStatus!=='judged') return;
    room.game.question=null;
    advancePicker(room);
    publishGame(room);
  },10000);
}
  socket.on('game:answer', (payload: {answer?:string}, ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || !room.game.question) return ack?.({ok:false,error:'Нет активного вопроса.'});
    const q=room.game.question;
    if (q.firstBuzz !== socket.id) return ack?.({ok:false,error:'Сейчас не ваша очередь отвечать.'});
    if (q.submittedAnswer !== null) return ack?.({ok:false,error:'Ответ уже отправлен. Изменить его нельзя.'});
    const answer=String(payload?.answer || '').trim().slice(0,200);
    if (!answer) return ack?.({ok:false,error:'Введите ответ.'});
    q.submittedAnswer=answer;
    q.judgeStatus='judging';
    publishGame(room);
    ack?.({ok:true});
    void judgeQuizAnswer(room, q);
  });
  socket.on('game:judge', (payload: {result:'skip'}, ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || room.hostId !== socket.id || !room.game.question) return ack?.({ok:false,error:'Нет активного вопроса.'});
    const q=room.game.question;
    if (payload?.result !== 'skip') return ack?.({ok:false,error:'Ответы теперь проверяет ИИ автоматически.'});
    room.game.used.push(q.category+'-'+q.question);
    room.game.question=null;
    if (q.category===0 && q.question===10) room.game.finished=true;
    else updateFinished(room);
    advancePicker(room);
    publishGame(room);
    publish(room);
    ack?.({ok:true});
  });

  socket.on('music:start', (payload: {totalTracks?:number;category?:string}, ack?: (result:unknown)=>void) => {
    const code=socketRoom.get(socket.id); const room=code?rooms.get(code):undefined;
    if (!room || room.hostId!==socket.id || room.gameMode!=='music') return ack?.({ok:false,error:'Музыкальную игру может запустить только организатор.'});
    const total=Math.max(0,Math.min(100,Math.floor(Number(payload?.totalTracks)||0)));
    if (room.players.length<2) return ack?.({ok:false,error:'Нужно минимум 2 игрока.'});
    if (!total) return ack?.({ok:false,error:'Сначала выберите аудиофайлы на телевизоре.'});
    room.music={started:true,finished:false,trackIndex:-1,totalTracks:total,category:String(payload?.category||'Смешанная подборка').slice(0,80),active:false,firstBuzz:null,submittedAnswer:null,attempted:[],revealed:false,answerTitle:'',answerArtist:''};
    publishMusic(room); ack?.({ok:true});
  });
  socket.on('music:play', (payload: {index:number;title:string;artist?:string;category?:string}, ack?: (result:unknown)=>void) => {
    const code=socketRoom.get(socket.id); const room=code?rooms.get(code):undefined;
    if (!room || room.hostId!==socket.id || !room.music.started) return ack?.({ok:false,error:'Музыкальная игра ещё не запущена.'});
    const index=Math.floor(Number(payload?.index));
    const title=String(payload?.title||'').trim().slice(0,160);
    if (!title || index<0 || index>=room.music.totalTracks) return ack?.({ok:false,error:'Проверьте выбранный аудиофайл.'});
    room.music.trackIndex=index; room.music.category=String(payload?.category||room.music.category).slice(0,80);
    room.music.answerTitle=title; room.music.answerArtist=String(payload?.artist||'').slice(0,120);
    room.music.active=true; room.music.firstBuzz=null; room.music.submittedAnswer=null; room.music.attempted=[]; room.music.revealed=false;
    publishMusic(room); ack?.({ok:true});
  });
  socket.on('music:buzz', (ack?: (result:unknown)=>void) => {
    const code=socketRoom.get(socket.id); const room=code?rooms.get(code):undefined; const m=room?.music;
    if (!room || !m?.started || !m.active || m.revealed) return ack?.({ok:false,error:'Сейчас нет активного музыкального раунда.'});
    if (!room.players.some(p=>p.id===socket.id)) return ack?.({ok:false,error:'Только игроки могут отвечать.'});
    if (m.firstBuzz || m.attempted.includes(socket.id)) return ack?.({ok:false,error:'Кнопка сейчас недоступна.'});
    m.firstBuzz=socket.id; publishMusic(room); ack?.({ok:true});
  });
  socket.on('music:answer', (payload: {answer?:string}, ack?: (result:unknown)=>void) => {
    const code=socketRoom.get(socket.id); const room=code?rooms.get(code):undefined; const m=room?.music;
    if (!room || !m?.active || m.firstBuzz!==socket.id) return ack?.({ok:false,error:'Сейчас не ваша очередь отвечать.'});
    const answer=String(payload?.answer||'').trim().slice(0,200);
    if (!answer) return ack?.({ok:false,error:'Введите название песни или исполнителя.'});
    m.submittedAnswer=answer; publishMusic(room); ack?.({ok:true});
  });
  socket.on('music:judge', (payload: {result:'correct'|'wrong'}, ack?: (result:unknown)=>void) => {
    const code=socketRoom.get(socket.id); const room=code?rooms.get(code):undefined; const m=room?.music;
    if (!room || room.hostId!==socket.id || !m?.active || !m.firstBuzz) return ack?.({ok:false,error:'Нет ответа для проверки.'});
    const player=room.players.find(p=>p.id===m.firstBuzz);
    if (!player) {m.firstBuzz=null;m.submittedAnswer=null;publishMusic(room);return ack?.({ok:false,error:'Игрок отключился.'});}
    if (payload?.result==='correct') { player.score+=100; m.active=false; m.revealed=true; }
    else { player.score=Math.max(0,player.score-50); m.attempted.push(player.id); m.firstBuzz=null; m.submittedAnswer=null; if (room.players.every(p=>m.attempted.includes(p.id))) {m.active=false;m.revealed=true;} }
    publish(room); publishMusic(room); ack?.({ok:true});
  });

  socket.on('music:next', (ack?: (result:unknown)=>void) => {
    const code=socketRoom.get(socket.id); const room=code?rooms.get(code):undefined;
    if (!room || room.hostId!==socket.id || !room.music.started) return ack?.({ok:false,error:'Только организатор может переключать фрагменты.'});
    room.music.active=false; room.music.firstBuzz=null; room.music.submittedAnswer=null; room.music.attempted=[]; room.music.revealed=false; room.music.answerTitle=''; room.music.answerArtist='';
    publishMusic(room); ack?.({ok:true});
  });
  socket.on('music:reveal', (ack?: (result:unknown)=>void) => {
    const code=socketRoom.get(socket.id); const room=code?rooms.get(code):undefined;
    if (!room || room.hostId!==socket.id || !room.music.started) return ack?.({ok:false,error:'Только организатор может открыть ответ.'});
    room.music.active=false; room.music.revealed=true; publishMusic(room); ack?.({ok:true});
  });
  socket.on('music:finish', (ack?: (result:unknown)=>void) => {
    const code=socketRoom.get(socket.id); const room=code?rooms.get(code):undefined;
    if (!room || room.hostId!==socket.id || room.gameMode!=='music') return ack?.({ok:false,error:'Только организатор может завершить игру.'});
    room.music.active=false; room.music.finished=true; room.music.revealed=true;
    room.game.started=true; room.game.finished=true;
    publishMusic(room); publishGame(room); ack?.({ok:true});
  });
  socket.on('disconnect', () => {
    const code = socketRoom.get(socket.id); if (!code) return;
    socketRoom.delete(socket.id); const room = rooms.get(code); if (!room) return;
    room.players = room.players.filter(p=>p.id!==socket.id);
    if (room.hostId===socket.id && room.players.length===0) { rooms.delete(code); return; }
    if (room.game.question?.firstBuzz===socket.id) {
      room.game.question.firstBuzz=null;
      room.game.question.submittedAnswer=null;
      room.game.question.attempted=room.game.question.attempted.filter(id=>id!==socket.id);
      publishGame(room);
    }
    if (room.game.auction?.players.includes(socket.id)) {
      const best = Math.max(...room.players.map(p=>p.score));
      const leaders = room.players.filter(p=>p.score===best);
      if (leaders.length > 1) room.game.auction = { players: leaders.map(p=>p.id), passed: [], currentTurn: leaders[0].id, currentBid: 0, highestBidder: null };
      else { room.game.auction = null; room.game.finished = true; }
      publishGame(room);
    }
    publish(room);
  });
});
const port = Number(process.env.PORT || 3001);
httpServer.listen(port,'0.0.0.0',()=>console.log(`QUIZ TV server listening on ${port}`));
