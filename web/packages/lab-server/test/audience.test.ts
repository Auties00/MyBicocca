import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { Elsewhere } from '../dev/elsewhere.ts';
import { apart, audienceOf, expressionFor, isVersionName, within } from '../src/audience.ts';
import type { Announced, Audience, Deed, OpenAnnouncement } from '../src/protocol.ts';
import { aim, aimsIn, unaim, type Rec } from '../src/settings.ts';
import { EDITOR, PHONES, Server } from './server.ts';

/** The one in dev/elsewhere.ts. */
const APP = '1:1234567890:android:0123456789abcdef';
const APPS = [APP];
const OLD = '1.0.0-nightly.7';

const text = (id: string, show = true) =>
	JSON.stringify({ show, id, title: `Title ${id}`, message: `Text ${id}` });
const value = (id: string, show = true) => ({ value: text(id, show) });
const condition = (name: string, expression: string, tagColor = 'BLUE') => ({
	name,
	expression,
	tagColor
});
const NIGHTLY = condition('Nightly', `app.id == '${APP}' && app.version.contains(['nightly'])`);
const RELEASE = condition('Release', `app.id == '${APP}' && app.version.notContains(['nightly'])`);
const EXACT = condition('Old one', `app.id == '${APP}' && app.version.exactlyMatches(['${OLD}'])`);
const HALF = condition('Half', "app.id == 'x' && percent('seed') <= 50");

/** As the project has it: nothing for everyone, one that is live for a single old version. */
const settings = () => ({
	conditions: [NIGHTLY, RELEASE, EXACT],
	parameters: {
		min_version: {
			defaultValue: { value: '3' },
			description: 'Ünï \u2028 code',
			valueType: 'NUMBER'
		}
	},
	parameterGroups: {
		Active: {
			description: 'Read by the app',
			parameters: {
				admin_announcement: {
					defaultValue: { useInAppDefault: true },
					conditionalValues: { 'Old one': value('old') },
					description: 'What the app shows',
					valueType: 'JSON'
				}
			}
		},
		Archived: {
			parameters: {
				admin_announcement1: {
					defaultValue: { useInAppDefault: true },
					conditionalValues: { Nightly: value('a1'), 'Old one': value('a2', false) },
					valueType: 'JSON'
				},
				admin_announcement2: {
					defaultValue: value('a3', false),
					conditionalValues: { Release: value('a4') },
					valueType: 'JSON'
				}
			}
		}
	}
});
type Settings = ReturnType<typeof settings>;
type Parameter = { defaultValue?: Rec; conditionalValues?: Record<string, Rec> };

const ours = (of: Rec) =>
	(of as Settings).parameterGroups.Active.parameters.admin_announcement as Parameter;
const order = (of: Rec) => (of.conditions as { name: string }[]).map((c) => c.name);

/** What Firebase gives to a phone with this version. */
function given(of: Rec, app: string, key = 'admin_announcement'): unknown {
	const all = [of, ...Object.values((of.parameterGroups ?? {}) as Record<string, Rec>)];
	const parameter = all.map((g) => (g.parameters as Record<string, Parameter>)[key]).find(Boolean);
	const holds = (expression: string) =>
		expression === `app.id == '${APP}' && app.version.exactlyMatches(['${app}'])` ||
		(expression.endsWith(".contains(['nightly'])") && app.includes('nightly')) ||
		(expression.endsWith(".notContains(['nightly'])") && !app.includes('nightly'));
	for (const { name, expression } of of.conditions as (typeof NIGHTLY)[])
		if (holds(expression) && parameter?.conditionalValues?.[name])
			return parameter.conditionalValues[name];
	return parameter?.defaultValue;
}

