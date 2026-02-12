import cors from "cors";
import express from "express";
import { customAlphabet } from "nanoid";
import type { AppConfig } from "../config";
import { logger } from "../logger";
import { RoomManager } from "../rooms/room-manager";
import { isRequestAuthorized } from "../auth";
import { isValidRoomId } from "../validation";

const makeRoomId = customAlphabet("abcdefghijklmnopqrstuvwxyz0123456789", 10);

interface CreateAppArgs {
  config: AppConfig;
  roomManager: RoomManager;
}

export function createApp({ config, roomManager }: CreateAppArgs) {
  const app = express();

  app.use(express.json({ limit: "256kb" }));
  app.use(
    cors({
      origin: config.CLIENT_ORIGIN === "*" ? true : config.CLIENT_ORIGIN,
      credentials: true,
    }),
  );

  app.get("/healthz", (_req, res) => {
    res.json({
      ok: true,
      now: new Date().toISOString(),
      rooms: roomManager.roomCount,
    });
  });

  app.post("/rooms", (req, res) => {
    if (!isRequestAuthorized(req, config.AUTH_TOKEN)) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const roomId = makeRoomId();
    const room = roomManager.getOrCreate(roomId);

    logger.info({ roomId: room.id }, "room created");
    return res.status(201).json({
      id: room.id,
      createdAt: new Date(room.createdAt).toISOString(),
    });
  });

  app.get("/rooms/:roomId", (req, res) => {
    if (!isRequestAuthorized(req, config.AUTH_TOKEN)) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const roomId = req.params.roomId;
    if (!roomId || !isValidRoomId(roomId)) {
      return res.status(400).json({ error: "Invalid roomId" });
    }

    const room = roomManager.get(roomId);
    if (!room) {
      return res.status(404).json({ error: "Room not found" });
    }

    roomManager.touch(roomId);
    return res.json({
      id: room.id,
      createdAt: new Date(room.createdAt).toISOString(),
      clients: room.clients.size,
      lastActiveAt: new Date(room.lastActiveAt).toISOString(),
    });
  });

  return app;
}
