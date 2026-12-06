import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { compareGtfs } from '$lib/server/tcl/gtfsDiff';

export const GET: RequestHandler = async ({ url }) => {
	const before = Number(url.searchParams.get('avant'));
	const after = Number(url.searchParams.get('apres'));
	if (!Number.isInteger(before) || !Number.isInteger(after)) {
		error(400, 'versions manquantes');
	}
	const comparison = await compareGtfs(before, after);
	if (!comparison) {
		error(404, 'version introuvable ou non archivée');
	}
	return json(comparison, { headers: { 'Cache-Control': 'no-store' } });
};
