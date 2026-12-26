import path from 'node:path';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import { createLogger } from '@twiggy/shared';
import {
  findRepoRoot,
  getDatabaseHandle,
  runMigrations,
  seedDatabase,
} from '@twiggy/database';
import { createTwiggyApp } from './app.js';

// Load repo-root .env explicitly without clobbering explicit shell overrides
dotenv.config({ path: path.join(findRepoRoot(), '.env') });

const logger = createLogger('server');

async function bootstrap() {
  const port = Number(process.env.PORT) || 4000;
  const host = process.env.API_HOST || '0.0.0.0';

  const handle = await getDatabaseHandle();
  await runMigrations(handle);
  // Seed idempotently when starting with a fresh database
  const existingCounts = await handle.db.execute(
    sql`SELECT count(*)::int AS c FROM restaurants`
  );
  const countVal = Number(
    ((existingCounts as { rows?: Array<{ c?: number }> }).rows?.[0]?.c) ?? 0
  );
  if (countVal < 120) {
    logger.info('Seeding database from Twiggy Genie v1 dataset...');
    await seedDatabase(handle, { writeReports: true });
  }

  const { app, simulator } = createTwiggyApp({
    handle,
    getMcpSelfUrl: () => process.env.MCP_SELF_URL || `http://127.0.0.1:${port}/mcp`,
    enableSimulator: Number(process.env.ORDER_SIMULATOR_INTERVAL_MS ?? 15000) > 0,
  });

  const server = app.listen(port, host, () => {
    logger.info('Twiggy Genie API + MCP Server listening', {
      url: `http://localhost:${port}`,
      mcpEndpoint: `http://localhost:${port}/mcp`,
      evalTokenEndpoint: `http://localhost:${port}/api/eval/token`,
      dbDriver: handle.driver,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    simulator.stop();
    server.close(async () => {
      await handle.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Failed to start server', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
