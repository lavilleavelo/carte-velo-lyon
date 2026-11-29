import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { lineShape } from '$lib/server/tcl/lineShape';

export const GET: RequestHandler = async ({ params }) => {
	const shape = await lineShape(params.ligne.toUpperCase());
	if (!shape) {
		error(404, 'ligne inconnue');
	}
	return json(shape, { headers: { 'Cache-Control': 'public, max-age=3600' } });
};
