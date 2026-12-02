import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { stopSheet } from '$lib/server/tcl/stopSheet';

export const GET: RequestHandler = ({ params }) => {
	const id = Number(params.id);
	const sheet = Number.isInteger(id) && id > 0 ? stopSheet(id) : null;
	if (!sheet) {
		error(404, 'arrêt inconnu');
	}
	return json(sheet, { headers: { 'Cache-Control': 'no-store' } });
};
