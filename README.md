# whiteboard-be

Realtime backend transport for collaborative whiteboard rooms.

## Stack

- Node.js + TypeScript
- Express for HTTP endpoints
- `ws` for WebSocket transport
- Yjs + y-protocols for CRDT sync and awareness

## Endpoints

- `GET /healthz`
- `POST /rooms`
- `GET /rooms/:roomId`
- `WS /ws?roomId=<id>`

## Environment variables

- `PORT` (default `4001`)
- `CLIENT_ORIGIN` (default `*`)
- `ROOM_TTL_MS` (default `1800000`)
- `ROOM_SWEEP_INTERVAL_MS` (default `60000`)
- `MAX_ROOM_COUNT` (default `5000`)
- `MAX_WS_PAYLOAD_BYTES` (default `1048576`)
- `AUTH_TOKEN` (optional bearer token for API + WS)

## Run

```bash
npm install
npm run dev
```

## Notes

- Backend is transport-only and does not interpret canvas semantics.
- Awareness state is broadcast-only and not persisted.