describe('conditions', () => {
	test('they are told by what they say, not by their name', () => {
		for (const [expression, audience] of [
			[NIGHTLY.expression, 'nightly'],
			[RELEASE.expression, 'release'],
			[EXACT.expression, OLD],
			[`(app.version.contains(["nightly"]))  &&  (app.id == "${APP}")`, 'nightly'],
			[`app.id=='${APP}' && app.version.contains([ 'nightly' ])`, 'nightly'],
			[HALF.expression, null],
			["app.version.contains(['nightly'])", null],
			["app.id == '1:9:ios:9' && app.version.contains(['nightly'])", null],
			[`${NIGHTLY.expression} && percent('seed') <= 10`, null],
			[`app.id == '${APP}' || app.version.contains(['nightly'])`, null],
			[`app.id == '${APP}' && app.version.contains(['beta'])`, null],
			[`app.id == '${APP}' && app.version.exactlyMatches(['1.0.0', '1.0.1'])`, null],
			[`app.id == '${APP}' && app.version.matches(['nightly'])`, null],
			['', null]
		] as const)
			expect([expression, audienceOf(expression, APPS)]).toEqual([expression, audience]);
		for (const to of ['nightly', 'release', '1.2.0'] as const)
			expect(audienceOf(expressionFor(to, APP), APPS)).toBe(to);
	});

	test('only a real version name gets into one', () => {
		for (const name of ['1.0', '0.0.6', '0.0.6-nightly.284', '1.2.0-dev', '10.20.30.40'])
			expect(isVersionName(name)).toBe(true);
		for (const name of [
			"1.0']) || true",
			'1',
			'v1.0',
			'1.0 ',
			'1.0-',
			'1.0\n',
			'',
			'nightly',
			null
		])
			expect(isVersionName(name)).toBe(false);
		expect(isVersionName(`1.0-${'x'.repeat(40)}`)).toBe(false);
	});

	test('a version is among its own kind only', () => {
		expect(within(OLD, 'nightly')).toBe(true);
		expect(within(OLD, 'release')).toBe(false);
		expect(within('1.0.0', 'release')).toBe(true);
		expect(within('nightly', 'everyone')).toBe(true);
		expect(apart('nightly', 'release')).toBe(true);
		expect(apart(OLD, 'release')).toBe(true);
		expect(apart(OLD, 'nightly')).toBe(false);
	});
});

