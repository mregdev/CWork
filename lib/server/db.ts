import { env } from 'cloudflare:workers';

type LocalEnv = {
  DB: D1Database;
};

export function getDb(): D1Database {
  return (env as unknown as LocalEnv).DB;
}
