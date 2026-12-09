const socket = io();

// DOM Elements
const lobbyEl = document.getElementById('lobby');
const gameViewEl = document.getElementById('game-view');
const lobbyErrorEl = document.getElementById('lobby-error');
const inputCodeEl = document.getElementById('input-code');

const btnCreate = document.getElementById('btn-create');
const btnJoin = document.getElementById('btn-join');
const btnSolo = document.getElementById('btn-solo');

const roomBadgeEl = document.getElementById('room-badge');
const roomCodeTextEl = document.getElementById('room-code-text');
const btnCopyLink = document.getElementById('btn-copy-link');
const statusBadgeEl = document.getElementById('status-badge');
const btnCoop = document.getElementById('btn-coop');
const btnSound = document.getElementById('btn-sound');
const btnReset = document.getElementById('btn-reset');
const btnFullscreen = document.getElementById('btn-fullscreen');
const btnLeave = document.getElementById('btn-leave');
const p2AudioNoteEl = document.getElementById('p2-audio-note');

const canvas = document.getElementById('nes-canvas');
const ctx = canvas.getContext('2d', { alpha: false });
const imageData = ctx.createImageData(256, 240);
const buf32 = new Uint32Array(imageData.data.buffer);

// Game State
let role = 'solo'; // 'solo' | 'p1' | 'p2'
let roomCode = '';
let p2Connected = false;
let shareP1 = false;
let soundEnabled = true;

let nes = null;
let rafId = null;
let frameCounter = 0;

// Web Audio Ring Buffer
const AUDIO_BUFFER_SIZE = 8192;
const audioLeft = new Float32Array(AUDIO_BUFFER_SIZE);
const audioRight = new Float32Array(AUDIO_BUFFER_SIZE);
let audioWriteIdx = 0;
let audioReadIdx = 0;
let audioCtx = null;

function initAudio() {
  if (audioCtx || role === 'p2') return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;

  audioCtx = new AudioContextClass({ sampleRate: 44100 });
  const scriptNode = audioCtx.createScriptProcessor(1024, 0, 2);

  scriptNode.onaudioprocess = (e) => {
    const outL = e.outputBuffer.getChannelData(0);
    const outR = e.outputBuffer.getChannelData(1);

    for (let i = 0; i < outL.length; i++) {
      if (!soundEnabled || audioReadIdx === audioWriteIdx) {
        outL[i] = 0;
        outR[i] = 0;
      } else {
        outL[i] = audioLeft[audioReadIdx];
        outR[i] = audioRight[audioReadIdx];
        audioReadIdx = (audioReadIdx + 1) % AUDIO_BUFFER_SIZE;
      }
    }
  };

  scriptNode.connect(audioCtx.destination);
}

function resumeAudio() {
  if (!audioCtx) initAudio();
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

async function startEmulator() {
  if (nes) return;
  if (typeof jsnes === 'undefined') {
    alert('Emulator library failed to load. Please refresh.');
    return;
  }

  const res = await fetch('/rom/mario.nes');
  if (!res.ok) {
    alert('Could not load ROM file from server.');
    return;
  }

  const arrayBuf = await res.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  let romBinary = '';
  for (let i = 0; i < bytes.length; i++) {
    romBinary += String.fromCharCode(bytes[i]);
  }

  nes = new jsnes.NES({
    onFrame: (frameBuffer) => {
      for (let i = 0; i < frameBuffer.length; i++) {
        buf32[i] = 0xff000000 | frameBuffer[i];
      }
      ctx.putImageData(imageData, 0, 0);

      frameCounter++;
      if (role === 'p1' && p2Connected && frameCounter % 2 === 0) {
        const frameUrl = canvas.toDataURL('image/webp', 0.65);
        socket.emit('frame', frameUrl);
      }
    },
    onAudioSample: (left, right) => {
      if (!soundEnabled) return;
      const nextWrite = (audioWriteIdx + 1) % AUDIO_BUFFER_SIZE;
      if (nextWrite !== audioReadIdx) {
        audioLeft[audioWriteIdx] = left;
        audioRight[audioWriteIdx] = right;
        audioWriteIdx = nextWrite;
      }
    }
  });

  nes.loadROM(romBinary);

  let lastTime = performance.now();
  const FRAME_MS = 1000 / 60;
  let accumulator = 0;

  function loop(now) {
    rafId = requestAnimationFrame(loop);
    const delta = Math.min(now - lastTime, 100);
    lastTime = now;
    accumulator += delta;

    while (accumulator >= FRAME_MS) {
      nes.frame();
      accumulator -= FRAME_MS;
    }
  }
  rafId = requestAnimationFrame(loop);
}

function stopEmulator() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  nes = null;
}

