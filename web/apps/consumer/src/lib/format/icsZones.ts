import type { IsoDate } from './days.ts';

/*
 * Time zones in iCalendar files. A TZID is read by name, never from the file's VTIMEZONE: Google,
 * Apple and most other apps use IANA names, Outlook its Windows names.
 */

/** Outlook's zone names, as the Unicode CLDR maps them to IANA's. */
export const WINDOWS_ZONES: Readonly<Record<string, string>> = {
	'Dateline Standard Time': 'Etc/GMT+12',
	'Hawaiian Standard Time': 'Pacific/Honolulu',
	'Alaskan Standard Time': 'America/Anchorage',
	'Pacific Standard Time': 'America/Los_Angeles',
	'Mountain Standard Time': 'America/Denver',
	'US Mountain Standard Time': 'America/Phoenix',
	'Central Standard Time': 'America/Chicago',
	'Central America Standard Time': 'America/Guatemala',
	'Mexico Standard Time': 'America/Mexico_City',
	'Eastern Standard Time': 'America/New_York',
	'SA Pacific Standard Time': 'America/Bogota',
	'Atlantic Standard Time': 'America/Halifax',
	'Newfoundland Standard Time': 'America/St_Johns',
	'E. South America Standard Time': 'America/Sao_Paulo',
	'Argentina Standard Time': 'America/Buenos_Aires',
	'Azores Standard Time': 'Atlantic/Azores',
	UTC: 'Etc/UTC',
	'GMT Standard Time': 'Europe/London',
	'Greenwich Standard Time': 'Atlantic/Reykjavik',
	'Morocco Standard Time': 'Africa/Casablanca',
	'W. Europe Standard Time': 'Europe/Berlin',
	'Central Europe Standard Time': 'Europe/Budapest',
	'Romance Standard Time': 'Europe/Paris',
	'Central European Standard Time': 'Europe/Warsaw',
	'W. Central Africa Standard Time': 'Africa/Lagos',
	'GTB Standard Time': 'Europe/Bucharest',
	'E. Europe Standard Time': 'Europe/Chisinau',
	'FLE Standard Time': 'Europe/Kiev',
	'Israel Standard Time': 'Asia/Jerusalem',
	'Egypt Standard Time': 'Africa/Cairo',
	'South Africa Standard Time': 'Africa/Johannesburg',
	'Turkey Standard Time': 'Europe/Istanbul',
	'Russian Standard Time': 'Europe/Moscow',
	'Arab Standard Time': 'Asia/Riyadh',
	'Arabian Standard Time': 'Asia/Dubai',
	'Iran Standard Time': 'Asia/Tehran',
	'Pakistan Standard Time': 'Asia/Karachi',
	'India Standard Time': 'Asia/Calcutta',
	'SE Asia Standard Time': 'Asia/Bangkok',
	'China Standard Time': 'Asia/Shanghai',
	'Singapore Standard Time': 'Asia/Singapore',
	'Taipei Standard Time': 'Asia/Taipei',
	'Tokyo Standard Time': 'Asia/Tokyo',
	'Korea Standard Time': 'Asia/Seoul',
	'AUS Eastern Standard Time': 'Australia/Sydney',
	'W. Australia Standard Time': 'Australia/Perth',
	'New Zealand Standard Time': 'Pacific/Auckland'
};

const windowsByLowerName = new Map(
	Object.entries(WINDOWS_ZONES).map(([name, zone]) => [name.toLowerCase(), zone])
);

const formats = new Map<string, Intl.DateTimeFormat | null>();

function formatFor(zone: string): Intl.DateTimeFormat | null {
	let format = formats.get(zone);
	if (format === undefined) {
		try {
			format = new Intl.DateTimeFormat('en-CA', {
				timeZone: zone,
				year: 'numeric',
				month: '2-digit',
				day: '2-digit',
				hour: '2-digit',
				minute: '2-digit',
				second: '2-digit',
				hourCycle: 'h23'
			});
		} catch {
			format = null;
		}
		formats.set(zone, format);
	}
	return format;
}

/**
 * The IANA zone `tzid` names, or null when it names none. Outlook's Windows names are mapped, and
 * the vendor prefixes some apps put before an IANA name (`/mozilla.org/20050126_1/Europe/Rome`)
 * are dropped. Case is ignored. Offsets such as `+01:00` are not zone names.
 */
export function resolveTimeZone(tzid: string): string | null {
	const name = tzid.trim();
	if (!name || /^[+-]/.test(name)) return null;
	if (formatFor(name)) return name;
	const windows = windowsByLowerName.get(name.toLowerCase());
	if (windows) return windows;
	const tail = /([A-Za-z_]+\/[A-Za-z_+-]+)$/.exec(name)?.[1];
	return tail && name.startsWith('/') && formatFor(tail) ? tail : null;
}

/** How far `zone`'s clock is ahead of UTC at `epochMs`, in milliseconds. */
function offsetIn(zone: string, epochMs: number): number {
	const format = formatFor(zone);
	if (!format) return 0;
	const fields: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
	for (const part of format.formatToParts(epochMs)) fields[part.type] = part.value;
	const shown = Date.UTC(
		Number(fields.year),
		Number(fields.month) - 1,
		Number(fields.day),
		Number(fields.hour),
		Number(fields.minute),
		Number(fields.second)
	);
	return shown - Math.floor(epochMs / 1000) * 1000;
}

/**
 * The instant at which `zone`'s clock reads `seconds` past midnight of `date`. The offset is read
 * twice, since the first guess can sit on the other side of a daylight-saving change.
 */
export function zonedInstant(date: IsoDate, seconds: number, zone: string): number {
	const fields = Date.parse(`${date}T00:00:00Z`) + seconds * 1000;
	return fields - offsetIn(zone, fields - offsetIn(zone, fields));
}

/** The Europe/Rome VTIMEZONE every timed event the app exports refers to. */
export const ROME_VTIMEZONE: readonly string[] = [
	'BEGIN:VTIMEZONE',
	'TZID:Europe/Rome',
	'X-LIC-LOCATION:Europe/Rome',
	'BEGIN:DAYLIGHT',
	'TZOFFSETFROM:+0100',
	'TZOFFSETTO:+0200',
	'TZNAME:CEST',
	'DTSTART:19700329T020000',
	'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
	'END:DAYLIGHT',
	'BEGIN:STANDARD',
	'TZOFFSETFROM:+0200',
	'TZOFFSETTO:+0100',
	'TZNAME:CET',
	'DTSTART:19701025T030000',
	'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
	'END:STANDARD',
	'END:VTIMEZONE'
];
