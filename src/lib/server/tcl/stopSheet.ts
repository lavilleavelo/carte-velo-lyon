import { env } from '$env/dynamic/private';
import { DELAY_BINS, delayBin } from '$lib/components/tcl/delays';
import { getTclDb } from './db';
import { parisHour } from './summary';

const PASSAGES_URL =
	'https://data.grandlyon.com/fr/datapusher/ws/rdata/tcl_sytral.tclpassagearret/all.json';
const NEXT_TTL_MS = 20_000;
const STOPS_TTL_MS = 60 * 60 * 1000;
const STATION_RADIUS_M = 200;
const HISTORY_DAYS = 30;
const LATE_S = 180;
const MAX_NEXT = 12;
const MAX_CACHED_STOPS = 500;

export type StopAccess = { pmr: boolean | null; lift: boolean | null; escalator: boolean | null };

type Stop = {
	id: number;
	name: string;
	lat: number;
	lon: number;
	lines: string[];
	access: StopAccess;
};

export type CompactStop = [id: number, name: string, lat: number, lon: number, lines: string];

export type NextPassage = { line: string; destination: string; at: number; live: boolean };

export type StopHistoryHour = { hour: number; n: number; median: number };

export type StopHistoryRow = {
	stopId: number;
	line: string;
	direction: string;
	n: number;
	median: number;
	late: number;
	bins: number[];
	week: StopHistoryHour[];
	weekend: StopHistoryHour[];
};

export type StopSheet = {
	id: number;
	name: string;
	lat: number;
	lon: number;
	lines: string[];
	access: StopAccess;
	history: { days: number; rows: StopHistoryRow[] };
};

export type StopNext = {
	available: boolean;
	items: NextPassage[];
	destinations: Record<string, string>;
};

let stopCache: { at: number; byId: Map<number, Stop> } | null = null;
const nextCache = new Map<number, { at: number; items: (NextPassage & { stopId: number })[] }>();

function stopsById(): Map<number, Stop> {
	if (!stopCache || Date.now() - stopCache.at > STOPS_TTL_MS) {
		const rows = getTclDb()
			.prepare('SELECT id, name, lat, lon, lines, pmr, lift, escalator FROM stops')
			.all() as {
			id: number;
			name: string;
			lat: number;
			lon: number;
			lines: string;
			pmr: number | null;
			lift: number | null;
			escalator: number | null;
		}[];
		const flag = (value: number | null) => (value === null ? null : value === 1);
		const byId = new Map<number, Stop>();
		for (const row of rows) {
			byId.set(row.id, {
				id: row.id,
				name: row.name,
				lat: Math.round(row.lat * 1e5) / 1e5,
				lon: Math.round(row.lon * 1e5) / 1e5,
				lines: [...new Set(row.lines.split(',').map((entry) => entry.split(':')[0]))].filter(
					(line) => line !== '',
				),
				access: { pmr: flag(row.pmr), lift: flag(row.lift), escalator: flag(row.escalator) },
			});
		}
		stopCache = { at: Date.now(), byId };
	}
	return stopCache.byId;
}

export function allStops(): CompactStop[] {
	return [...stopsById().values()]
		.filter((stop) => stop.lines.length > 0)
		.map((stop) => [stop.id, stop.name, stop.lat, stop.lon, stop.lines.join(',')]);
}

function metersBetween(a: Stop, b: Stop): number {
	const dLat = (b.lat - a.lat) * 111_320;
	const dLon = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
	return Math.hypot(dLat, dLon);
}

function station(stop: Stop): Stop[] {
	return [...stopsById().values()].filter(
		(other) => other.name === stop.name && metersBetween(stop, other) <= STATION_RADIUS_M,
	);
}

export function stationLines(id: number): string[] {
	const stop = stopsById().get(id);
	return stop ? [...new Set(station(stop).flatMap((item) => item.lines))] : [];
}

function parisEpoch(local: string): number | null {
	const utc = Date.parse(`${local.replace(' ', 'T')}Z`);
	if (Number.isNaN(utc)) {
		return null;
	}
	const wall = Date.parse(
		`${new Date(utc).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).replace(' ', 'T')}Z`,
	);
	return utc - (wall - utc);
}

async function fetchNext(stopId: number, authorization: string) {
	const cached = nextCache.get(stopId);
	if (cached && Date.now() - cached.at < NEXT_TTL_MS) {
		return cached.items;
	}
	const params = new URLSearchParams({
		field: 'id',
		value: String(stopId),
		compact: 'false',
		maxfeatures: '200',
	});
	const response = await fetch(`${PASSAGES_URL}?${params}`, {
		headers: { Authorization: authorization, 'User-Agent': 'carte-velo-lyon' },
		signal: AbortSignal.timeout(10_000),
	});
	if (!response.ok) {
		throw new Error(`HTTP ${response.status}`);
	}
	const body = (await response.json()) as { values?: Record<string, unknown>[] };
	const items = (body.values ?? []).flatMap((value) => {
		const at = typeof value.heurepassage === 'string' ? parisEpoch(value.heurepassage) : null;
		if (at === null || typeof value.ligne !== 'string') {
			return [];
		}
		return [
			{
				stopId,
				line: value.ligne.toUpperCase(),
				destination: typeof value.direction === 'string' ? value.direction : '',
				at,
				live: value.type === 'E',
			},
		];
	});
	if (nextCache.size >= MAX_CACHED_STOPS) {
		nextCache.clear();
	}
	nextCache.set(stopId, { at: Date.now(), items });
	return items;
}

