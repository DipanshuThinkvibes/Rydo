import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { LatLng, PlaceDetails, PlaceSuggestion, ReverseResult } from '@rydo/shared';
import { env } from '../config/env';
import { AppError } from '../common/app-error';
import { MapsAdapter, RouteResult } from './maps.adapter';

/** Google's encoded polyline format to points. */
export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0, lat = 0, lng = 0;
  while (index < encoded.length) {
    for (const axis of ['lat', 'lng'] as const) {
      let result = 0, shift = 0, b: number;
      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 'lat') lat += delta;
      else lng += delta;
    }
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

/** A leading Open Location Code ("WJCV+GR3, ") in a Google address. */
export const PLUS_CODE_PREFIX = /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,3},\s*/;

/** Google Maps Platform: Places API (New) and Routes API. Server key only; it never reaches the apps. */
@Injectable()
export class GoogleMapsAdapter implements MapsAdapter {
  private readonly log = new Logger('Maps');

  private async call<T>(url: string, init: { method?: string; fieldMask: string; body?: unknown }): Promise<T> {
    const key = env().GOOGLE_MAPS_API_KEY;
    if (!key) throw new AppError('MAPS_UNAVAILABLE', 'Maps are not set up yet (GOOGLE_MAPS_API_KEY is empty).', HttpStatus.SERVICE_UNAVAILABLE);
    const res = await fetch(url, {
      method: init.method ?? 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key, 'x-goog-fieldmask': init.fieldMask },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (!res.ok) {
      this.log.warn(`Google ${res.status}: ${(await res.text()).slice(0, 300)}`);
      throw new AppError('MAPS_UNAVAILABLE', "Maps didn't answer. Try again in a moment.", HttpStatus.BAD_GATEWAY);
    }
    return (await res.json()) as T;
  }

  async autocomplete(query: string, sessionToken: string, near?: LatLng): Promise<PlaceSuggestion[]> {
    type Res = { suggestions?: { placePrediction?: { placeId: string; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } }; text?: { text: string } } }[] };
    const res = await this.call<Res>('https://places.googleapis.com/v1/places:autocomplete', {
      fieldMask: 'suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat',
      body: {
        input: query,
        sessionToken,
        includedRegionCodes: ['in'],
        ...(near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 30000 } } } : {}),
      },
    });
    return (res.suggestions ?? [])
      .map((s) => s.placePrediction)
      .filter((p): p is NonNullable<typeof p> => !!p)
      .map((p) => ({ placeId: p.placeId, main: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '', secondary: p.structuredFormat?.secondaryText?.text ?? '' }));
  }

  async place(placeId: string, sessionToken: string): Promise<PlaceDetails> {
    type Res = { id: string; displayName?: { text: string }; formattedAddress?: string; location: { latitude: number; longitude: number } };
    const p = await this.call<Res>(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(sessionToken)}`, {
      method: 'GET',
      fieldMask: 'id,displayName,formattedAddress,location',
    });
    return { placeId: p.id, label: p.displayName?.text ?? p.formattedAddress ?? '', address: p.formattedAddress ?? '', lat: p.location.latitude, lng: p.location.longitude };
  }

  /** Google Geocoding API. Needs "Geocoding API" switched on for the server key. */
  async reverse(point: LatLng): Promise<ReverseResult> {
    const key = env().GOOGLE_MAPS_API_KEY;
    if (!key) throw new AppError('MAPS_UNAVAILABLE', 'Maps are not set up yet (GOOGLE_MAPS_API_KEY is empty).', HttpStatus.SERVICE_UNAVAILABLE);
    const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${point.lat},${point.lng}&region=in&key=${encodeURIComponent(key)}`);
    type Res = { status: string; error_message?: string; results?: { formatted_address: string; address_components?: { long_name: string; types: string[] }[] }[] };
    const body = res.ok ? ((await res.json()) as Res) : null;
    if (!body || (body.status !== 'OK' && body.status !== 'ZERO_RESULTS')) {
      this.log.warn(`Google geocode ${res.status} ${body?.status ?? ''} ${body?.error_message ?? ''}`.slice(0, 300));
      throw new AppError('MAPS_UNAVAILABLE', "Maps didn't answer. Try again in a moment.", HttpStatus.BAD_GATEWAY);
    }
    const first = body.results?.[0];
    if (!first) return { label: 'Pinned location', address: `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}` };
    // A readable name: skip numbers-only parts (plot or postal codes) and plus codes.
    const named = (t: string) => first.address_components?.find((c) => c.types.includes(t) && /[A-Za-z]{3}/.test(c.long_name))?.long_name;
    const label = named('point_of_interest') ?? named('premise') ?? named('route') ?? named('sublocality_level_2') ?? named('sublocality_level_1') ?? named('locality') ?? first.formatted_address.split(',').find((x) => /[A-Za-z]{3}/.test(x) && !/^\s*[A-Z0-9]{4}\+/.test(x))?.trim() ?? 'Pinned location';
    return { label, address: first.formatted_address };
  }

  async route(origin: LatLng, destination: LatLng, stops: LatLng[] = []): Promise<RouteResult> {
    const waypoint = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
    type Res = { routes?: { distanceMeters: number; duration: string; polyline: { encodedPolyline: string } }[] };
    const res = await this.call<Res>('https://routes.googleapis.com/directions/v2:computeRoutes', {
      fieldMask: 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
      body: { origin: waypoint(origin), destination: waypoint(destination), intermediates: stops.map(waypoint), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' },
    });
    const r = res.routes?.[0];
    if (!r) throw new AppError('MAPS_UNAVAILABLE', 'No road route found between these places.', HttpStatus.UNPROCESSABLE_ENTITY);
    return { distanceMeters: r.distanceMeters, durationSeconds: parseInt(r.duration, 10), path: decodePolyline(r.polyline.encodedPolyline) };
  }

}