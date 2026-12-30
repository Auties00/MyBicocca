import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prewarmRemoteMoodleBrowser } from '#lib/api/auth/moodleAuth.ts';
import { liveTransport } from '#lib/api/transport.ts';
import { OnboardingController, type OnboardingStep } from '#lib/features/auth/onboarding.svelte.ts';
import { requestMensaPasswordReset } from '#lib/features/mensa/passwordReset.ts';
import { CompassSignUpSession } from '#lib/features/mensa/signUp.ts';
import { releasesQuery } from '#lib/features/settings/releases/query.svelte.ts';

/*
 * Nothing the demo does may reach a service, through the relay either: the fixtures answer. What a
 * page asks past them fails its test here, whatever the address.
 */

vi.mock('#lib/data/idb.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/data/idb.ts')>()),
	idbVolatile: async () => false
}));

const EMAIL = 'm.rossi@campus.unimib.it';
const asked: string[] = [];

beforeEach(() => {
	asked.length = 0;
	vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
		asked.push(input instanceof Request ? input.url : String(input));
		return new Response('<!doctype html><p>Accedi</p>');
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	expect(asked).toEqual([]);
});

function onboardingAt(step: OnboardingStep): OnboardingController {
	const flow = new OnboardingController('first_launch');
	for (let left = flow.steps.length; flow.step !== step && left > 0; left--) flow.next();
	expect(flow.step).toBe(step);
	return flow;
}

it('links the canteen at the first start, and changes the temporary password', async () => {
	const flow = onboardingAt('mensa');
	await requestMensaPasswordReset(EMAIL);
	expect(await flow.submitMensa(EMAIL, 'demo')).toBe(true);
	expect(flow.mensaTemporaryPassword).toBe(true);
	expect(await flow.changeMensaPassword('Un4-nuova-password')).toBe(true);
});

it('links the library at the first start', async () => {
	const flow = onboardingAt('affluences');
	flow.affluencesEmail = EMAIL;
	await flow.checkAffluencesBookings();
	expect(flow.affluencesBookings).toBe('link_sent');
	expect(await flow.sendAffluencesLink(EMAIL)).toBe(true);
	await flow.verifyAffluencesLink();
	expect(flow.affluencesError).toBeNull();
});

it('links CoffeecApp at the first start', async () => {
	const flow = onboardingAt('coffeecapp');
	flow.coffeecAppPhone = '333 000 0000';
	flow.coffeecAppPassword = 'demo';
	expect(await flow.submitCoffeecApp()).toBe(true);
});

it('signs up at the canteen, and lists the releases', async () => {
	const signUp = new CompassSignUpSession();
	await signUp.start();
	expect(await signUp.captchaUrl()).toMatch(/^blob:/);
	expect(await signUp.checkEmail(EMAIL)).not.toBeNull();
	expect(await releasesQuery().load()).not.toHaveLength(0);
});

it('sends nothing where a page asks a service past the fixtures', async () => {
	for (const host of [
		's3w.si.unimib.it',
		'elearning.unimib.it',
		'unibicocca.compasscloud.it',
		'reservation.affluences.com',
		'example.com'
	]) {
		await expect(liveTransport.fetch()(`https://${host}/`)).rejects.toThrow('The demo asks no');
	}
	await expect(liveTransport.health('esse3')).rejects.toThrow('The demo asks no');
	await expect(liveTransport.autologin({} as never)).rejects.toThrow('The demo asks no');
	vi.stubGlobal('window', { location: { origin: 'https://app.test' } });
	prewarmRemoteMoodleBrowser();
});
