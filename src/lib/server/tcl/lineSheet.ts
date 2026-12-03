import { addDays, todayInParis } from '$lib/server/counters/calendar';
import { getTclDb } from './db';
import { activeServices, getGtfsStatus, lineCatalog, type LineInfo } from './gtfs';
import { lineName } from './lineNames';
import { lineRuns } from './journeys';
import { liveVehicles } from './live';
import { mainPatterns, routeProfiles } from './profiles';
import {
	addHistogram,
	cells,
	compareLines,
	emptyHistogram,
	histogramQuantiles,
	minJourneysFor,
	type Quantiles,
	type TravelDirection,
} from './report';
import { ridgeProfiles } from './ridges';
import { getTclRoutes } from './routes';
import { lineSituations } from './situations';
import { stationLines } from './stopSheet';
import { CELL, GROUP_LINES } from './summary';
import { undergroundTrips } from './underground';

const HISTORY_DAYS = 30;
const MAX_CACHED_LINES = 40;
const MAX_RESUME_DAYS = 400;
const NO_RANGE = '9999-12-31';
const DAY_S = 24 * 3600;
const NIGHT_END_S = 4 * 3600;
const DIRECTIONS: TravelDirection[] = ['outbound', 'inbound'];
const FALLBACK_COLOR = '#6b7280';

export type LineKind = 'metro' | 'funicular' | 'tram' | 'boat' | 'strong' | 'bus' | 'school';

const KINDS: { key: LineKind; label: string; plural: string }[] = [
	{ key: 'metro', label: 'Métro', plural: 'Métro' },
	{ key: 'funicular', label: 'Funiculaire', plural: 'Funiculaires' },
	{ key: 'tram', label: 'Tramway', plural: 'Tramways' },
	{ key: 'boat', label: 'Navette fluviale', plural: 'Navette fluviale' },
	{ key: 'strong', label: 'Ligne forte', plural: 'Lignes fortes' },
	{ key: 'bus', label: 'Bus', plural: 'Bus' },
	{ key: 'school', label: 'Ligne scolaire', plural: 'Lignes scolaires' },
];

export type LineIdentity = {
	line: string;
	label: string;
	kind: LineKind;
	kindLabel: string;
	name: string;
	color: string;
	text: string;
};

type TimetableTrip = {
	direction: string;
	service: string;
	start: number;
	end: number;
	main: boolean;
};

type Timetable = {
	trips: TimetableTrip[];
	patterns: Map<string, { stopIds: number[]; offsets: number[] }>;
};

const timetableCache = new Map<string, { version: string | null; timetable: Timetable }>();
const resumeCache = new Map<string, string | null>();

function kindOf(line: string, info: LineInfo | undefined): LineKind {
	if (info?.school) {
		return 'school';
	}
	if (info?.type === '1' || (!info && /^[ABCD]$/.test(line))) {
		return 'metro';
	}
	if (info?.type === '7' || (!info && /^F\d$/.test(line))) {
		return 'funicular';
	}
	if (info?.type === '0' || (!info && /^(T\d+|RX)$/.test(line))) {
		return 'tram';
	}
	if (info?.type === '4' || (!info && line.startsWith('NAVI'))) {
		return 'boat';
	}
	return /^(C|TB)\d+/.test(line) ? 'strong' : 'bus';
}

function identity(line: string, info: LineInfo | undefined): LineIdentity {
	const kind = kindOf(line, info);
	const name = info?.name ?? '';
	return {
		line,
		label: kind === 'boat' ? 'Navigône' : line,
		kind,
		kindLabel: KINDS.find((item) => item.key === kind)?.label ?? '',
		name: name.startsWith(`${line} - `) ? name.slice(line.length + 3) : name,
		color: info?.color ?? FALLBACK_COLOR,
		text: info?.color ? info.text : '#ffffff',
	};
}

export async function lineIndex() {
	const catalog = await lineCatalog();
	const lines = Object.keys(catalog)
		.filter((line) => /^[A-Z0-9]+$/.test(line))
		.sort(compareLines)
		.map((line) => identity(line, catalog[line]));
	return KINDS.map(({ key, plural }) => ({
		kind: key,
		label: plural,
		lines: lines.filter((line) => line.kind === key),
	})).filter((group) => group.lines.length > 0);
}