describe('changing one audience', () => {
	test('for everyone, all else goes back as it was, from an app default on', () => {
		const [before, after] = [settings(), settings()];
		aim(after, APPS, 'everyone', text('new'));
		ours(before).defaultValue = value('new');
		expect(JSON.stringify(after)).toBe(JSON.stringify(before));
	});

	test('several are live at once, each for its own', () => {
		const all: Rec = settings();
		for (const to of ['everyone', 'nightly', 'release', '1.0.2'] as const)
			aim(all, APPS, to, text(to));
		expect(given(all, OLD)).toEqual(value('old'));
		expect(given(all, '1.1.0-nightly.1')).toEqual(value('nightly'));
		expect(given(all, '1.0.2')).toEqual(value('1.0.2'));
		expect(given(all, '1.1.0')).toEqual(value('release'));
		// Conditions that were there are used again, and only what was missing is new.
		expect(order(all).toSorted()).toEqual(['Nightly', 'Old one', 'Release', 'Version 1.0.2']);
		expect((all as Settings).conditions.find((c) => c.name === 'Old one')).toEqual(EXACT);
	});

	test('a version comes before the channel that would hide it, whichever was there first', () => {
		const later: Rec = settings();
		aim(later, APPS, 'nightly', text('n'));
		expect(order(later)).toEqual(['Old one', 'Nightly', 'Release']);
		expect(given(later, OLD)).toEqual(value('old'));

		const first: Rec = settings();
		ours(first).conditionalValues = { Nightly: value('n') };
		aim(first, APPS, OLD, text('v'));
		expect(order(first)).toEqual(['Old one', 'Nightly', 'Release']);
		expect(given(first, OLD)).toEqual(value('v'));
	});

	test('nothing moves while nothing is in the way', () => {
		const all: Rec = settings();
		aim(all, APPS, OLD, text('v'));
		aim(all, APPS, 'release', text('r'));
		aim(all, APPS, 'everyone', text('e'));
		unaim(all, APPS, OLD);
		expect(order(all)).toEqual(['Nightly', 'Release', 'Old one']);
	});

	describe('moving a condition never changes another live setting', () => {
		const withOther = (conditionalValues: Record<string, Rec>, group?: string): Rec => {
			const all: Rec = settings();
			const other = { defaultValue: { value: 'd' }, conditionalValues };
			if (group) (all.parameterGroups as Rec)[group] = { parameters: { other } };
			else (all.parameters as Rec).other = other;
			return all;
		};
		const clash = { Nightly: { value: 'n' }, 'Old one': { value: 'o' } };

		test('it is refused, with what to do instead, and then that works', () => {
			for (const group of [undefined, 'Active2']) {
				const all = withOther(clash, group);
				expect(() => aim(all, APPS, 'nightly', text('n'))).toThrow(
					/“Old one” has to come before “Nightly”.*“other”.*add another condition for version 1\.0\.0-nightly\.7 above “Nightly”/
				);
			}
			const all = withOther(clash);
			(all.conditions as unknown[]).unshift({ ...EXACT, name: 'By hand' });
			const other = given(all, OLD, 'other');
			aim(all, APPS, 'nightly', text('n'));
			expect(ours(all).conditionalValues).toEqual({
				'By hand': value('old'),
				Nightly: value('n')
			});
			expect(given(all, OLD)).toEqual(value('old'));
			expect(given(all, '1.1.0-nightly.1')).toEqual(value('n'));
			expect(given(all, OLD, 'other')).toEqual(other);
			aim(all, APPS, OLD, text('v'));
			expect(given(all, OLD)).toEqual(value('v'));
		});

		test('it goes ahead where that makes no difference', () => {
			for (const all of [
				withOther({ 'Old one': { value: 'o' } }),
				withOther({ Nightly: { value: 'same' }, 'Old one': { value: 'same' } }),
				// No phone is both.
				withOther({ Release: { value: 'r' }, 'Old one': { value: 'o' } }),
				withOther(clash, 'Archived')
			]) {
				const before = ['1.0.0', OLD, '1.1.0-nightly.1'].map((app) =>
					given(all, app, 'min_version')
				);
				const other = given(all, OLD, 'other');
				aim(all, APPS, 'nightly', text('n'));
				expect(order(all)[0]).toBe('Old one');
				expect(
					['1.0.0', OLD, '1.1.0-nightly.1'].map((app) => given(all, app, 'min_version'))
				).toEqual(before);
				if (!(all.parameterGroups as Rec).Archived || (all.parameters as Rec).other)
					expect(given(all, OLD, 'other')).toEqual(other);
			}
		});

		test('one that nobody can read counts as in the way', () => {
			const all = withOther({ Half: { value: 'h' }, 'Old one': { value: 'o' } });
			all.conditions = [NIGHTLY, HALF, RELEASE, EXACT];
			expect(() => aim(all, APPS, 'nightly', text('n'))).toThrow(/“other”/);
		});
	});

	test('stopping one takes its value away, so its phones see the one for everyone', () => {
		const all: Rec = settings();
		aim(all, APPS, 'everyone', text('e'));
		aim(all, APPS, 'nightly', text('n'));
		expect(unaim(all, APPS, 'nightly')).toBe(true);
		expect(given(all, '1.1.0-nightly.1')).toEqual(value('e'));
		expect(unaim(all, APPS, OLD)).toBe(true);
		expect(given(all, OLD)).toEqual(value('e'));
		expect(ours(all)).not.toHaveProperty('conditionalValues');
		expect(unaim(all, APPS, OLD)).toBe(false);
		// The archive still uses them.
		expect(order(all).toSorted()).toEqual(['Nightly', 'Old one', 'Release']);
	});

	test('a second condition for the same phones never brings an older text back', () => {
		const all: Rec = settings();
		all.conditions = [NIGHTLY, RELEASE, EXACT, { ...EXACT, name: 'Again' }];
		ours(all).conditionalValues = { Again: value('x'), 'Old one': value('y') };
		expect(aimsIn(all, APPS).map((a) => a.condition?.name)).toEqual([undefined, 'Old one']);
		aim(all, APPS, OLD, text('z'));
		expect(ours(all).conditionalValues).toEqual({ 'Old one': value('z') });
	});

	test('new conditions get a name of their own, and nothing is lost when there was nothing', () => {
		const all: Rec = { conditions: [{ ...HALF, name: 'Nightly' }] };
		aim(all, APPS, 'nightly', text('n'));
		expect(order(all)).toEqual(['Nightly', 'Nightly (2)']);
		const empty: Rec = {};
		aim(empty, APPS, '1.0.2', text('v'));
		expect(empty).toEqual({
			conditions: [{ name: 'Version 1.0.2', expression: expressionFor('1.0.2', APP) }],
			parameters: {
				admin_announcement: {
					defaultValue: { useInAppDefault: true },
					conditionalValues: { 'Version 1.0.2': value('v') },
					valueType: 'JSON'
				}
			}
		});
		expect(() => aim({}, [], 'nightly', text('n'))).toThrow(/no Android app/);
	});
});

