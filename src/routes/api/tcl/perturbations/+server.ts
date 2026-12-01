import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { currentSituations } from '$lib/server/tcl/situations';

export const GET: RequestHandler = async () => {
	return json(
		{ situations: await currentSituations() },
		{ headers: { 'Cache-Control': 'public, max-age=60' } },
	);
};
