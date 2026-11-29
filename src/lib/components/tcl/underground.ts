import { locateOnPath, projectOnPath, type RoutePath } from './routePath';

export const UNDERGROUND_LINES = ['A', 'B', 'C', 'D', 'F1', 'F2'];

export type UndergroundTrip = {
	id: string;
	line: string;
	direction: string;
	destination: string;
	stops: [lat: number, lon: number, at: number, name: string, id?: number][];
};

export type PlacedTrain = {
	id: string;
	line: string;
	direction: string;
	destination: string;
	stop: string;
	stopId: number | null;
	stopAt: number;
	nextStop: string;
	nextStopId: number | null;
	nextStopAt: number;
	lat: number;
	lon: number;
	bearing: number | null;
};

type Placement = { path: RoutePath; along: number[]; forward: boolean } | null;

const DWELL_S = 20;
const MAX_STOP_GAP_M = 150;

const placements = new WeakMap<UndergroundTrip, { paths: RoutePath[]; placement: Placement }>();

function place(trip: UndergroundTrip, candidates: RoutePath[]): Placement {
	let best: { placement: Placement; score: number } | null = null;
	for (const path of candidates) {
		const projected = trip.stops.map(([lat, lon]) => projectOnPath(path, lon, lat));
		if (projected.some((item) => item.distance > MAX_STOP_GAP_M)) {
			continue;
		}
		const along = projected.map((item) => item.s);
		const rising = along.every((value, index) => index === 0 || value >= along[index - 1] - 1);
		const falling = along.every((value, index) => index === 0 || value <= along[index - 1] + 1);
		if (!rising && !falling) {
			continue;
		}
		const score =
			projected.reduce((sum, item) => sum + item.distance, 0) / projected.length +
			(rising ? 0 : 50);
		if (!best || score < best.score) {
			best = { placement: { path, along, forward: rising }, score };
		}
	}
	return best?.placement ?? null;
}

export function trainsAt(
	trips: UndergroundTrip[],
	paths: Map<string, RoutePath[]>,
	seconds: number,
): PlacedTrain[] {
	const trains: PlacedTrain[] = [];
	for (const trip of trips) {
		const last = trip.stops.length - 1;
		if (seconds < trip.stops[0][2] || seconds > trip.stops[last][2]) {
			continue;
		}
		let index = 0;
		while (index < last - 1 && trip.stops[index + 1][2] <= seconds) {
			index += 1;
		}
		const [fromLat, fromLon, fromAt] = trip.stops[index];
		const [toLat, toLon, toAt] = trip.stops[index + 1];
		const span = Math.max(1, toAt - fromAt);
		const dwell = Math.min(DWELL_S, span / 3);
		const linear = Math.min(1, Math.max(0, (seconds - fromAt - dwell) / (span - dwell)));
		const progress = linear * linear * (3 - 2 * linear);
		const candidates = [
			...(paths.get(`${trip.line}|outbound`) ?? []),
			...(paths.get(`${trip.line}|inbound`) ?? []),
			...(paths.get(`${trip.line}|any`) ?? []),
		];
		let known = placements.get(trip);
		if (!known || known.paths.length !== candidates.length) {
			known = { paths: candidates, placement: place(trip, candidates) };
			placements.set(trip, known);
		}
		const placement = known.placement;
		if (placement) {
			const located = locateOnPath(
				placement.path,
				placement.along[index] + (placement.along[index + 1] - placement.along[index]) * progress,
			);
			trains.push({
				id: trip.id,
				line: trip.line,
				direction: trip.direction,
				destination: trip.destination,
				stop: trip.stops[index][3],
				stopId: trip.stops[index][4] ?? null,
				stopAt: fromAt,
				nextStop: trip.stops[index + 1][3],
				nextStopId: trip.stops[index + 1][4] ?? null,
				nextStopAt: toAt,
				lat: located.lat,
				lon: located.lon,
				bearing: placement.forward ? located.bearing : (located.bearing + 180) % 360,
			});
		} else {
			trains.push({
				id: trip.id,
				line: trip.line,
				direction: trip.direction,
				destination: trip.destination,
				stop: trip.stops[index][3],
				stopId: trip.stops[index][4] ?? null,
				stopAt: fromAt,
				nextStop: trip.stops[index + 1][3],
				nextStopId: trip.stops[index + 1][4] ?? null,
				nextStopAt: toAt,
				lat: fromLat + (toLat - fromLat) * progress,
				lon: fromLon + (toLon - fromLon) * progress,
				bearing: null,
			});
		}
	}
	return trains;
}
