/** The part of the static assets' binding (`ASSETS` in `wrangler.jsonc`) the Worker uses. */
export interface Assets {
	fetch(request: Request): Promise<Response>;
}

/** The folders that hold files only: an address under them is never a page. */
const FILES = ['/_app/', '/map-assets/', '/.well-known/'];

/**
 * The answer to an address no static asset has: the app's page where one can be, else a 404. A page
 * in a missing file's place would be kept as that file, for as long as `_headers` allows its address.
 */
export async function missingAsset(request: Request, assets: Assets): Promise<Response> {
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
	}
	if (!isPage(request)) {
		return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
	}
	const headers = new Headers();
	const known = request.headers.get('if-none-match');
	if (known !== null) headers.set('if-none-match', known);
	// `/` rather than `/index.html`, which the assets redirect to it.
	const page = await assets.fetch(
		new Request(new URL('/', request.url), { method: request.method, headers })
	);
	const answer = new Response(page.body, page);
	answer.headers.set('cache-control', 'no-cache');
	return answer;
}

/**
 * Whether `request` is for a page. Safari before 16.4 sends no `Sec-Fetch-Mode`, and a room's
 * address has dots too (`U-BERGAMO-0.AU.10`), so whatever asks for HTML counts, and any address
 * without an extension. The compatibility suite's test site goes by it too.
 */
export function isPage(request: Request): boolean {
	const { pathname } = new URL(request.url);
	if (FILES.some((folder) => pathname.startsWith(folder))) return false;
	return (
		request.headers.get('sec-fetch-mode') === 'navigate' ||
		(request.headers.get('accept') ?? '').includes('text/html') ||
		!pathname.slice(pathname.lastIndexOf('/')).includes('.')
	);
}
