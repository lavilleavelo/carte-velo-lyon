import { readFile, writeFile } from 'node:fs/promises';
import { getTclDb } from './db';
import { isoDate, routeLine, shiftDay } from './gtfs';
import { readZipCsv } from './zip';

const FORMAT = 1;
const PAST_DAYS = 14;
const AHEAD_DAYS = 42;
const COMMON_DAYS = 28;
const MOVED_M = 25;
const DURATION_STEP_S = 30;
const MAX_LISTED = 40;
const MAX_CACHED = 4;
const METERS_PER_DEGREE = 111_320;

type StoredService = {
	weekdays: string;
	start: string;
	end: string;
	added: string[];
	removed: string[];
};

type StoredFeed = {
	format: number;
	validFrom: string | null;
	validTo: string | null;
	lines: string[];
	services: StoredService[];
	trips: [
		line: number,
		inbound: number,
		service: number,
		first: number,
		last: number,
		seconds: number,
	][];
	stops: Record<string, [name: string, lat: number, lon: number]>;
};

type Service = Omit<StoredService, 'added' | 'removed'> & {
	added: Set<string>;
	removed: Set<string>;
};

type Feed = Omit<StoredFeed, 'services'> & {
	services: Service[];
	perService: Map<number, Map<number, number>>;
};

type Version = { id: number; importedAt: string; validFrom: string | null; validTo: string | null };

type Direction = 'outbound' | 'inbound';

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
		added: { id: number; name: string }[];
		removed: { id: number; name: string }[];
		renamed: { id: number; before: string; after: string }[];
		moved: { id: number; name: string; meters: number }[];
	};
};

const feeds = new Map<string, Promise<Feed>>();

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
	const trips: StoredFeed['trips'] = [];
	for await (const row of readZipCsv(path, 'trips.txt')) {
		const line = lineOfRoute.get(row.route_id) ?? row.route_id.toUpperCase();
		let index = lineIndex.get(line);
		if (index === undefined) {
			index = lines.length;
			lineIndex.set(line, index);
			lines.push(line);
		}
		tripIndex.set(row.trip_id, trips.length);
		trips.push([index, row.direction_id === '1' ? 1 : 0, serviceOf(row.service_id), 0, 0, 0]);
	}

	const firstSeq = new Float64Array(trips.length).fill(Infinity);
	const lastSeq = new Float64Array(trips.length).fill(-Infinity);
	const firstTime = new Int32Array(trips.length);
	const lastTime = new Int32Array(trips.length);
	for await (const row of readZipCsv(path, 'stop_times.txt')) {
		const index = tripIndex.get(row.trip_id);
		const seq = Number(row.stop_sequence);
		if (index === undefined || !Number.isFinite(seq)) {
			continue;
		}
		if (seq < firstSeq[index]) {
			const time = seconds(row.departure_time || row.arrival_time);
			if (time !== null) {
				firstSeq[index] = seq;
				firstTime[index] = time;
				trips[index][3] = Number(row.stop_id);
			}
		}
		if (seq > lastSeq[index]) {
			const time = seconds(row.arrival_time || row.departure_time);
			if (time !== null) {
				lastSeq[index] = seq;
				lastTime[index] = time;
				trips[index][4] = Number(row.stop_id);
			}
		}
	}
	trips.forEach((trip, index) => (trip[5] = lastTime[index] - firstTime[index]));

	const stops: StoredFeed['stops'] = {};
	for await (const row of readZipCsv(path, 'stops.txt')) {
		if (/^\d+$/.test(row.stop_id)) {
			stops[row.stop_id] = [row.stop_name, Number(row.stop_lat), Number(row.stop_lon)];
		}
	}

	let validFrom: string | null = null;
	let validTo: string | null = null;
	for await (const row of readZipCsv(path, 'feed_info.txt')) {
		validFrom = isoDate(row.feed_start_date ?? null);
		validTo = isoDate(row.feed_end_date ?? null);
	}
	return { format: FORMAT, validFrom, validTo, lines, services, trips, stops };
}

