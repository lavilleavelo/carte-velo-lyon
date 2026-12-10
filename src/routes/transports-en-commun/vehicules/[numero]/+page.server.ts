import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { addDays, todayInParis } from '$lib/server/counters/calendar';
import { vehicleHistory } from '$lib/server/tcl/fleet';
import { lineColors } from '$lib/server/tcl/gtfs';

export const prerender = false;

const HISTORY_DAYS = 30;

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	if (!/^[A-Z0-9]{1,12}$/i.test(params.numero)) {
		error(404, 'Véhicule inconnu');
	}
	const history = vehicleHistory(params.numero, addDays(todayInParis(), -HISTORY_DAYS));
	if (history.days.length === 0 && history.live === null) {
		error(404, 'Véhicule inconnu');
	}
	return {
		history,
		colors: await lineColors(),
		seo: {
			title: `Véhicule TCL n° ${params.numero}`,
			description: `Lignes et courses du véhicule TCL n° ${params.numero} relevées dans le flux temps réel ces 30 derniers jours.`,
			robots: 'noindex, nofollow',
		},
	};
};
