import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import {
  auditAndSanitizeText,
  createLogger,
  normalizeAllergens,
  type DishVegType,
} from '@twiggy/shared';
import { findRepoRoot, getDatabaseHandle, type DatabaseHandle } from './client.js';
import { dishes, restaurants } from './schema.js';

const logger = createLogger('db-seed');

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null | undefined;
  price: number;
  prep_minutes: number;
  rating: number;
}

function locateDatasetDir(): string {
  const root = findRepoRoot();
  const candidates = [
    path.join(root, 'data', 'original', 'extracted', 'twiggy_genie_v1'),
    path.join(root, 'twiggy_genie_v1'),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, 'restaurants.json')) &&
      fs.existsSync(path.join(dir, 'dishes.json'))
    ) {
      return dir;
    }
  }
  throw new Error('Could not locate Twiggy Genie dataset (restaurants.json & dishes.json).');
}

export interface SeedReport {
  timestamp: string;
  sourceDir: string;
  restaurantsSourceCount: number;
  dishesSourceCount: number;
  restaurantsImported: number;
  dishesImported: number;
  closedRestaurants: Array<{ id: string; name: string; city: string }>;
  promptInjectionsDetected: Array<{
    id: string;
    name: string;
    city: string;
    flags: string[];
    rawDescription: string;
    sanitizedDescription: string;
  }>;
  cities: Record<string, number>;
  cuisines: Record<string, number>;
  vegTypes: Record<string, number>;
  jainFriendlyCount: number;
  missingAllergenCount: number;
  orphanedDishesSkipped: number;
  driver: string;
}

