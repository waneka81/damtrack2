import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { DeliveryTrip, DealerStop } from '../types/logistics';
import { Navigation, ArrowLeft, Eye, Truck, Layers, Crosshair } from 'lucide-react';
import { computeDurationFromDepo } from '../utils/formatDuration';
import { extractCityFromAddress } from '../data/warehouses';
import { recordKnownDeviceGps } from '../utils/geolocation';
import {
  subscribeLiveFleetLocations,
  getCachedLiveFleetLocations,
  publishLiveTruckLocation,
} from '../services/liveFleetService';

interface MapViewProps {
  trip: DeliveryTrip;
  isPublicMode?: boolean;
  onBack: () => void;
  onSelectDealer: (dealer: DealerStop) => void;
}

type TileMode = 'osm' | 'satellite';

function escapeHtml(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function computeTruckTransform(from: [number, number], to: [number, number]): string {
  const dLng = to[1] - from[1];
  return dLng < 0 ? 'scaleX(-1)' : 'scaleX(1)';
}

function computeDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function buildFlatTruckIcon(plate: string, from: [number, number], to: [number, number]): L.DivIcon {
  const transformCss = computeTruckTransform(from, to);
  return L.divIcon({
    className: 'custom-leaflet-marker',
    iconSize: [120, 56],
    iconAnchor: [60, 38],
    popupAnchor: [0, -30],
    html: `
      <div class="flex flex-col items-center cursor-pointer pointer-events-auto">
        <div class="bg-slate-900/88 backdrop-blur-md text-white text-[10px] font-mono font-bold px-2 py-0.5 rounded-md shadow-md border border-white/40 whitespace-nowrap mb-0.5">
          ${escapeHtml(plate)}
        </div>
        <svg width="38" height="24" viewBox="0 0 38 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="transform: ${transformCss}; filter: drop-shadow(0 0 1.5px rgba(255,255,255,0.95)) drop-shadow(0 2px 4px rgba(15,23,42,0.35));">
          <path fill-rule="evenodd" clip-rule="evenodd" d="M2 4C2 2.89543 2.89543 2 4 2H22C23.1046 2 24 2.89543 24 4V17H2V4ZM25.5 6.5H30.6C31.5 6.5 32.3 7.0 32.7 7.8L35.6 13.0C35.9 13.5 36 14.1 36 14.7V17H25.5V6.5ZM27.5 8.5V12.5H33.1L31.1 8.9C30.9 8.6 30.6 8.5 30.2 8.5H27.5Z" fill="#B91C24"/>
          <rect x="2" y="17.5" width="34" height="2" rx="1" fill="#B91C24"/>
          <circle cx="9" cy="20" r="3.2" fill="#B91C24"/>
          <circle cx="29.5" cy="20" r="3.2" fill="#B91C24"/>
        </svg>
      </div>
    `,
  });
}

export const MapView: React.FC<MapViewProps> = ({
  trip,
  isPublicMode = false,
  onBack,
  onSelectDealer,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const osmLayerRef = useRef<L.TileLayer | null>(null);
  const satLayerRef = useRef<L.TileLayer | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const stopMarkersMapRef = useRef<Record<string, L.Marker>>({});
  const routeBoundsRef = useRef<L.LatLngBounds | null>(null);
  const truckMarkerRef = useRef<L.Marker | null>(null);
  const [isGpsActive, setIsGpsActive] = useState<boolean>(false);
  const [isLiveGpsTrackingEnabled, setIsLiveGpsTrackingEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mototrack_live_gps_enabled');
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });
  const lastPublishedPosRef = useRef<{ lat: number; lng: number; time: number } | null>(null);
  const [selectedStop, setSelectedStop] = useState<DealerStop | null>(null);
  const [tileMode, setTileMode] = useState<TileMode>('osm');

  const activeStop = useMemo(
    () =>
      trip.stops.find((s) => s.status === 'arrived' || s.status === 'in_transit') ||
      trip.stops[0],
    [trip.stops]
  );

  // Determine current actual truck coordinates with priority:
  // 1. Cached live position from Firestore/watchPosition
  // 2. Checkout GPS location if departed
  // 3. Last completed stop GPS location
  // 4. Origin warehouse location
  const getResolvedTruckPos = useCallback((): [number, number] => {
    const norm = trip.vehiclePlate.replace(/[^a-zA-Z0-9_-]/g, '_').toUpperCase();
    const cached = getCachedLiveFleetLocations();
    const live = cached[norm] || cached[trip.vehiclePlate];
    if (live && typeof live.lat === 'number' && typeof live.lng === 'number' && live.lat !== 0) {
      return [live.lat, live.lng];
    }
    if (
      trip.originDepo.checkoutLocation?.latitude &&
      trip.originDepo.checkoutLocation?.longitude &&
      trip.originDepo.checkoutLocation.latitude !== 0
    ) {
      return [
        trip.originDepo.checkoutLocation.latitude,
        trip.originDepo.checkoutLocation.longitude,
      ];
    }
    const completedStops = trip.stops.filter((s) => s.status === 'completed');
    if (completedStops.length > 0) {
      const lastCompleted = completedStops[completedStops.length - 1];
      if (
        lastCompleted.confirmation?.gpsTag?.latitude &&
        lastCompleted.confirmation?.gpsTag?.longitude &&
        lastCompleted.confirmation.gpsTag.latitude !== 0
      ) {
        return [
          lastCompleted.confirmation.gpsTag.latitude,
          lastCompleted.confirmation.gpsTag.longitude,
        ];
      }
      return lastCompleted.coordinates;
    }
    return trip.originDepo.coordinates;
  }, [
    trip.vehiclePlate,
    trip.originDepo.checkoutLocation,
    trip.originDepo.coordinates,
    trip.stops,
  ]);

  const currentTruckPosRef = useRef<[number, number]>(getResolvedTruckPos());

  // Subscribe to real-time fleet locations from Firestore
  useEffect(() => {
    const unsub = subscribeLiveFleetLocations((locations) => {
      const norm = trip.vehiclePlate.replace(/[^a-zA-Z0-9_-]/g, '_').toUpperCase();
      const liveData = locations[norm] || locations[trip.vehiclePlate];
      if (liveData && typeof liveData.lat === 'number' && typeof liveData.lng === 'number') {
        currentTruckPosRef.current = [liveData.lat, liveData.lng];
        if (truckMarkerRef.current) {
          truckMarkerRef.current.setLatLng([liveData.lat, liveData.lng]);
        }
      }
    });
    return () => {
      unsub();
    };
  }, [trip.vehiclePlate]);

  // Live device GPS watch for drivers (with smart battery & quota throttling)
  useEffect(() => {
    if (isPublicMode || !isLiveGpsTrackingEnabled || !('geolocation' in navigator)) {
      setIsGpsActive(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        if (lat === 0 && lng === 0) return;

        recordKnownDeviceGps(lat, lng, pos.coords.accuracy || 10);
        currentTruckPosRef.current = [lat, lng];
        setIsGpsActive(true);

        if (truckMarkerRef.current) {
          truckMarkerRef.current.setLatLng([lat, lng]);
        }

        const now = Date.now();
        const last = lastPublishedPosRef.current;
        const dist = last ? computeDistanceMeters(last.lat, last.lng, lat, lng) : Infinity;
        const elapsed = last ? (now - last.time) / 1000 : Infinity;

        // Battery Saver: Only push to Firestore if moved by >= 30m or every 45s
        if (!last || dist >= 30 || elapsed >= 45) {
          lastPublishedPosRef.current = { lat, lng, time: now };
          publishLiveTruckLocation(
            trip.vehiclePlate,
            trip.id,
            [lat, lng],
            trip.overallStatus,
            trip.driverName
          );
        }
      },
      (err) => {
        console.warn('Live geolocation watch notice:', err.message);
        setIsGpsActive(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [
    isPublicMode,
    isLiveGpsTrackingEnabled,
    trip.id,
    trip.overallStatus,
    trip.driverName,
    trip.vehiclePlate,
  ]);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: trip.originDepo.coordinates,
      zoom: 10,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    });

    const satLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{x}/{y}',
      {
        attribution: '&copy; Esri, Maxar, Earthstar Geographics',
        maxZoom: 19,
      }
    );

    osmLayer.addTo(map);

    const routeGroup = L.layerGroup().addTo(map);
    const markersGroup = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    osmLayerRef.current = osmLayer;
    satLayerRef.current = satLayer;
    routeLayerRef.current = routeGroup;
    markersLayerRef.current = markersGroup;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      osmLayerRef.current = null;
      satLayerRef.current = null;
      routeLayerRef.current = null;
      markersLayerRef.current = null;
      stopMarkersMapRef.current = {};
      routeBoundsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const osm = osmLayerRef.current;
    const sat = satLayerRef.current;
    if (!map || !osm || !sat) return;

    if (tileMode === 'satellite') {
      if (map.hasLayer(osm)) map.removeLayer(osm);
      if (!map.hasLayer(sat)) sat.addTo(map);
    } else {
      if (map.hasLayer(sat)) map.removeLayer(sat);
      if (!map.hasLayer(osm)) osm.addTo(map);
    }
  }, [tileMode]);

  useEffect(() => {
    setSelectedStop(null);
  }, [trip.id]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const routeGroup = routeLayerRef.current;
    const markersGroup = markersLayerRef.current;
    if (!map || !routeGroup || !markersGroup) return;

    routeGroup.clearLayers();
    markersGroup.clearLayers();
    stopMarkersMapRef.current = {};

    const abortController = new AbortController();

    const depoIcon = L.divIcon({
      className: 'custom-leaflet-marker',
      iconSize: [140, 52],
      iconAnchor: [70, 16],
      popupAnchor: [0, -14],
      html: `
        <div class="flex flex-col items-center pointer-events-auto cursor-pointer">
          <svg width="30" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 0 1.5px rgba(255,255,255,0.95)) drop-shadow(0 2px 4px rgba(15,23,42,0.35));">
            <path fill-rule="evenodd" clip-rule="evenodd" d="M12 2L2 8.2V21C2 21.5523 2.44772 22 3 22H7V13H17V22H21C21.5523 22 22 21.5523 22 21V8.2L12 2ZM9 15V17H15V15H9ZM9 19V22H15V19H9Z" fill="#0F172A"/>
          </svg>
          <div class="mt-0.5 bg-slate-900/88 backdrop-blur-md text-white text-[10px] font-semibold px-2 py-0.5 rounded shadow border border-white/25 whitespace-nowrap">
            ${escapeHtml(trip.originDepo.name)}
          </div>
        </div>
      `,
    });

    const depoMarker = L.marker(trip.originDepo.coordinates, {
      icon: depoIcon,
      zIndexOffset: 200,
    }).bindPopup(`
      <div class="text-xs leading-snug space-y-1.5 text-slate-900 min-w-[180px]">
        <p class="font-bold text-slate-900">${escapeHtml(trip.originDepo.name)}</p>
        <p class="text-slate-600 text-[11px]">${escapeHtml(trip.originDepo.address)}</p>
        <div class="bg-slate-100 px-2 py-1 rounded text-[11px]">
          Departed: <strong>${escapeHtml(trip.originDepo.departureTime)}</strong>
        </div>
      </div>
    `);
    depoMarker.addTo(markersGroup);

    trip.stops.forEach((stop, index) => {
      const isLastStop = index === trip.stops.length - 1;
      let markerBg = 'bg-slate-600';
      let iconSymbol = `${index + 1}`;
      let statusLabel = 'Waiting';
      let statusClass = 'text-amber-700';

      if (stop.status === 'completed') {
        markerBg = 'bg-emerald-700';
        iconSymbol = '✓';
        statusLabel = 'Selesai';
        statusClass = 'text-emerald-700';
      } else if (stop.status === 'arrived' || stop.status === 'in_transit') {
        markerBg = 'bg-sky-700 ring-4 ring-sky-300/75';
        iconSymbol = `${index + 1}`;
        statusLabel = 'Intransit';
      }

      const durationStr =
        stop.status === 'completed' || !!stop.confirmation
          ? computeDurationFromDepo(
              trip.originDepo.departureTime,
              stop.confirmation?.confirmedTime || stop.actionTime,
              stop.travelDurationFromDepo
            )
          : '-';

      const stopIcon = L.divIcon({
        className: 'custom-leaflet-marker',
        iconSize: [110, 58],
        iconAnchor: [55, 18],
        popupAnchor: [0, -16],
        html: `
          <div class="flex flex-col items-center cursor-pointer pointer-events-auto">
            <div class="w-9 h-9 rounded-full ${markerBg} border-2 border-white shadow-xl flex items-center justify-center text-white font-bold text-xs">
              ${escapeHtml(iconSymbol)}
            </div>
            <div class="mt-1 bg-slate-900/88 backdrop-blur-md text-white text-[10px] font-semibold px-1.5 py-0.5 rounded shadow border border-white/25 whitespace-nowrap">
              ${escapeHtml(stop.dealerCode)} ${isLastStop ? '🏁' : ''}
            </div>
          </div>
        `,
      });

      const stopMarker = L.marker(stop.coordinates, {
        icon: stopIcon,
        zIndexOffset: 150,
      }).bindPopup(`
        <div class="text-xs leading-snug min-w-[175px] text-slate-900">
          <div class="flex items-center justify-between gap-2 mb-1">
            <span class="text-[11px] font-bold text-sky-700">
              Titik ${index + 1} ${isLastStop ? '(Akhir)' : ''}
            </span>
            <span class="text-[11px] font-semibold ${statusClass}">
              ${escapeHtml(statusLabel)}
            </span>
          </div>
          <p class="font-bold text-slate-900 mb-0.5">${escapeHtml(stop.dealerName)}</p>
          <p class="text-slate-500 text-[11px] mb-1.5">${escapeHtml(stop.dealerAddress)}</p>
          <div class="bg-slate-50 border border-slate-200 p-1.5 rounded text-[11px] space-y-0.5">
            <div class="flex justify-between gap-2">
              <span class="text-slate-500">SJ:</span>
              <span class="font-mono font-semibold">${escapeHtml(stop.suratJalanNo)}</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-slate-500">Muatan:</span>
              <span class="font-bold text-slate-900">${escapeHtml(stop.qtyUnit)} Unit</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-slate-500">Waktu Tempuh:</span>
              <span class="font-semibold">${escapeHtml(durationStr)}</span>
            </div>
          </div>
        </div>
      `);

      stopMarker.on('click', () => {
        setSelectedStop(stop);
      });

      stopMarker.addTo(markersGroup);
      stopMarkersMapRef.current[stop.id] = stopMarker;
    });

    const currentActualPos = getResolvedTruckPos();
    currentTruckPosRef.current = currentActualPos;

    let truckMarker: L.Marker | null = null;
    if (trip.stops.length > 0 || trip.originDepo.status === 'departed') {
      const targetCoords = activeStop?.coordinates || trip.stops[0]?.coordinates || currentActualPos;
      const truckIcon = buildFlatTruckIcon(
        trip.vehiclePlate,
        currentActualPos,
        targetCoords
      );

      truckMarker = L.marker(currentActualPos, {
        icon: truckIcon,
        zIndexOffset: 300,
      }).bindPopup(`
        <div class="text-xs leading-snug space-y-1.5 text-slate-900 min-w-[190px]">
          <div class="flex items-center justify-between gap-2 pb-1 border-b border-slate-200">
            <p class="font-bold text-[#B91C24]">Armada Pengiriman</p>
            <span class="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              Real-Time
            </span>
          </div>
          <p class="font-semibold text-slate-900 font-mono">
            ${escapeHtml(trip.vehiclePlate)} · ${escapeHtml(trip.driverName)}
          </p>
          <div class="bg-slate-50 border border-slate-200 text-slate-700 p-2 rounded-lg text-[11px] space-y-1">
            <div>Koordinat: <strong class="font-mono text-slate-900">${currentActualPos[0].toFixed(5)}, ${currentActualPos[1].toFixed(5)}</strong></div>
            <div>Asal: <strong>${escapeHtml(trip.originDepo.name)}</strong></div>
            <div>Tujuan Berikutnya: <strong>${escapeHtml(activeStop?.dealerName || 'Dealer')}</strong></div>
          </div>
        </div>
      `);
      truckMarker.addTo(markersGroup);
      truckMarkerRef.current = truckMarker;
    }

    const rawWaypoints: [number, number][] = [
      trip.originDepo.coordinates,
      ...trip.stops.map((s) => s.coordinates),
    ];
    const dedupedWaypoints = rawWaypoints.filter((pt, idx) => {
      if (idx === 0) return true;
      const prev = rawWaypoints[idx - 1];
      return Math.abs(pt[0] - prev[0]) > 0.0001 || Math.abs(pt[1] - prev[1]) > 0.0001;
    });

    if (dedupedWaypoints.length < 2) {
      routeBoundsRef.current = null;
      map.setView(currentActualPos, 13);
      return () => {
        truckMarkerRef.current = null;
        abortController.abort();
      };
    }

    const fallbackBounds = L.latLngBounds(dedupedWaypoints).extend(currentActualPos);
    routeBoundsRef.current = fallbackBounds;
    map.fitBounds(fallbackBounds, { padding: [48, 48] });

    const fallbackLine = L.polyline(dedupedWaypoints, {
      color: '#0284C7',
      weight: 4,
      opacity: 0.65,
      dashArray: '6, 8',
    });
    fallbackLine.addTo(routeGroup);

    const coordsParam = dedupedWaypoints.map(([lat, lng]) => `${lng},${lat}`).join(';');
    fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`,
      { signal: abortController.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (abortController.signal.aborted) return;
        const coords: [number, number][] | undefined = data?.routes?.[0]?.geometry?.coordinates;
        if (!coords || coords.length < 2) return;

        const latLngs: [number, number][] = coords.map(([lng, lat]) => [lat, lng]);
        routeGroup.clearLayers();

        L.polyline(latLngs, {
          color: '#FFFFFF',
          weight: 8,
          opacity: 0.92,
        }).addTo(routeGroup);

        const mainPolyline = L.polyline(latLngs, {
          color: '#0284C7',
          weight: 4.5,
          opacity: 0.95,
        }).addTo(routeGroup);

        const roadBounds = mainPolyline.getBounds().extend(currentActualPos);
        routeBoundsRef.current = roadBounds;
        map.fitBounds(roadBounds, { padding: [48, 48] });
      })
      .catch(() => {
        // Keep dashed fallback polyline
      });

    return () => {
      truckMarkerRef.current = null;
      abortController.abort();
    };
  }, [trip, activeStop, getResolvedTruckPos]);

  const focusStop = (stop: DealerStop) => {
    setSelectedStop(stop);
    const map = mapInstanceRef.current;
    if (map) {
      map.panTo(stop.coordinates, { animate: true });
    }
    const marker = stopMarkersMapRef.current[stop.id];
    if (marker) {
      marker.openPopup();
    }
  };

  const handleFocusTruck = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const pos = currentTruckPosRef.current || getResolvedTruckPos();
    map.setView(pos, 15, { animate: true });
    if (truckMarkerRef.current) {
      truckMarkerRef.current.openPopup();
    }
  };

  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (routeBoundsRef.current) {
      map.fitBounds(routeBoundsRef.current, { padding: [48, 48] });
    } else {
      map.setView(currentTruckPosRef.current || trip.originDepo.coordinates, 12);
    }
  };

  return (
    <div className="relative w-full max-w-6xl mx-auto flex-1 min-h-0 h-full flex flex-col md:flex-row overflow-hidden bg-slate-900">
      {/* Top Floating Frosted Glass Control Bar */}
      <div className="absolute top-3 left-3 right-3 md:right-[25rem] z-[500] pointer-events-none">
        <div className="flex items-center justify-between gap-1.5 overflow-x-auto scrollbar-none flex-nowrap py-0.5">
          {/* Sisi Kiri: Kembali & Nopol Truk */}
          <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 min-h-[38px] px-2.5 py-1.5 bg-white/85 backdrop-blur-xl shadow-lg rounded-xl text-xs font-bold text-slate-800 hover:bg-white transition-colors cursor-pointer border border-white/85 shrink-0"
              title="Kembali"
            >
              <ArrowLeft className="w-4 h-4 text-[#B91C24] shrink-0" />
              <span className="hidden xs:inline">{isPublicMode ? 'Lacak' : 'Kembali'}</span>
            </button>

            <div className="flex items-center gap-1.5 min-h-[38px] px-2.5 py-1.5 bg-slate-900/88 backdrop-blur-xl text-white rounded-xl text-xs font-semibold shadow-lg border border-white/20 shrink-0">
              <Truck className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span className="font-mono font-bold text-white tracking-wide">{trip.vehiclePlate}</span>
              <span className="text-white/40 hidden md:inline">·</span>
              <span className="hidden md:inline truncate max-w-[90px]">{trip.driverName}</span>
            </div>
          </div>

          {/* Sisi Kanan: Tombol-tombol Aksi Peta Tetap Sebaris */}
          <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
            {!isPublicMode && (
              <button
                type="button"
                onClick={() => {
                  setIsLiveGpsTrackingEnabled((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem('mototrack_live_gps_enabled', JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                }}
                className={`flex items-center gap-1.5 min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-bold shadow-lg border transition-colors cursor-pointer shrink-0 ${
                  isLiveGpsTrackingEnabled && isGpsActive
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : isLiveGpsTrackingEnabled
                    ? 'bg-amber-50 text-amber-900 border-amber-300'
                    : 'bg-white/90 text-slate-700 border-slate-300/80 hover:bg-white'
                }`}
                title={
                  isLiveGpsTrackingEnabled
                    ? 'Pelacakan Live aktif (ketuk untuk Mode Hemat)'
                    : 'Mode Hemat aktif (ketuk untuk menyalakan Live)'
                }
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isLiveGpsTrackingEnabled && isGpsActive
                      ? 'bg-emerald-500 animate-pulse'
                      : isLiveGpsTrackingEnabled
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                  }`}
                />
                <span className="text-[11px] sm:text-xs whitespace-nowrap">
                  {isLiveGpsTrackingEnabled ? 'Live' : 'Hemat'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleFocusTruck}
              className="flex items-center gap-1 min-h-[38px] px-2.5 py-1.5 bg-white/85 backdrop-blur-xl text-slate-800 hover:bg-white rounded-xl text-xs font-bold shadow-lg border border-white/85 cursor-pointer shrink-0"
              title="Pusatkan ke Posisi Aktual Truk"
            >
              <Crosshair className="w-3.5 h-3.5 text-[#B91C24] shrink-0" />
              <span className="hidden sm:inline">Truk</span>
            </button>

            <button
              type="button"
              onClick={() => setTileMode((prev) => (prev === 'osm' ? 'satellite' : 'osm'))}
              className="flex items-center justify-center min-h-[38px] min-w-[38px] px-2 py-1.5 bg-white/85 backdrop-blur-xl text-slate-800 hover:bg-white rounded-xl text-xs font-bold shadow-lg border border-white/85 cursor-pointer shrink-0"
              title={tileMode === 'osm' ? 'Ganti ke Citra Satelit' : 'Ganti ke Peta Jalan'}
              aria-label={tileMode === 'osm' ? 'Ganti ke Citra Satelit' : 'Ganti ke Peta Jalan'}
            >
              <Layers className="w-4 h-4 text-slate-700" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Leaflet Viewport */}
      <div className="relative flex-1 w-full h-full min-h-[280px] z-0">
        <div ref={mapContainerRef} className="w-full h-full" />

        {/* Tombol Pusatkan Rute tepat di atas kontrol zoom Leaflet (hanya icon) */}
        <div className="absolute bottom-[78px] left-[10px] z-[400] pointer-events-auto">
          <button
            type="button"
            onClick={handleRecenter}
            className="flex items-center justify-center w-[34px] h-[34px] bg-white/95 backdrop-blur-xl text-slate-800 hover:bg-white rounded-lg shadow-md border border-slate-300/80 hover:border-slate-400 transition-all cursor-pointer"
            title="Pusatkan Rute"
            aria-label="Pusatkan Rute"
          >
            <Navigation className="w-4 h-4 text-[#B91C24]" />
          </button>
        </div>
      </div>

      {/* Side Frosted Glass Timeline Panel */}
      <div className="w-full md:w-96 bg-white/84 backdrop-blur-2xl border-t md:border-t-0 md:border-l border-white/85 z-20 flex flex-col max-h-[45vh] md:max-h-full overflow-hidden shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-200/60 bg-white/50 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Rute &amp; Titik Serah Terima
            </h2>
            <span className="text-xs font-mono font-bold text-slate-600 shrink-0 tabular-nums">
              {trip.stops.length} Dealer
            </span>
          </div>

          <div className="flex items-center justify-between gap-1.5 mt-2 pt-2 border-t border-slate-200/60 text-[10px] sm:text-[11px] text-slate-600 whitespace-nowrap overflow-x-auto scrollbar-none">
            <div className="flex items-center gap-1 shrink-0">
              <span className="w-2 h-2 rounded-full bg-slate-900 inline-block shrink-0" />
              <span>Gudang Asal</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="w-2 h-2 rounded-full bg-emerald-700 inline-block shrink-0" />
              <span>Selesai</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="w-2 h-2 rounded-full bg-sky-700 inline-block shrink-0" />
              <span>Intransit</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="w-2 h-2 rounded-full bg-slate-400 inline-block shrink-0" />
              <span>Waiting</span>
            </div>
          </div>
        </div>

        {/* List of Stops Compact */}
        <div className="p-2.5 pb-3 space-y-1.5 flex-1 min-h-0 overflow-y-auto">
          <div className="px-3 py-2 rounded-xl glass-subsurface">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-4 h-4 rounded-full bg-slate-900 text-white text-[9px] font-bold flex items-center justify-center shrink-0">
                  🏢
                </span>
                <p className="font-bold text-slate-900 truncate">{trip.originDepo.name}</p>
              </div>
              <span className="font-mono text-[10px] text-slate-600 shrink-0 whitespace-nowrap tabular-nums">
                Departed: <strong className="text-slate-900">{trip.originDepo.departureTime}</strong>
              </span>
            </div>
          </div>

          {trip.stops.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500 border border-dashed border-slate-300/80 rounded-xl">
              Belum ada titik dealer dari Google Sheet untuk gudang ini.
            </div>
          ) : (
            trip.stops.map((stop, index) => {
              const isCompleted = stop.status === 'completed';
              const isArrived = stop.status === 'arrived' || stop.status === 'in_transit';
              const isHandedOver = isCompleted || !!stop.confirmation;
              const cityName = extractCityFromAddress(stop.dealerAddress, stop.dealerCity);
              const jamText = isHandedOver
                ? (stop.confirmation?.confirmedTime || stop.actionTime || '').trim()
                : '';
              const durationText = isHandedOver
                ? computeDurationFromDepo(
                    trip.originDepo.departureTime,
                    stop.confirmation?.confirmedTime || stop.actionTime,
                    stop.travelDurationFromDepo
                  )
                : '';

              return (
                <div
                  key={stop.id}
                  onClick={() => focusStop(stop)}
                  className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                    selectedStop?.id === stop.id
                      ? 'border-[#B91C24] ring-1 ring-[#B91C24]/25 bg-rose-50/55'
                      : isCompleted
                      ? 'border-emerald-300/60 bg-emerald-50/35 hover:bg-emerald-50/60'
                      : isArrived
                      ? 'border-sky-300/70 bg-sky-50/45 hover:bg-sky-50/70'
                      : 'border-white/85 bg-white/65 hover:bg-white/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span
                        className={`w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center text-white shrink-0 ${
                          isCompleted
                            ? 'bg-emerald-700'
                            : isArrived
                            ? 'bg-sky-700'
                            : 'bg-slate-500'
                        }`}
                      >
                        {isCompleted ? '✓' : index + 1}
                      </span>
                      <span className="text-[11px] font-bold text-slate-900 truncate">
                        {stop.dealerName}
                      </span>
                      {cityName && (
                        <span className="text-[10px] font-medium text-slate-500 shrink-0 whitespace-nowrap max-w-[85px] truncate">
                          · {cityName}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-[10px] font-bold whitespace-nowrap ${
                          isCompleted
                            ? 'text-emerald-700'
                            : isArrived
                            ? 'text-sky-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {isCompleted ? 'Selesai' : isArrived ? 'Intransit' : 'Waiting'}
                      </span>
                      {!isPublicMode && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDealer(stop);
                          }}
                          className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#B91C24] hover:text-red-900 px-1.5 py-0.5 rounded-lg hover:bg-white/75 cursor-pointer whitespace-nowrap"
                          title="Buka Detail Unit"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Detail</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-1 text-[10px] text-slate-600 whitespace-nowrap">
                    <span className="font-mono truncate">
                      SJ: <strong className="text-slate-800">{stop.suratJalanNo}</strong>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      Muatan: <strong className="text-slate-900">{stop.qtyUnit} Unit</strong>
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-1 pt-1 border-t border-slate-200/55 text-[10px] text-slate-500 whitespace-nowrap">
                    <span className="font-mono truncate tabular-nums">
                      Jam: <strong className="text-slate-800">{jamText || '-'}</strong>
                    </span>
                    <span className="font-mono shrink-0 tabular-nums">
                      Waktu Tempuh: <strong className="text-slate-800">{durationText || '-'}</strong>
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
