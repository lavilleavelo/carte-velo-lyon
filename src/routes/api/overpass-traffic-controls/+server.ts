import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getCachedGrandLyonData, getCachedTrafficControls } from '$lib/server/cache';
import { trafficControlsOnLines, type LineTrafficControls } from '$lib/server/trafficControls';

let memo: { sources: unknown[]; value: LineTrafficControls } | null = null;

export const GET: RequestHandler = async () => {
	try {
		const sources = await Promise.all([
			getCachedTrafficControls(),
			getCachedGrandLyonData('bus'),
			getCachedGrandLyonData('tram'),
		]);
		if (!memo || memo.sources.some((source, index) => source !== sources[index])) {
			const [controls, ...routes] = sources;
			memo = {
				sources,
				value: trafficControlsOnLines(
					controls,
					routes as Parameters<typeof trafficControlsOnLines>[1],
				),
			};
		}
		return json(memo.value, {
			headers: {
				'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
			},
		});
	} catch (error) {
		console.error('Error fetching Overpass traffic controls:', error);
		return json({ error: 'Failed to fetch Overpass traffic controls' }, { status: 500 });
	}
};
