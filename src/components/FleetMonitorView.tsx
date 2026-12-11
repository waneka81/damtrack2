import React, { useState } from 'react';
import { FleetTruck, WarehouseId } from '../types/logistics';
import { WAREHOUSE_LIST } from '../data/warehouses';
import { Truck, Navigation, Search, ArrowLeft, MapPin, FileSpreadsheet, CheckCircle2 } from 'lucide-react';

interface FleetMonitorViewProps {
  trucks: FleetTruck[];
  activeTripId?: string;
  onSelectTruckTrip: (truckPlate: string, tripId: string) => void;
  onBack: () => void;
  onOpenSheetsSync: () => void;
}

export const FleetMonitorView: React.FC<FleetMonitorViewProps> = ({
  trucks,
  activeTripId,
  onSelectTruckTrip,
  onBack,
  onOpenSheetsSync,
}) => {
  const [filter, setFilter] = useState<'all' | 'on_delivery' | 'delayed' | 'loading'>('all');
  const [warehouseFilter, setWarehouseFilter] = useState<'all' | WarehouseId>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTrucks = trucks.filter((t) => {
    const matchesFilter = filter === 'all' || t.status === filter;
    const matchesWarehouse = warehouseFilter === 'all' || t.warehouseId === warehouseFilter;
    const matchesSearch =
      t.plateNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.driverName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.currentRoute.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.warehouseName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.areaCoverage || '').toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesWarehouse && matchesSearch;
  });

  const totalArmada = trucks.length;
  const onRoadCount = trucks.filter((t) => t.status === 'on_delivery' || t.status === 'delayed').length;
  const completedFleetCount = trucks.filter(
    (t) => t.completedStops === t.totalStops && t.totalStops > 0
  ).length;
  const totalUnitsOnRoad = trucks.reduce((sum, t) => sum + t.currentLoad, 0);
  const totalStopsAll = trucks.reduce((sum, t) => sum + t.totalStops, 0);

  return (
    <div className="w-full max-w-6xl mx-auto px-3.5 sm:px-6 py-3.5 sm:py-5 space-y-3.5 overflow-x-hidden">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/70">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-700 hover:text-slate-900 cursor-pointer shrink-0 min-h-[40px] px-2 -ml-2 rounded-xl hover:bg-white/60 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-[#B91C24]" />
            <span>Kembali</span>
          </button>
          <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
          <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
            Monitoring Armada Truk
          </h1>
        </div>
        <span className="text-xs font-bold text-emerald-700 shrink-0 whitespace-nowrap">
          Google Sheets
        </span>
      </div>

      {/* KPI Cards Strip (Single Row 4 Columns) */}
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
        <div className="glass-panel px-2.5 py-2.5 sm:p-3.5 rounded-2xl min-w-0">
          <span className="text-slate-500 block text-[11px] sm:text-xs font-semibold truncate leading-tight">
            Armada
          </span>
          <span className="text-[13px] sm:text-lg font-bold text-slate-900 tabular-nums block leading-tight mt-0.5 sm:mt-1 whitespace-nowrap truncate">
            {totalArmada} Truk
          </span>
        </div>

        <div className="glass-panel px-2.5 py-2.5 sm:p-3.5 rounded-2xl min-w-0">
          <span className="text-slate-500 block text-[11px] sm:text-xs font-semibold truncate leading-tight">
            Intransit
          </span>
          <span className="text-[13px] sm:text-lg font-bold text-[#B91C24] tabular-nums block leading-tight mt-0.5 sm:mt-1 whitespace-nowrap truncate">
            {onRoadCount} Truk
          </span>
        </div>

        <div className="glass-panel px-2.5 py-2.5 sm:p-3.5 rounded-2xl min-w-0">
          <span className="text-slate-500 block text-[11px] sm:text-xs font-semibold truncate leading-tight">
            Selesai
          </span>
          <span className="text-[13px] sm:text-lg font-bold text-emerald-700 tabular-nums block leading-tight mt-0.5 sm:mt-1 whitespace-nowrap truncate">
            {completedFleetCount} Truk
          </span>
        </div>

        <div className="glass-panel px-2.5 py-2.5 sm:p-3.5 rounded-2xl min-w-0">
          <span className="text-slate-500 block text-[11px] sm:text-xs font-semibold truncate leading-tight">
            Total<span className="hidden sm:inline"> ({totalStopsAll} Dealer)</span>
          </span>
          <span className="text-[13px] sm:text-lg font-bold text-slate-900 tabular-nums block leading-tight mt-0.5 sm:mt-1 whitespace-nowrap truncate">
            {totalUnitsOnRoad} Unit
          </span>
        </div>
      </div>

      {/* Filter Gudang */}
      <div className="grid grid-cols-3 gap-2">
        {WAREHOUSE_LIST.map((wh) => {
          const active = warehouseFilter === wh.id;
          return (
            <button
              key={wh.id}
              type="button"
              onClick={() => setWarehouseFilter(active ? 'all' : wh.id)}
              className={`text-left px-3 py-2.5 rounded-2xl border transition-all cursor-pointer min-w-0 backdrop-blur-xl ${
                active
                  ? 'bg-[#B91C24]/10 border-[#B91C24]/50 ring-1 ring-[#B91C24]/25 shadow-[0_4px_16px_rgba(185,28,36,0.1)]'
                  : 'glass-panel hover:bg-white/85'
              }`}
            >
              <div className="flex items-center justify-between gap-1 min-w-0">
                <span className="font-extrabold text-slate-900 text-xs sm:text-sm truncate">
                  {wh.name}
                </span>
                <span className="font-mono text-[11px] font-bold text-[#B91C24] shrink-0 hidden sm:inline">
                  {wh.code}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5 flex items-center gap-1 truncate">
                <MapPin className="w-3 h-3 text-[#B91C24] shrink-0" />
                <span className="truncate">{wh.areaDescription}</span>
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter and Search Bar */}
      <div className="glass-panel p-2.5 rounded-2xl flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900/[0.045] border border-white/75 overflow-x-auto no-scrollbar text-xs">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`min-h-[38px] px-3 py-1.5 font-bold rounded-lg cursor-pointer transition-colors shrink-0 whitespace-nowrap ${
              filter === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            Semua ({trucks.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('on_delivery')}
            className={`min-h-[38px] px-3 py-1.5 font-bold rounded-lg cursor-pointer transition-colors shrink-0 whitespace-nowrap ${
              filter === 'on_delivery'
                ? 'bg-[#B91C24] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            Aktif
          </button>
          <button
            type="button"
            onClick={() => setFilter('loading')}
            className={`min-h-[38px] px-3 py-1.5 font-bold rounded-lg cursor-pointer transition-colors shrink-0 whitespace-nowrap ${
              filter === 'loading'
                ? 'bg-slate-800 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            Gudang
          </button>
        </div>

        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Cari plat, driver, rute..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm glass-input rounded-xl focus:outline-none focus:ring-2 focus:ring-[#B91C24]"
          />
        </div>
      </div>

      {/* Empty State or Fleet Trucks Grid */}
      {filteredTrucks.length === 0 ? (
        <div className="glass-panel rounded-3xl border border-dashed border-slate-300/90 p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/12 border border-emerald-500/20 text-emerald-700 flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-extrabold text-slate-900 text-base">
              {trucks.length === 0
                ? 'Belum Ada Armada Dimuat dari Google Sheet'
                : 'Tidak Ada Armada yang Sesuai Filter'}
            </h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {trucks.length === 0
                ? 'Tarik data pengiriman dari Google Sheet untuk menampilkan armada dan progres pengantaran tiap gudang.'
                : 'Ubah kata kunci pencarian atau filter gudang untuk melihat armada lainnya.'}
            </p>
          </div>
          {trucks.length === 0 && (
            <button
              type="button"
              onClick={onOpenSheetsSync}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm rounded-xl cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Tarik Data Google Sheet</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredTrucks.map((truck) => {
            const isCompleted =
              truck.totalStops > 0 && truck.completedStops === truck.totalStops;

            return (
              <div
                key={truck.id}
                className="glass-panel rounded-3xl p-4 transition-all hover:bg-white/82 space-y-3"
              >
                {/* Header Armada */}
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200/55">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-white shrink-0 ${
                        isCompleted ? 'bg-emerald-700' : 'bg-[#B91C24]'
                      }`}
                    >
                      <Truck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap text-sm sm:text-base">
                        <span className="font-mono font-extrabold text-slate-900 leading-tight">
                          {truck.plateNumber}
                        </span>
                        {truck.tripCode && truck.tripCode !== '-' && (
                          <>
                            <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                            <span className="font-mono text-xs font-bold text-slate-600">
                              {truck.tripCode}
                            </span>
                          </>
                        )}
                        {activeTripId === truck.id && (
                          <>
                            <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                            <span className="text-xs font-bold text-amber-700">Aktif</span>
                          </>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-slate-600 font-medium truncate mt-0.5">
                        {truck.driverName} ·{' '}
                        <span className="text-slate-500">{truck.expedition}</span>
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold leading-none ${
                        isCompleted ? 'text-emerald-700' : 'text-sky-700'
                      }`}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Truck className="w-3.5 h-3.5" />
                      )}
                      <span>{isCompleted ? 'Selesai' : 'Intransit'}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-1 tabular-nums">
                      {truck.lastUpdated}
                    </span>
                  </div>
                </div>

                {/* Rute & Gudang Info */}
                <div className="space-y-2.5 text-xs sm:text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-slate-800 flex items-center gap-1.5 min-w-0 truncate">
                      <Navigation className="w-3.5 h-3.5 text-[#B91C24] shrink-0" />
                      <span className="truncate">{truck.currentRoute}</span>
                    </p>
                    {truck.warehouseName && (
                      <span className="text-xs font-bold text-[#B91C24] shrink-0 whitespace-nowrap">
                        {truck.warehouseName}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-12 gap-2 pt-0.5">
                    <div className="col-span-5 glass-subsurface px-2.5 sm:px-3 py-2 rounded-xl flex items-center justify-between gap-1 min-w-0">
                      <span className="text-slate-500 text-xs font-medium shrink-0 whitespace-nowrap">Muatan</span>
                      <span className="font-mono font-extrabold text-slate-900 text-xs sm:text-sm tabular-nums shrink-0 whitespace-nowrap">
                        {truck.currentLoad} Unit
                      </span>
                    </div>

                    <div className="col-span-7 glass-subsurface px-2.5 sm:px-3 py-2 rounded-xl flex items-center justify-between gap-1.5 min-w-0">
                      <span className="text-slate-500 text-xs font-medium shrink-0 whitespace-nowrap">Progres</span>
                      <span className="font-mono font-extrabold text-emerald-700 text-xs sm:text-sm tabular-nums shrink-0 whitespace-nowrap">
                        {truck.completedStops}/{truck.totalStops} Selesai
                      </span>
                    </div>
                  </div>
                </div>

                {/* Action Button */}
                <button
                  type="button"
                  onClick={() => onSelectTruckTrip(truck.plateNumber, truck.id)}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-slate-900/92 hover:bg-slate-900 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  <span>Buka Rute Truk</span>
                  <Navigation className="w-3.5 h-3.5 text-rose-400" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
