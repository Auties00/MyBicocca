/*
 * pdf.js's worker, through the build rather than as the file it ships: older browsers can't read its
 * syntax, and a worker gets none of the page's fallbacks.
 */
import '#lib/polyfills.ts';
import 'core-js/modules/es.promise.with-resolvers.js';
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
