/**
 * Helper to ensure travel duration is always strictly in "jam:menit" format (e.g. "2:45", "9:13")
 */
export function formatDurationHHMM(duration: string | undefined): string {
  if (!duration) return '0:00';
  const trimmed = duration.trim();

  // If already "1:15" or "9:13"
  if (/^\d+:\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // Parse if it was like "1 Jam 15 Menit" or "2 Jam 45 Menit (46.2 km)"
  const hoursMatch = trimmed.match(/(\d+)\s*(?:Jam|j|h)/i);
  const minsMatch = trimmed.match(/(\d+)\s*(?:Menit|m|min)/i);

  if (hoursMatch || minsMatch) {
    const h = hoursMatch ? hoursMatch[1] : '0';
    const m = minsMatch ? minsMatch[1].padStart(2, '0') : '00';
    return `${h}:${m}`;
  }

  return trimmed;
}

/**
 * Computes exact duration from Depo departure time (e.g. "06:30 WIB") to Action time (e.g. "15:43 WIB")
 * Returns formatted "jam:menit" e.g. "9:13"
 */
export function computeDurationFromDepo(departureTime: string, actionTime?: string, fallbackDuration?: string): string {
  if (!actionTime) return formatDurationHHMM(fallbackDuration);
  const depMatch = departureTime.match(/(\d{1,2})[:.](\d{2})/);
  const actMatch = actionTime.match(/(\d{1,2})[:.](\d{2})/);
  if (depMatch && actMatch) {
    const depM = parseInt(depMatch[1], 10) * 60 + parseInt(depMatch[2], 10);
    const actM = parseInt(actMatch[1], 10) * 60 + parseInt(actMatch[2], 10);
    let diff = actM - depM;
    if (diff < 0) diff += 24 * 60;
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    return `${h}:${m.toString().padStart(2, '0')}`;
  }
  return formatDurationHHMM(fallbackDuration);
}

function parseFlexibleDateParts(dateStr?: string): [number, number, number] | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return [Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])];
  }
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    return [Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1])];
  }
  return null;
}

/**
 * Computes Lead Time in "jam:menit" (HH:MM) using departure date+time and receive date+time
 */
export function computeLeadTimeFromCheckout(
  departureDate?: string,
  departureTime?: string,
  receiveDate?: string,
  receiveTime?: string,
  fallbackDuration?: string
): string {
  if (!departureTime || departureTime === '-' || !receiveTime || receiveTime === '-') {
    return fallbackDuration ? formatDurationHHMM(fallbackDuration) : '';
  }

  const depMatch = departureTime.match(/(\d{1,2})[:.](\d{2})/);
  const recMatch = receiveTime.match(/(\d{1,2})[:.](\d{2})/);
  if (!depMatch || !recMatch) {
    return fallbackDuration ? formatDurationHHMM(fallbackDuration) : '';
  }

  const dParts = parseFlexibleDateParts(departureDate);
  const rParts = parseFlexibleDateParts(receiveDate);

  if (dParts && rParts) {
    const depDt = new Date(
      dParts[0],
      dParts[1] - 1,
      dParts[2],
      parseInt(depMatch[1], 10),
      parseInt(depMatch[2], 10),
      0
    );
    const recDt = new Date(
      rParts[0],
      rParts[1] - 1,
      rParts[2],
      parseInt(recMatch[1], 10),
      parseInt(recMatch[2], 10),
      0
    );
    const diffMinutes = Math.round((recDt.getTime() - depDt.getTime()) / 60000);
    if (diffMinutes >= 0) {
      const h = Math.floor(diffMinutes / 60);
      const m = diffMinutes % 60;
      return `${h}:${m.toString().padStart(2, '0')}`;
    }
  }

  return computeDurationFromDepo(departureTime, receiveTime, fallbackDuration);
}

/**
 * Computes ETA ("HH:MM WIB") by adding travelDuration (e.g. "1:30" or "01:30") to departureTime (e.g. "06:30 WIB")
 */
