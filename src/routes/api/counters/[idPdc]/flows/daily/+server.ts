import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getCounterFlowDays } from '$lib/server/counters/flows';

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const GET: RequestHandler = async ({ params, url }) => {
	const idPdc = Number(params.idPdc);
	const from = url.searchParams.get('from') ?? undefined;

	if (!Number.isInteger(idPdc)) {
		return json({ error: 'Invalid counter id' }, { status: 400 });
	}
	if (from && !DAY_PATTERN.test(from)) {
		return json({ error: 'Invalid date, expected YYYY-MM-DD' }, { status: 400 });
	}

	try {
		const flowDays = getCounterFlowDays(idPdc, from);
		if (!flowDays) {
			return json({ error: 'Counter not found' }, { status: 404 });
		}
		return json(flowDays, {
			headers: {
				'Cache-Control': 'public, max-age=3600, stale-while-revalidate=3600',
			},
		});
	} catch (error) {
		console.error(`Error computing daily flows of counter ${idPdc}:`, error);
		return json({ error: 'Failed to compute counter daily flows' }, { status: 500 });
	}
};
