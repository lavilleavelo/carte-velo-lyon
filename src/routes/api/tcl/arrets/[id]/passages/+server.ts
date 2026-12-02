import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { stopNext } from '$lib/server/tcl/stopSheet';

export const GET: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	const next = Number.isInteger(id) && id > 0 ? await stopNext(id) : null;
	if (!next) {
		error(404, 'arrêt inconnu');
	}
	return json(next, { headers: { 'Cache-Control': 'no-store' } });
};