function enterGame(selectedRole, code = '') {
  role = selectedRole;
  roomCode = code;
  lobbyErrorEl.textContent = '';
  lobbyEl.classList.add('hidden');
  gameViewEl.classList.remove('hidden');

  if (role === 'solo') {
    roomBadgeEl.classList.add('hidden');
    btnCopyLink.classList.add('hidden');
    btnCoop.classList.add('hidden');
    btnReset.classList.remove('hidden');
    btnSound.classList.remove('hidden');
    p2AudioNoteEl.classList.add('hidden');
    statusBadgeEl.textContent = 'Solo';
    statusBadgeEl.classList.remove('online');
    startEmulator();
  } else if (role === 'p1') {
    roomBadgeEl.classList.remove('hidden');
    roomCodeTextEl.textContent = code;
    btnCopyLink.classList.remove('hidden');
    btnCoop.classList.remove('hidden');
    btnReset.classList.remove('hidden');
    btnSound.classList.remove('hidden');
    p2AudioNoteEl.classList.add('hidden');
    statusBadgeEl.textContent = 'Waiting for P2...';
    statusBadgeEl.classList.remove('online');
    startEmulator();
  } else if (role === 'p2') {
    roomBadgeEl.classList.remove('hidden');
    roomCodeTextEl.textContent = code;
    btnCopyLink.classList.add('hidden');
    btnCoop.classList.add('hidden');
    btnReset.classList.add('hidden');
    btnSound.classList.add('hidden');
    p2AudioNoteEl.classList.remove('hidden');
    statusBadgeEl.textContent = 'Connected (P2)';
    statusBadgeEl.classList.add('online');
  }
}

// Lobby Buttons
btnCreate.addEventListener('click', () => {
  resumeAudio();
  if (!socket.connected) {
    lobbyErrorEl.textContent = 'Connecting to server... please wait 5 seconds and tap again.';
    return;
  }
  lobbyErrorEl.textContent = '';
  socket.emit('create-room');
});

btnJoin.addEventListener('click', () => {
  const code = inputCodeEl.value.trim().toUpperCase();
  if (code.length !== 4) {
    lobbyErrorEl.textContent = 'Enter a 4-character room code.';
    return;
  }
  if (!socket.connected) {
    lobbyErrorEl.textContent = 'Connecting to server... please wait 5 seconds and tap Join again.';
    return;
  }
  lobbyErrorEl.textContent = 'Joining room...';
  socket.emit('join-room', code);
});

inputCodeEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') btnJoin.click();
});

btnSolo.addEventListener('click', () => {
  resumeAudio();
  enterGame('solo');
});

