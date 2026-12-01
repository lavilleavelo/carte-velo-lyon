import { SvelteMap } from 'svelte/reactivity';
import type { UpcomingStop } from './TclUpcomingStops.svelte';
import { arrivalTime } from './stopTimes';
import type { UndergroundTrip } from './underground';

const MAX_AHEADS = 300;
const MAX_DRIFT_S = 45 * 60;
const TIP_STOPS = 4;

export type AheadVehicle = {
	id: string;
	number: string;
	line: string;
	theoretical: boolean;
	delay: number | null;
	stopId: number | null;
	stopAimed: number | null;
	nextStopId: number | null;
	nextStopName: string | null;
	nextStopAimed: number | null;
};

export type AheadStop = { id: number | null; name: string; aimed: number | null };

export type Ahead = { stops: AheadStop[]; end: boolean; loading: boolean };

type Known = { stop: number | null; stops: { id: number; name: string | null; aimed: number }[] };

export function aheadKey(vehicle: AheadVehicle | null): string | null {
	return vehicle && !vehicle.theoretical && vehicle.stopId !== null
		? `${vehicle.id}|${vehicle.stopId}`
		: null;
}

export function createAheads() {
	const known = new SvelteMap<string, Known | 'loading'>();
	const requested = new Set<string>();

	function prune(kept: string | null) {
		for (const key of [...requested]) {
			if (!key.startsWith(`${kept}|`)) {
				requested.delete(key);
			}
		}
		for (const id of [...known.keys()]) {
			if (id !== kept) {
				known.delete(id);
			}
		}
	}

	return {
		load(vehicle: AheadVehicle, kept: string | null = null) {
			const key = aheadKey(vehicle);
			if (key === null || requested.has(key)) {
				return;
			}
			if (requested.size >= MAX_AHEADS) {
				prune(kept);
			}
			requested.add(key);
			if (!known.has(vehicle.id)) {
				known.set(vehicle.id, 'loading');
			}
			const params = new URLSearchParams({ ligne: vehicle.line });
			fetch(`/api/tcl/vehicules/${encodeURIComponent(vehicle.number)}?${params}`)
				.then(async (response) => {
					if (response.ok) {
						known.set(vehicle.id, await response.json());
					} else if (known.get(vehicle.id) === 'loading') {
						known.delete(vehicle.id);
					}
				})
				.catch(() => {
					requested.delete(key);
					if (known.get(vehicle.id) === 'loading') {
						known.delete(vehicle.id);
					}
				});
		},

		of(vehicle: AheadVehicle, trips: UndergroundTrip[], at: number): Ahead {
			if (vehicle.theoretical) {
				const trip = trips.find((item) => `rame|${item.id}` === vehicle.id);
				return {
					stops: (trip?.stops ?? [])
						.filter(([, , time]) => time > at)
						.map(([, , time, name, id]) => ({ id: id ?? null, name, aimed: time })),
					end: true,
					loading: false,
				};
			}
			const next: AheadStop[] = vehicle.nextStopName
				? [{ id: vehicle.nextStopId, name: vehicle.nextStopName, aimed: vehicle.nextStopAimed }]
				: [];
			const entry = known.get(vehicle.id);
			if (entry === undefined || entry === 'loading' || entry.stops.length === 0) {
				return { stops: next, end: false, loading: entry === 'loading' };
			}
			const stops = entry.stops.map((stop) => ({
				id: stop.id,
				name: stop.name ?? `Arrêt ${stop.id}`,
				aimed: stop.aimed,
			}));
			const start = stops.findIndex((stop) => stop.id === vehicle.nextStopId);
			if (start >= 0) {
				return { stops: stops.slice(start), end: true, loading: false };
			}
			if (entry.stop !== null && entry.stop === vehicle.nextStopId) {
				return { stops: [...next, ...stops], end: true, loading: false };
			}
			return { stops: next, end: false, loading: false };
		},
	};
}

export function drifts(vehicle: AheadVehicle, at: number): boolean {
	const aimed = vehicle.nextStopAimed ?? vehicle.stopAimed;
	return (
		!vehicle.theoretical &&
		aimed !== null &&
		Math.abs(aimed + (vehicle.delay ?? 0) - at) > MAX_DRIFT_S
	);
}

export function upcoming(vehicle: AheadVehicle, stops: AheadStop[], at: number): UpcomingStop[] {
	const delay = vehicle.theoretical ? null : vehicle.delay;
	const timed = !drifts(vehicle, at);
	return stops.map((stop) => ({
		id: stop.id,
		name: stop.name,
		time: stop.aimed === null || !timed ? null : arrivalTime(stop.aimed, delay, at),
	}));
}

export function tipStops(stops: UpcomingStop[]): { stops: UpcomingStop[]; skip: number } {
	return stops.length > TIP_STOPS
		? {
				stops: [...stops.slice(0, TIP_STOPS - 1), stops[stops.length - 1]],
				skip: stops.length - TIP_STOPS,
			}
		: { stops, skip: 0 };
}
