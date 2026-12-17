import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import sirv from 'sirv';
export const catalog = JSON.parse(
	readFileSync('../web-app/tools/screenshots/screenshots.json', 'utf8')
);
export const routes = [...new Set(catalog.shots.map((s) => s.route))];
export async function serve() {
	const servers = [];
	async function host(folder) {
		const server = createServer(
			sirv('../web-app/' + folder, { single: true, dev: true, dotfiles: true })
		);
		server.listen(0, '127.0.0.1');
		await once(server, 'listening');
		servers.push(server);
		return server.address().port;
	}
	const prod = await host('build'),
		demo = await host('build-demo');
	return {
		prod,
		demo,
		close() {
			for (const s of servers) {
				s.close();
				s.closeAllConnections();
			}
		}
	};
}
export const url = (port, route) => 'http://127.0.0.1:' + port + '/' + route;
