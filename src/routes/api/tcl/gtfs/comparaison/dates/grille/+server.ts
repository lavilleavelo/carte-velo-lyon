import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { gtfsDatesGrid } from '$lib/server/tcl/gtfsDiff';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const GET: RequestHandler = async ({ url }) => {
	const before = url.searchParams.get('du') ?? '';
	const after = url.searchParams.get('au') ?? '';
	const line = url.searchParams.get('ligne');
	const direction = url.searchParams.get('sens');
	const from = url.searchParams.get('de');
	const to = url.searchParams.get('a');
	const wanted =
		direction === 'outbound' || direction === 'inbound'
			? direction
			: from && to
				? { from, to }
				: null;
	if (!DAY.test(before) || !DAY.test(after) || !line || !wanted) {
		error(400, 'dates, ligne ou sens manquants');
	}
	const grid = await gtfsDatesGrid(before, after, line, wanted);
	if (!grid) {
		error(404, 'aucun fichier horaire archivé ne couvre ces dates');
	}
	return json(grid, { headers: { 'Cache-Control': 'no-store' } });
};
