import type { Handle, ServerInit } from '@sveltejs/kit';
import { building } from '$app/environment';
import { startCountersSync } from '$lib/server/counters/sync';
import { startTclCollector } from '$lib/server/tcl/collector';
import { startTclSummaries } from '$lib/server/tcl/summary';

const ALLOWED_ORIGINS = new Set([
	'https://dazzling-gumdrop-a1bad4.netlify.app',
	'https://fascinating-torrone-1b12bf.netlify.app',
	'https://cyclopolis.fr',
	'https://www.cyclopolis.fr',
	'http://localhost:5173',
	'http://localhost:4173',
	'http://localhost:3000',
]);

const ALLOWED_ORIGIN_PATTERN = /^https:\/\/([a-z0-9-]+\.)*lavilleavelo\.org$/;

function corsOrigin(request: Request): string | null {
	const origin = request.headers.get('origin');
	if (!origin) {
		return null;
	}
	if (ALLOWED_ORIGINS.has(origin) || ALLOWED_ORIGIN_PATTERN.test(origin)) {
		return origin;
	}
	return null;
}

export const init: ServerInit = () => {
	// Prerendering runs the server at build time: no sync there
	if (!building) {
		startCountersSync();
		startTclCollector();
		startTclSummaries();
	}
};

export const handle: Handle = async ({ event, resolve }) => {
	const isApi = event.url.pathname.startsWith('/api/');
	const allowOrigin = corsOrigin(event.request);

	if (isApi && event.request.method === 'OPTIONS') {
		const headers: Record<string, string> = {
			Vary: 'Origin',
			'Access-Control-Allow-Methods': 'GET, OPTIONS',
			'Access-Control-Allow-Headers': '*',
			'Access-Control-Max-Age': '86400',
		};

		if (allowOrigin) {
			headers['Access-Control-Allow-Origin'] = allowOrigin;
		}

		return new Response(null, { status: 204, headers });
	}

	const response = await resolve(
		event,
		event.url.pathname.startsWith('/transports-en-commun') ||
			event.url.pathname.startsWith('/partage-espace-public')
			? { preload: ({ type }) => type === 'css' }
			: undefined,
	);

	if (isApi && allowOrigin) {
		response.headers.set('Access-Control-Allow-Origin', allowOrigin);
		response.headers.append('Vary', 'Origin');
	}

	return response;
};