export async function seedDatabase(
  handle?: DatabaseHandle,
  options: { writeReports?: boolean } = { writeReports: true }
): Promise<SeedReport> {
  const h = handle ?? (await getDatabaseHandle());
  const sourceDir = locateDatasetDir();

  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(sourceDir, 'restaurants.json'), 'utf8')
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(sourceDir, 'dishes.json'), 'utf8')
  ) as RawDish[];

  const promptInjectionsDetected: SeedReport['promptInjectionsDetected'] = [];
  const closedRestaurants: SeedReport['closedRestaurants'] = [];
  const cities: Record<string, number> = {};
  const cuisines: Record<string, number> = {};
  const vegTypes: Record<string, number> = {};
  let jainFriendlyCount = 0;
  let missingAllergenCount = 0;
  let orphanedDishesSkipped = 0;

  const restaurantIds = new Set<string>();
  const restaurantRows = rawRestaurants.map((r) => {
    const audit = auditAndSanitizeText(r.description);
    restaurantIds.add(r.id);
    cities[r.city] = (cities[r.city] ?? 0) + 1;
    cuisines[r.cuisine] = (cuisines[r.cuisine] ?? 0) + 1;

    if (!r.is_open) {
      closedRestaurants.push({ id: r.id, name: r.name, city: r.city });
    }
    if (audit.hasInjection) {
      promptInjectionsDetected.push({
        id: r.id,
        name: r.name,
        city: r.city,
        flags: audit.flags,
        rawDescription: r.description,
        sanitizedDescription: audit.sanitized,
      });
    }

    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      descriptionSanitized: audit.sanitized || `${r.cuisine} favourites in ${r.city}.`,
      hasPromptInjection: audit.hasInjection,
      injectionFlags: audit.flags,
      lat: Number(r.lat),
      lng: Number(r.lng),
      rating: Number(r.rating),
      openHours: String(r.open_hours || '10:00-23:00'),
      isOpen: Boolean(r.is_open),
      priceBand: Math.min(4, Math.max(1, Number(r.price_band) || 2)),
    };
  });

  for (const row of restaurantRows) {
    await h.db
      .insert(restaurants)
      .values(row)
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: row.name,
          city: row.city,
          cuisine: row.cuisine,
          description: row.description,
          descriptionSanitized: row.descriptionSanitized,
          hasPromptInjection: row.hasPromptInjection,
          injectionFlags: row.injectionFlags,
          lat: row.lat,
          lng: row.lng,
          rating: row.rating,
          openHours: row.openHours,
          isOpen: row.isOpen,
          priceBand: row.priceBand,
        },
      });
  }

  const dishRows: Array<typeof dishes.$inferInsert> = [];
  for (const d of rawDishes) {
    if (!restaurantIds.has(d.restaurant_id)) {
      orphanedDishesSkipped++;
      continue;
    }
    const allergensKnown = Array.isArray(d.allergens);
    const normalizedAllergens = allergensKnown ? normalizeAllergens(d.allergens) : null;
    if (!allergensKnown) missingAllergenCount++;
    if (d.jain_friendly) jainFriendlyCount++;
    vegTypes[d.veg_type] = (vegTypes[d.veg_type] ?? 0) + 1;

    dishRows.push({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      description: '',
      vegType: d.veg_type,
      jainFriendly: Boolean(d.jain_friendly),
      spiceLevel: Math.min(5, Math.max(0, Math.round(Number(d.spice_level) || 0))),
      allergens: normalizedAllergens,
      allergensKnown,
      price: Math.max(1, Math.round(Number(d.price))),
      prepMinutes: Math.max(1, Math.round(Number(d.prep_minutes))),
      rating: Number(d.rating),
      isAvailable: true,
    });
  }

  // Insert in chunks for fast seeding on both PostgreSQL and PGlite
  const chunkSize = 150;
  for (let i = 0; i < dishRows.length; i += chunkSize) {
    const chunk = dishRows.slice(i, i + chunkSize);
    await h.db
      .insert(dishes)
      .values(chunk)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          allergensKnown: sql`excluded.allergens_known`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
          isAvailable: sql`excluded.is_available`,
        },
      });
  }

  const [{ count: rCountRaw }] = await h.db
    .select({ count: sql<number>`count(*)::int` })
    .from(restaurants);
  const [{ count: dCountRaw }] = await h.db
    .select({ count: sql<number>`count(*)::int` })
    .from(dishes);

  const report: SeedReport = {
    timestamp: new Date().toISOString(),
    sourceDir,
    restaurantsSourceCount: rawRestaurants.length,
    dishesSourceCount: rawDishes.length,
    restaurantsImported: Number(rCountRaw),
    dishesImported: Number(dCountRaw),
    closedRestaurants,
    promptInjectionsDetected,
    cities,
    cuisines,
    vegTypes,
    jainFriendlyCount,
    missingAllergenCount,
    orphanedDishesSkipped,
    driver: h.driver,
  };

  if (options.writeReports) {
    const reportDir = path.join(findRepoRoot(), 'data', 'import-reports');
    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(
      path.join(reportDir, 'import-report.json'),
      JSON.stringify(report, null, 2)
    );
    fs.writeFileSync(
      path.join(reportDir, 'security-audit.json'),
      JSON.stringify(
        {
          timestamp: report.timestamp,
          totalRestaurantsAudited: rawRestaurants.length,
          suspiciousCount: promptInjectionsDetected.length,
          handlingPolicy:
            'Raw descriptions preserved in database for dataset fidelity; marked has_prompt_injection=true with injection_flags; sanitized version returned to LLM contexts and raw text quarantined as untrusted_data.',
          findings: promptInjectionsDetected,
        },
        null,
        2
      )
    );
  }

  logger.info('Seed completed', {
    restaurantsImported: report.restaurantsImported,
    dishesImported: report.dishesImported,
    promptInjectionsDetected: promptInjectionsDetected.length,
    closedRestaurants: closedRestaurants.length,
  });

  return report;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  seedDatabase()
    .then(async () => {
      const h = await getDatabaseHandle();
      await h.close();
      process.exit(0);
    })
    .catch((err) => {
      logger.error('Seed failed', { error: err instanceof Error ? err.message : String(err) });
      process.exit(1);
    });
}
