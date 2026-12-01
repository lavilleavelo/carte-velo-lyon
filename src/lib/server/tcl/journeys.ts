import { addDays } from '$lib/server/counters/calendar';
import { getTclDb } from './db';
import { activeServices, createTripMatcher, getGtfsStatus, serviceDayStart } from './gtfs';
import { directionOf, journeyKey, serviceDay, stopIdOf } from './siri';

const MAX_COVER_GAP_S = 95;
const MAX_CALLS = 4;
const LATE_MARGIN_S = 10 * 60;

type Json = Record<string, unknown>;

type Call = { stopId: number; aimed: number };

type Track = {
	vehicle: string;
	line: string;
	direction: string;
	ref: string;
	day: string | null;
	first: number;
	last: number;
	samples: number;
	live: number;
	delays: number[];
	calls: Call[];
};

export type JourneyRow = {
	vehicle: string;
	line: string;
	direction: string;
	journey: string;
	trip: string | null;
	serviceDay: string | null;
	first: number;
	last: number;
	samples: number;
	delay: number | null;
	cancelled: boolean;
};

export type RunRow = {
	line: string;
	direction: string;
	hour: number;
	planned: number;
	seen: number;
	cancelled: number;
};

type PlannedTrip = {
	tripId: string;
	line: string;
	direction: string;
	service: string;
	start: number;
	end: number;
};

let plannedCache: { version: string | null; trips: PlannedTrip[] } | null = null;

function epoch(value: unknown): number | null {
	const time = typeof value === 'string' ? Date.parse(value) : NaN;
	return Number.isNaN(time) ? null : Math.round(time / 1000);
}

