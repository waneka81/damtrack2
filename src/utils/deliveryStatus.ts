import { DealerStop, DeliveryTrip } from '../types/logistics';

export type TripStatusKind = 'empty' | 'not_departed' | 'in_transit' | 'completed';
export type StopStatusKind = 'completed' | 'in_transit' | 'not_departed';

export interface TripStatusMetrics {
  totalStops: number;
  completedStopsCount: number;
  completedUnits: number;
  hasStops: boolean;
  hasAnyStopStarted: boolean;
  isAllDelivered: boolean;
  isDeparted: boolean;
  isInTransit: boolean;
  statusInfo: {
    kind: TripStatusKind;
    label: 'Belum Ada Data' | 'Belum Check Out' | 'Intransit' | 'Selesai';
    summaryText: string;
    textClass: string;
  };
}

export interface DealerStopStatusInfo {
  kind: StopStatusKind;
  label: 'Selesai' | 'Intransit' | 'Belum Check Out';
  textClass: string;
}

export function getTripMetrics(targetTrip: DeliveryTrip): TripStatusMetrics {
  const totalStops = targetTrip.stops.length;
  const completedStopsCount = targetTrip.stops.filter((s) => s.status === 'completed').length;
  const completedUnits = targetTrip.stops
    .filter((s) => s.status === 'completed')
    .reduce((sum, s) => sum + s.qtyUnit, 0);

  const hasStops = totalStops > 0;
  const hasAnyStopStarted =
    hasStops && targetTrip.stops.some((s) => s.status !== 'pending');
  const isAllDelivered =
    hasStops && targetTrip.stops.every((s) => s.status === 'completed');
  const isDeparted =
    hasStops && (targetTrip.originDepo?.status === 'departed' || hasAnyStopStarted);
  const isInTransit = hasStops && !isAllDelivered && isDeparted;

  const statusInfo: TripStatusMetrics['statusInfo'] = !hasStops
    ? {
        kind: 'empty',
        label: 'Belum Ada Data',
        summaryText: 'Belum Ada Data Pengiriman',
        textClass: 'text-slate-600',
      }
    : !isDeparted
    ? {
        kind: 'not_departed',
        label: 'Belum Check Out',
        summaryText: 'Belum Check Out Gudang',
        textClass: 'text-[#B91C24]',
      }
    : isAllDelivered
    ? {
        kind: 'completed',
        label: 'Selesai',
        summaryText: `Selesai (${completedStopsCount}/${totalStops} Dealer)`,
        textClass: 'text-emerald-700',
      }
    : {
        kind: 'in_transit',
        label: 'Intransit',
        summaryText: `Intransit · ${completedStopsCount}/${totalStops} Selesai`,
        textClass: 'text-sky-700',
      };

  return {
    totalStops,
    completedStopsCount,
    completedUnits,
    hasStops,
    hasAnyStopStarted,
    isAllDelivered,
    isDeparted,
    isInTransit,
    statusInfo,
  };
}

export function getDealerStopStatus(
  stop: DealerStop | undefined,
  tripOrDeparted: DeliveryTrip | boolean
): DealerStopStatusInfo {
  const isDeparted =
    typeof tripOrDeparted === 'boolean'
      ? tripOrDeparted
      : getTripMetrics(tripOrDeparted).isDeparted;

  if (!stop) {
    return {
      kind: 'not_departed',
      label: 'Belum Check Out',
      textClass: 'text-[#B91C24]',
    };
  }

  if (stop.status === 'completed') {
    return {
      kind: 'completed',
      label: 'Selesai',
      textClass: 'text-emerald-700',
    };
  }

  if (!isDeparted) {
    return {
      kind: 'not_departed',
      label: 'Belum Check Out',
      textClass: 'text-[#B91C24]',
    };
  }

  return {
    kind: 'in_transit',
    label: 'Intransit',
    textClass: 'text-sky-700',
  };
}

export interface TripSequentialLock {
  isLocked: boolean;
  blockingTrip?: DeliveryTrip;
  blockingTripNumber?: number;
  targetTripNumber?: number;
  lockMessage?: string;
}

export function getTripSequentialLock(
  targetTripId: string,
  orderedTrips: DeliveryTrip[]
): TripSequentialLock {
  const populatedTrips = orderedTrips.filter((t) => t.stops.length > 0);
  const targetIndex = populatedTrips.findIndex((t) => t.id === targetTripId);
  if (targetIndex <= 0) {
    return { isLocked: false };
  }

  const targetMetrics = getTripMetrics(populatedTrips[targetIndex]);
  if (targetMetrics.isAllDelivered) {
    return { isLocked: false };
  }

  for (let i = 0; i < targetIndex; i++) {
    const prevMetrics = getTripMetrics(populatedTrips[i]);
    if (!prevMetrics.isAllDelivered) {
      return {
        isLocked: true,
        blockingTrip: populatedTrips[i],
        blockingTripNumber: i + 1,
        targetTripNumber: targetIndex + 1,
        lockMessage: `Selesaikan Trip ${i + 1} terlebih dahulu sebelum memulai Trip ${targetIndex + 1}.`,
      };
    }
  }

  return { isLocked: false };
}
