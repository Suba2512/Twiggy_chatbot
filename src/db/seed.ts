import fs from "fs";
import path from "path";
import { CONFIG } from "../config.js";
import { getDb, persistDb, queryOne } from "./database.js";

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
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

/**
 * Idempotently seeds restaurants (120) and dishes (3,000) from the official JSON dataset.
 * Keeps all IDs (R001..R120, D0001..D3000) completely untouched as required by automated tests.
 */
export async function seedDatabase(options: { force?: boolean } = {}): Promise<{
  restaurantsCount: number;
  dishesCount: number;
  skipped: boolean;
}> {
  const db = await getDb();

  const existing = await queryOne<{ cnt: number }>("SELECT COUNT(*) as cnt FROM restaurants");
  const existingDishes = await queryOne<{ cnt: number }>("SELECT COUNT(*) as cnt FROM dishes");

  if (!options.force && (existing?.cnt ?? 0) >= 120 && (existingDishes?.cnt ?? 0) >= 3000) {
    return {
      restaurantsCount: existing?.cnt ?? 0,
      dishesCount: existingDishes?.cnt ?? 0,
      skipped: true,
    };
  }

  const restaurantsPath = path.join(CONFIG.dataDir, "restaurants.json");
  const dishesPath = path.join(CONFIG.dataDir, "dishes.json");

  const restaurants: RawRestaurant[] = JSON.parse(fs.readFileSync(restaurantsPath, "utf8"));
  const dishes: RawDish[] = JSON.parse(fs.readFileSync(dishesPath, "utf8"));

  db.run("BEGIN TRANSACTION;");
  try {
    const rStmt = db.prepare(`
      INSERT OR REPLACE INTO restaurants
      (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const r of restaurants) {
      rStmt.run([
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band,
      ]);
    }
    rStmt.free();

    const dStmt = db.prepare(`
      INSERT OR REPLACE INTO dishes
      (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const d of dishes) {
      dStmt.run([
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens ?? []),
        d.price,
        d.prep_minutes,
        d.rating,
      ]);
    }
    dStmt.free();

    db.run("COMMIT;");
    persistDb();
  } catch (err) {
    db.run("ROLLBACK;");
    throw err;
  }

  return {
    restaurantsCount: restaurants.length,
    dishesCount: dishes.length,
    skipped: false,
  };
}

// Allow running directly via `npm run seed`
const isMain = process.argv[1] && process.argv[1].endsWith("seed.ts");
if (isMain) {
  seedDatabase({ force: true })
    .then((res) => {
      console.log(`Seeded ${res.restaurantsCount} restaurants and ${res.dishesCount} dishes.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}
