import { describe, expect, it } from 'vitest';
import {
	ADD_ACCOUNT_STEPS,
	FIRST_LAUNCH_STEPS,
	OnboardingController,
	isValidUniversityEmail
} from './onboarding.svelte.ts';

describe('isValidUniversityEmail', () => {
	it('accepts bare university usernames and valid email addresses', () => {
		expect(isValidUniversityEmail('m.rossi')).toBe(true);
		expect(isValidUniversityEmail('m.rossi@campus.unimib.it')).toBe(true);
		expect(isValidUniversityEmail('prof.name@unimib.it')).toBe(true);
	});

	it('rejects blanks, whitespace, and malformed domains', () => {
		expect(isValidUniversityEmail('')).toBe(false);
		expect(isValidUniversityEmail('   ')).toBe(false);
		expect(isValidUniversityEmail('m.rossi @campus.unimib.it')).toBe(false);
		expect(isValidUniversityEmail('m.rossi@localhost')).toBe(false);
		expect(isValidUniversityEmail('@campus.unimib.it')).toBe(false);
		expect(isValidUniversityEmail('m.rossi@campus.')).toBe(false);
	});
});

describe('OnboardingController', () => {
	it('follows the FirstLaunch step order and tracks progress excluding Welcome', () => {
		const flow = new OnboardingController('first_launch');
		expect(flow.steps).toEqual(FIRST_LAUNCH_STEPS);
		expect(FIRST_LAUNCH_STEPS.indexOf('mensa')).toBeLessThan(
			FIRST_LAUNCH_STEPS.indexOf('affluences')
		);
		expect(flow.step).toBe('welcome');
		expect(flow.trackedIndex).toBe(-1);
		expect(flow.canGoBack).toBe(false);

		flow.next();
		expect(flow.step).toBe('theme');
		expect(flow.trackedIndex).toBe(0);
		expect(flow.canGoBack).toBe(true);
		expect(flow.segmentFill(0)).toBe(1);
		expect(flow.segmentFill(1)).toBe(0);
	});

	it('uses the streamlined 3-step sequence for AddAccount', () => {
		const flow = new OnboardingController('add_account');
		expect(flow.steps).toEqual(ADD_ACCOUNT_STEPS);
		expect(flow.step).toBe('esse3');
		expect(flow.trackedSteps).toEqual(['esse3', 'elearning', 'optional_services']);
		expect(flow.trackedIndex).toBe(0);
	});

	it('handles sub-stage navigation and fractional progress inside AccountProtection', () => {
		const flow = new OnboardingController('first_launch');
		flow.jumpTo('protection');
		const protIdx = flow.trackedIndex;
		expect(flow.protectionStage).toBe('ask_lock');
		expect(flow.segmentFill(protIdx)).toBe(0.5);

		flow.confirmPin('1234');
		expect(flow.protectionStage).toBe('ask_timeout');
		expect(flow.protectionEnabled).toBe(true);
		expect(flow.segmentFill(protIdx)).toBe(1);

		// Back inside AskTimeout returns to AskLock instead of leaving Protection.
		flow.back();
		expect(flow.step).toBe('protection');
		expect(flow.protectionStage).toBe('ask_lock');

		// Skipping advances directly to Complete.
		flow.skipProtection();
		expect(flow.step).toBe('complete');
		expect(flow.protectionEnabled).toBe(false);
	});
});
