/**
 * Calculates great-circle distance between two lat/lng coordinates in kilometers
 * using the Haversine formula.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

/**
 * Computes delivery travel time in minutes from distance in km.
 * Assumes ~20 km/h city scooter speed (3 min/km) + 4 min pickup/dropoff buffer.
 */
export function travelMinutesFromDistance(distanceKm: number): number {
  const raw = Math.ceil(distanceKm * 3 + 4);
  return Math.max(5, Math.min(raw, 60));
}

/**
 * Total Delivery ETA = prep_minutes + travel time from restaurant lat/lng to user lat/lng.
 */
export function calculateEtaMinutes(
  prepMinutes: number,
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number
): { eta_minutes: number; distance_km: number; travel_minutes: number; prep_minutes: number } {
  const distance_km = haversineKm(restaurantLat, restaurantLng, userLat, userLng);
  const travel_minutes = travelMinutesFromDistance(distance_km);
  return {
    eta_minutes: prepMinutes + travel_minutes,
    distance_km,
    travel_minutes,
    prep_minutes: prepMinutes,
  };
}
