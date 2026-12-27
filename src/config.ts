import dotenv from "dotenv";
import path from "path";

dotenv.config();

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || "development",
  jwtSecret: process.env.JWT_SECRET || "twiggy-dev-secret-change-in-production",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  dbPath: process.env.DB_PATH || path.resolve(process.cwd(), "data", "twiggy.db"),
  dataDir: path.resolve(process.cwd(), "data"),
  confirmationTtlSeconds: 5 * 60, // 5 minutes
  highValueThreshold: 2000, // Ask again above ₹2,000
  deliveryFeeBase: 25,
  freeDeliveryAbove: 499,
};

/**
 * Default city coordinates used when a user or eval profile only supplies a city name.
 */
export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function getDefaultCoords(city: string): { lat: number; lng: number } {
  const match = Object.keys(CITY_COORDS).find(
    (c) => c.toLowerCase() === (city || "").trim().toLowerCase()
  );
  return match ? CITY_COORDS[match] : CITY_COORDS.Bengaluru;
}
