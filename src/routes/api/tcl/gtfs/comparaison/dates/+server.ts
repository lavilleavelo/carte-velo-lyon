import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { compareGtfsDates } from '$lib/server/tcl/gtfsDiff';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const GET: RequestHandler = async ({ url }) => {
	const before = url.searchParams.get('du') ?? '';
	const after = url.searchParams.get('au') ?? '';
	if (!DAY.test(before) || !DAY.test(after)) {
		error(400, 'dates manquantes');
	}
	const comparison = await compareGtfsDates(before, after);
	if (!comparison) {
		error(404, 'aucun fichier horaire archivé ne couvre ces dates');
	}
	return json(comparison, { headers: { 'Cache-Control': 'no-store' } });
};