export function computeEtaTime(departureTime?: string, travelDuration?: string): string {
  if (!departureTime || departureTime === '-' || !travelDuration || travelDuration === '-') {
    return '';
  }
  const depMatch = departureTime.match(/(\d{1,2})[:.](\d{2})/);
  if (!depMatch) return '';

  const normalizedDur = formatDurationHHMM(travelDuration);
  const durMatch = normalizedDur.match(/(\d{1,2})[:.](\d{2})/);
  if (!durMatch) return '';

  const depMinutes = parseInt(depMatch[1], 10) * 60 + parseInt(depMatch[2], 10);
  const durMinutes = parseInt(durMatch[1], 10) * 60 + parseInt(durMatch[2], 10);
  const totalMinutes = (depMinutes + durMinutes) % (24 * 60);

  const hh = Math.floor(totalMinutes / 60)
    .toString()
    .padStart(2, '0');
  const mm = (totalMinutes % 60).toString().padStart(2, '0');
  return `${hh}:${mm} WIB`;
}

const INDONESIAN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 0,
  januari: 0,
  january: 0,
  feb: 1,
  februari: 1,
  february: 1,
  peb: 1,
  pebruari: 1,
  mar: 2,
  maret: 2,
  march: 2,
  apr: 3,
  april: 3,
  mei: 4,
  may: 4,
  jun: 5,
  juni: 5,
  june: 5,
  jul: 6,
  juli: 6,
  july: 6,
  agu: 7,
  agt: 7,
  agustus: 7,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  okt: 9,
  oktober: 9,
  oct: 9,
  october: 9,
  nov: 10,
  nop: 10,
  november: 10,
  nopember: 10,
  des: 11,
  desember: 11,
  dec: 11,
  december: 11,
};

function formatYearTwoDigits(year: number): string {
  const fullYear = year < 100 ? 2000 + year : year;
  return String(fullYear % 100).padStart(2, '0');
}

/**
 * Formats any supported date string (ISO, DMY, Indonesian text date) into "DD-MMM-YY" (e.g. "09-Des-26").
 */
export function formatDateDDMMMYY(dateStr?: string): string {
  const raw = (dateStr || '').trim();
  if (!raw || raw === '-') return raw || '-';

  const cleaned = raw.replace(/^[A-Za-zÀ-ÿ]+,\s*/, '').trim();

  const isoMatch = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    if (m >= 0 && m <= 11 && d >= 1 && d <= 31) {
      return `${String(d).padStart(2, '0')}-${INDONESIAN_SHORT_MONTHS[m]}-${formatYearTwoDigits(y)}`;
    }
  }

  const dmyNumMatch = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmyNumMatch) {
    const d = Number(dmyNumMatch[1]);
    const m = Number(dmyNumMatch[2]) - 1;
    const y = Number(dmyNumMatch[3]);
    if (m >= 0 && m <= 11 && d >= 1 && d <= 31) {
      return `${String(d).padStart(2, '0')}-${INDONESIAN_SHORT_MONTHS[m]}-${formatYearTwoDigits(y)}`;
    }
  }

  const textMonthMatch = cleaned.match(/^(\d{1,2})[\s\-/]+([A-Za-zÀ-ÿ]+)[\s\-/,]+(\d{2,4})$/);
  if (textMonthMatch) {
    const d = Number(textMonthMatch[1]);
    const monthKey = textMonthMatch[2].toLowerCase();
    const m = MONTH_NAME_MAP[monthKey];
    const y = Number(textMonthMatch[3]);
    if (m !== undefined && d >= 1 && d <= 31) {
      return `${String(d).padStart(2, '0')}-${INDONESIAN_SHORT_MONTHS[m]}-${formatYearTwoDigits(y)}`;
    }
  }

  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    const d = parsed.getDate();
    const m = parsed.getMonth();
    const y = parsed.getFullYear();
    return `${String(d).padStart(2, '0')}-${INDONESIAN_SHORT_MONTHS[m]}-${formatYearTwoDigits(y)}`;
  }

  return raw;
}


