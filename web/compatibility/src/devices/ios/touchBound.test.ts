import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeath, ranAgainFor } from '../../suite/context.ts';
import { DeviceDied, DeviceFault, isDeviceFault, SimulatorStill } from '../device.ts';
import { askStill, bounded, noAnswer, touchBounded, touchOf, wdaProcesses, type StillAnswer } from './touchBound.ts';

const silent: StillAnswer = { silent: true };
const askSilent = async () => silent;

test("XCUITest's touches are told from the driver's other commands", () => {
	assert.equal(touchOf('execute', ['mobile: dragFromToWithVelocity', {}]), 'mobile: dragFromToWithVelocity');
	assert.equal(touchOf('execute', ['mobile: tap', {}]), 'mobile: tap');
	assert.equal(touchOf('execute', ['mobile: dragFromToForDuration', {}]), 'mobile: dragFromToForDuration');
	assert.equal(touchOf('elementClick', ['id']), 'a tap on an element');
	// Not touches: the page's scripts, the system's own buttons and apps, reading the tree.
	assert.equal(touchOf('execute', ['return 1']), undefined);
	assert.equal(touchOf('execute', ['mobile: activateApp', {}]), undefined);
	assert.equal(touchOf('execute', ['mobile: deviceScreenInfo']), undefined);
	assert.equal(touchOf('findElements', ['-ios predicate string', 'x']), undefined);
});

