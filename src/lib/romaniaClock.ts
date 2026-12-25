export interface RomaniaClockSnapshot {
  iso: string;
  timeZone: 'Europe/Bucharest';
  hour: number;
  minute: number;
  second: number;
  hhmm: string;
  timeStr: string;
  dateKey: string; // YYYY-MM-DD
  dateRo: string; // DD.MM.YYYY
  dayName: string; // Romanian weekday
  isNightRegime: boolean; // 22:00 - 06:59
  regimeLabel: string;
  nextSwitchHour: number; // 22 or 7
  minutesUntilSwitch: number;
  switchCountdownLabel: string;
  minutesUntilDigest: number;
  digestCountdownLabel: string;
  digestTargetTime: string;
  digestEnabled: boolean;
}

const RO_WEEKDAYS: Record<string, string> = {
  Mon: 'Luni',
  Tue: 'Marți',
  Wed: 'Miercuri',
  Thu: 'Joi',
  Fri: 'Vineri',
  Sat: 'Sâmbătă',
  Sun: 'Duminică',
};

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function formatMinutesCountdown(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(m / 60);
  const mins = m % 60;
  if (hours <= 0) {
    return mins === 1 ? '1 minut' : `${mins} minute`;
  }
  if (mins === 0) {
    return hours === 1 ? '1 oră' : `${hours} ore`;
  }
  return `${hours}h ${pad2(mins)}m`;
}

export function getBucharestClockParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayShort: string;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Bucharest',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hour12: false,
    }).formatToParts(date);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const rawHour = Number(map.hour ?? 0);
    return {
      year: Number(map.year ?? date.getUTCFullYear()),
      month: Number(map.month ?? date.getUTCMonth() + 1),
      day: Number(map.day ?? date.getUTCDate()),
      hour: rawHour === 24 ? 0 : rawHour,
      minute: Number(map.minute ?? 0),
      second: Number(map.second ?? 0),
      weekdayShort: String(map.weekday ?? 'Mon').slice(0, 3),
    };
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
      weekdayShort: 'Mon',
    };
  }
}

export function formatRomaniaHour(date: Date = new Date()): string {
  const p = getBucharestClockParts(date);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

export function formatRomaniaTimestamp(date: Date = new Date()): string {
  const p = getBucharestClockParts(date);
  return `${pad2(p.day)}.${pad2(p.month)}.${p.year} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

export function getRomaniaClockSnapshot(
  date: Date = new Date(),
  digestTimeHHMM: string = '08:00',
  digestEnabled: boolean = true
): RomaniaClockSnapshot {
  const p = getBucharestClockParts(date);
  const nowMinutes = p.hour * 60 + p.minute;
  const isNightRegime = p.hour >= 22 || p.hour < 7;
  const regimeLabel = isNightRegime
    ? 'Noaptea doar VIP (22:00–07:00, fără @)'
    : 'Ziua grup doar @Alexandru (07:00–22:00)';

  const nextSwitchHour = isNightRegime ? 7 : 22;
  const switchTargetMin = nextSwitchHour * 60;
  const minutesUntilSwitch =
    switchTargetMin > nowMinutes
      ? switchTargetMin - nowMinutes
      : 24 * 60 - nowMinutes + switchTargetMin;

  const switchCountdownLabel = isNightRegime
    ? `${formatMinutesCountdown(minutesUntilSwitch)} până la 07:00 (zi)`
    : `${formatMinutesCountdown(minutesUntilSwitch)} până la 22:00 (noapte VIP)`;

  const mDigest = String(digestTimeHHMM || '08:00').match(/^(\d{1,2}):(\d{2})$/);
  const dHour = mDigest ? Math.min(23, Math.max(0, Number(mDigest[1]))) : 8;
  const dMin = mDigest ? Math.min(59, Math.max(0, Number(mDigest[2]))) : 0;
  const normDigestTime = `${pad2(dHour)}:${pad2(dMin)}`;
  const digestTargetMin = dHour * 60 + dMin;
  const minutesUntilDigest =
    digestTargetMin > nowMinutes
      ? digestTargetMin - nowMinutes
      : 24 * 60 - nowMinutes + digestTargetMin;

  const digestCountdownLabel = digestEnabled
    ? `${formatMinutesCountdown(minutesUntilDigest)} până la rezumatul de ${normDigestTime}`
    : `Rezumatul de dimineață este oprit (${normDigestTime})`;

  return {
    iso: date.toISOString(),
    timeZone: 'Europe/Bucharest',
    hour: p.hour,
    minute: p.minute,
    second: p.second,
    hhmm: `${pad2(p.hour)}:${pad2(p.minute)}`,
    timeStr: `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`,
    dateKey: `${p.year}-${pad2(p.month)}-${pad2(p.day)}`,
    dateRo: `${pad2(p.day)}.${pad2(p.month)}.${p.year}`,
    dayName: RO_WEEKDAYS[p.weekdayShort] || 'Zi',
    isNightRegime,
    regimeLabel,
    nextSwitchHour,
    minutesUntilSwitch,
    switchCountdownLabel,
    minutesUntilDigest,
    digestCountdownLabel,
    digestTargetTime: normDigestTime,
    digestEnabled,
  };
}

export function formatRomaniaClockForTelegram(
  date: Date = new Date(),
  digestTimeHHMM: string = '08:00',
  digestEnabled: boolean = true
): string {
  const c = getRomaniaClockSnapshot(date, digestTimeHHMM, digestEnabled);
  return [
    `🕐 Ceas România (Europe/Bucharest): ${c.timeStr}`,
    `📅 ${c.dayName}, ${c.dateRo}`,
    `🌙 Regim acum: ${c.regimeLabel}`,
    `⏳ Schimbare regim: ${c.switchCountdownLabel}`,
    `☀️ Rezumat dimineață: ${c.digestCountdownLabel}`,
  ].join('\n');
}
