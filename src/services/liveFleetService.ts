import { doc, setDoc, onSnapshot, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './googleAuth';

export interface LiveTruckLocation {
  plate: string;
  tripId: string;
  lat: number;
  lng: number;
  driverName: string;
  status: string;
  updatedAt?: any;
}

const STORAGE_KEY_LIVE_LOCATIONS = 'mototrack_live_fleet_cache_v1';

export function getCachedLiveFleetLocations(): Record<string, LiveTruckLocation> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LIVE_LOCATIONS);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function cacheLiveFleetLocations(locations: Record<string, LiveTruckLocation>) {
  try {
    localStorage.setItem(STORAGE_KEY_LIVE_LOCATIONS, JSON.stringify(locations));
  } catch {}
}

export async function publishLiveTruckLocation(
  plate: string,
  tripId: string,
  coordinates: [number, number],
  status: string,
  driverName: string
) {
  if (!plate || plate === '-' || !coordinates || coordinates[0] === 0) return;
  const normalizedPlate = plate.replace(/[^a-zA-Z0-9_-]/g, '_').toUpperCase();

  // Update local cache immediately
  const cached = getCachedLiveFleetLocations();
  cached[normalizedPlate] = {
    plate,
    tripId: tripId || '',
    lat: coordinates[0],
    lng: coordinates[1],
    driverName: driverName || '',
    status: status || 'on_delivery',
  };
  cached[plate] = cached[normalizedPlate];
  cacheLiveFleetLocations(cached);

  try {
    const docRef = doc(db, 'liveFleetLocations', normalizedPlate);
    await setDoc(
      docRef,
      {
        plate,
        tripId: tripId || '',
        lat: coordinates[0],
        lng: coordinates[1],
        driverName: driverName || '',
        status: status || 'on_delivery',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Failed to publish live truck location to Firestore:', err);
  }
}

export function subscribeLiveFleetLocations(
  onLocations: (locations: Record<string, LiveTruckLocation>) => void
): () => void {
  // First emit cached locations immediately so UI displays without delay
  const initialCache = getCachedLiveFleetLocations();
  if (Object.keys(initialCache).length > 0) {
    onLocations(initialCache);
  }

  try {
    return onSnapshot(
      collection(db, 'liveFleetLocations'),
      (snapshot) => {
        const map: Record<string, LiveTruckLocation> = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as LiveTruckLocation;
          if (data && data.plate) {
            map[data.plate] = data;
            const normalized = data.plate.replace(/[^a-zA-Z0-9_-]/g, '_').toUpperCase();
            map[normalized] = data;
          }
        });
        cacheLiveFleetLocations(map);
        onLocations(map);
      },
      (error) => {
        console.warn('Live fleet location subscription fallback:', error?.message || error);
      }
    );
  } catch (err) {
    console.warn('Failed to subscribe live fleet locations:', err);
    return () => {};
  }
}
