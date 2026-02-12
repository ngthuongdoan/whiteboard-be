import http from "http";
import { loadConfig } from "./config";
import { logger } from "./logger";
import { RoomManager } from "./rooms/room-manager";
import { createApp } from "./api/create-app";
import { createWsServer } from "./ws/create-ws-server";

const config = loadConfig(process.env);
const roomManager = new RoomManager({
  roomTtlMs: config.ROOM_TTL_MS,
  maxRooms: config.MAX_ROOM_COUNT,
});

const app = createApp({ config, roomManager });
const server = http.createServer(app);
createWsServer({ config, server, roomManager });

const gcTimer = setInterval(() => {
  const removed = roomManager.collectGarbage();
  if (removed.length > 0) {
    logger.info({ rooms: removed }, "evicted inactive rooms");
  }
}, config.ROOM_SWEEP_INTERVAL_MS);

server.listen(config.PORT, () => {
  logger.info(
    {
      port: config.PORT,
      clientOrigin: config.CLIENT_ORIGIN,
      roomTtlMs: config.ROOM_TTL_MS,
      maxRooms: config.MAX_ROOM_COUNT,
    },
    "realtime backend listening",
  );
});

function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, "shutdown requested");
  clearInterval(gcTimer);
  server.close(() => {
    logger.info("server closed");
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
