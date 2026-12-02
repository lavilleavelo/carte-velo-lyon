export const DELAY_BINS = [
	{ max: -60, color: '#2563eb', label: 'en avance', key: 'avance' },
	{ max: 60, color: '#9ca3af', label: 'à l’heure', key: 'heure' },
	{ max: 180, color: '#fdba74', label: '1 à 3 min', key: '1-3' },
	{ max: 300, color: '#fb923c', label: '3 à 5 min', key: '3-5' },
	{ max: 600, color: '#ea580c', label: '5 à 10 min', key: '5-10' },
	{ max: Infinity, color: '#9a3412', label: '10 min et plus', key: '10' },
];

export function delayBin(delay: number): number {
	const index = DELAY_BINS.findIndex((bin) => delay < bin.max);
	return index < 0 ? DELAY_BINS.length - 1 : index;
}
