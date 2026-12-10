import type { PageServerLoad } from './$types';
import { getPublicSpacePageData } from '$lib/server/publicSpace';
import { publicSpaceShares, type PublicSpaceZone } from '$lib/utils/publicSpace';

export const prerender = false;

export const load: PageServerLoad = async () => {
	const data = await getPublicSpacePageData();
	const carPct = (zone: PublicSpaceZone) =>
		Math.round(
			publicSpaceShares(zone, { denominator: 'voirie', shareZone30: false }).motorisePct ?? 0,
		);
	return {
		...data,
		seo: {
			title: "Comment est partagé l'espace public dans la Métropole de Lyon ? – Carte vélo",
			description: `Entre les façades, ${carPct(data.metropole)} % de l'espace des rues de la Métropole de Lyon va à la voiture, ${carPct(data.lyon)} % dans la ville de Lyon. Surfaces calculées par territoire à partir des données ouvertes de la Métropole de Lyon et d'OpenStreetMap.`,
			robots: 'noindex, nofollow',
		},
	};
};
