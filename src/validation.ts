const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

export function isValidRoomId(roomId: string): boolean {
  return ROOM_ID_PATTERN.test(roomId);
}
