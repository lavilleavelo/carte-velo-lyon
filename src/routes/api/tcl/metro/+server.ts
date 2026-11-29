import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { undergroundShapes } from '$lib/server/tcl/lineShape';

export const GET: RequestHandler = async () => {
	return json(
		{ lines: await undergroundShapes() },
		{ headers: { 'Cache-Control': 'public, max-age=3600' } },
	);
};