async function nextPassages(stops: Stop[]) {
	const login = env.GRANDLYON_LOGIN;
	const password = env.GRANDLYON_PASSWORD;
	if (!login || !password) {
		return { available: false, items: [] as (NextPassage & { stopId: number })[] };
	}
	const authorization = `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`;
	try {
		const lists = await Promise.all(stops.map((stop) => fetchNext(stop.id, authorization)));
		return { available: true, items: lists.flat() };
	} catch (error) {
		console.error('[tcl] next passages failed:', error);
		return { available: false, items: [] as (NextPassage & { stopId: number })[] };
	}
}

function quantile(sorted: number[], q: number): number {
	const position = (sorted.length - 1) * q;
	const low = Math.floor(position);
	const high = Math.ceil(position);
	return Math.round(sorted[low] + (sorted[high] - sorted[low]) * (position - low));
}

function hourly(hours: number[][]): StopHistoryHour[] {
	return hours.flatMap((delays, hour) =>
		delays.length === 0
			? []
			: [
					{
						hour,
						n: delays.length,
						median: quantile(
							delays.sort((a, b) => a - b),
							0.5,
						),
					},
				],
	);
}

function history(stops: Stop[]) {
	const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);
	const ids = stops.map((stop) => stop.id);
	const rows = getTclDb()
		.prepare(
			`SELECT stop_id AS stopId, line, direction, day, aimed, actual - aimed AS delay
			 FROM passages WHERE stop_id IN (${ids.map(() => '?').join(',')}) AND day >= ?`,
		)
		.all(...ids, since) as {
		stopId: number;
		line: string;
		direction: string;
		day: string;
		aimed: number;
		delay: number;
	}[];
	const groups = new Map<
		string,
		{
			stopId: number;
			line: string;
			direction: string;
			delays: number[];
			week: number[][];
			weekend: number[][];
		}
	>();
	const days = new Map<string, boolean>();
	const slots = new Map<number, number>();
	for (const row of rows) {
		let weekend = days.get(row.day);
		if (weekend === undefined) {
			weekend = [0, 6].includes(new Date(`${row.day}T12:00:00Z`).getUTCDay());
			days.set(row.day, weekend);
		}
		const key = `${row.stopId}|${row.line}|${row.direction}`;
		const group = groups.get(key) ?? {
			stopId: row.stopId,
			line: row.line,
			direction: row.direction,
			delays: [],
			week: Array.from({ length: 24 }, () => []),
			weekend: Array.from({ length: 24 }, () => []),
		};
		const slot = Math.floor(row.aimed / 3600);
		let hour = slots.get(slot);
		if (hour === undefined) {
			hour = parisHour(row.aimed * 1000);
			slots.set(slot, hour);
		}
		group.delays.push(row.delay);
		(weekend ? group.weekend : group.week)[hour].push(row.delay);
		groups.set(key, group);
	}
	return {
		days: days.size,
		rows: [...groups.values()]
			.map((group): StopHistoryRow => {
				const sorted = group.delays.sort((a, b) => a - b);
				const bins = DELAY_BINS.map(() => 0);
				for (const delay of sorted) {
					bins[delayBin(delay)] += 1;
				}
				return {
					stopId: group.stopId,
					line: group.line,
					direction: group.direction,
					n: sorted.length,
					median: quantile(sorted, 0.5),
					late: sorted.filter((delay) => delay >= LATE_S).length / sorted.length,
					bins,
					week: hourly(group.week),
					weekend: hourly(group.weekend),
				};
			})
			.sort((a, b) => b.n - a.n),
	};
}

export function stopSheet(id: number): StopSheet | null {
	const stop = stopsById().get(id);
	if (!stop) {
		return null;
	}
	const stops = station(stop);
	return {
		id: stop.id,
		name: stop.name,
		lat: stop.lat,
		lon: stop.lon,
		lines: [...new Set(stops.flatMap((item) => item.lines))],
		access: stop.access,
		history: history(stops),
	};
}

export async function stopNext(id: number): Promise<StopNext | null> {
	const stop = stopsById().get(id);
	if (!stop) {
		return null;
	}
	const next = await nextPassages(station(stop));
	const destinations: Record<string, string> = {};
	for (const item of next.items) {
		const key = `${item.stopId}|${item.line}`;
		if (item.destination && !(key in destinations)) {
			destinations[key] = item.destination;
		}
	}
	const now = Date.now();
	return {
		available: next.available,
		items: next.items
			.filter((item) => item.at >= now - 60_000)
			.sort((a, b) => a.at - b.at)
			.slice(0, MAX_NEXT)
			.map(({ line, destination, at, live }) => ({ line, destination, at, live })),
		destinations,
	};
}
