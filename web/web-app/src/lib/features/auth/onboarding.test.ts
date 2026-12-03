import { describe, expect, it, vi } from 'vitest';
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

	it('uses the streamlined sequence for AddAccount', () => {
		const flow = new OnboardingController('add_account');
		expect(flow.steps).toEqual(ADD_ACCOUNT_STEPS);
		expect(flow.step).toBe('esse3');
		expect(flow.trackedSteps).toEqual([
			'esse3',
			'career',
			'courses',
			'elearning',
			'elearning_courses',
			'optional_services'
		]);
		expect(flow.trackedIndex).toBe(0);
	});

	it('puts the career and the courses after Esse3, the e-learning courses after e-learning', () => {
		expect(FIRST_LAUNCH_STEPS).toEqual([
			'welcome',
			'theme',
			'esse3',
			'career',
			'courses',
			'elearning',
			'elearning_courses',
			'mensa',
			'affluences',
			'protection',
			'complete'
		]);
		for (const steps of [FIRST_LAUNCH_STEPS, ADD_ACCOUNT_STEPS]) {
			const after = (step: (typeof steps)[number]) => steps[steps.indexOf(step) + 1];
			expect(after('esse3')).toBe('career');
			expect(after('career')).toBe('courses');
			expect(after('courses')).toBe('elearning');
			expect(after('elearning')).toBe('elearning_courses');
		}
	});

	it('waits for a career before leaving the career step', () => {
		const flow = new OnboardingController('add_account');
		flow.jumpTo('career');
		flow.confirmCareer();
		expect(flow.step).toBe('career');

		flow.careerId = 700001;
		flow.confirmCareer();
		expect(flow.step).toBe('courses');
		flow.back();
		expect(flow.step).toBe('career');
	});

	it("starts loading a career's courses as soon as it is picked, once", () => {
		const flow = new OnboardingController('add_account');
		const load = vi.spyOn(flow, 'loadCourses').mockResolvedValue();
		flow.selectCareer(700001);
		expect(flow.careerId).toBe(700001);
		flow.selectCareer(700001);
		expect(load).toHaveBeenCalledTimes(1);
		flow.selectCareer(700002);
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('skips the e-learning courses when e-learning is not connected, both ways', () => {
		const flow = new OnboardingController('first_launch');
		flow.jumpTo('elearning');
		flow.next();
		expect(flow.step).toBe('mensa');
		flow.back();
		expect(flow.step).toBe('elearning');
	});

	it('skips the e-learning courses when no course is selected to look up', () => {
		const flow = new OnboardingController('add_account');
		flow.elearningStatus = 'connected';
		flow.jumpTo('elearning');
		expect(flow.courses.selection).toEqual([]);
		flow.next();
		expect(flow.step).toBe('optional_services');
		flow.back();
		expect(flow.step).toBe('elearning');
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
