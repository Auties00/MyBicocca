import { toDataError, type DataError, type Service } from '#lib/data/errors.ts';
import type { Outcome, Service as TelemetryService } from './catalog.ts';

const SERVICE_NAMES: Readonly<Record<Service, TelemetryService>> = {
	esse3: 'esse3',
	moodle: 'moodle',
	moodleWeb: 'moodle_web',
	kaltura: 'kaltura',
	easyStaff: 'easystaff',
	planning: 'planning',
	affluences: 'affluences',
	compass: 'compass',
	// Not in the shared telemetry catalog yet.
	coffeecApp: 'none'
};

/** The catalog's name for the service behind `error`, or `none` for errors no service owns. */
export function serviceOf(error: DataError): TelemetryService {
	return 'service' in error ? SERVICE_NAMES[error.service] : 'none';
}

/**
 * The outcome a thrown error amounts to: its {@link DataError} kind, which the catalog's outcomes
 * mirror, or `cancelled` for an abort. Never anything of its message.
 */
export function outcomeOf(error: unknown): Outcome {
	if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
	return toDataError(error).kind;
}
