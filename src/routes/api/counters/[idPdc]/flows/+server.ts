import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getCounterFlows } from '$lib/server/counters/flows';

export const GET: RequestHandler = async ({ params }) => {
	const idPdc = Number(params.idPdc);
	if (!Number.isInteger(idPdc)) {
		return json({ error: 'Invalid counter id' }, { status: 400 });
	}

	try {
		const flows = getCounterFlows(idPdc);
		if (!flows) {
			return json({ error: 'Counter not found' }, { status: 404 });
		}
		return json(flows, {
			headers: {
				'Cache-Control': 'public, max-age=3600, stale-while-revalidate=3600',
			},
		});
	} catch (error) {
		console.error(`Error computing flows of counter ${idPdc}:`, error);
		return json({ error: 'Failed to compute counter flows' }, { status: 500 });
	}
};
