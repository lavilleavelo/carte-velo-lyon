import type { PageServerLoad } from './$types';
import { getPublicSpacePageData } from '$lib/server/publicSpace';
import {
	PUBLIC_SPACE_DEFAULT_OPTIONS,
	publicSpaceShares,
	type PublicSpaceZone,
} from '$lib/utils/publicSpace';

export const prerender = false;

export const load: PageServerLoad = async () => {
	const data = await getPublicSpacePageData();
	const carPct = (zone: PublicSpaceZone) =>
		Math.round(publicSpaceShares(zone, PUBLIC_SPACE_DEFAULT_OPTIONS).motorisePct ?? 0);
	return {
		...data,
		seo: {
			title: "Comment est partagé l'espace public dans la Métropole de Lyon ? – Carte vélo",
			description: `La voiture occupe ${carPct(data.metropole)} % de l'espace des rues et des parkings de surface de la Métropole de Lyon, ${carPct(data.lyon)} % dans la ville de Lyon. Surfaces calculées par territoire à partir des données ouvertes de la Métropole de Lyon et d'OpenStreetMap.`,
			robots: 'noindex, nofollow',
		},
	};
};
