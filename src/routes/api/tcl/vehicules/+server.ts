import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getTclStatus } from '$lib/server/tcl/collector';
import { lineName } from '$lib/server/tcl/lineNames';
import { liveVehicles } from '$lib/server/tcl/live';

const DEFAULT_INTERVAL_MS = 30_000;
const MARGIN_MS = 1_500;

export const GET: RequestHandler = ({ url }) => {
	const line = url.searchParams.get('ligne');
	const snapshot = liveVehicles(line === null ? null : lineName(line.toUpperCase()));
	const interval = getTclStatus().feeds.vm?.intervalMs ?? DEFAULT_INTERVAL_MS;
	const wait = snapshot.receivedAt
		? Date.parse(snapshot.receivedAt) + interval + MARGIN_MS - Date.now()
		: interval / 2;
	const headers = {
		'Cache-Control': 'no-store',
		'X-Refresh-In': String(Math.min(30, Math.max(3, Math.ceil(wait / 1000)))),
	};
	if (snapshot.receivedAt !== null && url.searchParams.get('apres') === snapshot.receivedAt) {
		return new Response(null, { status: 204, headers });
	}
	return json(snapshot, { headers });
};
