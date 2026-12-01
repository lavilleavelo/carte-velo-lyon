import {
	directionOf,
	journeyKey,
	lineCode,
	parseDuration,
	recordedAt,
	serviceDay,
	stopIdOf,
	vehicleKey,
} from './siri';

const LATEST_KEY = '__carteVeloLyonTclLatestVehicles';
const SPEEDS_KEY = '__carteVeloLyonTclSpeeds';
const STALE_JOURNEY_M = 500;
const MIN_SPEED_GAP_S = 5;
const MAX_SPEED_GAP_S = 180;
const MAX_SPEED_MS = 25;

type Position = { lat: number; lon: number };

export type LiveVehicle = {
	id: string;
	line: string;
	direction: string;
	journey: string | null;
	day: string | null;
	lat: number;
	lon: number;
	bearing: number | null;
	delay: number | null;
	status: string | null;
	recordedAt: string;
	destination: number | null;
	stop: number | null;
	order: number | null;
	aimed: number | null;
};

export type TrackedVehicle = LiveVehicle & { speed: number | null };

export type LiveSnapshot = { receivedAt: string; vehicles: TrackedVehicle[] };

function text(value: unknown): string | null {
	if (typeof value === 'string') {
		return value;
	}
	const inner = (value as { value?: unknown } | null)?.value;
	return typeof inner === 'string' ? inner : null;
}

function epochSeconds(value: unknown): number | null {
	const time = typeof value === 'string' ? Date.parse(value) : NaN;
	return time > 0 ? Math.round(time / 1000) : null;
}

export function vehicleNumber(key: string): string {
	return key.replace(/^.*Vehicle:[^:]*:/, '').replace(/:[^:]*$/, '');
}

export function compactVehicle(activity: Record<string, unknown>): LiveVehicle | null {
	const journey = (activity.MonitoredVehicleJourney ?? {}) as Record<string, unknown>;
	const location = (journey.VehicleLocation ?? {}) as Record<string, unknown>;
	const lat = Number(location.Latitude);
	const lon = Number(location.Longitude);
	const id = vehicleKey(activity);
	const line = lineCode(activity);
	const time = recordedAt(activity);
	if (!id || !line || !time || !Number.isFinite(lat) || !Number.isFinite(lon)) {
		return null;
	}
	const bearing = Number(journey.Bearing);
	const call = (journey.MonitoredCall ?? {}) as Record<string, unknown>;
	const order = Number(call.Order);
	const destination = text(journey.DestinationRef)?.match(/SP:(\d+):/)?.[1];
	return {
		id: vehicleNumber(id),
		line,
		direction: directionOf(journey),
		journey: journeyKey(journey),
		day: serviceDay(journey),
		lat: Math.round(lat * 1e5) / 1e5,
		lon: Math.round(lon * 1e5) / 1e5,
		bearing: Number.isFinite(bearing) ? bearing : null,
		delay: parseDuration(journey.Delay),
		status: typeof journey.VehicleStatus === 'string' ? journey.VehicleStatus : null,
		recordedAt: time,
		destination: destination ? Number(destination) : null,
		stop: stopIdOf(call),
		order: Number.isInteger(order) ? order : null,
		aimed: epochSeconds(call.AimedDepartureTime) ?? epochSeconds(call.AimedArrivalTime),
	};
}

export function distanceMeters(a: Position, b: Position): number {
	const dLat = (b.lat - a.lat) * 111_320;
	const dLon = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
	return Math.hypot(dLat, dLon);
}

export function createStaleJourneyTracker() {
	const tracks = new Map<string, { delay: number | null; at: Position | null; metres: number }>();
	return {
		flag(key: string, delay: number | null, lat: number, lon: number): boolean {
			const at = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
			const track = tracks.get(key);
			if (!track || track.delay !== delay) {
				tracks.set(key, { delay, at, metres: 0 });
				return false;
			}
			if (at) {
				track.metres += track.at ? distanceMeters(track.at, at) : 0;
				track.at = at;
			}
			return delay !== null && track.metres >= STALE_JOURNEY_M;
		},
	};
}

type SpeedTrack = { lat: number; lon: number; at: number; speed: number | null };

export function setLatestVehicles(receivedAt: string, activities: Record<string, unknown>[]): void {
	const scope = globalThis as Record<string, unknown>;
	const previous = (scope[SPEEDS_KEY] as Map<string, SpeedTrack> | undefined) ?? new Map();
	const tracks = new Map<string, SpeedTrack>();
	const latest = new Map<string, LiveVehicle>();
	for (const activity of activities) {
		const vehicle = compactVehicle(activity);
		if (!vehicle) {
			continue;
		}
		const key = `${vehicle.id}|${vehicle.line}`;
		const known = latest.get(key);
		if (!known || Date.parse(vehicle.recordedAt) > Date.parse(known.recordedAt)) {
			latest.set(key, vehicle);
		}
	}
	const vehicles = [...latest.values()].map((vehicle): TrackedVehicle => {
		const key = `${vehicle.id}|${vehicle.line}`;
		const at = Date.parse(vehicle.recordedAt) / 1000;
		const known = previous.get(key);
		let track: SpeedTrack = { lat: vehicle.lat, lon: vehicle.lon, at, speed: null };
		if (known) {
			const gap = at - known.at;
			if (gap < MIN_SPEED_GAP_S) {
				track = known;
			} else if (gap <= MAX_SPEED_GAP_S) {
				const measured = Math.min(MAX_SPEED_MS, distanceMeters(known, vehicle) / gap);
				track.speed = known.speed === null ? measured : (measured + known.speed) / 2;
			}
		}
		tracks.set(key, track);
		return {
			...vehicle,
			speed: track.speed === null ? null : Math.round(track.speed * 10) / 10,
		};
	});
	scope[SPEEDS_KEY] = tracks;
	scope[LATEST_KEY] = { receivedAt, vehicles };
}

export function getLatestVehicles(): LiveSnapshot | null {
	return ((globalThis as Record<string, unknown>)[LATEST_KEY] as LiveSnapshot | undefined) ?? null;
}
