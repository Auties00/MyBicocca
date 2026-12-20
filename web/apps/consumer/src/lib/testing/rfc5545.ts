/*
 * Checks an .ics file against the RFC 5545 rules calendar apps are strict about: CRLF lines of at
 * most 75 octets folded on character boundaries, balanced components, the required properties,
 * value types that agree with DTSTART, a VTIMEZONE for every TZID, and escaped text. It reports
 * problems instead of throwing, so a test can show them all at once.
 */

const CSS_COLORS = new Set(
	(
		'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet ' +
		'brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan ' +
		'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
		'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue ' +
		'darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey ' +
		'dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray ' +
		'green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush ' +
		'lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray ' +
		'lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
		'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon ' +
		'mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
		'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin ' +
		'navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen ' +
		'paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
		'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna ' +
		'silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle ' +
		'tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
	).split(' ')
);

const DATE = /^\d{8}$/;
const LOCAL_TIME = /^\d{8}T\d{6}$/;
const UTC_TIME = /^\d{8}T\d{6}Z$/;
const NAME = /^[A-Za-z0-9-]+$/;
const TEXT_PROPERTIES = new Set(['SUMMARY', 'LOCATION', 'DESCRIPTION', 'X-WR-CALNAME', 'COMMENT']);
const ONCE_IN_EVENT = [
	'UID',
	'DTSTAMP',
	'DTSTART',
	'DTEND',
	'DURATION',
	'RECURRENCE-ID',
	'RRULE',
	'SUMMARY',
	'LOCATION',
	'DESCRIPTION',
	'URL',
	'STATUS',
	'SEQUENCE',
	'LAST-MODIFIED',
	'CREATED'
];

interface Line {
	name: string;
	params: Map<string, string>;
	value: string;
	number: number;
}

interface Component {
	name: string;
	lines: Line[];
	children: Component[];
}

