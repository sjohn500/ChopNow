/// <reference types="google.maps" />
import {
  AdvancedMarker,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bike,
  LocateFixed,
  MapPin,
  Navigation,
  Store,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActiveOrder, DbOrderStatus } from '../types/delivery';

export type MapFocus = 'route' | 'kitchen' | 'dropoff';
type SelectedPin = 'kitchen' | 'dropoff' | 'rider' | 'gps' | null;

interface LatLngPoint {
  lat: number;
  lng: number;
}

interface OrderTrackingMapProps {
  order: ActiveOrder;
  hasMapsApiKey: boolean;
}

function progressForStatus(status: DbOrderStatus): number {
  switch (status) {
    case 'pending_payment':
    case 'paid':
      return 0;
    case 'accepted':
      return 0.28;
    case 'preparing':
      return 0.62;
    case 'delivered':
    case 'completed':
      return 1;
    default:
      return 0.15;
  }
}

function riderStatusText(status: DbOrderStatus): string {
  switch (status) {
    case 'pending_payment':
      return 'Confirming payment before dispatch';
    case 'paid':
      return 'Waiting at kitchen for pickup';
    case 'accepted':
      return 'Rider heading to seller kitchen';
    case 'preparing':
      return 'On the way to your drop-off';
    case 'delivered':
    case 'completed':
      return 'Delivered at your drop-off';
    default:
      return 'Order update';
  }
}

function interpolatePoint(
  a: LatLngPoint,
  b: LatLngPoint,
  t: number
): LatLngPoint {
  const clamped = Math.max(0, Math.min(1, t));
  return {
    lat: a.lat + (b.lat - a.lat) * clamped,
    lng: a.lng + (b.lng - a.lng) * clamped,
  };
}

function pointAlongPath(
  path: LatLngPoint[],
  origin: LatLngPoint,
  destination: LatLngPoint,
  progress: number
): LatLngPoint {
  if (path.length >= 2) {
    const idx = Math.min(
      path.length - 1,
      Math.max(0, Math.round((path.length - 1) * progress))
    );
    return path[idx];
  }
  return interpolatePoint(origin, destination, progress);
}

function isQuotaError(err: unknown): boolean {
  const raw =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
        ? err
        : JSON.stringify(err ?? '');
  return (
    raw.includes('OVER_QUERY_LIMIT') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('QuotaExceeded') ||
    raw.includes('429')
  );
}

