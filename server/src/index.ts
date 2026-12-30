import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { randomInt } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Player = { id: string; nickname: string; score: number };
type GameQuestion = { category: number; question: number; text: string; answer: string; value: number; firstBuzz: string | null; submittedAnswer: string | null; attempted: string[]; endsAt: number };
type GameState = { started: boolean; finished: boolean; question: GameQuestion | null; used: string[] };
type Room = { code: string; hostId: string; players: Player[]; game: GameState };
const app = express();
app.use(cors());
app.get('/health', (_req, res) => res.json({ ok: true, service: 'quiz-tv-server' }));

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
function snapshot(room: Room) { return { code: room.code, players: room.players.map(({id,nickname,score})=>({id,nickname,score})) }; }
function publish(room: Room) { io.to(room.code).emit('room:players', snapshot(room)); }
function publishGame(room: Room) { io.to(room.code).emit('game:state', room.game); }
io.on('connection', socket => {
  socket.on('room:create', (ack?: (result: unknown)=>void) => {
    let code = makeCode(); while (rooms.has(code)) code = makeCode();
    const room: Room = { code, hostId: socket.id, players: [], game: { started: false, finished: false, question: null, used: [] } };
    rooms.set(code, room); socket.join(code); socketRoom.set(socket.id, code);
    ack?.({ok:true, room:snapshot(room)});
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
    ack?.({ok:true,room:snapshot(room)}); publish(room);
  });
  socket.on('game:start', (_payload: unknown, ack?: (result: unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || room.hostId !== socket.id) return ack?.({ok:false,error:'Только организатор может начать игру.'});
    if (room.players.length < 2) return ack?.({ok:false,error:'Нужно минимум 2 игрока.'});
    room.game.started = true; room.game.finished = false; publishGame(room); ack?.({ok:true});
  });
  socket.on('game:open', (payload: {category:number;question:number;text:string;answer:string;value:number}, ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || room.hostId !== socket.id || !room.game.started) return ack?.({ok:false,error:'Игра ещё не началась.'});
    if (room.game.question) return ack?.({ok:false,error:'Сначала завершите текущий вопрос.'});
    const key = payload.category + '-' + payload.question;
    if (room.game.used.includes(key)) return ack?.({ok:false,error:'Этот вопрос уже использован.'});
    room.game.question = {...payload,firstBuzz:null,submittedAnswer:null,attempted:[],endsAt:Date.now()+15000};
    publishGame(room); ack?.({ok:true});
    setTimeout(() => {
      if (room.game.question && room.game.question.category===payload.category && room.game.question.question===payload.question && !room.game.question.firstBuzz) {
        room.game.used.push(key); room.game.question=null; if(room.game.used.length>=50) room.game.finished=true; publishGame(room);
      }
    },15000);
  });
  socket.on('game:buzz', (ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || !room.game.started || !room.game.question) return ack?.({ok:false,error:'Сейчас нет открытого вопроса.'});
    const q=room.game.question; const player=room.players.find(p=>p.id===socket.id);
    if (!player && room.hostId !== socket.id) return ack?.({ok:false,error:'Игрок не найден.'});
    if (q.firstBuzz || q.attempted.includes(socket.id)) return ack?.({ok:false,error:'Кнопка сейчас недоступна.'});
    q.firstBuzz=socket.id; publishGame(room); ack?.({ok:true});
  });
  socket.on('game:answer', (payload: {answer?:string}, ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || !room.game.question) return ack?.({ok:false,error:'Нет активного вопроса.'});
    const q=room.game.question;
    if (q.firstBuzz !== socket.id) return ack?.({ok:false,error:'Сейчас не ваша очередь отвечать.'});
    const answer=String(payload?.answer || '').trim().slice(0,200);
    if (!answer) return ack?.({ok:false,error:'Введите ответ.'});
    q.submittedAnswer=answer; publishGame(room); ack?.({ok:true});
  });
  socket.on('game:judge', (payload: {result:'correct'|'wrong'|'skip'}, ack?: (result:unknown)=>void) => {
    const code = socketRoom.get(socket.id); const room = code ? rooms.get(code) : undefined;
    if (!room || room.hostId !== socket.id || !room.game.question) return ack?.({ok:false,error:'Нет активного вопроса.'});
    const q=room.game.question;
    if (payload.result==='skip') { room.game.used.push(q.category+'-'+q.question); room.game.question=null; if(room.game.used.length>=50) room.game.finished=true; publishGame(room); publish(room); return ack?.({ok:true}); }
    if (!q.firstBuzz) return ack?.({ok:false,error:'Пока никто не нажал «Знаю».'});
    const player=room.players.find(p=>p.id===q.firstBuzz);
    if (!player && q.firstBuzz !== room.hostId) { q.firstBuzz=null; publishGame(room); return ack?.({ok:false,error:'Игрок отключился.'}); }
    if (payload.result==='correct') {
      if (player) player.score += q.value; room.game.used.push(q.category+'-'+q.question); room.game.question=null; if(room.game.used.length>=50) room.game.finished=true;
    } else {
      if (player) player.score -= q.value; q.attempted.push(q.firstBuzz); q.firstBuzz=null; q.submittedAnswer=null;
      if (room.players.every(p=>q.attempted.includes(p.id))) { room.game.used.push(q.category+'-'+q.question); room.game.question=null; if(room.game.used.length>=50) room.game.finished=true; }
    }
    publish(room); publishGame(room); ack?.({ok:true});
  });
  socket.on('disconnect', () => {
    const code = socketRoom.get(socket.id); if (!code) return;
    socketRoom.delete(socket.id); const room = rooms.get(code); if (!room) return;
    room.players = room.players.filter(p=>p.id!==socket.id);
    if (room.hostId===socket.id && room.players.length===0) { rooms.delete(code); return; }
    publish(room);
  });
});
const port = Number(process.env.PORT || 3001);
httpServer.listen(port,'0.0.0.0',()=>console.log(`QUIZ TV server listening on ${port}`));
