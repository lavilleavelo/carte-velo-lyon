import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { lineStops, lineTraces } from '$lib/server/tcl/traces';

export const GET: RequestHandler = async ({ url }) => {
	const lines = (url.searchParams.get('lignes') ?? '').split(',').filter((line) => line !== '');
	return json(
		{ lines: await lineTraces(lines), stops: lineStops(lines) },
		{ headers: { 'Cache-Control': 'public, max-age=3600' } },
	);
};
