import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4001),
  CLIENT_ORIGIN: z.string().default("*"),
  ROOM_TTL_MS: z.coerce.number().int().positive().default(30 * 60 * 1000),
  ROOM_SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(60 * 1000),
  MAX_ROOM_COUNT: z.coerce.number().int().positive().default(5000),
  MAX_WS_PAYLOAD_BYTES: z.coerce.number().int().positive().default(1024 * 1024),
  AUTH_TOKEN: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  return envSchema.parse(env);
}
