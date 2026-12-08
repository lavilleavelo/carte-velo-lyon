import { readFile, writeFile } from 'node:fs/promises';
import { APPROACH } from './approach';
import { getTclDb } from './db';
import { isoDate, routeLine, shiftDay, type VersionDiff } from './gtfs';
import { readZipCsv } from './zip';

const FORMAT = 4;
const PAST_DAYS = 3;
const AHEAD_DAYS = 42;
const COMMON_DAYS = 28;
const MOVED_M = 25;
const STOP_SHARE_STEP = 0.1;
const STOP_MIN_GAP = 3;
const MAX_LISTED = 40;
const MAX_TOP = 8;
const MAX_CACHED = 3;
const SEGMENT_MIN_S = 30;
const DAY_WINDOWS: { window: DayWindow; hours?: [number, number] }[] = [
	{ window: 'day' },
	{ window: 'morning', hours: [7, 9] },
	{ window: 'evening', hours: [16, 19] },
];
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((45.76 * Math.PI) / 180);

type Direction = 'outbound' | 'inbound';

type DayWindow = 'day' | 'morning' | 'evening';

const DIRECTIONS: Direction[] = ['outbound', 'inbound'];

type StoredService = {
	weekdays: string;
	start: string;
	end: string;
	added: string[];
	removed: string[];
};

type StoredTrip = [
	line: number,
	inbound: number,
	service: number,
	pattern: number,
	start: number,
	seconds: number,
	timing: number,
];

type StoredFeed = {
	format: number;
	validFrom: string | null;
	validTo: string | null;
	lines: string[];
	services: StoredService[];
	patterns: number[][];
	timings: number[][];
	trips: StoredTrip[];
	stops: Record<string, [name: string, lat: number, lon: number]>;
	calls: [trip: number, stop: number, arrival: number][];
};

type Service = Omit<StoredService, 'added' | 'removed'> & {
	added: Set<string>;
	removed: Set<string>;
};

type Feed = Omit<StoredFeed, 'services'> & {
	services: Service[];
	perService: Map<number, Map<number, number>>;
	lineIndex: Map<string, number>;
	byLine: Map<number, number[]>;
	active: Map<string, Set<number>>;
	served: Map<number, Set<string>> | null;
	timingKeys: string[] | null;
};

type VersionRow = { id: number; importedAt: string; archive: string };

type Pair = {
	before: Feed;
	after: Feed;
	beforeRow: VersionRow;
	afterRow: VersionRow;
	importDays: [string, string];
	common: string[];
};

type Version = {
	id: number;
	importedAt: string;
	validFrom: string | null;
	validTo: string | null;
};

type StopGroup = { name: string; ids: number[]; lines: string[] };

export type GtfsComparison = {
	before: Version;
	after: Version;
	coverage: { day: string; before: number; after: number }[];
	common: { from: string; to: string } | null;
	lines: {
		line: string;
		before: number;
		after: number;
		days: string[];
		durations: {
			direction: Direction;
			from: string;
			to: string;
			before: number | null;
			after: number | null;
		}[];
	}[];
	unchanged: number;
	stops: {
		counts: { added: number; removed: number; renamed: number; moved: number };
		added: StopGroup[];
		removed: StopGroup[];
		renamed: { id: number; before: string; after: string; lines: string[] }[];
		moved: { id: number; name: string; meters: number; lines: string[] }[];
	};
};

type LineDirection = {
	direction: Direction;
	terminus: string;
	trips: { before: number; after: number };
	stops: { name: string; before: number; after: number }[];
	steady: number;
};

type Change = { before: number | null; after: number | null };

type DayVersion = { day: string; version: Version; trips: number };

type RouteDuration = Change & { direction: Direction; from: string; to: string };

export type GtfsDateComparison = {
	before: DayVersion;
	after: DayVersion;
	range: { from: string; to: string };
	lines: {
		line: string;
		before: number;
		after: number;
		same: number;
		durations: RouteDuration[];
	}[];
};

export type GtfsDateLineComparison = {
	line: string;
	hours: { hour: number; before: number; after: number }[];
	directions: (LineDirection & {
		same: number;
		first: Change;
		last: Change;
		durations: (Change & { window: DayWindow })[];
		segments: { from: string; to: string; before: number; after: number }[];
		rest: number | null;
	})[];
};

export type GtfsDateGrid = {
	line: string;
	direction: Direction;
	terminus: string;
	range: { from: string; to: string };
	stops: string[];
	before: (number | null)[][];
	after: (number | null)[][];
};

export type PlannedCall = { day: string; line: string; stop: number; hour: number; trips: number };

export type PlannedApproach = {
	day: string;
	line: string;
	direction: 'east' | 'west';
	hour: number;
	seconds: number;
	trips: number;
};

export type GtfsLineComparison = {
	line: string;
	days: { day: string; before: number; after: number }[];
	changes: {
		day: string;
		hours: { hour: number; before: number; after: number }[];
		directions: LineDirection[];
	}[];
};

const feeds = new Map<string, Promise<Feed>>();
let parsing: Promise<unknown> = Promise.resolve();

function seconds(time: string): number | null {
	const match = time.trim().match(/^(\d+):(\d{2}):(\d{2})$/);
	return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null;
}

function parisDay(iso: string): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(iso));
}

function daysBetween(from: string, to: string): string[] {
	const days: string[] = [];
	for (let day = from; day <= to; day = shiftDay(day, 1)) {
		days.push(day);
	}
	return days;
}

