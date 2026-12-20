/*
 * MapLibre's worker, through the build rather than as the file it ships, as pdf.worker.ts does: it
 * calls Array.prototype.at and Object.hasOwn as it starts, which Chrome 91 (Android 12 as it shipped)
 * lacks, and a worker gets none of the page's fallbacks. The map never drew there.
 */
import '#lib/polyfills.ts';
// @ts-expect-error MapLibre ships no types for its worker file.
import MapWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs';

/*
 * What the file does as it loads. Its package says it has no side effects, so the build keeps the
 * class it exports and leaves that step out.
 */
const scope = self as unknown as { worker?: unknown };
scope.worker ??= new (MapWorker as new (scope: unknown) => unknown)(self);
