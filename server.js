const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');

const app = express();
const server = http.Server(app);
const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e6,
  pingTimeout: 60000,
  pingInterval: 25000
});

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

app.get('/vendor/jsnes.min.js', (req, res) => {
  const jsnesPath = path.join(__dirname, 'node_modules', 'jsnes', 'dist', 'jsnes.min.js');
  if (fs.existsSync(jsnesPath)) {
    res.sendFile(jsnesPath);
  } else {
    res.status(404).send('jsnes not found');
  }
});

app.get('/rom/mario.nes', (req, res) => {
  const romPath = path.join(__dirname, 'roms', 'mario.nes');
  if (fs.existsSync(romPath)) {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.sendFile(romPath);
  } else {
    res.status(404).send('ROM file not found in roms/mario.nes');
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', rooms: rooms.size });
});

const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

io.on('connection', (socket) => {
  socket.on('create-room', () => {
    const code = generateRoomCode();
    rooms.set(code, { p1: socket.id, p2: null, cleanupTimer: null });
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = 'p1';
    socket.emit('room-created', { code, role: 'p1' });
  });

  socket.on('rejoin-room', ({ code: rawCode, role }) => {
    const code = String(rawCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      socket.emit('room-expired');
      return;
    }

    if (role === 'p1') {
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      room.p1 = socket.id;
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.role = 'p1';
      socket.emit('rejoined', { code, role: 'p1', p2Connected: Boolean(room.p2) });
      if (room.p2) {
        io.to(room.p2).emit('host-reconnected');
      }
    } else if (role === 'p2') {
      room.p2 = socket.id;
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.role = 'p2';
      socket.emit('rejoined', { code, role: 'p2', p2Connected: true });
      if (room.p1) {
        io.to(room.p1).emit('p2-joined');
      }
    }
  });

  socket.on('join-room', (rawCode) => {
    const code = String(rawCode || '').trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      socket.emit('join-error', `Room "${code}" not found! Ask Host to stay on the game tab or create a new room.`);
      return;
    }
    if (room.p2 && room.p2 !== socket.id) {
      socket.emit('join-error', 'Room is already full (2/2 players).');
      return;
    }

    room.p2 = socket.id;
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = 'p2';

    socket.emit('room-joined', { code, role: 'p2' });
    if (room.p1) {
      io.to(room.p1).emit('p2-joined');
    }
  });

  // WebRTC Signaling Relay (for direct P2P 60fps low-latency stream)
  socket.on('rtc-signal', (payload) => {
    const code = socket.data.roomCode;
    if (!code) return;
    socket.to(code).emit('rtc-signal', payload);
  });

  // Fallback Socket.IO frame relay
  socket.on('frame', (frameData) => {
    const code = socket.data.roomCode;
    if (!code || socket.data.role !== 'p1') return;
    const room = rooms.get(code);
    if (room && room.p2) {
      io.to(room.p2).volatile.emit('frame', frameData);
    }
  });

  // Fallback Socket.IO input relay
  socket.on('p2-input', (inputData) => {
    const code = socket.data.roomCode;
    if (!code || socket.data.role !== 'p2') return;
    const room = rooms.get(code);
    if (room && room.p1) {
      io.to(room.p1).emit('p2-input', inputData);
    }
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    if (socket.data.role === 'p1' && room.p1 === socket.id) {
      room.p1 = null;
      if (room.p2) {
        io.to(room.p2).emit('host-temporarily-away');
      }
      room.cleanupTimer = setTimeout(() => {
        const current = rooms.get(code);
        if (current && !current.p1) {
          if (current.p2) {
            io.to(current.p2).emit('host-disconnected');
          }
          rooms.delete(code);
        }
      }, 120000);
    } else if (socket.data.role === 'p2' && room.p2 === socket.id) {
      room.p2 = null;
      if (room.p1) {
        io.to(room.p1).emit('p2-disconnected');
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Super Mario 2P Netplay Server running on port ${PORT}`);
});
