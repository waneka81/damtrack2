export type DeliveryStatus = 'pending' | 'in_transit' | 'arrived' | 'completed';

export type UserRole = 'driver' | 'admin' | 'public';

export interface MotorcycleUnit {
  id: string;
  motorCode: string;
  description: string;
  color: string;
  engineNumber: string;
  frameNumber: string;
  status: 'loaded' | 'inspected' | 'received';
}

export interface GeotagInfo {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  addressName: string;
  capturedAt: string;
}

export interface HandoverConfirmation {
  timestamp: string;
  confirmedDate: string;
  confirmedIsoDate?: string;
  confirmedTime: string;
  recipientName: string;
  recipientRole: string;
  notes: string;
  photoEvidenceUrl: string;
  gpsTag: GeotagInfo;
  signatureDataUrl?: string;
}

export interface DealerStop {
  id: string;
  orderIndex: number;
  dealerCode: string;
  dealerName: string;
  dealerCity?: string;
  dealerAddress: string;
  dealerPhone: string;
  picName: string;
  coordinates: [number, number]; // [lat, lng]
  suratJalanNo: string;
  salesOrderNo: string;
  suratJalanDate: string;
  salesOrderDate: string;
  qtyUnit: number;
  units: MotorcycleUnit[];
  status: DeliveryStatus;
  actionTime?: string;
  travelDurationFromDepo: string;
  standardTravelDuration?: string;
  eta: string;
  confirmation?: HandoverConfirmation;
}

export type WarehouseId = 'baros' | 'karawang' | 'cirebon';

export interface WarehouseConfig {
  id: WarehouseId;
  code: string;
  name: string;
  address: string;
  coordinates: [number, number];
  areaTitle: string;
  coverageCities: string[];
  areaDescription: string;
}

export interface OriginDepo {
  warehouseId?: WarehouseId;
  code: string;
  name: string;
  address: string;
  coordinates: [number, number];
  departureDate?: string;
  departureTime: string;
  status: 'departed' | 'pending';
  areaDescription?: string;
  checkoutLocation?: GeotagInfo;
  checkoutPhotoUrl?: string;
}

export interface DeliveryTrip {
  id: string;
  tripCode: string;
  date: string;
  dayName: string;
  driverName: string;
  driverPhone: string;
  driverPhotoUrl: string;
  vehiclePlate: string;
  vehicleType: string;
  expeditionName: string;
  truckCapacity: number; // 28
  actualLoad: number;    // e.g. 24
  originDepo: OriginDepo;
  stops: DealerStop[];
  overallStatus: 'ready' | 'in_progress' | 'completed';
  departureTime: string;
  completedTime?: string;
  currentStopIndex: number;
}

export interface FleetTruck {
  id: string;
  tripCode?: string;
  warehouseId?: WarehouseId;
  warehouseName?: string;
  areaCoverage?: string;
  plateNumber: string;
  driverName: string;
  driverPhone: string;
  expedition: string;
  capacity: number;
  currentLoad: number;
  currentRoute: string;
  currentSpeedKmH: number;
  coordinates: [number, number];
  status: 'on_delivery' | 'returning' | 'loading' | 'delayed';
  totalStops: number;
  completedStops: number;
  etaNextStop: string;
  lastUpdated: string;
}

export interface RouteAlert {
  id: string;
  title: string;
  message: string;
  severity: 'warning' | 'info' | 'urgent';
  timestamp: string;
  tripCode: string;
  plateNumber: string;
  acknowledged: boolean;
  delayMinutes: number;
}

export interface DriverPerformance {
  driverId: string;
  name: string;
  photoUrl: string;
  simNumber: string;
  simType: string;
  simExpiry: string;
  kirExpiry: string;
  rating: number;
  onTimeDeliveryRate: number; // e.g. 98.4
  totalTripsCompleted: number;
  totalUnitsDelivered: number;
  zeroAccidentDays: number;
  performanceHistory: {
    month: string;
    trips: number;
    units: number;
    otdRate: number;
  }[];
  recentDeliveries: {
    tripCode: string;
    date: string;
    route: string;
    units: number;
    status: string;
    otdStatus: 'Tepat Waktu' | 'Terlambat';
  }[];
}