function median(values: number[]): number | null {
	if (values.length === 0) {
		return null;
	}
	const sorted = [...values].sort((a, b) => a - b);
	const middle = (sorted.length - 1) / 2;
	return Math.round((sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2);
}

function compareLineNames(a: string, b: string): number {
	return a.localeCompare(b, 'fr', { numeric: true });
}

function grow(array: Int32Array): Int32Array {
	const next = new Int32Array(array.length * 2);
	next.set(array);
	return next;
}

async function parseFeed(path: string): Promise<StoredFeed> {
	const lineOfRoute = new Map<string, string>();
	for await (const row of readZipCsv(path, 'routes.txt')) {
		lineOfRoute.set(row.route_id, routeLine(row));
	}

	const services: StoredService[] = [];
	const serviceIndex = new Map<string, number>();
	const serviceOf = (id: string) => {
		let index = serviceIndex.get(id);
		if (index === undefined) {
			index = services.length;
			serviceIndex.set(id, index);
			services.push({ weekdays: '0000000', start: '', end: '', added: [], removed: [] });
		}
		return index;
	};
	for await (const row of readZipCsv(path, 'calendar.txt')) {
		const service = services[serviceOf(row.service_id)];
		service.weekdays = [
			row.monday,
			row.tuesday,
			row.wednesday,
			row.thursday,
			row.friday,
			row.saturday,
			row.sunday,
		].join('');
		service.start = row.start_date;
		service.end = row.end_date;
	}
	for await (const row of readZipCsv(path, 'calendar_dates.txt')) {
		const service = services[serviceOf(row.service_id)];
		(row.exception_type === '1' ? service.added : service.removed).push(row.date);
	}

	const lines: string[] = [];
	const lineIndex = new Map<string, number>();
	const tripIndex = new Map<string, number>();
	const trips: StoredTrip[] = [];
	for await (const row of readZipCsv(path, 'trips.txt')) {
		const line = lineOfRoute.get(row.route_id) ?? row.route_id.toUpperCase();
		let index = lineIndex.get(line);
		if (index === undefined) {
			index = lines.length;
			lineIndex.set(line, index);
			lines.push(line);
		}
		tripIndex.set(row.trip_id, trips.length);
		trips.push([index, row.direction_id === '1' ? 1 : 0, serviceOf(row.service_id), 0, 0, 0, 0]);
	}

	const stops: StoredFeed['stops'] = {};
	const watchedNames = new Set([APPROACH.quay, APPROACH.street]);
	const watched = new Set<number>();
	for await (const row of readZipCsv(path, 'stops.txt')) {
		if (/^\d+$/.test(row.stop_id)) {
			stops[row.stop_id] = [row.stop_name, Number(row.stop_lat), Number(row.stop_lon)];
			if (watchedNames.has(row.stop_name)) {
				watched.add(Number(row.stop_id));
			}
		}
	}

	const calls: StoredFeed['calls'] = [];
	let rows = 0;
	let rowTrip: Int32Array = new Int32Array(1 << 20);
	let rowSeq: Int32Array = new Int32Array(1 << 20);
	let rowStop: Int32Array = new Int32Array(1 << 20);
	let rowTime: Int32Array = new Int32Array(1 << 20);
	const firstSeq = new Float64Array(trips.length).fill(Infinity);
	const lastSeq = new Float64Array(trips.length).fill(-Infinity);
	const firstTime = new Int32Array(trips.length);
	const lastTime = new Int32Array(trips.length);
	for await (const row of readZipCsv(path, 'stop_times.txt')) {
		const trip = tripIndex.get(row.trip_id);
		const seq = Number(row.stop_sequence);
		const stop = Number(row.stop_id);
		if (trip === undefined || !Number.isInteger(seq) || !Number.isInteger(stop)) {
			continue;
		}
		if (rows === rowTrip.length) {
			rowTrip = grow(rowTrip);
			rowSeq = grow(rowSeq);
			rowStop = grow(rowStop);
			rowTime = grow(rowTime);
		}
		const arrival = seconds(row.arrival_time || row.departure_time);
		rowTrip[rows] = trip;
		rowSeq[rows] = seq;
		rowStop[rows] = stop;
		rowTime[rows] = arrival ?? -1;
		rows++;
		if (watched.has(stop) && arrival !== null) {
			calls.push([trip, stop, arrival]);
		}
		if (seq < firstSeq[trip]) {
			const time = seconds(row.departure_time || row.arrival_time);
			if (time !== null) {
				firstSeq[trip] = seq;
				firstTime[trip] = time;
			}
		}
		if (seq > lastSeq[trip]) {
			const time = seconds(row.arrival_time || row.departure_time);
			if (time !== null) {
				lastSeq[trip] = seq;
				lastTime[trip] = time;
			}
		}
	}

	const offsets = new Int32Array(trips.length + 1);
	for (let row = 0; row < rows; row++) {
		offsets[rowTrip[row] + 1]++;
	}
	for (let trip = 0; trip < trips.length; trip++) {
		offsets[trip + 1] += offsets[trip];
	}
	const cursor = offsets.slice(0, trips.length);
	const order = new Int32Array(rows);
	for (let row = 0; row < rows; row++) {
		order[cursor[rowTrip[row]]++] = row;
	}
	const patterns: number[][] = [];
	const patternIndex = new Map<string, number>();
	const timings: number[][] = [];
	const timingIndex = new Map<string, number>();
	trips.forEach((trip, index) => {
		const tripRows = Array.from(order.subarray(offsets[index], offsets[index + 1])).sort(
			(a, b) => rowSeq[a] - rowSeq[b],
		);
		const stops = tripRows.map((row) => rowStop[row]);
		const key = stops.join(',');
		let pattern = patternIndex.get(key);
		if (pattern === undefined) {
			pattern = patterns.length;
			patternIndex.set(key, pattern);
			patterns.push(stops);
		}
		let elapsed = 0;
		const times = tripRows.map((row) => {
			if (rowTime[row] >= 0) {
				elapsed = rowTime[row] - firstTime[index];
			}
			return elapsed;
		});
		const timingKey = times.join(',');
		let timing = timingIndex.get(timingKey);
		if (timing === undefined) {
			timing = timings.length;
			timingIndex.set(timingKey, timing);
			timings.push(times);
		}
		trip[3] = pattern;
		trip[4] = firstTime[index];
		trip[5] = lastTime[index] - firstTime[index];
		trip[6] = timing;
	});

	let validFrom: string | null = null;
	let validTo: string | null = null;
	for await (const row of readZipCsv(path, 'feed_info.txt')) {
		validFrom = isoDate(row.feed_start_date ?? null);
		validTo = isoDate(row.feed_end_date ?? null);
	}
	return {
		format: FORMAT,
		validFrom,
		validTo,
		lines,
		services,
		patterns,
		timings,
		trips,
		stops,
		calls,
	};
}

function prepare(stored: StoredFeed): Feed {
	const perService = new Map<number, Map<number, number>>();
	const byLine = new Map<number, number[]>();
	stored.trips.forEach(([line, , service], index) => {
		const counts = perService.get(service) ?? new Map<number, number>();
		perService.set(service, counts);
		counts.set(line, (counts.get(line) ?? 0) + 1);
		const trips = byLine.get(line) ?? [];
		byLine.set(line, trips);
		trips.push(index);
	});
	return {
		...stored,
		services: stored.services.map((service) => ({
			...service,
			added: new Set(service.added),
			removed: new Set(service.removed),
		})),
		perService,
		lineIndex: new Map(stored.lines.map((line, index) => [line, index])),
		byLine,
		active: new Map(),
		served: null,
		timingKeys: null,
	};
}

async function readFeed(archive: string): Promise<Feed> {
	const cache = `${archive.replace(/\.zip$/, '')}.summary.json`;
	const cached = (await readFile(cache, 'utf8')
		.then((text) => JSON.parse(text) as StoredFeed)
		.catch(() => null)) as StoredFeed | null;
	if (cached?.format === FORMAT) {
		return prepare(cached);
	}
	const parsed = parsing.then(() => parseFeed(archive));
	parsing = parsed.catch(() => undefined);
	const stored = await parsed;
	await writeFile(cache, JSON.stringify(stored)).catch(() => undefined);
	return prepare(stored);
}

function loadFeed(archive: string): Promise<Feed> {
	let feed = feeds.get(archive);
	if (!feed) {
		feed = readFeed(archive);
		feed.catch(() => feeds.delete(archive));
		feeds.set(archive, feed);
		while (feeds.size > MAX_CACHED) {
			feeds.delete(feeds.keys().next().value!);
		}
	}
	return feed;
}

function activeServices(feed: Feed, day: string): Set<number> {
	const cached = feed.active.get(day);
	if (cached) {
		return cached;
	}
	const date = day.replaceAll('-', '');
	const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
	const active = new Set<number>();
	feed.services.forEach((service, index) => {
		const regular =
			service.start <= date && date <= service.end && service.weekdays[weekday] === '1';
		if ((regular && !service.removed.has(date)) || service.added.has(date)) {
			active.add(index);
		}
	});
	feed.active.set(day, active);
	return active;
}

function tripsByLine(feed: Feed, day: string): Map<string, number> {
	const result = new Map<string, number>();
	for (const service of activeServices(feed, day)) {
		for (const [line, count] of feed.perService.get(service) ?? []) {
			const name = feed.lines[line];
			result.set(name, (result.get(name) ?? 0) + count);
		}
	}
	return result;
}

function lineTrips(feed: Feed, line: string, day: string): StoredTrip[] {
	const index = feed.lineIndex.get(line);
	if (index === undefined) {
		return [];
	}
	const active = activeServices(feed, day);
	return (feed.byLine.get(index) ?? [])
		.map((trip) => feed.trips[trip])
		.filter((trip) => active.has(trip[2]));
}

function routeDurations(feed: Feed, days: string[]): Map<string, Map<string, number[]>> {
	const active = new Set(days.flatMap((day) => [...activeServices(feed, day)]));
	const result = new Map<string, Map<string, number[]>>();
	for (const [line, inbound, service, pattern, , duration] of feed.trips) {
		const stops = feed.patterns[pattern];
		if (!active.has(service) || stops.length < 2) {
			continue;
		}
		const key = `${feed.lines[line]}|${inbound ? 'inbound' : 'outbound'}`;
		const routes = result.get(key) ?? new Map<string, number[]>();
		result.set(key, routes);
		const route = `${stops[0]}>${stops.at(-1)}`;
		const durations = routes.get(route) ?? [];
		routes.set(route, durations);
		durations.push(duration);
	}
	return result;
}

function mainRoute(routes: Map<string, number[]> | undefined): string | null {
	let best: string | null = null;
	for (const [route, durations] of routes ?? []) {
		if (best === null || durations.length > routes!.get(best)!.length) {
			best = route;
		}
	}
	return best;
}

function stopName(before: Feed, after: Feed, id: number): string {
	return after.stops[id]?.[0] ?? before.stops[id]?.[0] ?? String(id);
}

function servedBy(feed: Feed): Map<number, Set<string>> {
	if (feed.served) {
		return feed.served;
	}
	const byPattern = new Map<number, Set<number>>();
	for (const [line, , , pattern] of feed.trips) {
		const lines = byPattern.get(pattern) ?? new Set<number>();
		byPattern.set(pattern, lines);
		lines.add(line);
	}
	const served = new Map<number, Set<string>>();
	for (const [pattern, lines] of byPattern) {
		for (const stop of feed.patterns[pattern]) {
			const names = served.get(stop) ?? new Set<string>();
			served.set(stop, names);
			for (const line of lines) {
				names.add(feed.lines[line]);
			}
		}
	}
	feed.served = served;
	return served;
}

function linesAt(feed: Feed, ids: number[]): string[] {
	const served = servedBy(feed);
	return [...new Set(ids.flatMap((id) => [...(served.get(id) ?? [])]))].sort(compareLineNames);
}

function groupStops(feed: Feed, stops: { id: number; name: string }[]): StopGroup[] {
	const groups = new Map<string, number[]>();
	for (const stop of stops) {
		groups.set(stop.name, [...(groups.get(stop.name) ?? []), stop.id]);
	}
	return [...groups]
		.map(([name, ids]) => ({ name, ids, lines: linesAt(feed, ids) }))
		.sort((a, b) => b.lines.length - a.lines.length || a.name.localeCompare(b.name, 'fr'));
}

function compareStops(before: Feed, after: Feed): GtfsComparison['stops'] {
	const added: { id: number; name: string }[] = [];
	const removed: { id: number; name: string }[] = [];
	const renamed: GtfsComparison['stops']['renamed'] = [];
	const moved: GtfsComparison['stops']['moved'] = [];
	for (const [id, [name, lat, lon]] of Object.entries(after.stops)) {
		const previous = before.stops[id];
		if (!previous) {
			added.push({ id: Number(id), name });
			continue;
		}
		if (previous[0] !== name) {
			renamed.push({
				id: Number(id),
				before: previous[0],
				after: name,
				lines: linesAt(after, [Number(id)]),
			});
		}
		const meters = Math.round(
			Math.hypot(
				(lat - previous[1]) * METERS_PER_DEGREE,
				(lon - previous[2]) * METERS_PER_DEGREE * LON_SCALE,
			),
		);
		if (meters >= MOVED_M) {
			moved.push({ id: Number(id), name, meters, lines: linesAt(after, [Number(id)]) });
		}
	}
	for (const [id, [name]] of Object.entries(before.stops)) {
		if (!after.stops[id]) {
			removed.push({ id: Number(id), name });
		}
	}
	const addedGroups = groupStops(after, added);
	const removedGroups = groupStops(before, removed);
	return {
		counts: {
			added: addedGroups.length,
			removed: removedGroups.length,
			renamed: renamed.length,
			moved: moved.length,
		},
		added: addedGroups.slice(0, MAX_LISTED),
		removed: removedGroups.slice(0, MAX_LISTED),
		renamed: renamed.sort((a, b) => a.after.localeCompare(b.after, 'fr')).slice(0, MAX_LISTED),
		moved: moved.sort((a, b) => b.meters - a.meters).slice(0, MAX_LISTED),
	};
}

async function loadPair(beforeId: number, afterId: number): Promise<Pair | null> {
	const select = getTclDb().prepare(
		'SELECT id, imported_at AS importedAt, archive FROM gtfs_versions WHERE id = ? AND archive IS NOT NULL',
	);
	const beforeRow = select.get(beforeId) as VersionRow | undefined;
	const afterRow = select.get(afterId) as VersionRow | undefined;
	if (!beforeRow || !afterRow) {
		return null;
	}
	const [before, after] = await Promise.all([
		loadFeed(beforeRow.archive),
		loadFeed(afterRow.archive),
	]);
	const importDays = [parisDay(beforeRow.importedAt), parisDay(afterRow.importedAt)].sort() as [
		string,
		string,
	];
	const ends = [shiftDay(importDays[1], COMMON_DAYS), before.validTo, after.validTo].filter(
		(day): day is string => day !== null,
	);
	const common = daysBetween(shiftDay(importDays[1], 1), ends.sort()[0]);
	return { before, after, beforeRow, afterRow, importDays, common };
}

function versionOf(row: VersionRow, feed: Feed): Version {
	return {
		id: row.id,
		importedAt: row.importedAt,
		validFrom: feed.validFrom,
		validTo: feed.validTo,
	};
}

export async function compareGtfs(
	beforeId: number,
	afterId: number,
): Promise<GtfsComparison | null> {
	const pair = await loadPair(beforeId, afterId);
	if (!pair) {
		return null;
	}
	const { before, after, importDays, common } = pair;
	const coverage = daysBetween(
		shiftDay(importDays[1], -PAST_DAYS),
		shiftDay(importDays[1], AHEAD_DAYS),
	).map((day) => ({
		day,
		before: [...tripsByLine(before, day).values()].reduce((sum, n) => sum + n, 0),
		after: [...tripsByLine(after, day).values()].reduce((sum, n) => sum + n, 0),
	}));

	const totals = new Map<string, { before: number; after: number; days: string[] }>();
	for (const day of common) {
		const was = tripsByLine(before, day);
		const is = tripsByLine(after, day);
		for (const line of new Set([...was.keys(), ...is.keys()])) {
			const total = totals.get(line) ?? { before: 0, after: 0, days: [] };
			totals.set(line, total);
			total.before += was.get(line) ?? 0;
			total.after += is.get(line) ?? 0;
			if ((was.get(line) ?? 0) !== (is.get(line) ?? 0)) {
				total.days.push(day);
			}
		}
	}

	const durationsBefore = routeDurations(before, common);
	const durationsAfter = routeDurations(after, common);
	const lines: GtfsComparison['lines'] = [];
	let unchanged = 0;
	for (const [line, total] of totals) {
		const durations: GtfsComparison['lines'][number]['durations'] = [];
		for (const direction of ['outbound', 'inbound'] as const) {
			const was = durationsBefore.get(`${line}|${direction}`);
			const is = durationsAfter.get(`${line}|${direction}`);
			const route = mainRoute(was) ?? mainRoute(is);
			if (!route) {
				continue;
			}
			const [from, to] = route.split('>').map(Number);
			const then = median(was?.get(route) ?? []);
			const now = median(is?.get(route) ?? []);
			if (then === null || now === null || Math.round(now / 60) !== Math.round(then / 60)) {
				durations.push({
					direction,
					from: stopName(before, after, from),
					to: stopName(before, after, to),
					before: then,
					after: now,
				});
			}
		}
		if (total.days.length === 0 && durations.length === 0) {
			unchanged++;
			continue;
		}
		lines.push({ line, ...total, durations });
	}
	lines.sort(
		(a, b) =>
			Math.abs(b.after - b.before) - Math.abs(a.after - a.before) ||
			b.durations.length - a.durations.length ||
			compareLineNames(a.line, b.line),
	);

	return {
		before: versionOf(pair.beforeRow, before),
		after: versionOf(pair.afterRow, after),
		coverage,
		common: common.length > 0 ? { from: common[0], to: common.at(-1)! } : null,
		lines,
		unchanged,
		stops: compareStops(before, after),
	};
}

function hourCounts(feed: Feed, line: string, day: string): Map<number, number> {
	const counts = new Map<number, number>();
	for (const trip of lineTrips(feed, line, day)) {
		const hour = Math.floor(trip[4] / 3600);
		counts.set(hour, (counts.get(hour) ?? 0) + 1);
	}
	return counts;
}

function stopService(feed: Feed, line: string, inbound: number, days: string[]) {
	const perPattern = new Map<number, number>();
	for (const day of days) {
		for (const trip of lineTrips(feed, line, day)) {
			if (trip[1] === inbound) {
				perPattern.set(trip[3], (perPattern.get(trip[3]) ?? 0) + 1);
			}
		}
	}
	const stops = new Map<string, number>();
	let trips = 0;
	let main: number[] = [];
	let mainTrips = 0;
	for (const [pattern, count] of perPattern) {
		const ids = feed.patterns[pattern];
		trips += count;
		for (const name of new Set(ids.map((id) => feed.stops[id]?.[0] ?? String(id)))) {
			stops.set(name, (stops.get(name) ?? 0) + count);
		}
		if (count > mainTrips) {
			main = ids;
			mainTrips = count;
		}
	}
	return { trips, stops, main: main.map((id) => feed.stops[id]?.[0] ?? String(id)) };
}

function hourRows(before: Feed, after: Feed, line: string, day: string, afterDay = day) {
	const was = hourCounts(before, line, day);
	const is = hourCounts(after, line, afterDay);
	const all = [...was.keys(), ...is.keys()];
	return hourRange(Math.min(...all), Math.max(...all)).map((hour) => ({
		hour,
		before: was.get(hour) ?? 0,
		after: is.get(hour) ?? 0,
	}));
}

function lineDirections(
	before: Feed,
	after: Feed,
	line: string,
	day: string,
	afterDay = day,
): LineDirection[] {
	const directions: LineDirection[] = [];
	for (const direction of ['outbound', 'inbound'] as const) {
		const inbound = direction === 'inbound' ? 1 : 0;
		const was = stopService(before, line, inbound, [day]);
		const is = stopService(after, line, inbound, [afterDay]);
		if (was.trips === 0 && is.trips === 0) {
			continue;
		}
		const main = is.main.length > 0 ? is.main : was.main;
		const names = [...new Set([...main, ...was.main, ...was.stops.keys(), ...is.stops.keys()])];
		const stops =
			was.trips === 0 || is.trips === 0
				? []
				: names
						.map((name) => ({
							name,
							before: was.stops.get(name) ?? 0,
							after: is.stops.get(name) ?? 0,
						}))
						.filter(
							(stop) =>
								stop.before !== stop.after &&
								(stop.before === 0 ||
									stop.after === 0 ||
									(Math.abs(stop.after - stop.before) >= STOP_SHARE_STEP * stop.before &&
										Math.abs(stop.after - stop.before) >= STOP_MIN_GAP)),
						);
		directions.push({
			direction,
			terminus: main.at(-1) ?? '',
			trips: { before: was.trips, after: is.trips },
			stops,
			steady: names.length - stops.length,
		});
	}
	return directions;
}

export async function compareGtfsLine(
	beforeId: number,
	afterId: number,
	line: string,
): Promise<GtfsLineComparison | null> {
	const pair = await loadPair(beforeId, afterId);
	if (!pair) {
		return null;
	}
	const { before, after, common } = pair;
	const days = common.map((day) => ({
		day,
		before: lineTrips(before, line, day).length,
		after: lineTrips(after, line, day).length,
	}));
	const changes = days
		.filter((row) => row.before !== row.after)
		.map(({ day }) => ({
			day,
			hours: hourRows(before, after, line, day),
			directions: lineDirections(before, after, line, day),
		}));
	return { line, days, changes };
}

type DayFeed = { day: string; row: VersionRow; feed: Feed };

function archivedVersions(): (VersionRow & { validTo: string | null })[] {
	return getTclDb()
		.prepare(
			'SELECT id, imported_at AS importedAt, archive, valid_to AS validTo FROM gtfs_versions WHERE archive IS NOT NULL ORDER BY id',
		)
		.all() as (VersionRow & { validTo: string | null })[];
}

function gtfsDateRange(): { from: string; to: string } | null {
	const versions = archivedVersions();
	const to = versions.at(-1)?.validTo;
	if (!to) {
		return null;
	}
	const from = shiftDay(parisDay(versions[0].importedAt), 1);
	return from <= to ? { from, to } : null;
}

async function loadDay(day: string): Promise<DayFeed | null> {
	const range = gtfsDateRange();
	if (!range || day < range.from || day > range.to) {
		return null;
	}
	const row = archivedVersions().findLast((version) => parisDay(version.importedAt) < day);
	return row ? { day, row, feed: await loadFeed(row.archive) } : null;
}

function nameOf(feed: Feed, stop: number): string {
	return feed.stops[stop]?.[0] ?? String(stop);
}

function tripKey(feed: Feed, trip: StoredTrip): string {
	feed.timingKeys ??= feed.timings.map((times) => times.join(','));
	return `${trip[1]}|${trip[4]}|${feed.timingKeys[trip[6]]}`;
}

function sameTrips(before: Feed, was: StoredTrip[], after: Feed, is: StoredTrip[]): number {
	const left = new Map<string, number>();
	for (const trip of was) {
		const key = tripKey(before, trip);
		left.set(key, (left.get(key) ?? 0) + 1);
	}
	let same = 0;
	for (const trip of is) {
		const key = tripKey(after, trip);
		const count = left.get(key) ?? 0;
		if (count > 0) {
			left.set(key, count - 1);
			same++;
		}
	}
	return same;
}

function routeOf(feed: Feed, trip: StoredTrip): string | null {
	const stops = feed.patterns[trip[3]];
	return stops.length < 2 ? null : `${nameOf(feed, stops[0])}\t${nameOf(feed, stops.at(-1)!)}`;
}

function busiestRoute(feed: Feed, trips: StoredTrip[]): string | null {
	const counts = new Map<string, number>();
	let best: string | null = null;
	for (const trip of trips) {
		const route = routeOf(feed, trip);
		if (route !== null) {
			counts.set(route, (counts.get(route) ?? 0) + 1);
			if (best === null || counts.get(route)! > counts.get(best)!) {
				best = route;
			}
		}
	}
	return best;
}

function routeMedian(
	feed: Feed,
	trips: StoredTrip[],
	route: string,
	hours?: [number, number],
): number | null {
	return median(
		trips
			.filter(
				(trip) =>
					routeOf(feed, trip) === route &&
					(!hours || (trip[4] >= hours[0] * 3600 && trip[4] < hours[1] * 3600)),
			)
			.map((trip) => trip[5]),
	);
}

function segmentTimes(
	feed: Feed,
	trips: StoredTrip[],
): Map<string, { sum: number; count: number }> {
	const result = new Map<string, { sum: number; count: number }>();
	for (const trip of trips) {
		const stops = feed.patterns[trip[3]];
		const times = feed.timings[trip[6]];
		for (let index = 1; index < stops.length && index < times.length; index++) {
			const key = `${nameOf(feed, stops[index - 1])}\t${nameOf(feed, stops[index])}`;
			const total = result.get(key) ?? { sum: 0, count: 0 };
			result.set(key, total);
			total.sum += times[index] - times[index - 1];
			total.count++;
		}
	}
	return result;
}

function busiestPattern(feed: Feed, trips: StoredTrip[]): string[] {
	const counts = new Map<number, number>();
	let best: number | null = null;
	for (const trip of trips) {
		counts.set(trip[3], (counts.get(trip[3]) ?? 0) + 1);
		if (best === null || counts.get(trip[3])! > counts.get(best)!) {
			best = trip[3];
		}
	}
	return best === null ? [] : feed.patterns[best].map((stop) => nameOf(feed, stop));
}

function changedSegments(before: Feed, was: StoredTrip[], after: Feed, is: StoredTrip[]) {
	const then = segmentTimes(before, was);
	const now = segmentTimes(after, is);
	const names = busiestPattern(after, is);
	const segments: GtfsDateLineComparison['directions'][number]['segments'] = [];
	const seen = new Set<string>();
	let rest: number | null = null;
	for (let index = 1; index < names.length; index++) {
		const key = `${names[index - 1]}\t${names[index]}`;
		const old = then.get(key);
		const current = now.get(key);
		if (!old || !current || seen.has(key)) {
			continue;
		}
		seen.add(key);
		const pair = { before: old.sum / old.count, after: current.sum / current.count };
		if (Math.abs(pair.after - pair.before) >= SEGMENT_MIN_S) {
			segments.push({ from: names[index - 1], to: names[index], ...pair });
		} else {
			rest = (rest ?? 0) + pair.after - pair.before;
		}
	}
	return { segments, rest: rest === null ? null : Math.round(rest) };
}

function extreme(trips: StoredTrip[], pick: (...values: number[]) => number): number | null {
	return trips.length > 0 ? pick(...trips.map((trip) => trip[4])) : null;
}

function dayVersion(side: DayFeed, trips: number): DayVersion {
	return { day: side.day, version: versionOf(side.row, side.feed), trips };
}

function tripsOfDay(feed: Feed, day: string): Map<string, StoredTrip[]> {
	const active = activeServices(feed, day);
	const result = new Map<string, StoredTrip[]>();
	for (const trip of feed.trips) {
		if (active.has(trip[2])) {
			const line = feed.lines[trip[0]];
			const trips = result.get(line) ?? [];
			result.set(line, trips);
			trips.push(trip);
		}
	}
	return result;
}

function routeDuration(
	before: Feed,
	was: StoredTrip[],
	after: Feed,
	is: StoredTrip[],
	direction: Direction,
): RouteDuration | null {
	const route = busiestRoute(before, was) ?? busiestRoute(after, is);
	if (route === null) {
		return null;
	}
	const [from, to] = route.split('\t');
	return {
		direction,
		from,
		to,
		before: routeMedian(before, was, route),
		after: routeMedian(after, is, route),
	};
}

export async function compareGtfsDates(
	beforeDay: string,
	afterDay: string,
): Promise<GtfsDateComparison | null> {
	const range = gtfsDateRange();
	const [before, after] = await Promise.all([loadDay(beforeDay), loadDay(afterDay)]);
	if (!range || !before || !after) {
		return null;
	}
	const was = tripsOfDay(before.feed, beforeDay);
	const is = tripsOfDay(after.feed, afterDay);
	const lines: GtfsDateComparison['lines'] = [];
	for (const line of new Set([...was.keys(), ...is.keys()])) {
		const then = was.get(line) ?? [];
		const now = is.get(line) ?? [];
		const same = sameTrips(before.feed, then, after.feed, now);
		const durations: RouteDuration[] = [];
		const directions = same === then.length && same === now.length ? [] : DIRECTIONS;
		for (const direction of directions) {
			const inbound = direction === 'inbound' ? 1 : 0;
			const duration = routeDuration(
				before.feed,
				then.filter((trip) => trip[1] === inbound),
				after.feed,
				now.filter((trip) => trip[1] === inbound),
				direction,
			);
			if (
				duration &&
				(duration.before === null ||
					duration.after === null ||
					Math.abs(duration.after - duration.before) >= SEGMENT_MIN_S)
			) {
				durations.push(duration);
			}
		}
		lines.push({ line, before: then.length, after: now.length, same, durations });
	}
	lines.sort(
		(a, b) =>
			Math.abs(b.after - b.before) - Math.abs(a.after - a.before) ||
			b.after - b.same - (a.after - a.same) ||
			compareLineNames(a.line, b.line),
	);
	const total = (trips: Map<string, StoredTrip[]>) =>
		[...trips.values()].reduce((sum, list) => sum + list.length, 0);
	return {
		before: dayVersion(before, total(was)),
		after: dayVersion(after, total(is)),
		range,
		lines,
	};
}

export async function compareGtfsDatesLine(
	beforeDay: string,
	afterDay: string,
	line: string,
): Promise<GtfsDateLineComparison | null> {
	const [before, after] = await Promise.all([loadDay(beforeDay), loadDay(afterDay)]);
	if (!before || !after) {
		return null;
	}
	const was = lineTrips(before.feed, line, beforeDay);
	const is = lineTrips(after.feed, line, afterDay);
	const directions = lineDirections(before.feed, after.feed, line, beforeDay, afterDay).map(
		(direction) => {
			const inbound = direction.direction === 'inbound' ? 1 : 0;
			const then = was.filter((trip) => trip[1] === inbound);
			const now = is.filter((trip) => trip[1] === inbound);
			const route = busiestRoute(before.feed, then) ?? busiestRoute(after.feed, now);
			return {
				...direction,
				same: sameTrips(before.feed, then, after.feed, now),
				first: { before: extreme(then, Math.min), after: extreme(now, Math.min) },
				last: { before: extreme(then, Math.max), after: extreme(now, Math.max) },
				durations:
					route === null
						? []
						: DAY_WINDOWS.map(({ window, hours }) => ({
								window,
								before: routeMedian(before.feed, then, route, hours),
								after: routeMedian(after.feed, now, route, hours),
							})),
				...changedSegments(before.feed, then, after.feed, now),
			};
		},
	);
	return { line, hours: hourRows(before.feed, after.feed, line, beforeDay, afterDay), directions };
}

function stopKeys(feed: Feed, pattern: number): string[] {
	const seen = new Map<string, number>();
	return feed.patterns[pattern].map((stop) => {
		const name = nameOf(feed, stop);
		const count = (seen.get(name) ?? 0) + 1;
		seen.set(name, count);
		return count > 1 ? `${name}\t${count}` : name;
	});
}

function directionGrid(sides: DayFeed[], line: string, direction: Direction) {
	const inbound = direction === 'inbound' ? 1 : 0;
	const trips = sides.map((side) =>
		lineTrips(side.feed, line, side.day).filter((trip) => trip[1] === inbound),
	);
	const patterns = new Map<string, { keys: string[]; trips: number }>();
	trips.forEach((list, side) => {
		for (const trip of list) {
			const id = `${side}|${trip[3]}`;
			const pattern = patterns.get(id) ?? { keys: stopKeys(sides[side].feed, trip[3]), trips: 0 };
			patterns.set(id, pattern);
			pattern.trips++;
		}
	});
	const ranked = [...patterns.values()].sort((a, b) => b.trips - a.trips);
	const rows: string[] = [];
	for (const { keys } of ranked) {
		let at = -1;
		for (const key of keys) {
			const found = rows.indexOf(key);
			if (found >= 0) {
				at = found;
			} else {
				rows.splice(++at, 0, key);
			}
		}
	}
	const rowOf = new Map(rows.map((key, index) => [key, index]));
	const [before, after] = trips.map((list, side) =>
		list
			.map((trip) => {
				const cells = new Array<number | null>(rows.length).fill(null);
				const times = sides[side].feed.timings[trip[6]];
				patterns.get(`${side}|${trip[3]}`)!.keys.forEach((key, index) => {
					if (index < times.length) {
						cells[rowOf.get(key)!] = trip[4] + times[index];
					}
				});
				return { start: trip[4], cells };
			})
			.sort((a, b) => a.start - b.start)
			.map((trip) => trip.cells),
	);
	const name = (key: string | undefined) => key?.split('\t')[0] ?? '';
	return {
		direction,
		terminus: name(ranked[0]?.keys.at(-1)),
		stops: rows.map(name),
		before,
		after,
	};
}

export async function gtfsDatesGrid(
	beforeDay: string,
	afterDay: string,
	line: string,
	wanted: Direction | { from: string; to: string },
): Promise<GtfsDateGrid | null> {
	const range = gtfsDateRange();
	const [before, after] = await Promise.all([loadDay(beforeDay), loadDay(afterDay)]);
	if (!range || !before || !after) {
		return null;
	}
	const grids = (typeof wanted === 'string' ? [wanted] : DIRECTIONS).map((direction) =>
		directionGrid([before, after], line, direction),
	);
	const grid =
		typeof wanted === 'string'
			? grids[0]
			: (grids.find((item) => {
					const from = item.stops.indexOf(wanted.from);
					return from >= 0 && item.stops.indexOf(wanted.to, from + 1) > from;
				}) ?? grids[0]);
	return { line, range, ...grid };
}

function hourRange(from: number, to: number): number[] {
	return Number.isFinite(from) ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [];
}

function digest(comparison: GtfsComparison): VersionDiff {
	const days = new Map<string, number>();
	for (const line of comparison.lines) {
		for (const day of line.days) {
			days.set(day, (days.get(day) ?? 0) + 1);
		}
	}
	return {
		lines: comparison.lines.length,
		names: comparison.lines.map((line) => line.line),
		durations: comparison.lines.filter((line) => line.durations.length > 0).length,
		days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, lines]) => ({ day, lines })),
		top: comparison.lines
			.filter((line) => line.after !== line.before)
			.slice(0, MAX_TOP)
			.map((line) => ({ line: line.line, delta: line.after - line.before })),
		stops: comparison.stops.counts,
	};
}

