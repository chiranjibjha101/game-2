const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
app.use(express.static('public'));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const rooms = {};

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

io.on('connection', socket => {
  console.log('Connected:', socket.id);

  socket.on('createRoom', () => {
    let code = genCode();
    while (rooms[code]) code = genCode();
    rooms[code] = { rahul: socket.id, rashmi: null };
    socket.join(code);
    socket.roomCode = code;
    socket.role = 'rahul';
    socket.emit('roomCreated', code);
    console.log('Room created:', code);
  });

  socket.on('joinRoom', code => {
    code = code.toUpperCase().trim();
    if (rooms[code] && !rooms[code].rashmi) {
      rooms[code].rashmi = socket.id;
      socket.join(code);
      socket.roomCode = code;
      socket.role = 'rashmi';
      socket.emit('joined', code);
      io.to(code).emit('bothConnected');
      console.log('Rashmi joined room:', code);
    } else {
      socket.emit('joinError', rooms[code] ? 'Room is full!' : 'Room not found!');
    }
  });

  // Rahul sends game state
  socket.on('gameState', state => {
    if (socket.roomCode) socket.to(socket.roomCode).emit('gameState', state);
  });

  // Rashmi sends click actions
  socket.on('rashmiAction', action => {
    if (socket.roomCode) socket.to(socket.roomCode).emit('rashmiAction', action);
  });

  socket.on('disconnect', () => {
    if (socket.roomCode && rooms[socket.roomCode]) {
      io.to(socket.roomCode).emit('partnerDisconnected');
      delete rooms[socket.roomCode];
      console.log('Room destroyed:', socket.roomCode);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Love Shield server running on port ${PORT}`));
