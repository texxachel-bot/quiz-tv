import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';

type Player = { id: string; nickname: string; score: number };
type Room = { code: string; hostId: string; players: Player[] };
const app = express();
app.use(cors());
app.get('/health', (_req, res) => res.json({ ok: true, service: 'quiz-tv-server' }));

// In production the same Node.js service serves the built React app.
// This keeps the website and Socket.IO on one origin (no extra client URL config).
const clientDist = resolve(process.cwd(), '../client/dist');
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
io.on('connection', socket => {
  socket.on('room:create', (ack?: (result: unknown)=>void) => {
    let code = makeCode(); while (rooms.has(code)) code = makeCode();
    const room: Room = { code, hostId: socket.id, players: [] };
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