function prepare(stored: StoredFeed): Feed {
	const perService = new Map<number, Map<number, number>>();
	for (const [line, , service] of stored.trips) {
		const counts = perService.get(service) ?? new Map<number, number>();
		perService.set(service, counts);
		counts.set(line, (counts.get(line) ?? 0) + 1);
	}
	return {
		...stored,
		services: stored.services.map((service) => ({
			...service,
			added: new Set(service.added),
			removed: new Set(service.removed),
		})),
		perService,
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
	const stored = await parseFeed(archive);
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

function activeServices(feed: Feed, day: string): number[] {
	const date = day.replaceAll('-', '');
	const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
	const active: number[] = [];
	feed.services.forEach((service, index) => {
		const regular =
			service.start <= date && date <= service.end && service.weekdays[weekday] === '1';
		if ((regular && !service.removed.has(date)) || service.added.has(date)) {
			active.push(index);
		}
	});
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

function routeDurations(feed: Feed, days: string[]): Map<string, Map<string, number[]>> {
	const active = new Set(days.flatMap((day) => activeServices(feed, day)));
	const result = new Map<string, Map<string, number[]>>();
	for (const [line, inbound, service, first, last, duration] of feed.trips) {
		if (!active.has(service) || first === last) {
			continue;
		}
		const key = `${feed.lines[line]}|${inbound ? 'inbound' : 'outbound'}`;
		const routes = result.get(key) ?? new Map<string, number[]>();
		result.set(key, routes);
		const route = `${first}>${last}`;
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

function compareStops(before: Feed, after: Feed): GtfsComparison['stops'] {
	const added: GtfsComparison['stops']['added'] = [];
	const removed: GtfsComparison['stops']['removed'] = [];
	const renamed: GtfsComparison['stops']['renamed'] = [];
	const moved: GtfsComparison['stops']['moved'] = [];
	const lonScale = Math.cos((45.76 * Math.PI) / 180);
	for (const [id, [name, lat, lon]] of Object.entries(after.stops)) {
		const previous = before.stops[id];
		if (!previous) {
			added.push({ id: Number(id), name });
			continue;
		}
		if (previous[0] !== name) {
			renamed.push({ id: Number(id), before: previous[0], after: name });
		}
		const meters = Math.round(
			Math.hypot(
				(lat - previous[1]) * METERS_PER_DEGREE,
				(lon - previous[2]) * METERS_PER_DEGREE * lonScale,
			),
		);
		if (meters >= MOVED_M) {
			moved.push({ id: Number(id), name, meters });
		}
	}
	for (const [id, [name]] of Object.entries(before.stops)) {
		if (!after.stops[id]) {
			removed.push({ id: Number(id), name });
		}
	}
	const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'fr');
	return {
		counts: {
			added: added.length,
			removed: removed.length,
			renamed: renamed.length,
			moved: moved.length,
		},
		added: added.sort(byName).slice(0, MAX_LISTED),
		removed: removed.sort(byName).slice(0, MAX_LISTED),
		renamed: renamed.sort((a, b) => a.after.localeCompare(b.after, 'fr')).slice(0, MAX_LISTED),
		moved: moved.sort((a, b) => b.meters - a.meters).slice(0, MAX_LISTED),
	};
}

function versionOf(row: { id: number; importedAt: string }, feed: Feed): Version {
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
	const select = getTclDb().prepare(
		'SELECT id, imported_at AS importedAt, archive FROM gtfs_versions WHERE id = ? AND archive IS NOT NULL',
	);
	const rows = [beforeId, afterId].map(
		(id) => select.get(id) as { id: number; importedAt: string; archive: string } | undefined,
	);
	if (!rows[0] || !rows[1]) {
		return null;
	}
	const [beforeRow, afterRow] = rows as { id: number; importedAt: string; archive: string }[];
	const [before, after] = await Promise.all([
		loadFeed(beforeRow.archive),
		loadFeed(afterRow.archive),
	]);

	const importDays = [parisDay(beforeRow.importedAt), parisDay(afterRow.importedAt)].sort();
	const later = importDays[1];
	const coverage = daysBetween(
		shiftDay(importDays[0], -PAST_DAYS),
		shiftDay(later, AHEAD_DAYS),
	).map((day) => ({
		day,
		before: [...tripsByLine(before, day).values()].reduce((sum, n) => sum + n, 0),
		after: [...tripsByLine(after, day).values()].reduce((sum, n) => sum + n, 0),
	}));

	const ends = [shiftDay(later, COMMON_DAYS), before.validTo, after.validTo].filter(
		(day): day is string => day !== null,
	);
	const common = daysBetween(shiftDay(later, 1), ends.sort()[0]);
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
			if (then === null || now === null || Math.abs(now - then) >= DURATION_STEP_S) {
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
			a.line.localeCompare(b.line, 'fr', { numeric: true }),
	);

	return {
		before: versionOf(beforeRow, before),
		after: versionOf(afterRow, after),
		coverage,
		common: common.length > 0 ? { from: common[0], to: common.at(-1)! } : null,
		lines,
		unchanged,
		stops: compareStops(before, after),
	};
}
