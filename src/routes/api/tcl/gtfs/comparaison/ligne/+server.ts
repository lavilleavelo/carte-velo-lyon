import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { compareGtfsLine } from '$lib/server/tcl/gtfsDiff';

export const GET: RequestHandler = async ({ url }) => {
	const before = Number(url.searchParams.get('avant'));
	const after = Number(url.searchParams.get('apres'));
	const line = url.searchParams.get('ligne');
	if (!Number.isInteger(before) || !Number.isInteger(after) || !line) {
		error(400, 'versions ou ligne manquantes');
	}
	const comparison = await compareGtfsLine(before, after, line);
	if (!comparison) {
		error(404, 'version introuvable ou non archivée');
	}
	return json(comparison, { headers: { 'Cache-Control': 'no-store' } });
};