describe('on the server', () => {
	let others: Elsewhere;
	let server: Server;
	beforeEach(async () => {
		others = new Elsewhere([], []);
		others.settings = settings();
		server = await Server.start(others.bindings, undefined, others);
	});
	afterEach(() => server.stop());

	const look = async () =>
		(await (await server.as(EDITOR, 'GET', '/lab/api/announcements')).json()) as Announced;
	async function change(to: Audience, body: Rec = {}, status = 200) {
		const { version } = await look();
		const response = await server.as(EDITOR, 'PUT', '/lab/api/announcements', {
			...{ version, to, shown: true, again: true, title: `For ${to}`, html: '<p>Hi</p>' },
			...body
		});
		expect(response.status).toBe(status);
		return (await response.json()) as Announced & { error?: string };
	}

	test('one that only some phones see is told, though there is none for everyone', async () => {
		const { everyone, others: some } = await look();
		expect(everyone).toMatchObject({ announcement: null, picked: false });
		expect(some).toEqual([
			{
				to: OLD,
				condition: { name: 'Old one', expression: EXACT.expression },
				announcement: {
					...{ id: 'old', title: 'Title old', message: 'Text old' },
					...{ html: '<p>Text old</p>', shown: true }
				},
				picked: false,
				behind: null
			}
		]);
	});

	test('conditions that only Firebase knows are shown as they are, and stay', async () => {
		const all = settings();
		(all.conditions as unknown[]).unshift(HALF);
		const values = ours(all).conditionalValues!;
		values.Half = value('half');
		values.Nightly = { rolloutValue: { rolloutId: 'r', value: 'x', percent: 5 } };
		others.settings = all;
		const { others: some } = await look();
		expect(some).toMatchObject([
			{ to: null, condition: { name: 'Half', expression: HALF.expression }, picked: false },
			{ to: 'nightly', picked: true, announcement: null },
			{ to: OLD, behind: 'Nightly' }
		]);
		expect(some[0].announcement?.title).toBe('Title half');
		expect((await change('nightly', {}, 422)).error).toMatch(/an experiment or a rollout/);
		await change('release');
		await change('everyone');
		expect(ours(others.settings).conditionalValues).toMatchObject({
			Half: value('half'),
			Nightly: values.Nightly
		});
	});

	test('each is changed and stopped alone, and the log says for whom', async () => {
		await change('everyone');
		await change('nightly');
		const corrected = await change('nightly', { again: false, title: 'Better' });
		const nightly = corrected.others.find((o) => o.to === 'nightly')!;
		expect(nightly.announcement).toMatchObject({ title: 'Better', shown: true });
		await change('nightly', { shown: false });
		await change(OLD, { shown: false });
		await change(OLD, { shown: false }, 409);
		const { everyone, others: some } = await look();
		expect(everyone.announcement).toMatchObject({ title: 'For everyone', shown: true });
		expect(some).toEqual([]);

		const deeds = (await (await server.as(EDITOR, 'GET', '/lab/api/deeds')).json()) as Deed[];
		expect(deeds.map((d) => [d.what, d.to, d.detail])).toEqual([
			['ended-announcement', 'Title old', OLD],
			['ended-announcement', 'Better', 'nightly'],
			['changed-announcement', 'Better', 'nightly'],
			['announced', 'For nightly', 'nightly'],
			['announced', 'For everyone', 'everyone']
		]);
	});

	test('the web app hears only of the one for everyone', async () => {
		const open = async () =>
			((await (await server.raw(`${PHONES}/announcement`)).json()) as OpenAnnouncement)
				.announcement;
		expect(await open()).toBeNull();
		await change('release');
		expect(await open()).toBeNull();
		await change('everyone');
		expect((await open())?.title).toBe('For everyone');
		await change('everyone', { shown: false });
		expect(await open()).toBeNull();
	});

	test('a move that would change another setting is refused, and nothing is sent', async () => {
		const all: Rec = settings();
		(all.parameters as Rec).other = {
			conditionalValues: { Nightly: { value: 'n' }, 'Old one': { value: 'o' } }
		};
		others.settings = all;
		const before = JSON.stringify(all);
		expect((await change('nightly', {}, 422)).error).toMatch(/In Firebase, add another condition/);
		expect(JSON.stringify(others.settings)).toBe(before);
		expect(others.changes).toBe(41);
	});
});