function LiveTrackingMapCanvas({ order }: { order: ActiveOrder }) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const apiStatus = useApiLoadingStatus();

  const [mapFocus, setMapFocus] = useState<MapFocus>('route');
  const [selectedPin, setSelectedPin] = useState<SelectedPin>(null);
  const [routePath, setRoutePath] = useState<LatLngPoint[]>([]);
  const [routeMetrics, setRouteMetrics] = useState<{
    distanceKm: number;
    durationMins: number;
  } | null>(null);
  const [routeViewport, setRouteViewport] =
    useState<google.maps.LatLngBounds | null>(null);
  const [routeFallbackNotice, setRouteFallbackNotice] = useState<string | null>(
    null
  );

  const [userGps, setUserGps] = useState<LatLngPoint | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const [kitchenMarkerRef, kitchenMarker] = useAdvancedMarkerRef();
  const [dropoffMarkerRef, dropoffMarker] = useAdvancedMarkerRef();
  const [riderMarkerRef, riderMarker] = useAdvancedMarkerRef();
  const [gpsMarkerRef, gpsMarker] = useAdvancedMarkerRef();

  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  const dbStatus: DbOrderStatus = order.dbStatus ?? 'paid';
  const progress = progressForStatus(dbStatus);

  const riderCoords = useMemo(
    () =>
      pointAlongPath(
        routePath,
        order.kitchenCoords,
        order.dropoffCoords,
        progress
      ),
    [routePath, order.kitchenCoords, order.dropoffCoords, progress]
  );

  const fitFullRoute = useCallback(
    (viewportOverride?: google.maps.LatLngBounds | null) => {
      if (!map || typeof google === 'undefined' || !google.maps?.LatLngBounds) {
        return;
      }
      const targetViewport = viewportOverride ?? routeViewport;
      if (targetViewport && !userGps) {
        map.fitBounds(targetViewport, {
          top: 58,
          right: 42,
          bottom: 68,
          left: 42,
        });
        return;
      }
      const bounds = new google.maps.LatLngBounds();
      bounds.extend(order.kitchenCoords);
      bounds.extend(order.dropoffCoords);
      if (userGps) {
        bounds.extend(userGps);
      }
      map.fitBounds(bounds, {
        top: 58,
        right: 42,
        bottom: 68,
        left: 42,
      });
    },
    [map, routeViewport, order.kitchenCoords, order.dropoffCoords, userGps]
  );

  useEffect(() => {
    if (!map) return;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (!routesLib) {
      return;
    }

    let cancelled = false;
    setRouteFallbackNotice(null);

    const request: google.maps.routes.ComputeRoutesRequest = {
      origin: order.kitchenCoords,
      destination: order.dropoffCoords,
      travelMode: 'DRIVING' as google.maps.TravelMode,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
    };

    (
      routesLib.Route as unknown as {
        computeRoutes: (
          req: google.maps.routes.ComputeRoutesRequest
        ) => Promise<{ routes?: google.maps.routes.Route[] }>;
      }
    )
      .computeRoutes(request)
      .then((response) => {
        if (cancelled) return;
        const primaryRoute = response?.routes?.[0];
        if (!primaryRoute) {
          throw new Error('No road route returned');
        }

        const created = primaryRoute.createPolylines();
        created.forEach((polyline) => {
          polyline.setOptions({
            strokeColor: '#FF6F61',
            strokeOpacity: 0.92,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = created;

        const pathPoints = (primaryRoute.path ?? []).map((pt) => ({
          lat: Number(pt.lat),
          lng: Number(pt.lng),
        }));
        setRoutePath(pathPoints);

        const distKm = primaryRoute.distanceMeters
          ? Math.max(0.2, Number((primaryRoute.distanceMeters / 1000).toFixed(1)))
          : order.distanceKm;
        const durationMins = primaryRoute.durationMillis
          ? Math.max(2, Math.round(primaryRoute.durationMillis / 60000))
          : Math.max(8, Math.round(distKm * 4 + 6));
        setRouteMetrics({ distanceKm: distKm, durationMins });

        const vp = primaryRoute.viewport ?? null;
        setRouteViewport(vp);

        if (mapFocus === 'route') {
          fitFullRoute(vp);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }

        // Fallback polyline so origin, rider, and destination remain connected
        if (typeof google !== 'undefined' && google.maps?.Polyline) {
          const fallbackLine = new google.maps.Polyline({
            path: [order.kitchenCoords, order.dropoffCoords],
            geodesic: true,
            strokeColor: '#FF6F61',
            strokeOpacity: 0.85,
            strokeWeight: 4,
            map,
          });
          polylinesRef.current = [fallbackLine];
        }
        setRoutePath([]);
        setRouteMetrics(null);
        setRouteViewport(null);
        setRouteFallbackNotice('Showing direct route preview');
        if (mapFocus === 'route') {
          fitFullRoute(null);
        }
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [
    map,
    routesLib,
    order.id,
    order.kitchenCoords.lat,
    order.kitchenCoords.lng,
    order.dropoffCoords.lat,
    order.dropoffCoords.lng,
    order.distanceKm,
  ]);

  const handleFocusChange = (focus: MapFocus) => {
    setMapFocus(focus);
    if (!map) return;
    if (focus === 'kitchen') {
      map.panTo(order.kitchenCoords);
      map.setZoom(16);
      setSelectedPin('kitchen');
    } else if (focus === 'dropoff') {
      map.panTo(order.dropoffCoords);
      map.setZoom(16);
      setSelectedPin('dropoff');
    } else {
      setSelectedPin(null);
      fitFullRoute();
    }
  };

  const handleToggleLiveGps = () => {
    if (userGps) {
      setUserGps(null);
      setGpsStatus(null);
      if (selectedPin === 'gps') setSelectedPin(null);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('GPS is not supported on this browser.');
      return;
    }

    setGpsStatus('Locating your GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextGps = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setUserGps(nextGps);
        setGpsStatus(null);
        if (map) {
          map.panTo(nextGps);
          map.setZoom(15);
        }
        setSelectedPin('gps');
      },
      () => {
        setGpsStatus('Location permission declined or unavailable.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  if (
    apiStatus === APILoadingStatus.FAILED ||
    apiStatus === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="flex h-[340px] flex-col items-center justify-center bg-bg px-6 text-center md:h-[460px]">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
          <MapPin className="h-6 w-6" />
        </div>
        <h3 className="font-heading text-base font-bold text-text-primary">
          Map temporarily unavailable
        </h3>
        <p className="mt-1 max-w-xs text-xs text-text-secondary">
          Unable to load Google Maps tiles right now. Live order progress updates
          above still work automatically.
        </p>
        <div className="mt-4 w-full max-w-xs space-y-2 rounded-[14px] bg-surface p-3 text-left text-xs shadow-soft">
          <p className="font-semibold text-text-primary">
            Pickup: {order.restaurantName}
          </p>
          <p className="text-text-secondary">{order.restaurantAddress}</p>
          <p className="pt-1 font-semibold text-text-primary">
            Drop-off: {order.destination}
          </p>
        </div>
      </div>
    );
  }

  const displayDistanceKm = routeMetrics?.distanceKm ?? order.distanceKm;

  return (
    <div className="relative h-[340px] w-full md:h-[460px]">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={order.kitchenCoords}
        defaultZoom={14}
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="h-full w-full"
        onClick={() => setSelectedPin(null)}
      >
        <AdvancedMarker
          ref={kitchenMarkerRef}
          position={order.kitchenCoords}
          title={order.restaurantName}
          onClick={() => setSelectedPin('kitchen')}
        >
          <div className="flex cursor-pointer flex-col items-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-text-primary text-white shadow-md">
              <Store className="h-4 w-4" />
            </div>
            <span className="mt-1 max-w-[130px] truncate rounded-full bg-surface px-2.5 py-0.5 text-[10px] font-bold text-text-primary shadow-sm">
              {order.restaurantName}
            </span>
          </div>
        </AdvancedMarker>

        <AdvancedMarker
          ref={dropoffMarkerRef}
          position={order.dropoffCoords}
          title="Your Drop-off"
          onClick={() => setSelectedPin('dropoff')}
        >
          <div className="flex cursor-pointer flex-col items-center">
            <span className="mb-1 rounded-full bg-text-primary px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
              Your Drop-off
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-success text-white shadow-md">
              <MapPin className="h-4 w-4" />
            </div>
          </div>
        </AdvancedMarker>

        <AdvancedMarker
          ref={riderMarkerRef}
          position={riderCoords}
          title={`${order.rider.name} · Dispatch`}
          zIndex={40}
          onClick={() => setSelectedPin('rider')}
        >
          <div className="relative flex cursor-pointer items-center justify-center">
            {(dbStatus === 'accepted' || dbStatus === 'preparing') && (
              <span className="absolute h-11 w-11 animate-ping rounded-full bg-accent/35" />
            )}
            <div className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-accent text-white shadow-lg">
              <Bike className="h-4 w-4" />
            </div>
          </div>
        </AdvancedMarker>

        {userGps && (
          <AdvancedMarker
            ref={gpsMarkerRef}
            position={userGps}
            title="Your Current GPS Location"
            zIndex={35}
            onClick={() => setSelectedPin('gps')}
          >
            <div className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-blue-600 shadow-md">
              <div className="h-2 w-2 rounded-full bg-white" />
            </div>
          </AdvancedMarker>
        )}

        {selectedPin === 'kitchen' && kitchenMarker && (
          <InfoWindow
            anchor={kitchenMarker}
            onCloseClick={() => setSelectedPin(null)}
            maxWidth={220}
          >
            <div className="p-0.5 text-xs">
              <p className="font-bold text-text-primary">
                {order.restaurantName}
              </p>
              <p className="mt-0.5 text-text-secondary">
                {order.restaurantAddress}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-text-secondary">
                {order.restaurantArea}
              </p>
            </div>
          </InfoWindow>
        )}

        {selectedPin === 'dropoff' && dropoffMarker && (
          <InfoWindow
            anchor={dropoffMarker}
            onCloseClick={() => setSelectedPin(null)}
            maxWidth={220}
          >
            <div className="p-0.5 text-xs">
              <p className="font-bold text-text-primary">Delivery Drop-off</p>
              <p className="mt-0.5 text-text-secondary">{order.destination}</p>
              {order.buyerName && (
                <p className="mt-0.5 text-[11px] font-medium text-text-secondary">
                  Buyer: {order.buyerName}
                </p>
              )}
            </div>
          </InfoWindow>
        )}

        {selectedPin === 'rider' && riderMarker && (
          <InfoWindow
            anchor={riderMarker}
            onCloseClick={() => setSelectedPin(null)}
            maxWidth={220}
          >
            <div className="p-0.5 text-xs">
              <p className="font-bold text-text-primary">{order.rider.name}</p>
              <p className="mt-0.5 text-text-secondary">
                {order.rider.vehicle}
              </p>
              <p className="mt-1 font-semibold text-accent">
                {riderStatusText(dbStatus)}
              </p>
            </div>
          </InfoWindow>
        )}

        {selectedPin === 'gps' && gpsMarker && (
          <InfoWindow
            anchor={gpsMarker}
            onCloseClick={() => setSelectedPin(null)}
            maxWidth={200}
          >
            <div className="p-0.5 text-xs">
              <p className="font-bold text-text-primary">Your Live GPS</p>
              <p className="mt-0.5 text-text-secondary">
                Click Hide GPS anytime to clear your live location pin.
              </p>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      <div className="pointer-events-none absolute top-3.5 right-3.5 left-3.5 flex items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-full bg-surface/95 px-3 py-1.5 text-xs font-bold text-text-primary shadow-soft backdrop-blur-xs">
          <span className="tabular-nums-clean">
            #{order.code} · {displayDistanceKm} km route
          </span>
          {routeMetrics && (
            <span className="tabular-nums-clean text-text-secondary">
              · ~{routeMetrics.durationMins} min drive
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleLiveGps}
            aria-label={userGps ? 'Hide live GPS' : 'Show my GPS location'}
            className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-soft transition-colors ${
              userGps
                ? 'bg-blue-600 text-white'
                : 'bg-surface/95 text-text-primary hover:bg-primary-soft'
            }`}
          >
            <Navigation className="h-3.5 w-3.5" />
            <span>{userGps ? 'Hide GPS' : 'My GPS'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleFocusChange('route')}
            aria-label="Recenter map"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-surface/95 text-primary shadow-soft hover:bg-primary-soft"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>
      </div>

      {(gpsStatus || routeFallbackNotice) && (
        <div className="pointer-events-none absolute top-14 left-3.5">
          <span className="rounded-full bg-text-primary/85 px-2.5 py-1 text-[11px] font-medium text-white shadow-sm">
            {gpsStatus ?? routeFallbackNotice}
          </span>
        </div>
      )}

      <div className="pointer-events-none absolute right-3.5 bottom-3.5 left-3.5 flex justify-center gap-1.5">
        {(
          [
            { id: 'route', label: 'Full Route' },
            { id: 'kitchen', label: 'Seller Kitchen' },
            { id: 'dropoff', label: 'Drop-off' },
          ] as const
        ).map((btn) => (
          <button
            key={btn.id}
            type="button"
            onClick={() => handleFocusChange(btn.id)}
            className={`pointer-events-auto cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-sm transition-colors ${
              mapFocus === btn.id
                ? 'bg-text-primary text-white'
                : 'bg-surface/95 text-text-primary hover:bg-primary-soft'
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function OrderTrackingMap({
  order,
  hasMapsApiKey,
}: OrderTrackingMapProps) {
  if (!hasMapsApiKey) {
    return (
      <div className="flex h-[340px] flex-col items-center justify-center bg-bg px-6 text-center md:h-[460px]">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
          <MapPin className="h-6 w-6" />
        </div>
        <h3 className="font-heading text-base font-bold text-text-primary">
          Google Maps key not configured
        </h3>
        <p className="mt-1 max-w-xs text-xs text-text-secondary">
          Add <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> in your
          environment settings to display interactive Google Maps route tracking.
        </p>
        <div className="mt-4 w-full max-w-xs space-y-1.5 rounded-[14px] bg-surface p-3 text-left text-xs shadow-soft">
          <p className="font-semibold text-text-primary">
            Kitchen: {order.restaurantName}
          </p>
          <p className="text-text-secondary">{order.restaurantAddress}</p>
          <p className="pt-1 font-semibold text-text-primary">
            Drop-off: {order.destination}
          </p>
        </div>
      </div>
    );
  }

  return <LiveTrackingMapCanvas order={order} />;
}
