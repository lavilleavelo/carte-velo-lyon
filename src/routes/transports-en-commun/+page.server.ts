import type { PageServerLoad } from './$types';
import { grenetteLines } from '$lib/server/tcl/collector';
import { lineColors } from '$lib/server/tcl/gtfs';
import { lineIndex } from '$lib/server/tcl/lineSheet';
import { liveVehicles } from '$lib/server/tcl/live';
import { replayIndex } from '$lib/server/tcl/replay';
import { lineGroups, parseSelection } from '$lib/server/tcl/report';

export const prerender = false;

export const load: PageServerLoad = async ({ setHeaders, url }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	const grenette = grenetteLines();
	const requested = url.searchParams.getAll('ligne');
	const selection = requested.length === 0 ? null : parseSelection(requested, grenette);
	const index = await lineIndex();
	const linesOf = (kind: string) =>
		index.find((group) => group.kind === kind)?.lines.map((item) => item.line) ?? [];
	return {
		colors: await lineColors(),
		replay: await replayIndex(),
		groups: lineGroups(),
		grenette,
		network: { tram: linesOf('tram'), strong: linesOf('strong'), bus: linesOf('bus') },
		lines: selection?.lines ?? null,
		label: selection?.label ?? 'Tout le réseau',
		live: liveVehicles(),
		seo: {
			title: 'Carte des bus et trams TCL en direct',
			description:
				'Positions des bus et trams TCL en direct et rejeu des journées passées, à partir des données temps réel du Grand Lyon.',
			robots: 'noindex, nofollow',
		},
	};
};
