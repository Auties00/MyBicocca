// A lab: a free window, and the full one again after it.
import { execFileSync } from 'node:child_process';
import { area, scenario, start } from '../../context.ts';
start();
area(() => {
	scenario('lab5', async (_t, c) => {
		const d = c.device;
		const say = async (name: string) => {
			const v = await d.call('viewport', [], { again: true });
			const tasks = execFileSync('adb', ['shell', 'dumpsys', 'activity', 'activities'], { encoding: 'utf8' }).split('\n').filter((l) => /\* Task\{.*firefox/.test(l)).map((l) => /mode=\S+/.exec(l)?.[0]);
			console.log(`LAB ${name} | window ${v.innerWidth}x${v.innerHeight} | ${tasks.join(' ')}`);
		};
		await d.open(c.site.url('demo', '__ci/blank'));
		await say('at first');
		for (const n of [1, 2]) {
			await d.windowing!.set('freeform');
			await say(`free ${n}`);
			await d.windowing!.set('full');
			await d.open(c.site.url('demo', '__ci/blank'));
			await say(`full again ${n}`);
		}
	});
});
