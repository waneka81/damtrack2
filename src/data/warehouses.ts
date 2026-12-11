import { DeliveryTrip, WarehouseConfig, WarehouseId } from '../types/logistics';

export function formatCleanWarehouseName(rawName?: string): string {
  if (!rawName) return '';
  return rawName.trim().replace(/^gudang\s+/i, '').trim();
}

export const WAREHOUSE_LIST: WarehouseConfig[] = [
  {
    id: 'baros',
    code: 'GDG-BRS-01',
    name: 'Baros',
    address: 'Jl. Baros No. 118, Baros, Kota Cimahi, Jawa Barat',
    coordinates: [-6.8895, 107.5356],
    areaTitle: 'Area Jawa Barat Lainnya',
    coverageCities: [
      'Bandung',
      'Cimahi',
      'Garut',
      'Tasikmalaya',
      'Sukabumi',
      'Cianjur',
      'Subang',
      'Purwakarta',
      'Sumedang',
      'Majalengka',
      'Ciamis',
      'Banjar',
      'Pangandaran',
    ],
    areaDescription:
      'Area selain Karawang, Bekasi, Cikarang, Bogor, Depok, Cirebon, Kuningan, Indramayu di Jawa Barat',
  },
  {
    id: 'karawang',
    code: 'GDG-KRW-01',
    name: 'Karawang',
    address: 'Kawasan Industri KIIC Lot A-5, Telukjambe Barat, Karawang, Jawa Barat',
    coordinates: [-6.3422, 107.2835],
    areaTitle: 'Area Karawang',
    coverageCities: ['Karawang', 'Bekasi', 'Cikarang', 'Bogor', 'Depok'],
    areaDescription: 'Karawang, Bekasi, Cikarang, Bogor, Depok',
  },
  {
    id: 'cirebon',
    code: 'GDG-CRB-01',
    name: 'Cirebon',
    address: 'Jl. Brigjend Dharsono Bypass No. 42, Kedawung, Cirebon, Jawa Barat',
    coordinates: [-6.7265, 108.5342],
    areaTitle: 'Area Cirebon',
    coverageCities: ['Cirebon', 'Kuningan', 'Indramayu'],
    areaDescription: 'Cirebon, Kuningan, Indramayu',
  },
];

export function resolveWarehouseByCity(cityOrAddress: string): WarehouseConfig {
  const lower = cityOrAddress.toLowerCase();
  const karawangAreas = ['karawang', 'bekasi', 'cikarang', 'bogor', 'depok'];
  const cirebonAreas = ['cirebon', 'kuningan', 'indramayu'];

  if (karawangAreas.some((area) => lower.includes(area))) {
    return WAREHOUSE_LIST.find((w) => w.id === 'karawang')!;
  }
  if (cirebonAreas.some((area) => lower.includes(area))) {
    return WAREHOUSE_LIST.find((w) => w.id === 'cirebon')!;
  }
  return WAREHOUSE_LIST.find((w) => w.id === 'baros')!;
}

const KNOWN_CITIES = [
  'Bandung Barat',
  'Bandung',
  'Cimahi',
  'Karawang',
  'Bekasi',
  'Cikarang',
  'Bogor',
  'Depok',
  'Cirebon',
  'Kuningan',
  'Indramayu',
  'Garut',
  'Tasikmalaya',
  'Sukabumi',
  'Cianjur',
  'Subang',
  'Purwakarta',
  'Sumedang',
  'Majalengka',
  'Ciamis',
  'Banjar',
  'Pangandaran',
  'Jakarta Pusat',
  'Jakarta Barat',
  'Jakarta Timur',
  'Jakarta Selatan',
  'Jakarta Utara',
  'Jakarta',
  'Tangerang Selatan',
  'Tangerang',
  'Serang',
  'Cilegon',
  'Semarang',
  'Surabaya',
  'Yogyakarta',
  'Surakarta',
  'Solo',
  'Malang',
];

export function extractCityFromAddress(address?: string, explicitCity?: string): string {
  const cleanExplicit = (explicitCity || '').trim();
  if (cleanExplicit && cleanExplicit !== '-') {
    return cleanExplicit.replace(/^(kota|kab\.?|kabupaten)\s+/i, '').trim();
  }
  const raw = (address || '').trim();
  if (!raw || raw === '-') return '';

  const lower = raw.toLowerCase();
  for (const city of KNOWN_CITIES) {
    if (lower.includes(city.toLowerCase())) {
      return city;
    }
  }

  const explicitMatch = raw.match(/(?:kota|kab\.?|kabupaten)\s+([a-zA-Z\s]+?)(?:,|$)/i);
  if (explicitMatch && explicitMatch[1]) {
    return explicitMatch[1].trim();
  }

  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(
      (p) =>
        p &&
        !/jawa barat|jawa tengah|jawa timur|banten|dki|indonesia|\d{5}/i.test(p)
    );
  if (parts.length >= 2) {
    return parts[parts.length - 1];
  }
  return '';
}

export function createEmptyTripForWarehouse(wh: WarehouseConfig): DeliveryTrip {
  return {
    id: `sheet-trip-${wh.id}`,
    tripCode: '-',
    date: '',
    dayName: '',
    driverName: 'Belum ada data driver',
    driverPhone: '-',
    driverPhotoUrl: '',
    vehiclePlate: '-',
    vehicleType: '-',
    expeditionName: 'Menunggu sinkronisasi Google Sheet',
    truckCapacity: 0,
    actualLoad: 0,
    overallStatus: 'ready',
    departureTime: '-',
    currentStopIndex: 0,
    originDepo: {
      warehouseId: wh.id,
      code: wh.code,
      name: wh.name,
      address: wh.address,
      coordinates: wh.coordinates,
      departureTime: '-',
      status: 'pending',
      areaDescription: wh.areaDescription,
    },
    stops: [],
  };
}

export function createEmptyTripsByWarehouse(): Record<WarehouseId, DeliveryTrip> {
  const baros = WAREHOUSE_LIST.find((w) => w.id === 'baros')!;
  const karawang = WAREHOUSE_LIST.find((w) => w.id === 'karawang')!;
  const cirebon = WAREHOUSE_LIST.find((w) => w.id === 'cirebon')!;

  return {
    baros: createEmptyTripForWarehouse(baros),
    karawang: createEmptyTripForWarehouse(karawang),
    cirebon: createEmptyTripForWarehouse(cirebon),
  };
}
