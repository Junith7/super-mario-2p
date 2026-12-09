const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e6 // 1MB max per frame
});

const PORT = process.env.PORT || 3000;

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// Serve jsnes from node_modules
app.get('/vendor/jsnes.min.js', (req, res) => {
  const jsnesPath = path.join(__dirname, 'node_modules', 'jsnes', 'dist', 'jsnes.min.js');
  if (fs.existsSync(jsnesPath)) {
    res.sendFile(jsnesPath);
  } else {
    res.status(404).send('jsnes not found');
  }
});

// Serve the bundled NES ROM
app.get('/rom/mario.nes', (req, res) => {
  const romPath = path.join(__dirname, 'roms', 'mario.nes');
  if (fs.existsSync(romPath)) {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.sendFile(romPath);
  } else {
    res.status(404).send('ROM file not found in roms/mario.nes');
  }
});

// Render health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', rooms: rooms.size });
});

// Active multiplayer rooms: Map<roomCode, { p1: socketId, p2: socketId | null }>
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
    rooms.set(code, { p1: socket.id, p2: null });
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = 'p1';
    socket.emit('room-created', { code, role: 'p1' });
  });

  socket.on('join-room', (rawCode) => {
    const code = String(rawCode || '').trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      socket.emit('join-error', 'Room not found! Check the code and try again.');
      return;
    }
    if (room.p2) {
      socket.emit('join-error', 'Room is already full (2/2 players).');
      return;
    }

    room.p2 = socket.id;
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = 'p2';

    socket.emit('room-joined', { code, role: 'p2' });
    io.to(room.p1).emit('p2-joined');
  });

  // P1 streams compressed video frames to P2
  socket.on('frame', (frameData) => {
    const code = socket.data.roomCode;
    if (!code || socket.data.role !== 'p1') return;
    const room = rooms.get(code);
    if (room && room.p2) {
      io.to(room.p2).volatile.emit('frame', frameData);
    }
  });

  // P2 sends controller inputs to P1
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

    if (socket.data.role === 'p1') {
      if (room.p2) {
        io.to(room.p2).emit('host-disconnected');
      }
      rooms.delete(code);
    } else if (socket.data.role === 'p2') {
      room.p2 = null;
      io.to(room.p1).emit('p2-disconnected');
    }
  });
});

server.listen(PORT, () => {
  console.log(`Super Mario 2P Netplay Server running on port ${PORT}`);
});
