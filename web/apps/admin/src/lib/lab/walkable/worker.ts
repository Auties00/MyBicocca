import { rasterise, type FloorPlan, type Walkable } from './rasterise.ts';

export interface Job {
	n: number;
	plan: FloorPlan;
}

export interface Done {
	n: number;
	walkable: Walkable;
}

self.addEventListener('message', (event: MessageEvent<Job>) => {
	const { n, plan } = event.data;
	self.postMessage({ n, walkable: rasterise(plan) } satisfies Done);
});
