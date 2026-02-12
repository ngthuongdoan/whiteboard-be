import { createDecoder, readVarString, readVarUint, readVarUint8Array } from "lib0/decoding";
import { createEncoder, toUint8Array, writeVarUint, writeVarUint8Array } from "lib0/encoding";
import { IncomingMessage, Server } from "http";
import { nanoid } from "nanoid";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import { RawData, WebSocket, WebSocketServer } from "ws";
import type { AppConfig } from "../config";
import { logger } from "../logger";
import { RoomManager } from "../rooms/room-manager";
import { isRequestAuthorized } from "../auth";
import { isValidRoomId } from "../validation";

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;

interface CreateWsServerArgs {
  config: AppConfig;
  server: Server;
  roomManager: RoomManager;
}

interface WsSession {
  roomId: string;
  clientId: string;
  awarenessClientIds: Set<number>;
}

type RoomBoundSocket = WebSocket & { __roomId?: string };

export function createWsServer({ config, server, roomManager }: CreateWsServerArgs) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: config.MAX_WS_PAYLOAD_BYTES,
  });

  const socketsByRoom = new Map<string, Set<WebSocket>>();
  const sessionBySocket = new WeakMap<WebSocket, WsSession>();
  const awarenessHandlersBound = new Set<string>();
  const docHandlersBound = new Set<string>();

  function getRoomSockets(roomId: string): Set<WebSocket> {
    const existing = socketsByRoom.get(roomId);
    if (existing) {
      return existing;
    }
    const next = new Set<WebSocket>();
    socketsByRoom.set(roomId, next);
    return next;
  }

  function send(ws: WebSocket, payload: Uint8Array) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload, { binary: true });
    }
  }

  function broadcast(roomId: string, payload: Uint8Array, skip?: WebSocket) {
    const sockets = socketsByRoom.get(roomId);
    if (!sockets) {
      return;
    }
    for (const ws of sockets) {
      if (ws !== skip && ws.readyState === WebSocket.OPEN) {
        ws.send(payload, { binary: true });
      }
    }
  }

  function encodeMessage(type: number, payload: Uint8Array): Uint8Array {
    const encoder = createEncoder();
    writeVarUint(encoder, type);
    writeVarUint8Array(encoder, payload);
    return toUint8Array(encoder);
  }

  function extractAwarenessClientIds(update: Uint8Array): number[] {
    const decoder = createDecoder(update);
    const clientsLen = readVarUint(decoder);
    const ids: number[] = [];

    for (let i = 0; i < clientsLen; i += 1) {
      ids.push(readVarUint(decoder));
      readVarUint(decoder);
      readVarString(decoder);
    }

    return ids;
  }

  function cleanupSocket(ws: WebSocket) {
    const session = sessionBySocket.get(ws);
    if (!session) {
      return;
    }

    const room = roomManager.get(session.roomId);
    if (room && session.awarenessClientIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(
        room.awareness,
        Array.from(session.awarenessClientIds),
        ws,
      );
    }

    roomManager.removeClient(session.roomId, session.clientId);
    const sockets = socketsByRoom.get(session.roomId);
    if (sockets) {
      sockets.delete(ws);
      if (sockets.size === 0) {
        socketsByRoom.delete(session.roomId);
      }
    }
  }

  function ensureAwarenessBridge(roomId: string) {
    if (awarenessHandlersBound.has(roomId)) {
      return;
    }

    const room = roomManager.getOrCreate(roomId);
    room.awareness.on(
      "update",
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changedClients = [...added, ...updated, ...removed];
        if (changedClients.length === 0) {
          return;
        }
        const update = awarenessProtocol.encodeAwarenessUpdate(room.awareness, changedClients);
        const payload = encodeMessage(MESSAGE_AWARENESS, update);
        const maybeSocket = origin instanceof WebSocket ? origin : undefined;
        broadcast(roomId, payload, maybeSocket);
      },
    );

    awarenessHandlersBound.add(roomId);
  }

  function ensureDocBridge(roomId: string) {
    if (docHandlersBound.has(roomId)) {
      return;
    }

    const room = roomManager.getOrCreate(roomId);
    room.doc.on("update", (update: Uint8Array, origin: unknown) => {
      const encoder = createEncoder();
      writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const payload = toUint8Array(encoder);
      const maybeSocket = origin instanceof WebSocket ? origin : undefined;
      broadcast(roomId, payload, maybeSocket);
    });

    docHandlersBound.add(roomId);
  }

  function initializeSync(ws: WebSocket, roomId: string) {
    const room = roomManager.getOrCreate(roomId);

    const syncEncoder = createEncoder();
    writeVarUint(syncEncoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, room.doc);
    send(ws, toUint8Array(syncEncoder));

    const states = room.awareness.getStates();
    if (states.size > 0) {
      const awarenessUpdate = awarenessProtocol.encodeAwarenessUpdate(
        room.awareness,
        Array.from(states.keys()),
      );
      send(ws, encodeMessage(MESSAGE_AWARENESS, awarenessUpdate));
    }
  }

  function onMessage(ws: WebSocket, incoming: RawData) {
    const session = sessionBySocket.get(ws);
    if (!session) {
      return;
    }

    const room = roomManager.getOrCreate(session.roomId);
    roomManager.touch(session.roomId);

    if (typeof incoming === "string" || Array.isArray(incoming)) {
      return;
    }

    const message = incoming instanceof Buffer ? new Uint8Array(incoming) : new Uint8Array(incoming);
    const decoder = createDecoder(message);
    const messageType = readVarUint(decoder);

    if (messageType === MESSAGE_SYNC) {
      const encoder = createEncoder();
      writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, encoder, room.doc, ws);
      const reply = toUint8Array(encoder);
      if (reply.byteLength > 1) {
        send(ws, reply);
      }
      return;
    }

    if (messageType === MESSAGE_AWARENESS) {
      const payload = readVarUint8Array(decoder);
      const awarenessClientIds = extractAwarenessClientIds(payload);
      for (const id of awarenessClientIds) {
        session.awarenessClientIds.add(id);
      }
      awarenessProtocol.applyAwarenessUpdate(room.awareness, payload, ws);
    }
  }

  function parseRoomId(req: IncomingMessage): string | null {
    const url = new URL(req.url ?? "", "http://localhost");
    const roomId = url.searchParams.get("roomId");
    if (!roomId || !isValidRoomId(roomId)) {
      return null;
    }
    return roomId;
  }

  server.on("upgrade", (req, socket, head) => {
    if (!req.url?.startsWith("/ws")) {
      socket.destroy();
      return;
    }

    if (!isRequestAuthorized(req, config.AUTH_TOKEN)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    const roomId = parseRoomId(req);
    if (!roomId) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    ensureAwarenessBridge(roomId);
    ensureDocBridge(roomId);

    wss.handleUpgrade(req, socket, head, (ws) => {
      const roomSocket = ws as RoomBoundSocket;
      roomSocket.__roomId = roomId;
      wss.emit("connection", roomSocket, req);
    });
  });

  wss.on("connection", (rawWs: WebSocket, _req: IncomingMessage) => {
    const ws = rawWs as RoomBoundSocket;
    const roomId = ws.__roomId;
    if (!roomId) {
      ws.close();
      return;
    }

    const clientId = nanoid();
    roomManager.addClient(roomId, clientId);
    getRoomSockets(roomId).add(ws);
    sessionBySocket.set(ws, { roomId, clientId, awarenessClientIds: new Set<number>() });

    logger.info({ roomId, clientId }, "ws connected");
    initializeSync(ws, roomId);

    ws.on("message", (message) => onMessage(ws, message));
    ws.on("close", () => {
      cleanupSocket(ws);
      logger.info({ roomId, clientId }, "ws disconnected");
    });
    ws.on("error", (error) => {
      logger.error({ err: error, roomId, clientId }, "ws error");
    });
  });

  return wss;
}
