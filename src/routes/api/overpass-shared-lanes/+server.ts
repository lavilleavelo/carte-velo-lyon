import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getCachedOverpassSharedLanesData } from '$lib/server/cache';

export const GET: RequestHandler = async () => {
	try {
		const data = await getCachedOverpassSharedLanesData();
		return json(data, {
			headers: {
				'Cache-Control': 'public, max-age=300, stale-while-revalidate=300',
			},
		});
	} catch (error) {
		console.error('Error fetching Overpass shared lanes data:', error);
		return json({ error: 'Failed to fetch Overpass shared lanes data' }, { status: 500 });
	}
};
