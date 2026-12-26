import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import pg from 'pg';
import * as schema from './schema.js';
import { createLogger } from '@twiggy/shared';

const logger = createLogger('database');

export type TwiggyDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseHandle {
  db: TwiggyDatabase;
  driver: 'pg' | 'pglite';
  execRaw: (sqlText: string) => Promise<void>;
  close: () => Promise<void>;
  healthCheck: () => Promise<boolean>;
}

let activeHandle: DatabaseHandle | null = null;

function resolveDatabaseUrl(): string {
  // Prefer TWIGGY_DATABASE_URL so unrelated host DATABASE_URL values (e.g. sqlite)
  // never hijack Twiggy Genie's PostgreSQL connection.
  const explicit = process.env.TWIGGY_DATABASE_URL?.trim();
  if (explicit) return explicit;

  const generic = process.env.DATABASE_URL?.trim();
  if (generic && /^postgres(ql)?:\/\//i.test(generic)) {
    return generic;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'TWIGGY_DATABASE_URL (or a PostgreSQL DATABASE_URL) must be configured in production.'
    );
  }

  return 'pglite://./data/pglite';
}

export function findRepoRoot(startDir: string = process.cwd()): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

export async function createDatabaseHandle(customUrl?: string): Promise<DatabaseHandle> {
  const url = customUrl ?? resolveDatabaseUrl();

  if (url.startsWith('pglite://')) {
    const rawTarget = url.slice('pglite://'.length);
    let pglite: PGlite;
    if (!rawTarget || rawTarget === 'memory' || rawTarget === ':memory:') {
      pglite = new PGlite();
      logger.info('Connected to in-memory PGlite (PostgreSQL engine)');
    } else {
      const repoRoot = findRepoRoot();
      const dataDir = path.isAbsolute(rawTarget)
        ? rawTarget
        : path.resolve(repoRoot, rawTarget);
      fs.mkdirSync(dataDir, { recursive: true });
      pglite = new PGlite(dataDir);
      logger.info('Connected to persistent PGlite (PostgreSQL engine)', { dataDir });
    }

    const db = drizzlePglite(pglite, { schema }) as unknown as TwiggyDatabase;
    return {
      db,
      driver: 'pglite',
      execRaw: async (sqlText: string) => {
        await pglite.exec(sqlText);
      },
      healthCheck: async () => {
        try {
          await pglite.query('SELECT 1');
          return true;
        } catch {
          return false;
        }
      },
      close: async () => {
        await pglite.close();
      },
    };
  }

  if (!/^postgres(ql)?:\/\//i.test(url)) {
    throw new Error(
      `Unsupported database URL scheme. Expected postgresql:// or pglite://, received "${url.split(':')[0]}:".`
    );
  }

  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.PG_POOL_MAX) || 15,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  const db = drizzlePg(pool, { schema });
  logger.info('Connected to PostgreSQL pool');

  return {
    db,
    driver: 'pg',
    execRaw: async (sqlText: string) => {
      await pool.query(sqlText);
    },
    healthCheck: async () => {
      try {
        await pool.query('SELECT 1');
        return true;
      } catch {
        return false;
      }
    },
    close: async () => {
      await pool.end();
    },
  };
}

export async function getDatabaseHandle(): Promise<DatabaseHandle> {
  if (!activeHandle) {
    activeHandle = await createDatabaseHandle();
  }
  return activeHandle;
}

export async function getDb(): Promise<TwiggyDatabase> {
  const handle = await getDatabaseHandle();
  return handle.db;
}

export async function closeDatabase(): Promise<void> {
  if (activeHandle) {
    await activeHandle.close();
    activeHandle = null;
  }
}
