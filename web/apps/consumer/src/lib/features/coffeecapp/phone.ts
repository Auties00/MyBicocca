/** A country and its international dialling code, without the plus: `39` for Italy. */
export interface DialRegion {
	readonly iso: string;
	readonly dialCode: string;
}

/** A phone number in E.164 form, as CoffeecApp signs in with: `+393331234567`. */
export type E164 = `+${string}`;

/** UniMiB's students are mostly on Italian numbers; the browser's language says little about it. */
export const ITALY: DialRegion = { iso: 'IT', dialCode: '39' };

/**
 * Every country's dialling code, from ITU-T E.164 (the table Android uses). Countries in the North
 * American Numbering Plan all dial `1`, their area code being part of the number typed.
 */
const TABLE = `
AD376 AE971 AF93 AG1 AI1 AL355 AM374 AO244 AR54 AS1 AT43 AU61 AW297 AX358 AZ994
BA387 BB1 BD880 BE32 BF226 BG359 BH973 BI257 BJ229 BL590 BM1 BN673 BO591 BQ599 BR55
BS1 BT975 BW267 BY375 BZ501 CA1 CC61 CD243 CF236 CG242 CH41 CI225 CK682 CL56 CM237
CN86 CO57 CR506 CU53 CV238 CW599 CX61 CY357 CZ420 DE49 DJ253 DK45 DM1 DO1 DZ213
EC593 EE372 EG20 EH212 ER291 ES34 ET251 FI358 FJ679 FK500 FM691 FO298 FR33 GA241 GB44
GD1 GE995 GF594 GG44 GH233 GI350 GL299 GM220 GN224 GP590 GQ240 GR30 GT502 GU1 GW245
GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 IL972 IM44 IN91 IO246 IQ964 IR98 IS354
IT39 JE44 JM1 JO962 JP81 KE254 KG996 KH855 KI686 KM269 KN1 KP850 KR82 KW965 KY1
KZ7 LA856 LB961 LC1 LI423 LK94 LR231 LS266 LT370 LU352 LV371 LY218 MA212 MC377 MD373
ME382 MF590 MG261 MH692 MK389 ML223 MM95 MN976 MO853 MP1 MQ596 MR222 MS1 MT356 MU230
MV960 MW265 MX52 MY60 MZ258 NA264 NC687 NE227 NF672 NG234 NI505 NL31 NO47 NP977 NR674
NU683 NZ64 OM968 PA507 PE51 PF689 PG675 PH63 PK92 PL48 PM508 PR1 PS970 PT351 PW680
PY595 QA974 RE262 RO40 RS381 RU7 RW250 SA966 SB677 SC248 SD249 SE46 SG65 SH290 SI386
SJ47 SK421 SL232 SM378 SN221 SO252 SR597 SS211 ST239 SV503 SX1 SY963 SZ268 TC1 TD235
TG228 TH66 TJ992 TK690 TL670 TM993 TN216 TO676 TR90 TT1 TV688 TW886 TZ255 UA380 UG256
US1 UY598 UZ998 VA39 VC1 VE58 VG1 VI1 VN84 VU678 WF681 WS685 XK383 YE967 YT262
ZA27 ZM260 ZW263`;

export const DIAL_REGIONS: readonly DialRegion[] = TABLE.trim()
	.split(/\s+/)
	.map((entry) => ({ iso: entry.slice(0, 2), dialCode: entry.slice(2) }));

export function dialRegion(iso: string | null | undefined): DialRegion {
	const code = iso?.toUpperCase();
	return DIAL_REGIONS.find((region) => region.iso === code) ?? ITALY;
}

const optionsByLocale = new Map<string, readonly { value: string; label: string }[]>();

/**
 * Regions as `<option>`s, "Italia (+39)", sorted by name in the UI's language; built once per
 * language.
 */
export function dialRegionOptions(locale: string): readonly { value: string; label: string }[] {
	let options = optionsByLocale.get(locale);
	if (options) return options;
	let names: Intl.DisplayNames | null = null;
	try {
		names = new Intl.DisplayNames([locale], { type: 'region' });
	} catch {
		names = null;
	}
	const collator = new Intl.Collator(locale);
	options = DIAL_REGIONS.map((region) => ({ region, name: names?.of(region.iso) ?? region.iso }))
		.sort((a, b) => collator.compare(a.name, b.name))
		.map(({ region, name }) => ({ value: region.iso, label: `${name} (+${region.dialCode})` }));
	optionsByLocale.set(locale, options);
	return options;
}

/**
 * A phone number as typed, in E.164 form. A national number gets the chosen country's code (Italy
 * keeps its leading 0; elsewhere it is the trunk prefix, dropped); a number typed with `+` or `00`
 * keeps its own, and an Italian one typed with 39 but no `+` is taken as international. Null when
 * the result can't be a phone number.
 */
export function normalizePhone(raw: string, regionIso: string = ITALY.iso): E164 | null {
	const compact = raw.trim().replace(/[\s\-()./]/g, '');
	if (!compact) return null;
	const digits = compact.replace(/\D/g, '');
	const { dialCode } = dialRegion(regionIso);
	const italian = dialCode === ITALY.dialCode;
	let normalized: string;
	if (compact.startsWith('+')) normalized = `+${digits}`;
	else if (compact.startsWith('00')) normalized = `+${digits.slice(2)}`;
	else if (italian && digits.startsWith(ITALY.dialCode) && digits.length >= 11) {
		normalized = `+${digits}`;
	} else if (!italian && digits.startsWith('0')) normalized = `+${dialCode}${digits.slice(1)}`;
	else normalized = `+${dialCode}${digits}`;
	return isE164(normalized) ? normalized : null;
}

function isE164(value: string): value is E164 {
	return /^\+[1-9]\d{6,14}$/.test(value);
}

/**
 * An E.164 number as people write it: the country code, then the national number in groups
 * ("+39 333 123 4567"). Anything else is shown as it came.
 */
export function formatPhone(raw: string): string {
	if (!/^\+\d{7,15}$/.test(raw)) return raw;
	const digits = raw.slice(1);
	const code = [3, 2, 1]
		.map((length) => digits.slice(0, length))
		.find((prefix) => DIAL_REGIONS.some((region) => region.dialCode === prefix));
	if (!code) return raw;
	const national = digits.slice(code.length);
	const groups = national.slice(0, -4).match(/.{1,3}/g) ?? [];
	return `+${code} ${[...groups, national.slice(-4)].join(' ')}`;
}
