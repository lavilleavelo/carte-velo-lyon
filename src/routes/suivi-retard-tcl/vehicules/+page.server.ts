import type { PageServerLoad } from './$types';
import { addDays, todayInParis } from '$lib/server/counters/calendar';
import { fleet } from '$lib/server/tcl/fleet';
import { lineColors } from '$lib/server/tcl/gtfs';

export const prerender = false;

const HISTORY_DAYS = 30;

export const load: PageServerLoad = async ({ setHeaders }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	const since = addDays(todayInParis(), -HISTORY_DAYS);
	return {
		since,
		vehicles: fleet(since),
		colors: await lineColors(),
		seo: {
			title: 'Véhicules TCL suivis',
			description:
				'Les bus et trams TCL vus dans le flux temps réel ces 30 derniers jours, avec les lignes sur lesquelles ils ont circulé.',
			robots: 'noindex, nofollow',
		},
	};
};
