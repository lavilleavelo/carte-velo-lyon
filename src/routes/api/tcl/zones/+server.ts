import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { recentCells } from '$lib/server/tcl/report';

const MAX_LINES = 200;

export const GET: RequestHandler = async ({ url }) => {
	const lines = [
		...new Set(
			(url.searchParams.get('lignes') ?? '')
				.split(',')
				.map((line) => line.trim().toUpperCase())
				.filter((line) => /^[A-Z0-9]+$/.test(line)),
		),
	]
		.sort()
		.slice(0, MAX_LINES);
	return json(recentCells(lines.length > 0 ? lines : null), {
		headers: { 'Cache-Control': 'public, max-age=900' },
	});
};
