import type { AffluencesLiveData } from '@mybicocca/data-api/affluences';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Library } from '../model.ts';
import LibraryCard from './LibraryCard.svelte';

/** What the card gets from the live data: the last answer kept, whatever became of the refreshes. */
const live = vi.hoisted(() => ({ answer: {} as Record<string, unknown> }));
vi.mock('#lib/data/query.svelte.ts', async (original) => ({
	...(await original<object>()),
	query: () => ({ refresh: () => {}, ...live.answer })
}));

describe('a library in the list', () => {
	const at = (time: string) => Date.parse(`2026-10-27T${time}:00+01:00`);
	const library = {
		id: '4912615d-501b-4c4e-a2a7-ccaec81c5429',
		name: 'Biblioteca Centrale',
		place: null,
		picture: null,
		open: true,
		occupancy: 40
	} as unknown as Library;
	const answer = {
		status: { isOpen: true, closingAt: '2026-10-27 22:00:00', closingText: null },
		liveAttendance: { occupancyPercentage: 40 }
	} as unknown as AffluencesLiveData;

	/** The card at `time`, with a listing and an answer of `came` and no other since. */
	const text = (time: string, came: string, data: AffluencesLiveData | null = answer) => {
		vi.setSystemTime(at(time));
		live.answer = {
			data: data ?? undefined,
			updatedAt: data ? at(came) : undefined,
			error: time === came ? undefined : { kind: 'network' }
		};
		return render(LibraryCard, { props: { library, updatedAt: at(came) } })
			.body.replace(/<[^>]*aria-label="([^"]*)"[^>]*>/g, ' $1 ')
			.replace(/<[^>]+>/g, '')
			.replace(/&nbsp;| /g, ' ');
	};

	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('says whether it is open, until when and how full it is', () => {
		const now = text('21:40', '21:40');
		expect(now).toContain('Aperta');
		expect(now).toContain('Chiude alle 22:00');
		expect(now).toContain('Affollamento: abbastanza affollata');
	});

	it('stays open by its hours while the refresh fails, without how full it was', () => {
		const later = text('21:55', '21:40');
		expect(later).toContain('Aperta');
		expect(later).toContain('Chiude alle 22:00');
		expect(later).not.toContain('abbastanza affollata');
	});

	it('does not go on saying open once its closing time has passed', () => {
		expect(text('22:00', '21:40')).not.toContain('Aperta');
	});

	it('says nothing from an older listing alone', () => {
		expect(text('10:01', '10:01', null)).toContain('Aperta');
		expect(text('10:40', '10:01', null)).not.toContain('Aperta');
	});
});
