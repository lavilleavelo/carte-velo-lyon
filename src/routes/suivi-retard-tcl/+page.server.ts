import type { PageServerLoad } from './$types';
import { lineColors } from '$lib/server/tcl/gtfs';
import { buildTclReport } from '$lib/server/tcl/report';

export const prerender = false;

export const load: PageServerLoad = async ({ setHeaders, url }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	const report = await buildTclReport(url.searchParams);
	const colors = await lineColors();
	return {
		report,
		colors: Object.fromEntries(
			report.groups
				.flatMap((group) => group.lines)
				.filter((line) => colors[line])
				.map((line) => [line, colors[line]]),
		),
		seo: {
			title: `Suivi des retards TCL : ${report.selection.label}`,
			description:
				'Retards des bus et trams TCL mesurés à partir des données temps réel, et effet de la réouverture de la rue Grenette aux voitures.',
			robots: 'noindex, nofollow',
		},
	};
};