/** Splits a content line into name, parameters and value, minding quoted parameter values. */
function contentLine(text: string, number: number, problems: string[]): Line | null {
	let index = 0;
	const take = (pattern: RegExp) => {
		const start = index;
		while (index < text.length && pattern.test(text[index])) index++;
		return text.slice(start, index);
	};
	const name = take(/[A-Za-z0-9-]/);
	if (!name) {
		problems.push(`line ${number}: no property name`);
		return null;
	}
	const params = new Map<string, string>();
	while (text[index] === ';') {
		index++;
		const param = take(/[A-Za-z0-9-]/);
		if (!param || text[index] !== '=') {
			problems.push(`line ${number}: malformed parameter in ${name}`);
			return null;
		}
		index++;
		const values: string[] = [];
		for (;;) {
			if (text[index] === '"') {
				const end = text.indexOf('"', index + 1);
				if (end < 0) {
					problems.push(`line ${number}: unterminated quote in ${name}`);
					return null;
				}
				values.push(text.slice(index + 1, end));
				index = end + 1;
			} else {
				values.push(take(/[^";:,]/));
			}
			if (text[index] !== ',') break;
			index++;
		}
		params.set(param.toUpperCase(), values.join(','));
	}
	if (text[index] !== ':') {
		problems.push(`line ${number}: no colon after ${name}`);
		return null;
	}
	return { name: name.toUpperCase(), params, value: text.slice(index + 1), number };
}

/** The physical lines checked, then unfolded into content lines. */
function contentLines(bytes: Uint8Array, problems: string[]): Line[] {
	const decoder = new TextDecoder('utf-8', { fatal: true });
	const physical: string[] = [];
	let start = 0;
	for (let index = 0; index < bytes.length; index++) {
		if (bytes[index] === 0x0a) {
			problems.push(`line ${physical.length + 1}: LF without CR`);
			start = index + 1;
			physical.push('');
			continue;
		}
		if (bytes[index] !== 0x0d) continue;
		if (bytes[index + 1] !== 0x0a) problems.push(`line ${physical.length + 1}: CR without LF`);
		const octets = bytes.subarray(start, index);
		if (octets.length > 75) {
			problems.push(`line ${physical.length + 1}: ${octets.length} octets, over 75`);
		}
		try {
			physical.push(decoder.decode(octets));
		} catch {
			problems.push(`line ${physical.length + 1}: not UTF-8 on its own, folded inside a character`);
			physical.push('');
		}
		index++;
		start = index + 1;
	}
	if (start < bytes.length) problems.push('the last line has no CRLF');

	const unfolded: { text: string; number: number }[] = [];
	physical.forEach((text, index) => {
		if (/^[ \t]/.test(text)) {
			const previous = unfolded.at(-1);
			if (previous) previous.text += text.slice(1);
			else problems.push('the file starts with a folded line');
		} else if (text !== '') {
			unfolded.push({ text, number: index + 1 });
		} else {
			problems.push(`line ${index + 1}: empty`);
		}
	});
	return unfolded.flatMap(({ text, number }) => contentLine(text, number, problems) ?? []);
}

function components(lines: Line[], problems: string[]): Component[] {
	const root: Component = { name: '', lines: [], children: [] };
	const stack = [root];
	for (const line of lines) {
		const current = stack[stack.length - 1];
		if (line.name === 'BEGIN') {
			const child = { name: line.value.toUpperCase(), lines: [], children: [] };
			current.children.push(child);
			stack.push(child);
		} else if (line.name === 'END') {
			if (stack.length === 1 || current.name !== line.value.toUpperCase()) {
				problems.push(`line ${line.number}: END:${line.value} closes ${current.name || 'nothing'}`);
			} else {
				stack.pop();
			}
		} else if (current === root) {
			problems.push(`line ${line.number}: ${line.name} outside any component`);
		} else {
			current.lines.push(line);
		}
	}
	for (const open of stack.slice(1)) problems.push(`${open.name} is never closed`);
	return root.children;
}

const all = (component: Component, name: string) =>
	component.lines.filter((line) => line.name === name);
const one = (component: Component, name: string) => all(component, name)[0];

/** The value type of a date property: a day, a Rome wall time, or a UTC instant. */
function kindOf(line: Line, problems: string[], where: string): 'date' | 'local' | 'utc' | null {
	const values = line.value.split(',');
	const isDate = line.params.get('VALUE') === 'DATE';
	const kind = isDate ? 'date' : line.params.has('TZID') ? 'local' : 'utc';
	const pattern = kind === 'date' ? DATE : kind === 'local' ? LOCAL_TIME : UTC_TIME;
	for (const value of values) {
		const ok = pattern.test(value) || (kind === 'utc' && LOCAL_TIME.test(value));
		if (!ok) {
			problems.push(`${where}: ${line.name} ${value} is not a valid ${kind} value`);
			return null;
		}
	}
	return kind;
}

function checkText(line: Line, problems: string[], where: string) {
	const value = line.value;
	for (let index = 0; index < value.length; index++) {
		const char = value[index];
		if (char === '\\') {
			if (!'\\;,nN'.includes(value[index + 1] ?? '')) {
				problems.push(`${where}: ${line.name} has a stray backslash`);
				return;
			}
			index++;
		} else if (char === ';' || char === ',') {
			problems.push(`${where}: ${line.name} has an unescaped ${char}`);
			return;
		}
	}
}

function checkTimezone(zone: Component, problems: string[]) {
	if (!one(zone, 'TZID')) problems.push('VTIMEZONE without TZID');
	const parts = zone.children.filter(
		(part) => part.name === 'STANDARD' || part.name === 'DAYLIGHT'
	);
	if (parts.length === 0) problems.push('VTIMEZONE without STANDARD or DAYLIGHT');
	for (const part of parts) {
		for (const name of ['DTSTART', 'TZOFFSETFROM', 'TZOFFSETTO']) {
			if (all(part, name).length !== 1) problems.push(`VTIMEZONE ${part.name} needs one ${name}`);
		}
		for (const name of ['TZOFFSETFROM', 'TZOFFSETTO']) {
			const value = one(part, name)?.value;
			if (value && !/^[+-]\d{4}$/.test(value)) problems.push(`${name} ${value} is malformed`);
		}
	}
}

function checkEvent(event: Component, zones: Set<string>, problems: string[]) {
	const uid = one(event, 'UID')?.value ?? '?';
	const where = `VEVENT ${uid}`;
	for (const name of ['UID', 'DTSTAMP', 'DTSTART']) {
		if (all(event, name).length !== 1) problems.push(`${where}: needs exactly one ${name}`);
	}
	for (const name of ONCE_IN_EVENT) {
		if (all(event, name).length > 1) problems.push(`${where}: ${name} more than once`);
	}
	if (one(event, 'DTEND') && one(event, 'DURATION')) {
		problems.push(`${where}: both DTEND and DURATION`);
	}
	for (const line of event.lines) {
		const zone = line.params.get('TZID');
		if (zone !== undefined && !zones.has(zone)) {
			problems.push(`${where}: TZID ${zone} has no VTIMEZONE`);
		}
		if (TEXT_PROPERTIES.has(line.name)) checkText(line, problems, where);
	}
	for (const name of ['DTSTAMP', 'LAST-MODIFIED', 'CREATED']) {
		const line = one(event, name);
		if (line && !UTC_TIME.test(line.value)) problems.push(`${where}: ${name} must be UTC`);
	}
	const sequence = one(event, 'SEQUENCE')?.value;
	if (sequence !== undefined && !/^\d+$/.test(sequence)) {
		problems.push(`${where}: SEQUENCE ${sequence} is not a whole number`);
	}
	const status = one(event, 'STATUS')?.value;
	if (status !== undefined && !['TENTATIVE', 'CONFIRMED', 'CANCELLED'].includes(status)) {
		problems.push(`${where}: STATUS ${status} is not one of a VEVENT's`);
	}
	const url = one(event, 'URL')?.value;
	if (url !== undefined && !/^[a-z][a-z0-9+.-]*:[^\s]+$/i.test(url)) {
		problems.push(`${where}: URL ${url} is not a URI`);
	}

	const start = one(event, 'DTSTART');
	if (!start) return;
	const startKind = kindOf(start, problems, where);
	const end = one(event, 'DTEND');
	if (end) {
		const endKind = kindOf(end, problems, where);
		if (startKind && endKind && (startKind === 'date') !== (endKind === 'date')) {
			problems.push(`${where}: DTEND and DTSTART have different value types`);
		} else if (startKind === endKind && end.value <= start.value) {
			problems.push(`${where}: DTEND ${end.value} is not after DTSTART ${start.value}`);
		}
	}
	for (const name of ['EXDATE', 'RECURRENCE-ID']) {
		for (const line of all(event, name)) {
			const kind = kindOf(line, problems, where);
			if (kind && startKind && kind !== startKind) {
				problems.push(`${where}: ${name} is ${kind} but DTSTART is ${startKind}`);
			}
		}
	}
	const rule = one(event, 'RRULE');
	if (rule) {
		const parts = new Map(
			rule.value.split(';').map((part) => part.split('=', 2) as [string, string])
		);
		if (!parts.has('FREQ')) problems.push(`${where}: RRULE without FREQ`);
		if (parts.has('COUNT') && parts.has('UNTIL')) {
			problems.push(`${where}: RRULE with both COUNT and UNTIL`);
		}
		const until = parts.get('UNTIL');
		if (until !== undefined) {
			const wanted = startKind === 'date' ? DATE : startKind === 'local' ? UTC_TIME : null;
			if (wanted && !wanted.test(until)) {
				problems.push(
					`${where}: UNTIL ${until} must be ${startKind === 'date' ? 'a date' : 'UTC'}`
				);
			}
		}
	}
}

/** What breaks RFC 5545 (and RFC 7986's COLOR) in `bytes`; empty when nothing does. */
export function rfc5545Problems(bytes: Uint8Array): string[] {
	const problems: string[] = [];
	const top = components(contentLines(bytes, problems), problems);
	if (top.length !== 1 || top[0].name !== 'VCALENDAR') {
		problems.push('the file is not exactly one VCALENDAR');
		return problems;
	}
	const calendar = top[0];
	if (one(calendar, 'VERSION')?.value !== '2.0' || all(calendar, 'VERSION').length !== 1) {
		problems.push('VCALENDAR needs one VERSION:2.0');
	}
	if (all(calendar, 'PRODID').length !== 1) problems.push('VCALENDAR needs one PRODID');
	const scale = one(calendar, 'CALSCALE')?.value;
	if (scale !== undefined && scale !== 'GREGORIAN') problems.push(`CALSCALE ${scale}`);
	const color = one(calendar, 'COLOR')?.value;
	if (color !== undefined && !CSS_COLORS.has(color.toLowerCase())) {
		problems.push(`COLOR ${color} is not a CSS colour name`);
	}
	const apple = one(calendar, 'X-APPLE-CALENDAR-COLOR')?.value;
	if (apple !== undefined && !/^#[0-9A-Fa-f]{6}$/.test(apple)) {
		problems.push(`X-APPLE-CALENDAR-COLOR ${apple} is not #RRGGBB`);
	}
	for (const line of calendar.lines) {
		if (!NAME.test(line.name)) problems.push(`line ${line.number}: bad name ${line.name}`);
		if (TEXT_PROPERTIES.has(line.name)) checkText(line, problems, 'VCALENDAR');
	}

	const zones = calendar.children.filter((child) => child.name === 'VTIMEZONE');
	zones.forEach((zone) => checkTimezone(zone, problems));
	const zoneIds = new Set(zones.map((zone) => one(zone, 'TZID')?.value ?? ''));
	const events = calendar.children.filter((child) => child.name === 'VEVENT');
	events.forEach((event) => checkEvent(event, zoneIds, problems));

	const keys = new Set<string>();
	const repeating = new Set(
		events.filter((event) => one(event, 'RRULE')).map((event) => one(event, 'UID')?.value)
	);
	for (const event of events) {
		const uid = one(event, 'UID')?.value ?? '';
		const recurrence = one(event, 'RECURRENCE-ID')?.value ?? '';
		const key = `${uid} ${recurrence}`;
		if (keys.has(key)) problems.push(`VEVENT ${uid}: the same UID and RECURRENCE-ID twice`);
		keys.add(key);
		if (recurrence && !repeating.has(uid)) {
			problems.push(`VEVENT ${uid}: RECURRENCE-ID without its repeating event in the file`);
		}
	}
	return problems;
}

/** The UID and SEQUENCE of each event, for checking that a later file supersedes an earlier one. */
export function eventSequences(bytes: Uint8Array): Map<string, number> {
	const problems: string[] = [];
	const [calendar] = components(contentLines(bytes, problems), problems);
	const sequences = new Map<string, number>();
	for (const event of calendar?.children ?? []) {
		if (event.name !== 'VEVENT') continue;
		const uid = one(event, 'UID')?.value;
		if (uid) sequences.set(uid, Number(one(event, 'SEQUENCE')?.value ?? 0));
	}
	return sequences;
}
