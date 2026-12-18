import { setTimeout as delay } from 'node:timers/promises';
import { writeFileSync } from 'node:fs';
import { screen } from './device.js';

// The Safari layout is a device preference. Use the actual Settings app on
// disposable, English-language simulators. A missing control must fail the target.
export async function setPhoneToolbar(session, version, layout) {
	const web = await session.getContext();
	await session.switchContext('NATIVE_APP');
	async function select(labels) {
		const predicate = labels
			.map((label) => "label == '" + label + "' OR name == '" + label + "'")
			.join(' OR ');
		for (let tries = 0; tries < 18; tries++) {
			const matches = await session.$$('-ios predicate string:' + predicate);
			for (const match of matches) {
				if (!(await match.isDisplayed())) continue;
				await match.click();
				await delay(700);
				return;
			}
			await session.execute('mobile: swipe', { direction: 'up', velocity: 1150 });
			await delay(450);
		}
		throw Error('Settings did not expose ' + labels.join(' / '));
	}
	try {
		await session.execute('mobile: launchApp', { bundleId: 'com.apple.Preferences' });
		await delay(1200);
		if (version >= 18) await select(['Apps']);
		await select(['Safari']);
		const option = version >= 26 ? layout : layout === 'Top' ? 'Single Tab' : 'Tab Bar';
		await select([option]);
		writeFileSync('results/safari-' + layout + '.png', screen(true));
	} catch (error) {
		writeFileSync('results/settings-failure.png', screen(true));
		throw error;
	} finally {
		await session.execute('mobile: activateApp', { bundleId: 'com.apple.mobilesafari' });
		await delay(700);
		await session.switchContext(web);
	}
}