// Top Bar Actions
btnCopyLink.addEventListener('click', () => {
  const url = `${window.location.origin}/?room=${roomCode}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      btnCopyLink.textContent = 'Copied!';
      setTimeout(() => (btnCopyLink.textContent = 'Copy Link'), 1500);
    });
  } else {
    prompt('Copy this invite link:', url);
  }
});

btnCoop.addEventListener('click', () => {
  shareP1 = !shareP1;
  btnCoop.textContent = `Co-op Share P1: ${shareP1 ? 'ON' : 'OFF'}`;
  btnCoop.classList.toggle('active', shareP1);
});

btnSound.addEventListener('click', () => {
  resumeAudio();
  soundEnabled = !soundEnabled;
  btnSound.textContent = `Sound: ${soundEnabled ? 'ON' : 'OFF'}`;
});

btnReset.addEventListener('click', () => {
  if (nes) nes.reloadROM();
});

btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.();
  } else {
    document.exitFullscreen?.();
  }
});

btnLeave.addEventListener('click', () => {
  stopEmulator();
  window.location.href = window.location.pathname;
});

// Socket Reconnect Support (for mobile tab switching)
socket.on('connect', () => {
  if (lobbyErrorEl.textContent.startsWith('Connecting')) {
    lobbyErrorEl.textContent = '';
  }
  if ((role === 'p1' || role === 'p2') && roomCode) {
    socket.emit('rejoin-room', { code: roomCode, role });
  }
});

socket.on('rejoined', ({ p2Connected: p2Online }) => {
  if (role === 'p1') {
    p2Connected = p2Online;
    statusBadgeEl.textContent = p2Online ? 'P2 Connected' : 'Waiting for P2...';
    statusBadgeEl.classList.toggle('online', p2Online);
  } else if (role === 'p2') {
    statusBadgeEl.textContent = 'Connected (P2)';
    statusBadgeEl.classList.add('online');
  }
});

socket.on('room-expired', () => {
  if (role === 'p1' || role === 'p2') {
    alert('Room expired. Returning to lobby.');
    window.location.href = window.location.pathname;
  }
});

// Socket Events
socket.on('room-created', ({ code }) => {
  enterGame('p1', code);
});

socket.on('room-joined', ({ code }) => {
  enterGame('p2', code);
});

socket.on('join-error', (msg) => {
  lobbyErrorEl.textContent = msg;
});

socket.on('p2-joined', () => {
  p2Connected = true;
  statusBadgeEl.textContent = 'P2 Connected';
  statusBadgeEl.classList.add('online');
});

socket.on('p2-disconnected', () => {
  p2Connected = false;
  statusBadgeEl.textContent = 'Waiting for P2...';
  statusBadgeEl.classList.remove('online');
});

socket.on('host-temporarily-away', () => {
  if (role === 'p2') {
    statusBadgeEl.textContent = 'Host reconnecting...';
    statusBadgeEl.classList.remove('online');
  }
});

socket.on('host-reconnected', () => {
  if (role === 'p2') {
    statusBadgeEl.textContent = 'Connected (P2)';
    statusBadgeEl.classList.add('online');
  }
});

socket.on('host-disconnected', () => {
  alert('Host disconnected. Returning to lobby.');
  window.location.href = window.location.pathname;
});

// P2 receives video frames from P1
const frameImg = new Image();
frameImg.onload = () => {
  ctx.drawImage(frameImg, 0, 0, 256, 240);
};
socket.on('frame', (frameUrl) => {
  if (role === 'p2') {
    frameImg.src = frameUrl;
  }
});

// P1 receives controller inputs from P2
socket.on('p2-input', ({ button, pressed }) => {
  if (!nes || role !== 'p1') return;
  const btnConst = jsnes.Controller[button];
  if (btnConst === undefined) return;
  const controllerNum = shareP1 ? 1 : 2;
  if (pressed) {
    nes.buttonDown(controllerNum, btnConst);
  } else {
    nes.buttonUp(controllerNum, btnConst);
  }
});

function sendButton(buttonName, pressed) {
  resumeAudio();
  if (role === 'p2') {
    socket.emit('p2-input', { button: buttonName, pressed });
  } else if (nes) {
    const btnConst = jsnes.Controller[buttonName];
    if (btnConst === undefined) return;
    if (pressed) {
      nes.buttonDown(1, btnConst);
    } else {
      nes.buttonUp(1, btnConst);
    }
  }
}

// Keyboard Mapping
const KEY_MAP = {
  ArrowUp: 'BUTTON_UP',
  KeyW: 'BUTTON_UP',
  ArrowDown: 'BUTTON_DOWN',
  KeyS: 'BUTTON_DOWN',
  ArrowLeft: 'BUTTON_LEFT',
  KeyA: 'BUTTON_LEFT',
  ArrowRight: 'BUTTON_RIGHT',
  KeyD: 'BUTTON_RIGHT',
  KeyZ: 'BUTTON_B',
  KeyK: 'BUTTON_B',
  KeyX: 'BUTTON_A',
  KeyJ: 'BUTTON_A',
  Enter: 'BUTTON_START',
  ShiftLeft: 'BUTTON_SELECT',
  ShiftRight: 'BUTTON_SELECT'
};

const activeKeys = new Set();

window.addEventListener('keydown', (e) => {
  if (lobbyEl.classList.contains('hidden') === false) return;
  const btn = KEY_MAP[e.code];
  if (!btn) return;
  e.preventDefault();
  if (activeKeys.has(e.code)) return;
  activeKeys.add(e.code);
  sendButton(btn, true);
});

window.addEventListener('keyup', (e) => {
  const btn = KEY_MAP[e.code];
  if (!btn) return;
  activeKeys.delete(e.code);
  sendButton(btn, false);
});

// Touch / Pointer Controls
document.querySelectorAll('.ctrl-btn').forEach((el) => {
  const btnName = el.dataset.btn;

  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('pressed');
    sendButton(btnName, true);
  });

  const release = (e) => {
    if (!el.classList.contains('pressed')) return;
    e.preventDefault();
    el.classList.remove('pressed');
    sendButton(btnName, false);
  };

  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
});

// Auto-fill Room Code from ?room=XXXX URL
const urlParams = new URLSearchParams(window.location.search);
const autoRoom = urlParams.get('room');
if (autoRoom) {
  inputCodeEl.value = autoRoom.toUpperCase().slice(0, 4);
}