function median(values: number[]): number | null {
	if (values.length === 0) {
		return null;
	}
	const sorted = [...values].sort((a, b) => a - b);
	const middle = (sorted.length - 1) / 2;
	return Math.round((sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2);
}

function timetable(line: string): Timetable {
	const version = getGtfsStatus().importedAt;
	const cached = timetableCache.get(line);
	if (cached && cached.version === version) {
		return cached.timetable;
	}
	const main = mainPatterns(line);
	const keys = new Map([...main].map(([direction, stopIds]) => [direction, stopIds.join(',')]));
	const samples = new Map(
		[...main].map(([direction, stopIds]) => [direction, stopIds.map((): number[] => [])]),
	);
	const trips: TimetableTrip[] = [];
	let trip: number | null = null;
	let direction = '';
	let service = '';
	let stopIds: number[] = [];
	let arrivals: number[] = [];
	const flush = () => {
		if (stopIds.length < 2) {
			return;
		}
		const followsMain = keys.get(direction) === stopIds.join(',');
		if (followsMain) {
			const lists = samples.get(direction)!;
			arrivals.forEach((arrival, index) => lists[index].push(arrival - arrivals[0]));
		}
		trips.push({
			direction,
			service,
			start: arrivals[0],
			end: arrivals[arrivals.length - 1],
			main: followsMain,
		});
	};
	const rows = getTclDb()
		.prepare(
			`SELECT st.trip, t.direction, t.service_id AS service, st.stop_id AS stopId, st.arrival
			 FROM gtfs_trips t JOIN gtfs_stop_times st ON st.trip = t.id
			 WHERE t.line = ? ORDER BY st.trip, st.seq`,
		)
		.iterate(line) as IterableIterator<{
		trip: number;
		direction: string;
		service: string;
		stopId: number;
		arrival: number;
	}>;
	for (const row of rows) {
		if (row.trip !== trip) {
			flush();
			trip = row.trip;
			direction = row.direction;
			service = row.service;
			stopIds = [];
			arrivals = [];
		}
		stopIds.push(row.stopId);
		arrivals.push(row.arrival);
	}
	flush();

	const result: Timetable = {
		trips,
		patterns: new Map(
			[...main].map(([key, ids]) => [
				key,
				{ stopIds: ids, offsets: samples.get(key)!.map((list) => median(list) ?? 0) },
			]),
		),
	};
	if (timetableCache.size >= MAX_CACHED_LINES) {
		timetableCache.clear();
	}
	timetableCache.set(line, { version, timetable: result });
	return result;
}

function serviceOn(table: Timetable, direction: string, day: string) {
	const services = activeServices(day);
	const trips = table.trips.filter(
		(trip) => trip.direction === direction && services.has(trip.service),
	);
	const starts = trips
		.map((trip) => (trip.start < NIGHT_END_S ? trip.start + DAY_S : trip.start))
		.sort((a, b) => a - b);
	const hours = new Map<number, number>();
	for (const start of starts) {
		const hour = Math.floor(start / 3600);
		hours.set(hour, (hours.get(hour) ?? 0) + 1);
	}
	return {
		trips: starts.length,
		first: starts[0] ?? null,
		last: starts.at(-1) ?? null,
		duration:
			median(trips.filter((trip) => trip.main).map((trip) => trip.end - trip.start)) ??
			table.patterns.get(direction)?.offsets.at(-1) ??
			null,
		hourly: [...hours]
			.sort((a, b) => a[0] - b[0])
			.map(([hour, departures]) => ({ hour, departures })),
	};
}

function punctuality(line: string, since: string) {
	const rows = getTclDb()
		.prepare(
			'SELECT line, direction, day, hour, histogram FROM delays WHERE line IN (?, ?) AND day >= ?',
		)
		.all(line, GROUP_LINES.network, since) as {
		line: string;
		direction: string;
		day: string;
		hour: number;
		histogram: string;
	}[];
	const sums = new Map<string, number[]>();
	const add = (key: string, histogram: number[]) => {
		const target = sums.get(key) ?? emptyHistogram();
		sums.set(key, target);
		addHistogram(target, histogram);
	};
	const days = new Set<string>();
	const hours = new Set<number>();
	for (const row of rows) {
		const histogram = JSON.parse(row.histogram) as number[];
		if (row.line !== line) {
			add('network', histogram);
			add(`network|${row.day}`, histogram);
			add(`network-hour|${row.hour}`, histogram);
			continue;
		}
		days.add(row.day);
		hours.add(row.hour);
		add('line', histogram);
		add(`day|${row.day}`, histogram);
		add(`hour|${row.hour}`, histogram);
		add(`slot|${row.day}|${row.hour}`, histogram);
		add(`direction|${row.direction}`, histogram);
	}
	const pick = (key: string): Quantiles => histogramQuantiles(sums.get(key) ?? emptyHistogram());
	return {
		since,
		days: days.size,
		overall: pick('line'),
		network: pick('network'),
		directions: Object.fromEntries(
			DIRECTIONS.map((direction) => [direction, pick(`direction|${direction}`)]),
		) as Record<TravelDirection, Quantiles>,
		daily: [...days].sort().map((day) => ({
			day,
			line: pick(`day|${day}`),
			network: pick(`network|${day}`),
		})),
		hourly: [...hours]
			.sort((a, b) => a - b)
			.map((hour) => ({
				hour,
				...pick(`hour|${hour}`),
				network: pick(`network-hour|${hour}`),
			})),
		heatmap: [...days].sort().map((day) => ({
			day,
			hours: Array.from({ length: 24 }, (_, hour) =>
				sums.has(`slot|${day}|${hour}`) ? pick(`slot|${day}|${hour}`) : null,
			),
		})),
	};
}

function isoDay(compact: string | null): string | null {
	return compact && /^\d{8}$/.test(compact)
		? `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6)}`
		: null;
}

function nextServiceDay(line: string, table: Timetable, today: string): string | null {
	const gtfs = getGtfsStatus();
	const key = [line, today, gtfs.importedAt].join('|');
	const cached = resumeCache.get(key);
	if (cached !== undefined) {
		return cached;
	}
	const services = new Set(table.trips.map((trip) => trip.service));
	const limit = isoDay(gtfs.validTo);
	let found: string | null = null;
	for (let offset = 1; offset <= MAX_RESUME_DAYS && found === null; offset++) {
		const day = addDays(today, offset);
		if (limit !== null && day > limit) {
			break;
		}
		const active = activeServices(day);
		for (const service of services) {
			if (active.has(service)) {
				found = day;
				break;
			}
		}
	}
	if (resumeCache.size >= MAX_CACHED_LINES * 5) {
		resumeCache.clear();
	}
	resumeCache.set(key, found);
	return found;
}

function runsOn(line: string, day: string): boolean {
	const active = activeServices(day);
	const rows = getTclDb()
		.prepare('SELECT DISTINCT service_id AS service FROM gtfs_trips WHERE line = ?')
		.all(line) as { service: string }[];
	return rows.some((row) => active.has(row.service));
}

function isServed(line: string): boolean {
	return (
		getTclDb().prepare('SELECT 1 FROM stops WHERE lines LIKE ? LIMIT 1').get(`%${line}:%`) !==
		undefined
	);
}

export async function lineSheet(code: string) {
	const line = lineName(code.toUpperCase());
	if (!/^[A-Z0-9]+$/.test(line)) {
		return null;
	}
	const catalog = await lineCatalog();
	const table = timetable(line);
	if (!catalog[line] && table.patterns.size === 0 && !isServed(line)) {
		return null;
	}
	const about = identity(line, catalog[line]);
	const underground = about.kind === 'metro' || about.kind === 'funicular';
	const db = getTclDb();
	const today = todayInParis();
	const since = addDays(today, -HISTORY_DAYS);
	const routes = await getTclRoutes([line]);
	const stamp =
		(db.prepare('SELECT MAX(computed_at) AS stamp FROM days').get() as { stamp: string | null })
			.stamp ?? '';
	const profiles = routeProfiles({
		cacheKey: ['fiche', line, since, stamp].join('|'),
		lines: [line],
		directions: null,
		ranges: { before: { from: since, to: today }, after: { from: NO_RANGE, to: NO_RANGE } },
		windows: { day: null },
		routes,
	});

	const stopIds = [...new Set([...table.patterns.values()].flatMap((item) => item.stopIds))];
	const stopRows =
		stopIds.length === 0
			? []
			: (db
					.prepare(
						`SELECT g.id, COALESCE(s.name, g.name) AS name, COALESCE(s.lat, g.lat) AS lat, COALESCE(s.lon, g.lon) AS lon, s.pmr
						 FROM gtfs_stops g LEFT JOIN stops s ON s.id = g.id WHERE g.id IN (${stopIds.map(() => '?').join(',')})`,
					)
					.all(...stopIds) as {
					id: number;
					name: string;
					lat: number;
					lon: number;
					pmr: number | null;
				}[]);
	const stopsById = new Map(stopRows.map((stop) => [stop.id, stop]));
	const order = new Map(KINDS.map((item, index) => [item.key, index]));
	const badges: Record<string, LineIdentity> = {};
	const connections = (id: number): string[] =>
		stationLines(id)
			.filter((other) => other !== line && !catalog[other]?.school && !/^JD\d/.test(other))
			.map((other) => (badges[other] ??= identity(other, catalog[other])))
			.sort(
				(a, b) =>
					(order.get(a.kind) ?? 0) - (order.get(b.kind) ?? 0) || compareLines(a.line, b.line),
			)
			.map((other) => other.line);

	const directions = DIRECTIONS.flatMap((direction) => {
		const pattern = table.patterns.get(direction);
		if (!pattern || pattern.stopIds.some((id) => !stopsById.has(id))) {
			return [];
		}
		const profile = profiles.find((item) => item.direction === direction);
		const stops = pattern.stopIds.map((id, index) => {
			const stop = stopsById.get(id)!;
			return {
				id,
				name: stop.name,
				lat: Math.round(stop.lat * 1e5) / 1e5,
				lon: Math.round(stop.lon * 1e5) / 1e5,
				planned: pattern.offsets[index],
				delay: profile?.delays.day.before[index] ?? null,
				dwell: profile?.dwells.day.before[index] ?? null,
				connections: connections(id),
				pmr: stop.pmr === null ? null : stop.pmr === 1,
			};
		});
		return [
			{
				key: direction,
				origin: stops[0].name,
				headsign: stops[stops.length - 1].name,
				stops,
				service: serviceOn(table, direction, today),
			},
		];
	});

	const activeToday = activeServices(today);
	const pause =
		table.trips.length === 0 || table.trips.some((trip) => activeToday.has(trip.service))
			? null
			: {
					resume: nextServiceDay(line, table, today),
					until: isoDay(getGtfsStatus().validTo),
					relays: [`BRM${line}`, `BR${line}`]
						.filter((code) => catalog[code] && runsOn(code, today))
						.map((code) => (badges[code] ??= identity(code, catalog[code])).line),
				};

	const range = { from: since, to: today };
	const counted = (
		db.prepare('SELECT COUNT(*) AS n FROM days WHERE day BETWEEN ? AND ?').get(since, today) as {
			n: number;
		}
	).n;
	const minJourneys = minJourneysFor(counted);
	const delayMap = underground
		? null
		: {
				cell: CELL,
				cells: Object.fromEntries(
					DIRECTIONS.map((direction) => [
						direction,
						cells(
							{
								key: `fiche:${line}:${direction}`,
								sens: null,
								lines: [line],
								directions: { [line]: direction },
							},
							range,
							minJourneys,
							stamp,
							null,
						),
					]),
				) as Record<TravelDirection, ReturnType<typeof cells>>,
				ridges: ridgeProfiles({
					cacheKey: ['fiche', line, since, stamp, minJourneys].join('|'),
					lines: [line],
					directions: null,
					ranges: { before: range, after: { from: NO_RANGE, to: NO_RANGE } },
					weekdays: null,
					routes,
					cell: CELL,
					minJourneys,
				}).map((ridge) => ({
					key: ridge.key,
					line: ridge.line,
					direction: ridge.direction,
					headsign: ridge.headsign,
					points: ridge.points,
					stops: ridge.stops,
					stretchLead: ridge.stretchLead,
					values: ridge.values.before,
				})),
			};

	return {
		...about,
		today,
		since,
		pause,
		directions,
		badges,
		routes,
		delayMap,
		profiles: profiles.map((profile) => ({
			key: profile.key,
			line: profile.line,
			direction: profile.direction,
			headsign: profile.headsign,
			stops: profile.stops,
			segments: profile.segments.day,
			delays: profile.delays.day,
			dwells: profile.dwells.day,
		})),
		punctuality: punctuality(line, since),
		runs: underground ? null : lineRuns(line, since),
		now: underground ? { receivedAt: null, vehicles: [] } : liveVehicles(line),
		trips: underground ? undergroundTrips().filter((trip) => trip.line === line) : [],
		situations: await lineSituations(line),
	};
}

export type LineSheet = NonNullable<Awaited<ReturnType<typeof lineSheet>>>;