function median(values: number[]): number | null {
	if (values.length === 0) {
		return null;
	}
	const sorted = [...values].sort((a, b) => a - b);
	const middle = (sorted.length - 1) / 2;
	return Math.round((sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2);
}

export function innerRef(ref: string): string {
	return ref.replace(/^.*VehicleJourney::/, '').replace(/:[^:]*$/, '');
}

export function createCoverage() {
	const spans: [number, number][] = [];
	let previous: number | null = null;
	return {
		add(at: number) {
			if (previous !== null && at - previous <= MAX_COVER_GAP_S && at >= previous) {
				const last = spans.at(-1);
				if (last && last[1] === previous) {
					last[1] = at;
				} else {
					spans.push([previous, at]);
				}
			}
			previous = at;
		},
		covers(from: number, to: number): boolean {
			return spans.some(([start, end]) => start <= from && end >= to);
		},
	};
}

export function createJourneyCollector() {
	const tracks = new Map<string, Track>();
	return {
		add(
			vehicle: string,
			journey: Json,
			line: string,
			t: number,
			delay: number | null,
			cancelled: boolean,
		) {
			const ref = journeyKey(journey);
			if (!ref) {
				return;
			}
			const key = `${vehicle}|${line}|${ref}`;
			let track = tracks.get(key);
			if (!track) {
				track = {
					vehicle,
					line,
					direction: directionOf(journey),
					ref: innerRef(ref),
					day: serviceDay(journey),
					first: t,
					last: t,
					samples: 0,
					live: 0,
					delays: [],
					calls: [],
				};
				tracks.set(key, track);
			}
			track.first = Math.min(track.first, t);
			track.last = Math.max(track.last, t);
			track.samples++;
			if (!cancelled) {
				track.live++;
			}
			if (delay !== null) {
				track.delays.push(delay);
			}
			const call = (journey.MonitoredCall ?? {}) as Json;
			const stopId = stopIdOf(call);
			const aimed = epoch(call.AimedDepartureTime) ?? epoch(call.AimedArrivalTime);
			if (
				stopId !== null &&
				aimed !== null &&
				track.calls.length < MAX_CALLS &&
				!track.calls.some((item) => item.stopId === stopId)
			) {
				track.calls.push({ stopId, aimed });
			}
		},
		rows(): JourneyRow[] {
			const enabled = getGtfsStatus().trips > 0;
			const matchers = new Map<string, ReturnType<typeof createTripMatcher>>();
			const tripIds = getTclDb().prepare('SELECT trip_id FROM gtfs_trips WHERE id = ?');
			const resolve = (track: Track): string | null => {
				if (!enabled || track.day === null) {
					return null;
				}
				let matcher = matchers.get(track.day);
				if (!matcher) {
					matcher = createTripMatcher(track.day);
					matchers.set(track.day, matcher);
				}
				const calls: (Call | { stopId: null; aimed: null })[] =
					track.calls.length > 0 ? track.calls : [{ stopId: null, aimed: null }];
				for (const call of calls) {
					const trip = matcher.match(
						`${track.ref}|${call.stopId}|${call.aimed}`,
						track.ref,
						track.line,
						track.direction,
						call,
					);
					if (trip !== null) {
						return (tripIds.get(trip) as { trip_id: string } | undefined)?.trip_id ?? null;
					}
				}
				return null;
			};
			return [...tracks.values()].map((track) => ({
				vehicle: track.vehicle,
				line: track.line,
				direction: track.direction,
				journey: track.ref,
				trip: resolve(track),
				serviceDay: track.day,
				first: Math.round(track.first),
				last: Math.round(track.last),
				samples: track.samples,
				delay: median(track.delays),
				cancelled: track.live === 0,
			}));
		},
	};
}

function plannedTrips(): PlannedTrip[] {
	const version = getGtfsStatus().importedAt;
	if (plannedCache?.version === version) {
		return plannedCache.trips;
	}
	const trips = getTclDb()
		.prepare(
			`SELECT t.trip_id AS tripId, t.line, t.direction, t.service_id AS service,
			 MIN(st.arrival) AS start, MAX(st.arrival) AS end
			 FROM gtfs_trips t JOIN gtfs_stop_times st ON st.trip = t.id GROUP BY t.id`,
		)
		.all() as PlannedTrip[];
	plannedCache = { version, trips };
	return trips;
}

export function tripRuns(
	day: string,
	coverage: ReturnType<typeof createCoverage>,
	journeys: JourneyRow[],
	hourOf: (epochMs: number) => number,
): RunRow[] {
	if (getGtfsStatus().trips === 0 || journeys.length === 0) {
		return [];
	}
	const services = activeServices(day);
	const base = serviceDayStart(day);
	const end = serviceDayStart(addDays(day, 1));
	const fed = new Set(journeys.map((journey) => journey.line));
	const seen = new Set<string>();
	const cancelled = new Set<string>();
	for (const journey of journeys) {
		if (journey.trip === null || journey.serviceDay !== day) {
			continue;
		}
		if (journey.cancelled) {
			cancelled.add(journey.trip);
		} else {
			seen.add(journey.trip);
		}
	}
	const totals = new Map<string, RunRow>();
	for (const trip of plannedTrips()) {
		if (!services.has(trip.service) || !fed.has(trip.line)) {
			continue;
		}
		const from = base + trip.start;
		const to = base + trip.end;
		if (from >= end || !coverage.covers(from, to + LATE_MARGIN_S)) {
			continue;
		}
		const hour = hourOf(from * 1000);
		const key = `${trip.line}|${trip.direction}|${hour}`;
		let row = totals.get(key);
		if (!row) {
			row = { line: trip.line, direction: trip.direction, hour, planned: 0, seen: 0, cancelled: 0 };
			totals.set(key, row);
		}
		row.planned++;
		if (seen.has(trip.tripId)) {
			row.seen++;
		} else if (cancelled.has(trip.tripId)) {
			row.cancelled++;
		}
	}
	return [...totals.values()];
}

type Rate = { planned: number; seen: number; cancelled: number };

function emptyRate(): Rate {
	return { planned: 0, seen: 0, cancelled: 0 };
}

function addRate(target: Rate, row: Rate) {
	target.planned += row.planned;
	target.seen += row.seen;
	target.cancelled += row.cancelled;
}

export function lineRuns(line: string, since: string) {
	const db = getTclDb();
	const rows = db
		.prepare(
			`SELECT day, hour, direction, planned, seen, cancelled FROM runs WHERE line = ? AND day >= ?`,
		)
		.all(line, since) as (Rate & { day: string; hour: number; direction: string })[];
	const network = db
		.prepare(
			`SELECT day, SUM(planned) AS planned, SUM(seen) AS seen, SUM(cancelled) AS cancelled
			 FROM runs WHERE day >= ? GROUP BY day`,
		)
		.all(since) as (Rate & { day: string })[];
	const total = emptyRate();
	const byDay = new Map<string, Rate>();
	const byHour = new Map<number, Rate>();
	const byDirection = new Map<string, Rate>();
	for (const row of rows) {
		addRate(total, row);
		for (const [map, key] of [
			[byDay, row.day],
			[byHour, row.hour],
			[byDirection, row.direction],
		] as [Map<string | number, Rate>, string | number][]) {
			const target = map.get(key) ?? emptyRate();
			map.set(key, target);
			addRate(target, row);
		}
	}
	const networkByDay = new Map(network.map((row) => [row.day, row]));
	const networkTotal = emptyRate();
	for (const row of network) {
		if (byDay.has(row.day)) {
			addRate(networkTotal, row);
		}
	}
	return {
		since,
		total,
		network: networkTotal,
		directions: Object.fromEntries(byDirection),
		daily: [...byDay]
			.sort((a, b) => a[0].localeCompare(b[0]))
			.map(([day, rate]) => ({
				day,
				...rate,
				network: networkByDay.get(day) ?? emptyRate(),
			})),
		hourly: [...byHour].sort((a, b) => a[0] - b[0]).map(([hour, rate]) => ({ hour, ...rate })),
	};
}

export type LineRuns = ReturnType<typeof lineRuns>;
