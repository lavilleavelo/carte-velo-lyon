import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getCachedTrafficControls } from '$lib/server/cache';

export const GET: RequestHandler = async () => {
	try {
		return json(await getCachedTrafficControls(), {
			headers: {
				'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
			},
		});
	} catch (error) {
		console.error('Error fetching Overpass traffic controls:', error);
		return json({ error: 'Failed to fetch Overpass traffic controls' }, { status: 500 });
	}
};
