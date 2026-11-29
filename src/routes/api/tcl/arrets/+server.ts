import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { allStops } from '$lib/server/tcl/stopSheet';

export const GET: RequestHandler = () => {
	return json({ stops: allStops() }, { headers: { 'Cache-Control': 'public, max-age=3600' } });
};
