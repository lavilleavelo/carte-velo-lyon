import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { lineName } from '$lib/server/tcl/lineNames';
import { vehicleStops } from '$lib/server/tcl/live';

export const GET: RequestHandler = ({ params, url }) => {
	const line = url.searchParams.get('ligne');
	const found = line ? vehicleStops(params.vehicule, lineName(line.toUpperCase())) : null;
	if (!found) {
		error(404, 'véhicule inconnu');
	}
	return json(found, { headers: { 'Cache-Control': 'no-store' } });
};
