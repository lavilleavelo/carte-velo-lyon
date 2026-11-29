import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { undergroundTrips } from '$lib/server/tcl/underground';

export const GET: RequestHandler = () => {
	return json({ trips: undergroundTrips() }, { headers: { 'Cache-Control': 'no-store' } });
};
