import { SvelteMap } from 'svelte/reactivity';
import { Doubts, type Doubt } from '#lib/data/doubts.svelte.ts';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import type { Booking, ExamCall } from './model.ts';

/**
 * This visit's bookings and cancellations, kept so the page that made one can report it in place:
 * once the lists reload, a booked call leaves the bookable ones and a cancelled booking leaves the
 * bookings, so neither could be shown from the lists alone.
 */
class Outcomes {
	readonly #booked = new SvelteMap<string, ExamCall>();
	readonly #cancelled = new SvelteMap<string, Booking>();
	/** Cancellations that got no answer. */
	readonly #doubts = new Doubts<Booking>();

	#id(scope: CareerScope, slug: string): string {
		return `${scope.account.id}/${scope.career.id}/${slug}`;
	}

	booked(scope: CareerScope, slug: string): ExamCall | undefined {
		return this.#booked.get(this.#id(scope, slug));
	}

	cancelled(scope: CareerScope, slug: string): Booking | undefined {
		return this.#cancelled.get(this.#id(scope, slug));
	}

	doubt(scope: CareerScope, slug: string): Doubt<Booking> | undefined {
		return this.#doubts.of(this.#id(scope, slug));
	}

	/** Esse3 had `booking` as it was asked to cancel it: an earlier one of its call is over. */
	markDoubted(scope: CareerScope, booking: Booking): void {
		this.#cancelled.delete(this.#id(scope, booking.slug));
		this.#doubts.raise(this.#id(scope, booking.slug), booking);
	}

	/** Says so on the booking's page, or no longer. */
	sayDoubt(scope: CareerScope, slug: string, closed: boolean): void {
		this.#doubts.say(this.#id(scope, slug), closed);
	}

	/** Esse3 still had the booking when it was read since: it can be cancelled again. */
	clearDoubt(scope: CareerScope, slug: string): void {
		this.#doubts.clear(this.#id(scope, slug));
	}

	markBooked(scope: CareerScope, call: ExamCall): void {
		this.clearDoubt(scope, call.slug);
		this.#cancelled.delete(this.#id(scope, call.slug));
		this.#booked.set(this.#id(scope, call.slug), call);
	}

	markCancelled(scope: CareerScope, booking: Booking): void {
		this.clearDoubt(scope, booking.slug);
		this.#booked.delete(this.#id(scope, booking.slug));
		this.#cancelled.set(this.#id(scope, booking.slug), booking);
	}
}

export const outcomes = new Outcomes();
