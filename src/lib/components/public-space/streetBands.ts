import {
	PUBLIC_SPACE_ZCA,
	ZONE30_BIKE_SHARE,
	type PublicSpaceLegendKey,
	type PublicSpaceStreetProps,
} from '$lib/utils/publicSpace';

export interface PublicSpaceStreetBand {
	key: PublicSpaceLegendKey;
	m: number;
	car: boolean;
}

export function publicSpaceStreetBands(
	street: PublicSpaceStreetProps,
	shareZone30: boolean,
): PublicSpaceStreetBand[] {
	const s = street;
	const list: PublicSpaceStreetBand[] = [{ key: 'pieton', m: s.l, car: false }];
	if (s.z === PUBLIC_SPACE_ZCA.airePietonne) {
		list.push({ key: 'pieton', m: s.w, car: false });
	} else if (s.z === PUBLIC_SPACE_ZCA.rencontre) {
		list.push({ key: 'rencontre', m: s.w, car: false });
	} else {
		const bus = Math.min(s.b, s.c);
		const shared =
			shareZone30 && s.z === PUBLIC_SPACE_ZCA.zone30 && !s.cy ? (s.c - bus) * ZONE30_BIKE_SHARE : 0;
		const parking = Math.max(0, s.w - s.c) / 2;
		list.push(
			{ key: 'stationnement', m: parking, car: true },
			{ key: 'circulee', m: s.c - bus - shared, car: true },
			{ key: 'veloPartage', m: shared, car: false },
			{ key: 'bus', m: bus, car: false },
			{ key: 'stationnement', m: parking, car: true },
		);
	}
	list.push({ key: 'pieton', m: s.r, car: false });
	return list.filter((band) => band.m > 0.05);
}
