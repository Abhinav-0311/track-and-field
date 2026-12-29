import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './server/wsServer.js';
import { RoomManager } from './server/RoomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

export function createAppServer({
  maxRooms = Number(process.env.MAX_ROOMS) || 40,
  maxConnPerIp = Number(process.env.MAX_CONN_PER_IP) || 12,
  idleMs = Number(process.env.LOBBY_IDLE_MS) || 900000,
  maxWsMsgPerSec = Number(process.env.MAX_WS_MSG_PER_SEC) || 60,
  allowedOrigins = process.env.ALLOWED_ORIGINS || '*',
} = {}) {
  const roomManager = new RoomManager({ maxRooms, idleMs });
  roomManager.startCleanup();

  const connByIp = new Map();
  const originList = String(allowedOrigins)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  function setCorsHeaders(req, res) {
    const reqOrigin = req.headers.origin;
    if (originList.includes('*')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (reqOrigin && originList.includes(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      setCorsHeaders(req, res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (url.pathname === '/api/health') {
      setCorsHeaders(req, res);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, game: 'track-and-field', rooms: roomManager.rooms.size }));
      return;
    }

    if (url.pathname === '/api/rooms') {
      setCorsHeaders(req, res);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ rooms: roomManager.listPublicRooms() }));
      return;
    }

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }

    let targetPath;
    if (decodedPath.startsWith('/shared/')) {
      const rel = path.normalize(decodedPath.slice('/shared/'.length)).replace(/^(\.\.(\/|\\|$))+/, '');
      targetPath = path.join(SHARED_DIR, rel);
      if (!targetPath.startsWith(SHARED_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
    } else {
      const cleanPath = decodedPath === '/' ? 'index.html' : decodedPath.slice(1);
      const rel = path.normalize(cleanPath).replace(/^(\.\.(\/|\\|$))+/, '');
      targetPath = path.join(PUBLIC_DIR, rel);
      if (!targetPath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
    }

    fs.readFile(targetPath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(targetPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(data);
    });
  });

  attachWebSocketServer(httpServer, (ws, req) => {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
    const currentCount = connByIp.get(ip) || 0;
    if (currentCount >= maxConnPerIp) {
      ws.close(1008);
      return;
    }
    connByIp.set(ip, currentCount + 1);

    const playerId = crypto.randomUUID();
    let currentRoomCode = null;
    let msgWindowStart = Date.now();
    let msgCount = 0;

    ws.sendJSON({ type: 'welcome', playerId });

    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - msgWindowStart > 1000) {
        msgWindowStart = now;
        msgCount = 0;
      }
      msgCount++;
      if (msgCount > maxWsMsgPerSec) return;

      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        const t = Number.isFinite(Number(msg.t)) ? Number(msg.t) : Date.now();
        ws.sendJSON({ type: 'pong', t });
        return;
      }

      if (msg.type === 'create_room') {
        if (currentRoomCode) {
          roomManager.removePlayerFromRoom(currentRoomCode, playerId);
          currentRoomCode = null;
        }
        const room = roomManager.createRoom({
          hostId: playerId,
          mode: msg.mode,
          playlist: msg.playlist,
          isPublic: Boolean(msg.isPublic),
          difficulty: msg.difficulty,
        });
        if (!room) {
          ws.sendJSON({ type: 'error', message: 'Server room capacity reached. Please try again.' });
          return;
        }
        currentRoomCode = room.code;
        const p = room.addPlayer({ id: playerId, name: msg.name, countryCode: msg.country, ws });
        if (p) ws.sendJSON({ type: 'session', code: room.code, playerId: p.id, reconnectToken: p.reconnectToken });
        if (msg.autoStart) room.startMatch();
        return;
      }

      if (msg.type === 'join_room') {
        const room = roomManager.getRoom(msg.code);
        if (!room) {
          ws.sendJSON({ type: 'error', message: `Room "${msg.code || ''}" not found.` });
          return;
        }
        // Reconnect grace: reclaim active human slot with valid reconnectToken
        if (msg.reconnectToken && typeof room.reconnectPlayer === 'function') {
          const reclaimed = room.reconnectPlayer(msg.reconnectToken, ws, playerId);
          if (reclaimed) {
            if (currentRoomCode && currentRoomCode !== room.code) {
              roomManager.removePlayerFromRoom(currentRoomCode, playerId);
            }
            currentRoomCode = room.code;
            ws.sendJSON({ type: 'session', code: room.code, playerId: reclaimed.id, reconnectToken: reclaimed.reconnectToken });
            return;
          }
        }
        if (currentRoomCode && currentRoomCode !== room.code) {
          roomManager.removePlayerFromRoom(currentRoomCode, playerId);
        }
        const joined = room.addPlayer({ id: playerId, name: msg.name, countryCode: msg.country, ws });
        if (!joined) {
          ws.sendJSON({ type: 'error', message: 'Room is full or already in progress.' });
          return;
        }
        currentRoomCode = room.code;
        ws.sendJSON({ type: 'session', code: room.code, playerId: joined.id, reconnectToken: joined.reconnectToken });
        return;
      }

      if (msg.type === 'leave_room') {
        if (currentRoomCode) {
          roomManager.removePlayerFromRoom(currentRoomCode, playerId);
          currentRoomCode = null;
        }
        ws.sendJSON({ type: 'left_room' });
        return;
      }

      if (currentRoomCode) {
        const room = roomManager.getRoom(currentRoomCode);
        if (room) {
          const activeId = room.resolveClientId ? room.resolveClientId(playerId) : playerId;
          room.handleMessage(activeId, msg);
        }
      }
    });

    ws.on('close', () => {
      const c = (connByIp.get(ip) || 1) - 1;
      if (c <= 0) connByIp.delete(ip);
      else connByIp.set(ip, c);

      if (currentRoomCode) {
        const room = roomManager.getRoom(currentRoomCode);
        if (room && room.phase !== 'lobby' && typeof room.markDisconnected === 'function') {
          const activeId = room.resolveClientId ? room.resolveClientId(playerId) : playerId;
          room.markDisconnected(activeId, () => roomManager.removePlayerFromRoom(currentRoomCode, activeId));
        } else {
          roomManager.removePlayerFromRoom(currentRoomCode, playerId);
        }
        currentRoomCode = null;
      }
    });
  });

  return {
    httpServer,
    roomManager,
    close: () => {
      roomManager.stopCleanup();
      return new Promise((resolve) => httpServer.close(resolve));
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const { httpServer } = createAppServer();
  httpServer.listen(port, () => {
    console.log(`Track and Field server listening on http://localhost:${port}`);
  });
}
