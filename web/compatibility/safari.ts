import { setTimeout as delay } from 'node:timers/promises';
import { writeFileSync } from 'node:fs';
import { screen } from './device.ts';
import { RESULTS } from './report.ts';

// The Safari layout is a device preference. Use the actual Settings app on
// disposable, English-language simulators. A missing control must fail the target.
export async function setPhoneToolbar(
	session: WebdriverIO.Browser,
	version: number,
	layout: 'Top' | 'Bottom' | 'Compact'
) {
	async function select(labels: string[]) {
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
			const { width, height } = await session.getWindowRect();
			await session.execute('mobile: dragFromToForDuration', {
				fromX: width / 2,
				toX: width / 2,
				fromY: height * 0.78,
				toY: height * 0.22,
				duration: 0.35
			});
			await delay(450);
		}
		throw Error('Settings did not expose ' + labels.join(' / '));
	}
	try {
		await session.execute('mobile: launchApp', { bundleId: 'com.apple.Preferences' });
		await session.updateSettings({ defaultActiveApplication: 'com.apple.Preferences' });
		await delay(1600);
		if (version >= 18) {
			await select(['Apps']);
			// A virtualised app list can skip entries on a slow simulator.
			// Filter it with the native search field before selecting Safari.
			const fields = await session.$$('-ios predicate string:type == "XCUIElementTypeSearchField"');
			for (const field of fields) {
				if (!(await field.isDisplayed())) continue;
				await field.click();
				// A loaded simulator can repeat a key: "SafariGgggg".
				for (let tries = 0; tries < 4; tries++) {
					await field.clearValue();
					await field.setValue('Safari');
					await delay(1200);
					if ((await field.getAttribute('value')) === 'Safari') break;
				}
				break;
			}
		}
		await select(['Safari']);
		const option = version >= 26 ? layout : layout === 'Top' ? 'Single Tab' : 'Tab Bar';
		await select([option]);
		writeFileSync(RESULTS + '/safari-' + layout + '.png', await screen(true));
	} catch (error) {
		writeFileSync(RESULTS + '/settings-failure.png', await screen(true));
		writeFileSync(RESULTS + '/settings.xml', await session.getPageSource());
		throw error;
	} finally {
		await session.updateSettings({ defaultActiveApplication: 'auto' });
		await session.execute('mobile: launchApp', { bundleId: 'com.apple.mobilesafari' });
		await delay(700);
	}
}
