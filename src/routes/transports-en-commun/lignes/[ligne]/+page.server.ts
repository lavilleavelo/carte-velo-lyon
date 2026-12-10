import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { lineSheet } from '$lib/server/tcl/lineSheet';

export const prerender = false;

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	const sheet = await lineSheet(params.ligne);
	if (!sheet) {
		error(404, 'Ligne inconnue');
	}
	return {
		sheet,
		seo: {
			title: `Ligne ${sheet.label}${sheet.name ? ` : ${sheet.name}` : ''} (TCL)`,
			description: `Parcours, arrêts, horaires prévus, véhicules en circulation et retards mesurés de la ligne TCL ${sheet.label}.`,
			robots: 'noindex, nofollow',
		},
	};
};
