import { isPavedSurface, LIVING_STREET } from '$lib/utils/osmCycleway';

export type LegendId =
	| 'piste-bidir'
	| 'piste-unidir'
	| 'voie-verte'
	| 'voie-verte-non-revetue'
	| 'zone-pietonne'
	| 'zone-rencontre'
	| 'bande'
	| 'chaucidou'
	| 'bus-velo'
	| 'velorue'
	| 'dsc'
	| 'trottoir';

export const ALL_LEGEND_IDS: LegendId[] = [
	'piste-bidir',
	'piste-unidir',
	'voie-verte',
	'voie-verte-non-revetue',
	'zone-pietonne',
	'zone-rencontre',
	'bande',
	'chaucidou',
	'bus-velo',
	'velorue',
	'dsc',
	'trottoir',
];

export const DEFAULT_LEGEND_IDS: LegendId[] = ALL_LEGEND_IDS.filter((id) => id !== 'trottoir');

export function isLegendFiltered(activeIds: readonly string[]): boolean {
	return activeIds.length > 0 && DEFAULT_LEGEND_IDS.some((id) => !activeIds.includes(id));
}

export function voirieFeatureToLegendId(properties: any): LegendId | null {
	const type = properties?.typeamenagement as string | undefined;
	const sens = properties?.senscirculation as string | undefined;
	if (type === 'Piste Cyclable') return sens === 'Double' ? 'piste-bidir' : 'piste-unidir';
	if (type === 'Voie verte') return 'voie-verte';
	if (type === 'Bande Cyclable') return 'bande';
	if (type === 'Couloir bus vélo élargi' || type === 'Couloir bus vélo non élargi')
		return 'bus-velo';
	if (type === 'Double sens cyclable') return 'dsc';
	return null;
}

export function osmFeatureToLegendId(properties: any): LegendId | null {
	const type = properties?.typeamenagement as string | undefined;
	if (type === LIVING_STREET) return 'zone-rencontre';
	const bidir = properties?.bidirectional === true;
	if (type === 'Piste Cyclable') return bidir ? 'piste-bidir' : 'piste-unidir';
	if (type === 'Voie verte') {
		if (properties?.highway === 'pedestrian') {
			return 'zone-pietonne';
		}
		return isPavedSurface(properties?.surface) ? 'voie-verte' : 'voie-verte-non-revetue';
	}
	if (type === 'Bande Cyclable') return properties?.advisory === true ? 'chaucidou' : 'bande';
	if (type === 'Couloir bus vélo') return 'bus-velo';
	if (type === 'Vélorue') return 'velorue';
	if (type === 'Double sens cyclable') return 'dsc';
	if (type === 'Voie piétonne (vélos autorisés)') return 'trottoir';
	return null;
}

export const LIVING_STREET_LABEL = 'Zone de rencontre (20 km/h)';

const OSM_TITLES: Partial<Record<LegendId, string>> = {
	'zone-rencontre': LIVING_STREET_LABEL,
	'voie-verte-non-revetue': 'Voie verte non revêtue',
	'zone-pietonne': 'Zone piétonne, allée de parc',
	chaucidou: 'Bande cyclable (chaucidou)',
};

export const LEGEND_SUMMARIES: Record<LegendId, string> = {
	'piste-bidir':
		'Réservée aux vélos et séparée physiquement des autres usagers, dans les deux sens.',
	'piste-unidir':
		'Réservée aux vélos et séparée physiquement des autres usagers, dans un seul sens.',
	'voie-verte': 'Voie partagée entre piétons et vélos, interdite aux véhicules motorisés.',
	'voie-verte-non-revetue':
		'Voie partagée entre piétons et vélos, interdite aux véhicules motorisés, sans revêtement (terre, gravier).',
	'zone-pietonne': 'Espace piéton où les vélos sont admis à allure modérée, piétons prioritaires.',
	'zone-rencontre':
		'Les piétons sont prioritaires sur toute la chaussée. Les vélos et les véhicules motorisés y circulent à 20 km/h maximum.',
	bande:
		'Voie réservée aux vélos sur la chaussée, séparée des voitures par un simple marquage au sol.',
	chaucidou:
		'Voie centrale pour les voitures et rive cyclable de chaque côté, que les voitures empruntent pour se croiser. Aménagement de dernier recours.',
	'bus-velo': 'Couloir de bus ouvert aux vélos.',
	velorue:
		'Rue partagée avec les voitures, où le trafic motorisé est très faible et le flux vélo fort.',
	dsc: 'Rue à sens unique pour les voitures, ouverte aux vélos dans les deux sens.',
	trottoir: 'Cheminement piéton où les vélos sont autorisés, sans aménagement dédié.',
};

export function legendPageHref(id: LegendId): string {
	return `/legende#${id === 'voie-verte-non-revetue' ? 'voie-verte' : id}`;
}

export function osmCyclewayTitle(properties: any): string {
	const id = osmFeatureToLegendId(properties);
	return (id && OSM_TITLES[id]) || properties?.typeamenagement || 'Aménagement cyclable';
}

/**
 * Compute the next filter state given a click on item `id`.
 * Empty array is the "all shown" sentinel: returned both when no filter is
 * active and when every item would end up selected, to keep state compact.
 */
export function toggleInclusion(
	current: readonly string[],
	id: string,
	allIds: readonly string[],
): string[] {
	let next: string[];
	if (current.length === 0) {
		next = allIds.filter((t) => t !== id);
	} else if (current.includes(id)) {
		next = current.filter((t) => t !== id);
	} else {
		next = [...current, id];
	}
	if (next.length === 0 || next.length === allIds.length) {
		return [];
	}
	return next;
}

export function toggleLegendId(current: readonly string[], id: string): string[] {
	return toggleInclusion(current, id, ALL_LEGEND_IDS);
}

export function soloInclusion(current: readonly string[], id: string): string[] {
	if (current.length === 1 && current[0] === id) {
		return [];
	}

	return [id];
}
