import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";

export interface Room {
  id: string;
  createdAt: number;
  lastActiveAt: number;
  doc: Y.Doc;
  awareness: Awareness;
  clients: Set<string>;
}

export interface RoomManagerOptions {
  roomTtlMs: number;
  maxRooms: number;
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly roomTtlMs: number;
  private readonly maxRooms: number;

  constructor(options: RoomManagerOptions) {
    this.roomTtlMs = options.roomTtlMs;
    this.maxRooms = options.maxRooms;
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  list(): Room[] {
    return Array.from(this.rooms.values());
  }

  get(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  getOrCreate(roomId: string): Room {
    const existing = this.rooms.get(roomId);
    if (existing) {
      this.touch(roomId);
      return existing;
    }

    if (this.rooms.size >= this.maxRooms) {
      throw new Error("MAX_ROOMS_REACHED");
    }

    const now = Date.now();
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    const room: Room = {
      id: roomId,
      createdAt: now,
      lastActiveAt: now,
      doc,
      awareness,
      clients: new Set<string>(),
    };

    this.rooms.set(roomId, room);
    return room;
  }

  addClient(roomId: string, clientId: string): Room {
    const room = this.getOrCreate(roomId);
    room.clients.add(clientId);
    this.touch(roomId);
    return room;
  }

  removeClient(roomId: string, clientId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      return;
    }

    room.clients.delete(clientId);
    this.touch(roomId);
  }

  touch(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      return;
    }

    room.lastActiveAt = Date.now();
  }

  collectGarbage(now = Date.now()): string[] {
    const removed: string[] = [];

    for (const [roomId, room] of this.rooms.entries()) {
      const idleDuration = now - room.lastActiveAt;
      if (room.clients.size === 0 && idleDuration > this.roomTtlMs) {
        room.awareness.destroy();
        room.doc.destroy();
        this.rooms.delete(roomId);
        removed.push(roomId);
      }
    }

    return removed;
  }
}
