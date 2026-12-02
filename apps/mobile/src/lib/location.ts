import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import type { LatLng } from '@rydo/shared';
import { api } from './api';

export type LocationStatus = 'asking' | 'ok' | 'denied' | 'off';
/** Why the location is missing: the app was refused (and may or may not ask again), or the phone's GPS is switched off. */
export type LocationProblem = 'denied' | 'blocked' | 'gps-off' | null;

/**
 * Ask for location (again). If the person refused for good ("don't ask again", or iOS after the first no), the phone
 * no longer shows the question, so RYDO opens its page in Settings. If the phone's GPS is off, Android offers to switch it on.
 */
export async function askForLocation(): Promise<boolean> {
  const now = await Location.getForegroundPermissionsAsync();
  if (!now.granted) {
    if (now.canAskAgain) {
      const r = await Location.requestForegroundPermissionsAsync();
      if (!r.granted) return false;
    } else {
      await Linking.openSettings();
      return false;
    }
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    if (Platform.OS === 'android') {
      await Location.enableNetworkProviderAsync().catch(() => undefined);
      return Location.hasServicesEnabledAsync();
    }
    await Linking.openSettings();
    return false;
  }
  return true;
}

/**
 * The phone's current position while the screen is open. Asks for "while using the app" once; after that `retry()`
 * (a "Turn on location" button) asks again or opens Settings. Checks again when the person comes back from Settings.
 */
export function useCurrentLocation(enabled = true) {
  const [coords, setCoords] = useState<LatLng | null>(null);
  const [status, setStatus] = useState<LocationStatus>(enabled ? 'asking' : 'off');
  const [problem, setProblem] = useState<LocationProblem>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let sub: Location.LocationSubscription | null = null;
    let alive = true;
    (async () => {
      // First time on this screen: ask. Later attempts come from retry() or from returning to the app.
      const perm = attempt === 0 ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
      if (!alive) return;
      if (perm.status !== 'granted') {
        setProblem(perm.canAskAgain ? 'denied' : 'blocked');
        return setStatus('denied');
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        if (!alive) return;
        setProblem('gps-off');
        return setStatus('denied');
      }
      setProblem(null);
      setStatus('ok');
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (alive && last) setCoords({ lat: last.coords.latitude, lng: last.coords.longitude });
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 10_000, distanceInterval: 25 }, (p) => {
        if (alive) setCoords({ lat: p.coords.latitude, lng: p.coords.longitude });
      });
      if (!alive) sub.remove();
    })().catch(() => alive && setStatus('denied'));
    return () => {
      alive = false;
      sub?.remove();
    };
  }, [enabled, attempt]);

  // Back from Settings (or the GPS switch): look again without asking.
  useEffect(() => {
    if (!enabled) return;
    const s = AppState.addEventListener('change', (st) => {
      if (st === 'active' && status !== 'ok') setAttempt((n) => n + 1);
    });
    return () => s.remove();
  }, [enabled, status]);

  /** The "Turn on location" button. */
  const retry = async () => {
    await askForLocation().catch(() => undefined);
    setAttempt((n) => n + 1);
  };

  return { coords, status, problem, retry };
}

/**
 * Driver: sends the phone's real GPS to the ride while the trip screen is open (every ~4 s or 15 m).
 * Background tracking (screen off) needs a development build and comes with the background-GPS task.
 */
export function useGpsSender(rideId: string, active: boolean) {
  const [status, setStatus] = useState<LocationStatus>(active ? 'asking' : 'off');
  const [lastSent, setLastSent] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const sending = useRef(false);

  useEffect(() => {
    if (!active) {
      setStatus('off');
      return;
    }
    let sub: Location.LocationSubscription | null = null;
    let alive = true;
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!alive) return;
      if (perm.status !== 'granted') return setStatus('denied');
      setStatus('ok');
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 4000, distanceInterval: 15 }, (p) => {
        if (sending.current) return;
        sending.current = true;
        const c = p.coords;
        api('POST', `/rides/${rideId}/locations`, {
          points: [
            {
              lat: c.latitude,
              lng: c.longitude,
              at: new Date(p.timestamp).toISOString(),
              ...(c.speed != null && c.speed >= 0 ? { speedMps: Math.min(80, c.speed) } : {}),
              ...(c.heading != null && c.heading >= 0 ? { headingDeg: Math.min(360, c.heading) } : {}),
              ...(c.accuracy != null ? { accuracyM: Math.min(5000, c.accuracy) } : {}),
            },
          ],
        })
          .then(() => (setLastSent(Date.now()), setError(undefined)))
          .catch(() => setError('Could not send your location. Check the connection.'))
          .finally(() => (sending.current = false));
      });
      if (!alive) sub.remove();
    })().catch(() => alive && setStatus('denied'));
    return () => {
      alive = false;
      sub?.remove();
    };
  }, [rideId, active]);

  return { status, lastSent, error };
}
