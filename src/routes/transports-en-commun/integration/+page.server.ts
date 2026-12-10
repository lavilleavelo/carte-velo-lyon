import type { PageServerLoad } from './$types';
import { lineColors } from '$lib/server/tcl/gtfs';
import { lineName } from '$lib/server/tcl/lineNames';
import { liveVehicles } from '$lib/server/tcl/live';

export const prerender = false;

const MAX_LINES = 40;

export const load: PageServerLoad = async ({ setHeaders, url }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	const lines = [
		...new Set(
			url.searchParams
				.getAll('ligne')
				.flatMap((value) => value.split(','))
				.map((value) => lineName(value.trim().toUpperCase()))
				.filter((value) => /^[A-Z0-9]+$/.test(value)),
		),
	].slice(0, MAX_LINES);
	return {
		lines: lines.length > 0 ? lines : null,
		colorMode:
			url.searchParams.get('couleur') === 'retard' ? ('delay' as const) : ('line' as const),
		colors: await lineColors(),
		live: liveVehicles(),
		seo: {
			title: 'Bus et trams TCL en direct',
			description: 'Carte des bus et trams TCL en direct, à intégrer sur un autre site.',
			robots: 'noindex, nofollow',
		},
	};
};
