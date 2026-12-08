export type MapBin = { min: number; color: string; label: string };

export type MapMetric = 'spent' | 'lost';

export const PERIOD_COLORS: Record<'before' | 'after', string> = {
	before: 'var(--chart-2)',
	after: 'var(--chart-1)',
};

export const MAP_BINS: MapBin[] = [
	{ min: 1, color: '#ffd6a7', label: '1 à 5 s' },
	{ min: 5, color: '#ffb86a', label: '5 à 15 s' },
	{ min: 15, color: '#ff8904', label: '15 à 30 s' },
	{ min: 30, color: '#f54900', label: '30 à 60 s' },
	{ min: 60, color: '#9f2d00', label: '60 s et plus' },
];

export const SPENT_BINS: MapBin[] = [
	{ min: 15, color: '#ffd6a7', label: '15 à 30 s' },
	{ min: 30, color: '#ffb86a', label: '30 à 45 s' },
	{ min: 45, color: '#ff8904', label: '45 à 60 s' },
	{ min: 60, color: '#f54900', label: '60 à 90 s' },
	{ min: 90, color: '#9f2d00', label: '90 s et plus' },
];

export const HEATMAP_BINS: Record<'median' | 'p90', MapBin[]> = {
	median: [
		{ min: 1, color: '#ffd6a7', label: '1 à 2 min' },
		{ min: 2, color: '#ffb86a', label: '2 à 4 min' },
		{ min: 4, color: '#ff8904', label: '4 à 6 min' },
		{ min: 6, color: '#f54900', label: '6 à 10 min' },
		{ min: 10, color: '#9f2d00', label: '10 min et plus' },
	],
	p90: [
		{ min: 2, color: '#ffd6a7', label: '2 à 4 min' },
		{ min: 4, color: '#ffb86a', label: '4 à 7 min' },
		{ min: 7, color: '#ff8904', label: '7 à 10 min' },
		{ min: 10, color: '#f54900', label: '10 à 15 min' },
		{ min: 15, color: '#9f2d00', label: '15 min et plus' },
	],
};

export const CROSSING_BINS: Record<'median' | 'p90', MapBin[]> = {
	median: [
		{ min: 60, color: '#ffd6a7', label: '60 à 70 s' },
		{ min: 70, color: '#ffb86a', label: '70 à 80 s' },
		{ min: 80, color: '#ff8904', label: '80 à 90 s' },
		{ min: 90, color: '#f54900', label: '90 à 120 s' },
		{ min: 120, color: '#9f2d00', label: '120 s et plus' },
	],
	p90: [
		{ min: 90, color: '#ffd6a7', label: '90 à 105 s' },
		{ min: 105, color: '#ffb86a', label: '105 à 120 s' },
		{ min: 120, color: '#ff8904', label: '120 à 150 s' },
		{ min: 150, color: '#f54900', label: '150 à 180 s' },
		{ min: 180, color: '#9f2d00', label: '180 s et plus' },
	],
};

export const APPROACH_BINS: Record<'median' | 'p90', MapBin[]> = {
	median: [
		{ min: 180, color: '#ffd6a7', label: '3 min à 3 min 30' },
		{ min: 210, color: '#ffb86a', label: '3 min 30 à 4 min' },
		{ min: 240, color: '#ff8904', label: '4 min à 4 min 30' },
		{ min: 270, color: '#f54900', label: '4 min 30 à 5 min 30' },
		{ min: 330, color: '#9f2d00', label: '5 min 30 et plus' },
	],
	p90: [
		{ min: 240, color: '#ffd6a7', label: '4 min à 4 min 30' },
		{ min: 270, color: '#ffb86a', label: '4 min 30 à 5 min' },
		{ min: 300, color: '#ff8904', label: '5 à 6 min' },
		{ min: 360, color: '#f54900', label: '6 à 7 min' },
		{ min: 420, color: '#9f2d00', label: '7 min et plus' },
	],
};

export const NEUTRAL = '#d1d5db';

export type DeltaScale = { below: { color: string; label: string }; bins: MapBin[] };

export const CROSSING_DELTA: DeltaScale = {
	below: { color: '#3b82f6', label: '−15 s ou moins' },
	bins: [
		{ min: -15, color: '#bfdbfe', label: '−15 à −5 s' },
		{ min: -5, color: NEUTRAL, label: 'à 5 s près' },
		{ min: 5, color: '#ffd6a7', label: '+5 à +15 s' },
		{ min: 15, color: '#ff8904', label: '+15 à +30 s' },
		{ min: 30, color: '#f54900', label: '+30 à +60 s' },
		{ min: 60, color: '#9f2d00', label: '+60 s ou plus' },
	],
};

export const APPROACH_DELTA: DeltaScale = {
	below: { color: '#3b82f6', label: '−30 s ou moins' },
	bins: [
		{ min: -30, color: '#bfdbfe', label: '−30 à −10 s' },
		{ min: -10, color: NEUTRAL, label: 'à 10 s près' },
		{ min: 10, color: '#ffd6a7', label: '+10 à +30 s' },
		{ min: 30, color: '#ff8904', label: '+30 s à +1 min' },
		{ min: 60, color: '#f54900', label: '+1 à +2 min' },
		{ min: 120, color: '#9f2d00', label: '+2 min ou plus' },
	],
};

export const RELIEF_GROUND = '#7cc5a1';

export function shiftDay(day: string, days: number): string {
	return new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function durationLabel(seconds: number | null | undefined): string {
	if (seconds === null || seconds === undefined) {
		return '—';
	}
	const negative = seconds < 0;
	const total = Math.round(Math.abs(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	let text: string;
	if (hours > 0) {
		text = minutes > 0 ? `${hours} h ${String(minutes).padStart(2, '0')}` : `${hours} h`;
	} else if (minutes > 0) {
		text = rest > 0 ? `${minutes} min ${String(rest).padStart(2, '0')} s` : `${minutes} min`;
	} else {
		text = `${rest} s`;
	}
	return negative ? `−${text}` : text;
}

export function mapLegend(metric: MapMetric, relief: boolean) {
	const spent = metric === 'spent';
	return {
		bins: spent ? SPENT_BINS : MAP_BINS,
		neutral: spent ? 'moins de 15 s' : 'aucun retard pris',
		unit: `${spent ? 'passées' : 'de retard pris'}${relief ? ' aux 100 m,' : ''} par passage`,
		swatch: relief ? RELIEF_GROUND : NEUTRAL,
	};
}
