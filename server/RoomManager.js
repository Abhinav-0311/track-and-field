import crypto from 'node:crypto';
import { GameRoom } from './GameRoom.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomManager {
  constructor({ maxRooms = 40, idleMs = 900000 } = {}) {
    this.maxRooms = maxRooms;
    this.idleMs = idleMs;
    this.rooms = new Map();
    this._cleanupTimer = null;
  }

  startCleanup() {
    if (this._cleanupTimer) return;
    this._cleanupTimer = setInterval(() => this.cleanupIdleRooms(), 30000);
  }

  stopCleanup() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
    for (const room of this.rooms.values()) {
      room.stopLoop();
    }
  }

  _generateCode() {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `R${Date.now().toString(36).slice(-3).toUpperCase()}`;
  }

  createRoom({ hostId, mode = '1v1', playlist = 'decathlon', isPublic = false, difficulty = 'rookie' }) {
    if (this.rooms.size >= this.maxRooms) {
      this.cleanupIdleRooms();
      if (this.rooms.size >= this.maxRooms) return null;
    }
    const code = this._generateCode();
    const room = new GameRoom({ code, hostId, mode, playlist, isPublic, difficulty });
    room.startLoop();
    this.rooms.set(code, room);
    return room;
  }

  getRoom(code) {
    if (!code) return null;
    return this.rooms.get(String(code).trim().toUpperCase()) || null;
  }

  listPublicRooms() {
    const out = [];
    for (const room of this.rooms.values()) {
      if (room.isPublic && room.phase === 'lobby' && room.humanCount() < room.maxPlayers) {
        out.push(room.getPublicInfo());
      }
    }
    return out;
  }

  removePlayerFromRoom(code, playerId) {
    const room = this.getRoom(code);
    if (!room) return;
    room.removePlayer(playerId);
    if (room.humanCount() === 0) {
      room.stopLoop();
      this.rooms.delete(room.code);
    }
  }

  cleanupIdleRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const noHumans = room.humanCount() === 0;
      const stale = now - room.lastActivityAt > this.idleMs;
      if (noHumans || stale) {
        room.stopLoop();
        this.rooms.delete(code);
      }
    }
  }
}
