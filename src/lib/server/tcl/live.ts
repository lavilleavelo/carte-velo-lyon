import { getTclDb } from './db';
import { nextStop, scheduledAfter, scheduledNext } from './nextStops';
import { getLatestVehicles, type TrackedVehicle } from './vehicles';

const NAMES_TTL_MS = 60 * 60 * 1000;

let names: { at: number; map: Map<number, string> } | null = null;

function stopNames(): Map<number, string> {
	if (!names || Date.now() - names.at > NAMES_TTL_MS) {
		const rows = getTclDb().prepare('SELECT id, name FROM gtfs_stops').all() as {
			id: number;
			name: string;
		}[];
		const fallback = getTclDb().prepare('SELECT id, name FROM stops').all() as {
			id: number;
			name: string;
		}[];
		const map = new Map<number, string>();
		for (const row of [...fallback, ...rows]) {
			map.set(row.id, row.name);
		}
		names = { at: Date.now(), map };
	}
	return names.map;
}

export type LiveVehicleView = Omit<TrackedVehicle, 'journey' | 'day' | 'order' | 'aimed'> & {
	destinationName: string | null;
	stopName: string | null;
	stopAimed: number | null;
	nextStop: number | null;
	nextStopName: string | null;
	nextStopAimed: number | null;
};

export function liveVehicles(line: string | null = null): {
	receivedAt: string | null;
	vehicles: LiveVehicleView[];
} {
	const snapshot = getLatestVehicles();
	if (!snapshot) {
		return { receivedAt: null, vehicles: [] };
	}
	const map = stopNames();
	const vehicles =
		line === null
			? snapshot.vehicles
			: snapshot.vehicles.filter((vehicle) => vehicle.line === line);
	return {
		receivedAt: snapshot.receivedAt,
		vehicles: vehicles.map((vehicle) => {
			const scheduled = scheduledNext(vehicle);
			const next = scheduled
				? scheduled.stop
				: nextStop(vehicle.line, vehicle.direction, vehicle.stop);
			return {
				id: vehicle.id,
				line: vehicle.line,
				direction: vehicle.direction,
				lat: vehicle.lat,
				lon: vehicle.lon,
				bearing: vehicle.bearing,
				speed: vehicle.speed,
				delay: vehicle.delay,
				status: vehicle.status,
				recordedAt: vehicle.recordedAt,
				destination: vehicle.destination,
				stop: vehicle.stop,
				destinationName:
					vehicle.destination === null ? null : (map.get(vehicle.destination) ?? null),
				stopName: vehicle.stop === null ? null : (map.get(vehicle.stop) ?? null),
				stopAimed: vehicle.aimed,
				nextStop: next,
				nextStopName: next === null ? null : (map.get(next) ?? null),
				nextStopAimed: scheduled?.aimed ?? null,
			};
		}),
	};
}

export type VehicleStop = { id: number; name: string | null; aimed: number };

export function vehicleStops(
	id: string,
	line: string,
): { stop: number | null; stops: VehicleStop[] } | null {
	const vehicle = getLatestVehicles()?.vehicles.find(
		(item) => item.id === id && item.line === line,
	);
	if (!vehicle) {
		return null;
	}
	const map = stopNames();
	return {
		stop: vehicle.stop,
		stops: (scheduledAfter(vehicle) ?? []).map((item) => ({
			id: item.stop,
			name: map.get(item.stop) ?? null,
			aimed: item.aimed,
		})),
	};
}
