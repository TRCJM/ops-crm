import * as logger from "firebase-functions/logger";
import { metersToMiles } from "@ops/shared";
import { MAPS_API_KEY, secretValue } from "./params";

export interface Waypoint {
  address?: string;
  lat?: number;
  lng?: number;
}

function toRoutesWaypoint(w: Waypoint) {
  if (typeof w.lat === "number" && typeof w.lng === "number") return { location: { latLng: { latitude: w.lat, longitude: w.lng } } };
  return { address: w.address ?? "" };
}

/**
 * Driving distance in miles through the given waypoints (Google Routes API).
 * Returns null when Maps isn't configured or the route can't be computed.
 */
export async function routeMiles(points: Waypoint[]): Promise<number | null> {
  const key = secretValue(MAPS_API_KEY);
  if (!key || points.length < 2) {
    if (!key) logger.warn("MAPS_API_KEY not set; mileage not computed");
    return null;
  }
  const [origin, ...rest] = points;
  const destination = rest.pop()!;
  const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "routes.distanceMeters,routes.duration",
    },
    body: JSON.stringify({
      origin: toRoutesWaypoint(origin),
      destination: toRoutesWaypoint(destination),
      intermediates: rest.map(toRoutesWaypoint),
      travelMode: "DRIVE",
      units: "IMPERIAL",
    }),
  });
  if (!res.ok) {
    logger.error("Routes API error", { status: res.status, body: await res.text() });
    return null;
  }
  const json = (await res.json()) as { routes?: { distanceMeters?: number }[] };
  const meters = json.routes?.[0]?.distanceMeters;
  return typeof meters === "number" ? metersToMiles(meters) : null;
}

export async function geocode(address: string): Promise<{ lat: number; lng: number } | null> {
  const key = secretValue(MAPS_API_KEY);
  if (!key || !address) return null;
  const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${key}`);
  if (!res.ok) return null;
  const json = (await res.json()) as { results?: { geometry: { location: { lat: number; lng: number } } }[] };
  return json.results?.[0]?.geometry.location ?? null;
}