export async function plannedCalls(archive: string, days: string[]): Promise<PlannedCall[]> {
	const feed = await loadFeed(archive);
	const wanted = new Set(days);
	const counts = new Map<string, PlannedCall>();
	for (const serviceDay of [shiftDay(days[0], -1), ...days]) {
		const active = activeServices(feed, serviceDay);
		for (const [trip, stop, arrival] of feed.calls) {
			const [line, , service] = feed.trips[trip];
			if (!active.has(service)) {
				continue;
			}
			const hours = Math.floor(arrival / 3600);
			const day = shiftDay(serviceDay, Math.floor(hours / 24));
			if (!wanted.has(day)) {
				continue;
			}
			const hour = hours % 24;
			const key = `${day}|${line}|${stop}|${hour}`;
			const call = counts.get(key) ?? { day, line: feed.lines[line], stop, hour, trips: 0 };
			call.trips++;
			counts.set(key, call);
		}
	}
	return [...counts.values()];
}

export async function plannedApproaches(
	archive: string,
	days: string[],
): Promise<PlannedApproach[]> {
	const feed = await loadFeed(archive);
	const wanted = new Set(days);
	const ends = new Map<number, { quay?: number; street?: number }>();
	for (const [trip, stop, arrival] of feed.calls) {
		const name = nameOf(feed, stop);
		const end = name === APPROACH.quay ? 'quay' : name === APPROACH.street ? 'street' : null;
		if (end) {
			const times = ends.get(trip) ?? {};
			ends.set(trip, times);
			times[end] ??= arrival;
		}
	}
	const counts = new Map<string, PlannedApproach>();
	for (const serviceDay of [shiftDay(days[0], -1), ...days]) {
		const active = activeServices(feed, serviceDay);
		for (const [trip, { quay, street }] of ends) {
			const [line, , service] = feed.trips[trip];
			if (quay === undefined || street === undefined || quay === street || !active.has(service)) {
				continue;
			}
			const hours = Math.floor(Math.min(quay, street) / 3600);
			const day = shiftDay(serviceDay, Math.floor(hours / 24));
			if (!wanted.has(day)) {
				continue;
			}
			const direction = quay < street ? 'east' : 'west';
			const hour = hours % 24;
			const seconds = Math.abs(street - quay);
			const key = `${day}|${line}|${direction}|${hour}|${seconds}`;
			const approach = counts.get(key) ?? {
				day,
				line: feed.lines[line],
				direction,
				hour,
				seconds,
				trips: 0,
			};
			approach.trips++;
			counts.set(key, approach);
		}
	}
	return [...counts.values()];
}

export async function recordVersionDiffs(): Promise<boolean> {
	const db = getTclDb();
	const rows = db.prepare('SELECT id, archive, diff FROM gtfs_versions ORDER BY id').all() as {
		id: number;
		archive: string | null;
		diff: string | null;
	}[];
	const store = db.prepare('UPDATE gtfs_versions SET diff = ? WHERE id = ?');
	let previous: number | null = null;
	let recorded = false;
	for (const row of rows) {
		if (!row.archive) {
			continue;
		}
		if (row.diff === null && previous !== null) {
			const diff: VersionDiff = await compareGtfs(previous, row.id)
				.then((comparison) => (comparison ? digest(comparison) : { error: 'version introuvable' }))
				.catch((error: unknown) => ({
					error: error instanceof Error ? error.message : String(error),
				}));
			store.run(JSON.stringify(diff), row.id);
			recorded = true;
		}
		previous = row.id;
	}
	return recorded;
}
