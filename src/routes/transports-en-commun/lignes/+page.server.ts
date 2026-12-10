import type { PageServerLoad } from './$types';
import { lineIndex } from '$lib/server/tcl/lineSheet';

export const prerender = false;

export const load: PageServerLoad = async ({ setHeaders }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	return {
		groups: await lineIndex(),
		seo: {
			title: 'Lignes TCL : fiches par ligne',
			description:
				'Une fiche par ligne du réseau TCL : parcours, arrêts, horaires prévus et retards mesurés.',
			robots: 'noindex, nofollow',
		},
	};
};
