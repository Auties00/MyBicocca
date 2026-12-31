// The `Date` of the demo's modules, for the university stand-in (demoModules.ts puts it in their bundle).
// The demo writes its dates in the wall clock of the machine it runs on, which in the app is the student's.
// Here that is the suite's own, UTC on GitHub: a deadline of 23:59 showed as 00:59 of the next day in a
// browser in Rome, and a time just booked was still offered. This one keeps Rome's wall clock on any
// machine. The process's own time zone (TZ) is not touched: the browsers it starts would get it too, and
// the times in the suite's logs would move.
const ROME = 'Europe/Rome';
const System = globalThis.Date;
const clock = new Intl.DateTimeFormat('en-US', {
	timeZone: ROME,
	hourCycle: 'h23',
	year: 'numeric',
	month: 'numeric',
	day: 'numeric',
	hour: 'numeric',
	minute: 'numeric',
	second: 'numeric'
});

/** Rome's wall clock at an instant, as if it were UTC. */
function wall(instant: number): number {
	if (Number.isNaN(instant)) return NaN;
	const at = Object.fromEntries(clock.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
	return System.UTC(at.year, at.month - 1, at.day, at.hour, at.minute, at.second, new System(instant).getUTCMilliseconds());
}

/**
 * The instant of a wall clock: tried with the offset of the day before, then with the one found there. In the
 * hour the clocks skip in March neither has it, and the first is the browsers' own: half past two is half past three.
 */
function instant(at: number): number {
	const before = at - 86_400_000;
	const first = at - (wall(before) - before);
	const second = at - (wall(first) - first);
	return wall(second) === at ? second : first;
}

/** A date's text, whose time without a zone is Rome's (a day alone is UTC's, as everywhere). */
const read = (text: string) => (/T\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(text) ? instant(System.parse(text + 'Z')) : System.parse(text));

class RomeDate extends System {
	static override parse = read;
	constructor(...given: [] | [value: number | string | Date] | [year: number, month: number, ...rest: number[]]) {
		if (given.length === 0) super();
		else if (given.length === 1) super(typeof given[0] === 'string' ? read(given[0]) : given[0]);
		else super(instant(System.UTC(...(given as [number, number, ...number[]]))));
	}
	override getTimezoneOffset() {
		return (this.getTime() - wall(this.getTime())) / 60_000;
	}
	/** `Thu Dec 31 2026`. */
	override toDateString() {
		const [day, date, month, year] = new System(wall(this.getTime())).toUTCString().split(/,? /);
		return [day, month, date, year].join(' ');
	}
}
/** A date's getters and setters, by their names. */
const parts = (date: Date) => date as unknown as Record<string, (...given: number[]) => number>;
for (const part of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
	parts(RomeDate.prototype)['get' + part] = function (this: Date) {
		return parts(new System(wall(this.getTime())))['getUTC' + part]();
	};
	if (part === 'Day') continue;
	parts(RomeDate.prototype)['set' + part] = function (this: Date, ...given: number[]) {
		return this.setTime(instant(parts(new System(wall(this.getTime())))['setUTC' + part](...given)));
	};
}
for (const written of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const)
	RomeDate.prototype[written] = function (this: Date, locale?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
		return System.prototype[written].call(this, locale, { timeZone: ROME, ...options });
	};

export { RomeDate as Date };
