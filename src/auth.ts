import { IncomingMessage } from "http";

function readBearerToken(req: IncomingMessage): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return null;
  }

  const [scheme, value] = authHeader.split(" ");
  if (!scheme || !value) {
    return null;
  }

  return scheme.toLowerCase() === "bearer" ? value : null;
}

function readQueryToken(req: IncomingMessage): string | null {
  if (!req.url) {
    return null;
  }

  const url = new URL(req.url, "http://localhost");
  return url.searchParams.get("token");
}

export function isRequestAuthorized(req: IncomingMessage, token?: string): boolean {
  if (!token) {
    return true;
  }

  const presentedToken = readBearerToken(req) ?? readQueryToken(req);
  return presentedToken === token;
}
