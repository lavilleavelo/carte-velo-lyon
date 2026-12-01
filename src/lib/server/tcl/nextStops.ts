import { getTclDb } from './db';
import { createTripMatcher, getGtfsStatus, type TripStop } from './gtfs';

const MAX_SCHEDULES = 20_000;

type Schedule = { base: number; stops: TripStop[] };

export type MonitoredCall = {
	journey: string | null;
	day: string | null;
	line: string;
	direction: string;
	stop: number | null;
	order: number | null;
	aimed: number | null;
};

const matchers = new Map<string, ReturnType<typeof createTripMatcher>>();
const schedules = new Map<string, Schedule>();
const successors = new Map<string, number>();
const ready = new Set<string>();
const pending = new Set<string>();
let version = '';
let timer: ReturnType<typeof setTimeout> | null = null;

function build(line: string): void {
	const rows = getTclDb()
		.prepare(
			`SELECT direction, stop, next, COUNT(*) AS n FROM (
				SELECT t.direction, st.stop_id AS stop,
				       LEAD(st.stop_id) OVER (PARTITION BY st.trip ORDER BY st.seq) AS next
				FROM gtfs_stop_times st JOIN gtfs_trips t ON t.id = st.trip
				WHERE t.line = ?
			) WHERE next IS NOT NULL GROUP BY direction, stop, next ORDER BY n`,
		)
		.all(line) as { direction: string; stop: number; next: number }[];
	for (const row of rows) {
		successors.set(`${line}|${row.direction}|${row.stop}`, row.next);
		successors.set(`${line}||${row.stop}`, row.next);
	}
}

function schedule(): void {
	if (timer) {
		return;
	}
	timer = setTimeout(() => {
		timer = null;
		const line = pending.values().next().value;
		if (line === undefined) {
			return;
		}
		pending.delete(line);
		try {
			build(line);
		} catch (error) {
			console.error('[tcl] next stops failed:', error);
		}
		ready.add(line);
		if (pending.size > 0) {
			schedule();
		}
	}, 0);
	timer.unref();
}

function refresh(): void {
	const current = getGtfsStatus().importedAt ?? '';
	if (current !== version) {
		version = current;
		successors.clear();
		ready.clear();
		pending.clear();
		matchers.clear();
		schedules.clear();
	}
}

function scheduleOf(call: MonitoredCall & { journey: string; day: string }): Schedule | null {
	const key = `${call.day}|${call.line}|${call.journey}`;
	const known = schedules.get(key);
	if (known) {
		return known;
	}
	let matcher = matchers.get(call.day);
	if (!matcher) {
		if (matchers.size > 2) {
			matchers.clear();
		}
		matcher = createTripMatcher(call.day);
		matchers.set(call.day, matcher);
	}
	const trip = matcher.match(
		`${key}|${call.order}`,
		call.journey.replace(/^.*VehicleJourney::/, '').replace(/:[^:]*$/, ''),
		call.line,
		call.direction,
		{ stopId: call.stop, aimed: call.aimed },
	);
	if (trip === null) {
		return null;
	}
	if (schedules.size >= MAX_SCHEDULES) {
		schedules.clear();
	}
	const schedule = { base: matcher.base, stops: matcher.stops(trip) };
	schedules.set(key, schedule);
	return schedule;
}

function locate(call: MonitoredCall): { schedule: Schedule; index: number } | null {
	refresh();
	if (!call.journey || !call.day || call.stop === null || getGtfsStatus().trips === 0) {
		return null;
	}
	let schedule: Schedule | null;
	try {
		schedule = scheduleOf({ ...call, journey: call.journey, day: call.day });
	} catch (error) {
		console.error('[tcl] trip schedule failed:', error);
		return null;
	}
	const stops = schedule?.stops ?? [];
	let index = stops.findIndex((stop) => stop.seq === call.order && stop.stopId === call.stop);
	if (index < 0) {
		index = stops.findIndex((stop) => stop.stopId === call.stop);
	}
	return schedule && index >= 0 ? { schedule, index } : null;
}

export function scheduledNext(
	call: MonitoredCall,
): { stop: number | null; aimed: number | null } | null {
	const found = locate(call);
	if (!found) {
		return null;
	}
	const next = found.schedule.stops[found.index + 1];
	return next
		? { stop: next.stopId, aimed: found.schedule.base + next.arrival }
		: { stop: null, aimed: null };
}

export function scheduledAfter(call: MonitoredCall): { stop: number; aimed: number }[] | null {
	const found = locate(call);
	if (!found) {
		return null;
	}
	const { base, stops } = found.schedule;
	return stops
		.slice(found.index + 1)
		.map((stop) => ({ stop: stop.stopId, aimed: base + stop.arrival }));
}

export function nextStop(line: string, direction: string, stop: number | null): number | null {
	refresh();
	if (stop === null) {
		return null;
	}
	if (!ready.has(line)) {
		pending.add(line);
		schedule();
		return null;
	}
	return (
		successors.get(`${line}|${direction}|${stop}`) ?? successors.get(`${line}||${stop}`) ?? null
	);
}