test('the border: the simulator stood still only when its own screenshot did not answer either', () => {
	const still = noAnswer('mobile: dragFromToWithVelocity', 60_000, silent);
	assert.ok(still instanceof DeviceDied && isDeath(still), 'the browser is started again at once');
	assert.ok(still.cause instanceof SimulatorStill);
	assert.equal((still.cause as SimulatorStill).stillFor, 80);
	assert.match(still.message, /^mobile: dragFromToWithVelocity: XCTest gave no answer in 60 s, nor the simulator's own screenshot in 20 s: the simulator stood still/);
	// The screenshot came, however slowly within its time: the browser or WebDriverAgent hung (Safari's
	// own process hanging is one): a failure of the device side, never a stall.
	for (const answer of [{ answered: 300 }, { answered: 19_900 }] as StillAnswer[]) {
		const hung = noAnswer('mobile: tap', 60_000, answer);
		assert.ok(hung instanceof DeviceDied && isDeviceFault(hung));
		assert.ok(!(hung.cause instanceof SimulatorStill), JSON.stringify(answer));
		assert.match(hung.message, /the browser or WebDriverAgent hung, not the simulator/);
	}
	// Not told: a failure, as the browser's.
	const unclear = noAnswer('mobile: tap', 60_000, { unclear: 'simctl: Invalid device' });
	assert.ok(!(unclear.cause instanceof SimulatorStill));
	assert.match(unclear.message, /could not be told \(simctl: Invalid device\): taken as the browser's/);
});

test("the simulator's own screenshot: silent past its time, answered within it, unclear when it fails", async () => {
	assert.deepEqual(await askStill(() => new Promise(() => {}), 20), { silent: true });
	const answered = await askStill(() => new Promise((done) => setTimeout(done, 5)), 1000);
	assert.ok('answered' in answered && answered.answered < 1000);
	assert.deepEqual(await askStill(() => Promise.reject(Error('simctl: Invalid device: X\nmore')), 1000), { unclear: 'simctl: Invalid device: X' });
});

test('a touch with no answer in its time is a dead device whose cause is what the simulator said; never a press made', async () => {
	const error = await bounded('mobile: dragFromToWithVelocity', new Promise<string>(() => {}), askSilent, 20).then(
		() => assert.fail('a touch that never answered passed'),
		(e: unknown) => e
	);
	assert.ok(error instanceof DeviceDied && (error as Error).cause instanceof SimulatorStill);
	// A question that throws is no stall.
	const thrown = await bounded('mobile: tap', new Promise<string>(() => {}), () => Promise.reject(Error('no simctl')), 20).catch((e: unknown) => e);
	assert.ok(thrown instanceof DeviceDied && (thrown as Error).cause instanceof DeviceFault && !((thrown as Error).cause instanceof SimulatorStill));
	// One that answers in time is as it was, and its late error after the bound goes nowhere.
	assert.equal(await bounded('mobile: tap', Promise.resolve('ok'), askSilent, 1000), 'ok');
	let late!: (e: Error) => void;
	const failsLate = new Promise<never>((_, reject) => (late = reject));
	await assert.rejects(bounded('mobile: tap', failsLate, askSilent, 10), DeviceDied);
	late(Error('the session was ended'));
	await new Promise((done) => setTimeout(done, 10));
});

test("the driver's touches are bounded, its other commands not", async () => {
	const calls: string[] = [];
	const driver = {
		execute: (script: string, _args?: unknown) => (calls.push(script), new Promise(() => {})),
		elementClick: () => new Promise(() => {}),
		getContexts: () => Promise.resolve(['NATIVE_APP'])
	};
	const bound = touchBounded(driver, askSilent, 20);
	await assert.rejects(bound.execute('mobile: tap') as Promise<unknown>, DeviceDied);
	await assert.rejects(bound.elementClick() as Promise<unknown>, DeviceDied);
	assert.deepEqual(await bound.getContexts(), ['NATIVE_APP']);
	// A page's script waits as long as its own time says: not cut at the touch's bound.
	const script = bound.execute('return 1') as Promise<unknown>;
	const first = await Promise.race([script.then(() => 'answered', () => 'failed'), new Promise((done) => setTimeout(() => done('still waiting'), 60))]);
	assert.equal(first, 'still waiting');
	assert.deepEqual(calls, ['mobile: tap', 'return 1']);
	// A press held on purpose has its own time besides: 0.05 s held, bounded at 20 + 50 ms.
	const begun = Date.now();
	await assert.rejects(bound.execute('mobile: dragFromToForDuration', { duration: 0.05 }) as Promise<unknown>, DeviceDied);
	assert.ok(Date.now() - begun >= 65, 'the hold counted');
});

test('only a stall on iOS, by its class, runs once more: once per scenario, three times per job', () => {
	const still = noAnswer('mobile: tap', 60_000, silent);
	assert.deepEqual(ranAgainFor(still, 'ios', 1, 0), { stillFor: 80 });
	assert.deepEqual(ranAgainFor(still, 'ios', 1, 2), { stillFor: 80 });
	assert.match((ranAgainFor(still, 'ios', 1, 3) as { refused: string }).refused, /fourth scenario of this job: only 3 run once more/);
	assert.match((ranAgainFor(still, 'ios', 2, 0) as { refused: string }).refused, /stood still again in the scenario run once more/);
	assert.equal(ranAgainFor(still, 'android', 1, 0), undefined);
	assert.equal(ranAgainFor(still, 'desktop', 1, 0), undefined);
	// The browser hung while the simulator answered; a fault of the device side; a scenario over its time; words alone.
	assert.equal(ranAgainFor(noAnswer('mobile: tap', 60_000, { answered: 400 }), 'ios', 1, 0), undefined);
	assert.equal(ranAgainFor(new DeviceFault('Safari\'s page menu shows no Page Zoom'), 'ios', 1, 0), undefined);
	assert.equal(ranAgainFor(Object.assign(Error('The scenario took longer than 15 minutes: it was given up'), { name: 'GivenUp' }), 'ios', 1, 0), undefined);
	assert.equal(ranAgainFor(Error('ran again: the simulator stood still for 80 s'), 'ios', 1, 0), undefined);
	const named = Object.assign(Error('mobile: tap: XCTest gave no answer'), { name: 'SimulatorStill', stillFor: 80 });
	assert.equal(ranAgainFor(named, 'ios', 1, 0), undefined, 'by its class, not its name');
});

test("the WebDriverAgent of this simulator is found among the machine's processes, another simulator's not", () => {
	const udid = '0A55F23A-5A34-48E1-BF31-1ACA7A089FF1';
	const ps = [
		'  9271 /Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild test-without-building -xctestrun /tmp/wda/WebDriverAgentRunner.xctestrun -destination id=0A55F23A-5A34-48E1-BF31-1ACA7A089FF1 IPHONEOS_DEPLOYMENT_TARGET=15.0',
		'  9300 /Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild test-without-building -destination id=11111111-2222-3333-4444-555555555555',
		' 13540 /Library/Developer/CoreSimulator/Volumes/iOS_23A/Library/MobileSafari.app/MobileSafari',
		'  9934 /Users/runner/Library/Developer/CoreSimulator/Devices/0A55F23A-5A34-48E1-BF31-1ACA7A089FF1/data/Containers/Bundle/Application/X/WebDriverAgentRunner-Runner.app/WebDriverAgentRunner-Runner',
		'  9935 /Users/runner/Library/Developer/CoreSimulator/Devices/0A55F23A-5A34-48E1-BF31-1ACA7A089FF1/data/Containers/Bundle/Application/Y/MobileSafari',
		''
	].join('\n');
	assert.deepEqual(wdaProcesses(ps, udid), [9271, 9934]);
	assert.deepEqual(wdaProcesses('', udid), []);
});
