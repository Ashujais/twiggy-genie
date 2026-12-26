import { createLogger } from '@twiggy/shared';
import { getDatabaseHandle } from './client.js';
import { runMigrations } from './migrate.js';
import { seedDatabase } from './seed.js';

const logger = createLogger('db-setup');

async function main() {
  const handle = await getDatabaseHandle();
  await runMigrations(handle);
  const report = await seedDatabase(handle);
  console.log(
    JSON.stringify(
      {
        status: 'ok',
        driver: report.driver,
        restaurantsImported: report.restaurantsImported,
        dishesImported: report.dishesImported,
        closedRestaurants: report.closedRestaurants.length,
        promptInjectionsDetected: report.promptInjectionsDetected.length,
      },
      null,
      2
    )
  );
  await handle.close();
}

main().catch((err) => {
  logger.error('Database setup failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
