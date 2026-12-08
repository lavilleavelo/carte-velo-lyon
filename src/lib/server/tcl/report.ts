import { addDays } from '$lib/server/counters/calendar';
import { APPROACH, approachPairs, plannedSeconds, type ApproachPair } from './approach';
import { getTclStatus, grenetteLines } from './collector';
import { getTclDb } from './db';
import { getGtfsStatus } from './gtfs';
import { plannedApproachTimes, plannedHours } from './planned';
import { mainPatterns, routeProfiles } from './profiles';
import { ridgeProfiles } from './ridges';
import { getTclRoutes, type RouteCollection } from './routes';
import {
	CELL,
	DELAY_BUCKETS,
	GROUP_LINES,
	getTclSummaryStatus,
	parisHour,
	type Direction,
} from './summary';

export const REOPENING_DAY = '2026-12-09';

export const WINDOWS = {
	day: { label: 'Toute la journée', hours: null },
	morning: { label: 'Pointe du matin (7 h à 9 h)', hours: [7, 8] },
	evening: { label: 'Pointe du soir (16 h à 19 h)', hours: [16, 17, 18] },
} as const;

export type WindowKey = keyof typeof WINDOWS | 'custom';

type Windows = Partial<Record<WindowKey, { label: string; hours: readonly number[] | null }>>;

const DAY_TYPES = {
	semaine: [1, 2, 3, 4, 5],
	weekend: [0, 6],
} as const;

export type DayType = keyof typeof DAY_TYPES;

const DIRECTIONS: Direction[] = ['east', 'west'];
const MIN_HOURLY_SAMPLES = 3;
const CROSSING_SLOT_MINUTES = [15, 30, 60];
const CROSSING_SLOT_SAMPLES = 5;
const CROSSING_SERVICE_HOURS = 18;
const RECENT_CELL_DAYS = 28;
const GRENETTE_SENS = 'est';
const MAX_ROUTE_LINES = 8;
const IGNORED_MIN_SHARE = 0.05;
const BUCKET_COUNT = DELAY_BUCKETS.max - DELAY_BUCKETS.min + 1;

export type Period = 'before' | 'after';

export type Quantiles = { n: number; median: number | null; p90: number | null };

export type TravelDirection = 'outbound' | 'inbound';

const HEADINGS = {
	est: { axis: 'lon', sign: 1, label: 'vers l’est' },
	ouest: { axis: 'lon', sign: -1, label: 'vers l’ouest' },
	nord: { axis: 'lat', sign: 1, label: 'vers le nord' },
	sud: { axis: 'lat', sign: -1, label: 'vers le sud' },
} as const;

type Heading = keyof typeof HEADINGS;

export type Sens = 'aller' | 'retour' | Heading;

export type Selection = {
	key: string;
	label: string;
	lines: string[] | null;
	sens: Sens | null;
	directions: Record<string, TravelDirection> | null;
};

type DayRow = {
	day: string;
	complete: number;
	computed_at: string;
	vm_records: number;
	vm_max_gap_s: number | null;
	vm_bytes: number;
	et_bytes: number;
	sx_bytes: number;
	stops_bytes: number;
};

type CellRow = [latIndex: number, lonIndex: number, journeys: number, lost: number, spent: number];

const cellCache = new Map<string, CellRow[]>();

function inHours(hour: number, hours: readonly number[] | null): boolean {
	return hours === null || hours.includes(hour);
}

function perWindow<T>(windows: Windows, build: (hours: readonly number[] | null) => T) {
	return Object.fromEntries(
		Object.entries(windows).map(([key, window]) => [key, build(window.hours)]),
	) as Record<WindowKey, T>;
}

function parseWindows(params: URLSearchParams) {
	const [from, to] = ['h_de', 'h_a'].map((name) => {
		const value = params.get(name) ?? '';
		return /^\d{1,2}$/.test(value) ? Number(value) : NaN;
	});
	const hours = from < to && to <= 24 ? { from, to } : null;
	const windows: Windows = {
		...WINDOWS,
		...(hours
			? {
					custom: {
						label: `De ${from} h à ${to} h`,
						hours: Array.from({ length: to - from }, (_, index) => from + index),
					},
				}
			: {}),
	};
	return { hours, windows };
}

function parseDayType(value: string | null): DayType | null {
	return value !== null && Object.hasOwn(DAY_TYPES, value) ? (value as DayType) : null;
}

function weekdayOf(day: string): number {
	return new Date(`${day}T12:00:00Z`).getUTCDay();
}

function dayTypeOf(day: string): DayType {
	return (DAY_TYPES.weekend as readonly number[]).includes(weekdayOf(day)) ? 'weekend' : 'semaine';
}

export type Ranges = Record<Period, { from: string; to: string }>;

type Scope = {
	selection: Selection;
	days: string[];
	counted: Set<string>;
	weekdays: readonly number[] | null;
	ranges: Ranges;
	windows: Windows;
};

function periodOf(day: string, ranges: Ranges): Period | null {
	if (day >= ranges.before.from && day <= ranges.before.to) {
		return 'before';
	}
	if (day >= ranges.after.from && day <= ranges.after.to) {
		return 'after';
	}
	return null;
}

const PARIS_CLOCK = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Europe/Paris',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23',
});

function parisSlot(epochMs: number, minutes: number): number {
	const [hour, minute] = PARIS_CLOCK.format(epochMs).split(':').map(Number);
	return (hour % 24) + (Math.floor(minute / minutes) * minutes) / 60;
}

function isoDay(value: string | null): string | null {
	return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
		? value
		: null;
}

function previousDay(day: string): string {
	const date = new Date(`${day}T12:00:00Z`);
	date.setUTCDate(date.getUTCDate() - 1);
	return date.toISOString().slice(0, 10);
}

export function parseRanges(params: URLSearchParams, days: string[]): Ranges {
	const first = days[0] ?? REOPENING_DAY;
	const last = days.at(-1) ?? REOPENING_DAY;
	const ranges: Ranges = {
		before: {
			from: isoDay(params.get('ref_du')) ?? first,
			to: isoDay(params.get('ref_au')) ?? previousDay(REOPENING_DAY),
		},
		after: {
			from: isoDay(params.get('cmp_du')) ?? REOPENING_DAY,
			to: isoDay(params.get('cmp_au')) ?? (last > REOPENING_DAY ? last : REOPENING_DAY),
		},
	};
	for (const range of Object.values(ranges)) {
		if (range.from > range.to) {
			[range.from, range.to] = [range.to, range.from];
		}
	}
	return ranges;
}

function quantile(sorted: number[], q: number): number | null {
	if (sorted.length === 0) {
		return null;
	}
	const position = (sorted.length - 1) * q;
	const low = Math.floor(position);
	const high = Math.ceil(position);
	return Math.round(sorted[low] + (sorted[high] - sorted[low]) * (position - low));
}

function quantiles(values: number[]): Quantiles {
	const sorted = [...values].sort((a, b) => a - b);
	return { n: sorted.length, median: quantile(sorted, 0.5), p90: quantile(sorted, 0.9) };
}

export function emptyHistogram(): number[] {
	return Array.from({ length: BUCKET_COUNT }, () => 0);
}

export function addHistogram(target: number[], source: number[]): void {
	source.forEach((value, index) => (target[index] += value));
}

function histogramQuantile(histogram: number[], total: number, q: number): number {
	const target = q * total;
	let cumulative = 0;
	for (let index = 0; index < histogram.length; index++) {
		const count = histogram[index];
		if (count > 0 && cumulative + count >= target) {
			const value = DELAY_BUCKETS.min + index + (target - cumulative) / count;
			return Math.round(value * 10) / 10;
		}
		cumulative += count;
	}
	return DELAY_BUCKETS.max + 1;
}

export function histogramQuantiles(histogram: number[]): Quantiles {
	const n = histogram.reduce((sum, value) => sum + value, 0);
	if (n === 0) {
		return { n, median: null, p90: null };
	}
	return {
		n,
		median: histogramQuantile(histogram, n, 0.5),
		p90: histogramQuantile(histogram, n, 0.9),
	};
}

export function compareLines(a: string, b: string): number {
	return a.localeCompare(b, 'fr', { numeric: true });
}

export function studyLines(): string[] {
	return grenetteLines();
}

export function lineGroups() {
	const rows = getTclDb()
		.prepare("SELECT DISTINCT line FROM delays WHERE line NOT LIKE '\\_%' ESCAPE '\\'")
		.all() as { line: string }[];
	const lines = rows.map((row) => row.line).sort(compareLines);
	const tram = (line: string) => /^T\d+$/.test(line);
	const strong = (line: string) => /^(C|TB)\d+/.test(line);
	return [
		{ label: 'Trams', lines: lines.filter(tram) },
		{ label: 'Lignes fortes', lines: lines.filter(strong) },
		{ label: 'Autres lignes', lines: lines.filter((line) => !tram(line) && !strong(line)) },
	].filter((group) => group.lines.length > 0);
}

export function parseSelection(values: string[], grenette: string[]): Selection {
	const codes = [
		...new Set(
			values
				.flatMap((value) => value.split(','))
				.map((value) => value.trim().toUpperCase())
				.filter((value) => /^[A-Z0-9]+$/.test(value)),
		),
	];
	if (codes.includes('RESEAU')) {
		return { key: 'reseau', label: 'Tout le réseau', lines: null, sens: null, directions: null };
	}
	const lines = codes.filter((code) => code !== 'GRENETTE').sort(compareLines);
	if (
		lines.length === 0 ||
		(lines.length === grenette.length && lines.every((line) => grenette.includes(line)))
	) {
		return {
			key: 'grenette',
			label: 'Lignes de la rue Grenette',
			lines: grenette,
			sens: null,
			directions: null,
		};
	}
	const label =
		lines.length === 1
			? `Ligne ${lines[0]}`
			: lines.length <= 6
				? `Lignes ${lines.join(', ')}`
				: `${lines.length} lignes`;
	return { key: lines.join(','), label, lines, sens: null, directions: null };
}

function placeholders(values: unknown[]): string {
	return values.map(() => '?').join(',');
}

function directionFilter(
	selection: Pick<Selection, 'directions'>,
	prefix = '',
): { sql: string | null; values: string[] } {
	if (!selection.directions) {
		return { sql: null, values: [] };
	}
	const values = Object.entries(selection.directions).map(
		([line, direction]) => `${line}|${direction}`,
	);
	return {
		sql: `${prefix}line || '|' || ${prefix}direction IN (${placeholders(values)})`,
		values,
	};
}

function delayData({ selection, days, counted, ranges, windows }: Scope) {
	const series = [
		{
			key: 'selection',
			label: selection.label,
			lines: selection.lines ?? [GROUP_LINES.network],
		},
		...(selection.lines
			? [
					{
						key: 'fortes',
						label: 'Autres lignes fortes (C, TB)',
						lines: [GROUP_LINES.strong],
					},
					{ key: 'trams', label: 'Trams', lines: [GROUP_LINES.trams] },
				]
			: []),
	];
	const allLines = series.flatMap((item) => item.lines);
	const filter = directionFilter(selection);
	const rows = getTclDb()
		.prepare(
			`SELECT line, day, hour, histogram FROM delays WHERE line IN (${placeholders(allLines)})
			 ${filter.sql ? `AND (${filter.sql} OR line LIKE '\\_%' ESCAPE '\\')` : ''}`,
		)
		.all(...allLines, ...filter.values) as {
		line: string;
		day: string;
		hour: number;
		histogram: string;
	}[];

	const seriesOf = new Map<string, string[]>();
	for (const item of series) {
		for (const line of item.lines) {
			seriesOf.set(line, [...(seriesOf.get(line) ?? []), item.key]);
		}
	}

	const byDayHour = new Map<string, Map<string, number[]>>();
	for (const row of rows) {
		if (!counted.has(row.day)) {
			continue;
		}
		const histogram = JSON.parse(row.histogram) as number[];
		for (const key of seriesOf.get(row.line) ?? []) {
			const slotKey = `${row.day}|${row.hour}`;
			const perSeries = byDayHour.get(slotKey) ?? new Map<string, number[]>();
			byDayHour.set(slotKey, perSeries);
			const target = perSeries.get(key) ?? emptyHistogram();
			perSeries.set(key, target);
			addHistogram(target, histogram);
		}
	}

	const sumWhere = (key: string, predicate: (day: string, hour: number) => boolean) => {
		const total = emptyHistogram();
		for (const [slotKey, perSeries] of byDayHour) {
			const [day, hour] = slotKey.split('|');
			const histogram = perSeries.get(key);
			if (histogram && predicate(day, Number(hour))) {
				addHistogram(total, histogram);
			}
		}
		return histogramQuantiles(total);
	};

	const daily = perWindow(windows, (hours) =>
		days.map((day) => ({
			day,
			...Object.fromEntries(
				series.map((item) => [
					item.key,
					sumWhere(item.key, (d, hour) => d === day && inHours(hour, hours)),
				]),
			),
		})),
	) as Record<WindowKey, ({ day: string } & Record<string, Quantiles>)[]>;

	const heatmap = days.map((day) => ({
		day,
		hours: Array.from({ length: 24 }, (_, hour) => {
			const histogram = byDayHour.get(`${day}|${hour}`)?.get('selection');
			return histogram ? histogramQuantiles(histogram) : null;
		}),
	}));

	const hourly = Array.from({ length: 24 }, (_, hour) => ({
		hour,
		before: sumWhere('selection', (day, h) => h === hour && periodOf(day, ranges) === 'before'),
		after: sumWhere('selection', (day, h) => h === hour && periodOf(day, ranges) === 'after'),
	})).filter((row) => row.before.n > 0 || row.after.n > 0);

	const periods = perWindow(windows, (hours) => ({
		before: sumWhere(
			'selection',
			(day, hour) => periodOf(day, ranges) === 'before' && inHours(hour, hours),
		),
		after: sumWhere(
			'selection',
			(day, hour) => periodOf(day, ranges) === 'after' && inHours(hour, hours),
		),
	}));

	return {
		series: series.map(({ key, label }) => ({ key, label })),
		daily,
		heatmap,
		hourly,
		periods,
	};
}

function ignoredData({ selection, days, counted, windows }: Scope, grenette: string[]) {
	const db = getTclDb();
	const lines = selection.lines;
	const filter = directionFilter(selection);
	const filters = [...(lines ?? []), ...filter.values];
	const selected = [
		...(lines ? [`line IN (${placeholders(lines)})`] : []),
		...(filter.sql ? [filter.sql] : []),
	];
	const kept = db
		.prepare(
			`SELECT day, hour, SUM(count) AS n FROM delays
			 WHERE ${[...selected, ...(lines ? [] : ['line = ?'])].join(' AND ')} GROUP BY day, hour`,
		)
		.all(...filters, ...(lines ? [] : [GROUP_LINES.network])) as {
		day: string;
		hour: number;
		n: number;
	}[];
	const ignored = db
		.prepare(
			`SELECT day, hour, SUM(stale) AS stale, SUM(off_route) AS offRoute FROM ignored_delays
			 ${selected.length > 0 ? `WHERE ${selected.join(' AND ')}` : ''} GROUP BY day, hour`,
		)
		.all(...filters) as { day: string; hour: number; stale: number; offRoute: number }[];

	const daily = perWindow(windows, (hours) =>
		days.map((day) => {
			const inDay = <T extends { day: string; hour: number }>(rows: T[]) =>
				rows.filter((row) => row.day === day && counted.has(day) && inHours(row.hour, hours));
			const stale = inDay(ignored).reduce((sum, row) => sum + row.stale, 0);
			const offRoute = inDay(ignored).reduce((sum, row) => sum + row.offRoute, 0);
			return {
				day,
				records: inDay(kept).reduce((sum, row) => sum + row.n, 0) + stale + offRoute,
				stale,
				offRoute,
			};
		}),
	);

	const byLine = new Map<string, { records: number; stale: number; offRoute: number }>();
	const lineTotals = (line: string) => {
		const totals = byLine.get(line) ?? { records: 0, stale: 0, offRoute: 0 };
		byLine.set(line, totals);
		return totals;
	};
	for (const row of db
		.prepare(
			"SELECT line, SUM(count) AS n FROM delays WHERE line NOT LIKE '\\_%' ESCAPE '\\' GROUP BY line",
		)
		.all() as { line: string; n: number }[]) {
		lineTotals(row.line).records += row.n;
	}
	for (const row of db
		.prepare(
			'SELECT line, SUM(stale) AS stale, SUM(off_route) AS offRoute FROM ignored_delays GROUP BY line',
		)
		.all() as { line: string; stale: number; offRoute: number }[]) {
		const totals = lineTotals(row.line);
		totals.records += row.stale + row.offRoute;
		totals.stale += row.stale;
		totals.offRoute += row.offRoute;
	}
	const rows = [...byLine].map(([line, totals]) => ({
		line,
		...totals,
		share: totals.records > 0 ? (totals.stale + totals.offRoute) / totals.records : 0,
	}));

	return {
		minShare: IGNORED_MIN_SHARE,
		daily,
		total: {
			records: rows.reduce((sum, row) => sum + row.records, 0),
			stale: rows.reduce((sum, row) => sum + row.stale, 0),
			offRoute: rows.reduce((sum, row) => sum + row.offRoute, 0),
		},
		lines: rows
			.filter((row) => grenette.includes(row.line) || row.share >= IGNORED_MIN_SHARE)
			.sort((a, b) => b.share - a.share || compareLines(a.line, b.line)),
	};
}

type CrossingRow = {
	day: string;
	direction: Direction;
	enteredAt: number;
	hour: number;
	seconds: number;
};

function crossingSummary(all: CrossingRow[], { days, counted, ranges, windows }: Scope) {
	const rows = all.filter((row) => counted.has(row.day));

	const pick = (predicate: (row: (typeof rows)[number]) => boolean, source: typeof rows = rows) =>
		quantiles(source.filter(predicate).map((row) => row.seconds));
	const byDay = new Map<string, typeof rows>();
	const counts = new Map<string, number>();
	for (const row of rows) {
		const list = byDay.get(row.day) ?? [];
		list.push(row);
		byDay.set(row.day, list);
		const period = periodOf(row.day, ranges);
		if (period) {
			const key = `${row.direction}|${period}`;
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
	}
	const thinnest = Math.min(...counts.values());
	const slotMinutes =
		CROSSING_SLOT_MINUTES.find(
			(minutes) => (thinnest * minutes) / (CROSSING_SERVICE_HOURS * 60) >= CROSSING_SLOT_SAMPLES,
		) ?? 60;
	const bySlot = new Map<string, number[]>();
	for (const row of rows) {
		const period = periodOf(row.day, ranges);
		if (period) {
			const key = `${row.direction}|${period}|${parisSlot(row.enteredAt * 1000, slotMinutes)}`;
			const values = bySlot.get(key) ?? [];
			values.push(row.seconds);
			bySlot.set(key, values);
		}
	}
	const slotMedian = (direction: Direction, period: Period, hour: number) => {
		const stats = quantiles(bySlot.get(`${direction}|${period}|${hour}`) ?? []);
		return stats.n >= MIN_HOURLY_SAMPLES ? stats.median : null;
	};

	return {
		total: all.length,
		slotMinutes,
		daily: perWindow(
			windows,
			(hours) =>
				Object.fromEntries(
					DIRECTIONS.map((direction) => [
						direction,
						days.map((day) => ({
							day,
							...pick(
								(row) => row.direction === direction && inHours(row.hour, hours),
								byDay.get(day) ?? [],
							),
						})),
					]),
				) as Record<Direction, ({ day: string } & Quantiles)[]>,
		),
		slots: Object.fromEntries(
			DIRECTIONS.map((direction) => [
				direction,
				Array.from({ length: (24 * 60) / slotMinutes }, (_, index) => {
					const hour = (index * slotMinutes) / 60;
					return {
						hour,
						before: slotMedian(direction, 'before', hour),
						after: slotMedian(direction, 'after', hour),
					};
				}).filter((row) => row.before !== null || row.after !== null),
			]),
		) as Record<Direction, { hour: number; before: number | null; after: number | null }[]>,
		periods: perWindow(
			windows,
			(hours) =>
				Object.fromEntries(
					DIRECTIONS.map((direction) => [
						direction,
						{
							before: pick(
								(row) =>
									row.direction === direction &&
									periodOf(row.day, ranges) === 'before' &&
									inHours(row.hour, hours),
							),
							after: pick(
								(row) =>
									row.direction === direction &&
									periodOf(row.day, ranges) === 'after' &&
									inHours(row.hour, hours),
							),
						},
					]),
				) as Record<Direction, Record<Period, Quantiles>>,
		),
	};
}

function crossingHours(all: CrossingRow[], { days, counted, ranges }: Scope) {
	const groups = new Map<string, number[]>();
	const add = (key: string, seconds: number) => {
		const values = groups.get(key) ?? [];
		values.push(seconds);
		groups.set(key, values);
	};
	for (const row of all) {
		if (!counted.has(row.day)) {
			continue;
		}
		add(`${row.direction}|${row.day}|${row.hour}`, row.seconds);
		const period = periodOf(row.day, ranges);
		if (period) {
			add(`${row.direction}|${period}|${row.hour}`, row.seconds);
		}
		if (period === 'before') {
			add(`${row.direction}|${dayTypeOf(row.day)}|${row.hour}`, row.seconds);
		}
	}
	const stats = (key: string): Quantiles => {
		const result = quantiles(groups.get(key) ?? []);
		return result.n >= MIN_HOURLY_SAMPLES ? result : { n: result.n, median: null, p90: null };
	};
	const cells = (prefix: string) =>
		Array.from({ length: 24 }, (_, hour) => {
			const cell = stats(`${prefix}|${hour}`);
			return cell.median === null ? null : cell;
		});

	return {
		heatmap: Object.fromEntries(
			DIRECTIONS.map((direction) => [
				direction,
				days.map((day) => ({ day, hours: cells(`${direction}|${day}`) })),
			]),
		) as Record<Direction, { day: string; hours: (Quantiles | null)[] }[]>,
		baseline: Object.fromEntries(
			DIRECTIONS.map((direction) => [
				direction,
				Object.fromEntries(
					(Object.keys(DAY_TYPES) as DayType[]).map((type) => [
						type,
						cells(`${direction}|${type}`),
					]),
				),
			]),
		) as Record<Direction, Record<DayType, (Quantiles | null)[]>>,
		hourly: Object.fromEntries(
			DIRECTIONS.map((direction) => [
				direction,
				Array.from({ length: 24 }, (_, hour) => ({
					hour,
					before: stats(`${direction}|before|${hour}`),
					after: stats(`${direction}|after|${hour}`),
				})).filter((row) => row.before.n > 0 || row.after.n > 0),
			]),
		) as Record<Direction, { hour: number; before: Quantiles; after: Quantiles }[]>,
	};
}

function withPlanned(
	hours: ReturnType<typeof crossingHours>,
	pairs: ApproachPair[],
	days: string[],
) {
	const planned = plannedHours(pairs, days);
	return {
		...hours,
		heatmap: Object.fromEntries(
			DIRECTIONS.map((direction) => [
				direction,
				hours.heatmap[direction].map((row) => ({
					...row,
					planned: planned[direction].get(row.day) ?? null,
				})),
			]),
		) as Record<
			Direction,
			{ day: string; hours: (Quantiles | null)[]; planned: number[] | null }[]
		>,
	};
}

function crossingData(scope: Scope, pairs: ApproachPair[]) {
	const lines = scope.selection.lines;
	const all = getTclDb()
		.prepare(
			`SELECT day, direction, entered_at AS enteredAt, hour, seconds FROM crossings ${lines ? `WHERE line IN (${placeholders(lines)})` : ''}`,
		)
		.all(...(lines ?? [])) as CrossingRow[];
	return {
		...crossingSummary(all, scope),
		...withPlanned(crossingHours(all, scope), pairs, scope.days),
	};
}

function approachByLine(
	all: (CrossingRow & { line: string })[],
	lines: string[],
	{ counted, weekdays, ranges, windows }: Scope,
) {
	const bounds = Object.values(ranges).flatMap((range) => [range.from, range.to]);
	const planned = plannedApproachTimes(
		lines,
		bounds.reduce((a, b) => (a < b ? a : b)),
		bounds.reduce((a, b) => (a > b ? a : b)),
	).filter((row) => !weekdays || weekdays.includes(weekdayOf(row.day)));
	const measured = all.filter((row) => counted.has(row.day));
	return perWindow(windows, (hours) =>
		DIRECTIONS.flatMap((direction) =>
			lines.map((line) => {
				const within = (row: { day: string; line: string; direction: string; hour: number }) =>
					row.line === line && row.direction === direction && inHours(row.hour, hours);
				const side = (period: Period) => {
					const scheduled = planned.filter(
						(row) => within(row) && periodOf(row.day, ranges) === period,
					);
					const trips = scheduled.reduce((sum, row) => sum + row.trips, 0);
					return {
						planned:
							trips > 0
								? Math.round(
										scheduled.reduce((sum, row) => sum + row.seconds * row.trips, 0) / trips,
									)
								: null,
						measured: quantiles(
							measured
								.filter((row) => within(row) && periodOf(row.day, ranges) === period)
								.map((row) => row.seconds),
						),
					};
				};
				return { line, direction, before: side('before'), after: side('after') };
			}),
		).filter((row) =>
			[row.before, row.after].some((side) => side.planned !== null || side.measured.n > 0),
		),
	);
}

function approachData(scope: Scope, lines: string[], pairs: ApproachPair[]) {
	const all =
		lines.length === 0
			? []
			: (getTclDb()
					.prepare(
						`SELECT day, line, direction, entered_at AS enteredAt, hour, seconds FROM approaches WHERE line IN (${placeholders(lines)})`,
					)
					.all(...lines) as (CrossingRow & { line: string })[]);
	const served = [...new Set(pairs.flatMap((pair) => pair.lines))].sort(compareLines);

	return {
		...crossingSummary(all, scope),
		...withPlanned(crossingHours(all, scope), pairs, scope.days),
		stops: APPROACH,
		lines: served,
		planned: plannedSeconds(pairs),
		byLine: approachByLine(all, served, scope),
	};
}

type StopOption = { id: number; name: string; order: number };

function mapStops(selection: Selection) {
	if (!selection.lines || selection.lines.length > MAX_ROUTE_LINES) {
		return [];
	}
	const wanted = new Set(selection.lines);
	const directions = selection.directions;
	const rows = getTclDb().prepare('SELECT id, name, lat, lon, lines FROM stops').all() as {
		id: number;
		name: string;
		lat: number;
		lon: number;
		lines: string;
	}[];
	return rows
		.filter((row) =>
			row.lines.split(',').some((entry) => {
				const [line, side] = entry.split(':');
				const direction = directions?.[line];
				return wanted.has(line) && (!direction || side === (direction === 'outbound' ? 'A' : 'R'));
			}),
		)
		.map(({ id, name, lat, lon }) => ({ id, name, lat, lon }));
}

function stopOptions(selection: Selection) {
	if (!selection.lines) {
		return [];
	}
	const filter = directionFilter(selection, 'p.');
	const rows = getTclDb()
		.prepare(
			`SELECT p.line, p.direction, p.stop_id AS id, AVG(p.stop_order) AS stop_order, COUNT(*) AS n,
			        COALESCE(s.name, CAST(p.stop_id AS TEXT)) AS name
			 FROM passages p LEFT JOIN stops s ON s.id = p.stop_id
			 WHERE p.line IN (${placeholders(selection.lines)}) ${filter.sql ? `AND ${filter.sql}` : ''}
			 GROUP BY p.line, p.direction, p.stop_id`,
		)
		.all(...selection.lines, ...filter.values) as {
		line: string;
		direction: string;
		id: number;
		stop_order: number;
		n: number;
		name: string;
	}[];
	const groups = new Map<string, { line: string; direction: string; stops: StopOption[] }>();
	for (const row of rows) {
		const key = `${row.line}|${row.direction}`;
		const group = groups.get(key) ?? { line: row.line, direction: row.direction, stops: [] };
		groups.set(key, group);
		group.stops.push({ id: row.id, name: row.name, order: row.stop_order });
	}
	return [...groups.values()]
		.map((group) => {
			const stops = group.stops.sort((a, b) => a.order - b.order);
			return {
				...group,
				label: `${group.line} vers ${stops.at(-1)?.name ?? group.direction}`,
				stops,
			};
		})
		.sort((a, b) => compareLines(a.line, b.line) || a.direction.localeCompare(b.direction));
}

function segment(
	{ selection, days, counted, ranges, windows }: Scope,
	fromParam: string | null,
	toParam: string | null,
) {
	const from = Number(fromParam);
	const to = Number(toParam);
	if (!Number.isInteger(from) || !Number.isInteger(to) || from <= 0 || to <= 0 || from === to) {
		return null;
	}
	const db = getTclDb();
	const lines = selection.lines;
	const rows = db
		.prepare(
			`SELECT a.day, a.line, a.aimed AS a_aimed, a.actual AS a_actual, b.aimed AS b_aimed, b.actual AS b_actual
			 FROM passages a
			 JOIN passages b ON b.day = a.day AND b.journey = a.journey AND b.stop_id = ? AND b.stop_order > a.stop_order
			 WHERE a.stop_id = ? ${lines ? `AND a.line IN (${placeholders(lines)})` : ''}`,
		)
		.all(to, from, ...(lines ?? [])) as {
		day: string;
		line: string;
		a_aimed: number;
		a_actual: number;
		b_aimed: number;
		b_actual: number;
	}[];
	const names = new Map(
		(
			db.prepare('SELECT id, name FROM stops WHERE id IN (?, ?)').all(from, to) as {
				id: number;
				name: string;
			}[]
		).map((row) => [row.id, row.name]),
	);
	const trips = rows
		.map((row) => ({
			day: row.day,
			line: row.line,
			hour: parisHour(row.a_aimed * 1000),
			planned: row.b_aimed - row.a_aimed,
			actual: row.b_actual - row.a_actual,
			delayFrom: row.a_actual - row.a_aimed,
			delayTo: row.b_actual - row.b_aimed,
		}))
		.filter(
			(trip) => counted.has(trip.day) && trip.actual > 0 && trip.actual < trip.planned * 3 + 600,
		);

	const summarize = (list: typeof trips) => ({
		n: list.length,
		planned: quantiles(list.map((trip) => trip.planned)).median,
		actual: quantiles(list.map((trip) => trip.actual)).median,
		actualP90: quantiles(list.map((trip) => trip.actual)).p90,
		lost: quantiles(list.map((trip) => trip.actual - trip.planned)).median,
		lostP90: quantiles(list.map((trip) => trip.actual - trip.planned)).p90,
		delayFrom: quantiles(list.map((trip) => trip.delayFrom)).median,
		delayTo: quantiles(list.map((trip) => trip.delayTo)).median,
	});

	const byDay = new Map<string, typeof trips>();
	for (const trip of trips) {
		const list = byDay.get(trip.day) ?? [];
		list.push(trip);
		byDay.set(trip.day, list);
	}

	return {
		from: { id: from, name: names.get(from) ?? String(from) },
		to: { id: to, name: names.get(to) ?? String(to) },
		lines: [...new Set(trips.map((trip) => trip.line))].sort(compareLines),
		periods: perWindow(
			windows,
			(hours) =>
				Object.fromEntries(
					(['before', 'after'] as Period[]).map((which) => [
						which,
						summarize(
							trips.filter(
								(trip) => periodOf(trip.day, ranges) === which && inHours(trip.hour, hours),
							),
						),
					]),
				) as Record<Period, ReturnType<typeof summarize>>,
		),
		daily: perWindow(windows, (hours) =>
			days.map((day) => ({
				day,
				...summarize((byDay.get(day) ?? []).filter((trip) => inHours(trip.hour, hours))),
			})),
		),
		hourly: Array.from({ length: 24 }, (_, hour) => {
			const atHour = trips.filter((trip) => trip.hour === hour);
			const before = summarize(atHour.filter((trip) => periodOf(trip.day, ranges) === 'before'));
			const after = summarize(atHour.filter((trip) => periodOf(trip.day, ranges) === 'after'));
			return {
				hour,
				planned: quantiles(atHour.map((trip) => trip.planned)).median,
				before: before.n >= MIN_HOURLY_SAMPLES ? before.actual : null,
				after: after.n >= MIN_HOURLY_SAMPLES ? after.actual : null,
			};
		}).filter((row) => row.before !== null || row.after !== null),
	};
}

export function minJourneysFor(days: number): number {
	return Math.max(3, Math.min(20, days * 2));
}

export function cells(
	selection: Pick<Selection, 'key' | 'sens' | 'lines' | 'directions'>,
	range: { from: string; to: string },
	minJourneys: number,
	stamp: string,
	dayType: DayType | null,
) {
	const cacheKey = `${selection.key}|${selection.sens}|${dayType}|${range.from}|${range.to}|${minJourneys}|${stamp}`;
	const cached = cellCache.get(cacheKey);
	if (cached) {
		return cached;
	}
	const lines = selection.lines;
	const filter = directionFilter(selection);
	const conditions = [
		'day BETWEEN ? AND ?',
		...(dayType
			? [`CAST(strftime('%w', day) AS INTEGER) IN (${DAY_TYPES[dayType].join(',')})`]
			: []),
		...(lines ? [`line IN (${placeholders(lines)})`] : []),
		...(filter.sql ? [filter.sql] : []),
	];
	const rows = getTclDb()
		.prepare(
			`SELECT lat_index, lon_index, SUM(journeys) AS journeys, SUM(lost_s) AS lost, SUM(bus_s) AS spent FROM cells
			 WHERE ${conditions.join(' AND ')}
			 GROUP BY lat_index, lon_index HAVING SUM(journeys) >= ?`,
		)
		.all(range.from, range.to, ...(lines ?? []), ...filter.values, minJourneys) as {
		lat_index: number;
		lon_index: number;
		journeys: number;
		lost: number;
		spent: number;
	}[];
	const result = rows.map(
		(row): CellRow => [
			row.lat_index,
			row.lon_index,
			row.journeys,
			Math.round(row.lost / row.journeys),
			Math.round(row.spent / row.journeys),
		],
	);
	if (cellCache.size > 40) {
		cellCache.clear();
	}
	cellCache.set(cacheKey, result);
	return result;
}

export function recentCells(lines: string[] | null) {
	const dayRows = getTclDb()
		.prepare('SELECT day, computed_at FROM days ORDER BY day')
		.all() as Pick<DayRow, 'day' | 'computed_at'>[];
	const to = dayRows.at(-1)?.day;
	if (!to) {
		return { cell: CELL, days: 0, from: null, to: null, cells: [] as CellRow[] };
	}
	const from = addDays(to, 1 - RECENT_CELL_DAYS);
	const recent = dayRows.filter((row) => row.day >= from);
	const stamp = recent.reduce(
		(latest, row) => (row.computed_at > latest ? row.computed_at : latest),
		'',
	);
	const key = lines ? lines.join(',') : 'reseau';
	return {
		cell: CELL,
		days: recent.length,
		from: recent[0].day,
		to,
		cells: cells(
			{ key, sens: null, lines, directions: null },
			{ from, to },
			minJourneysFor(recent.length),
			stamp,
			null,
		),
	};
}

function directionNames(line: string): Record<TravelDirection, string> {
	const rows = getTclDb()
		.prepare(
			`SELECT p.direction, s.name, AVG(p.stop_order) AS stop_order
			 FROM passages p JOIN stops s ON s.id = p.stop_id
			 WHERE p.line = ? GROUP BY p.direction, p.stop_id ORDER BY stop_order DESC`,
		)
		.all(line) as { direction: TravelDirection; name: string }[];
	const names: Record<TravelDirection, string> = { outbound: 'aller', inbound: 'retour' };
	for (const direction of ['outbound', 'inbound'] as TravelDirection[]) {
		const last = rows.find((row) => row.direction === direction);
		if (last) {
			names[direction] = `vers ${last.name}`;
		}
	}
	return names;
}

function directionOptions(lines: string[] | null): { value: Sens; label: string }[] {
	if (!lines) {
		return [];
	}
	if (lines.length === 1) {
		const names = directionNames(lines[0]);
		return [
			{ value: 'aller', label: names.outbound },
			{ value: 'retour', label: names.inbound },
		];
	}
	return (Object.keys(HEADINGS) as Heading[]).map((value) => ({
		value,
		label: HEADINGS[value].label,
	}));
}

function headingDirections(lines: string[], heading: Heading): Record<string, TravelDirection> {
	const { axis, sign } = HEADINGS[heading];
	const position = getTclDb().prepare('SELECT lat, lon FROM gtfs_stops WHERE id = ?');
	return Object.fromEntries(
		lines.map((line) => {
			const patterns = mainPatterns(line);
			const travel = (direction: TravelDirection) => {
				const stopIds = patterns.get(direction) ?? [];
				const [first, last] = [stopIds[0], stopIds.at(-1)].map(
					(id) => position.get(id ?? null) as { lat: number; lon: number } | undefined,
				);
				return first && last ? last[axis] - first[axis] : 0;
			};
			const forward = travel('outbound') - travel('inbound') >= 0;
			return [line, forward === sign > 0 ? 'outbound' : 'inbound'];
		}),
	);
}

function resolveDirections(
	lines: string[] | null,
	value: string | null,
): Pick<Selection, 'sens' | 'directions'> {
	if (!lines || !value) {
		return { sens: null, directions: null };
	}
	if (Object.hasOwn(HEADINGS, value)) {
		const directions = headingDirections(lines, value as Heading);
		const only = lines.length === 1 ? directions[lines[0]] : null;
		return {
			sens: only === null ? (value as Heading) : only === 'outbound' ? 'aller' : 'retour',
			directions,
		};
	}
	if (lines.length === 1 && (value === 'aller' || value === 'retour')) {
		return {
			sens: value,
			directions: { [lines[0]]: value === 'aller' ? 'outbound' : 'inbound' },
		};
	}
	return { sens: null, directions: null };
}

function filterRoutes(
	routes: RouteCollection,
	directions: Selection['directions'],
): RouteCollection {
	if (!directions) {
		return routes;
	}
	return {
		...routes,
		features: routes.features.filter((feature) => {
			const direction = directions[feature.properties.line];
			return (
				!direction ||
				feature.properties.direction.toLowerCase() ===
					(direction === 'outbound' ? 'aller' : 'retour')
			);
		}),
	};
}

export async function buildTclReport(params: URLSearchParams) {
	const db = getTclDb();
	const grenette = studyLines();
	const parsed = parseSelection(params.getAll('ligne'), grenette);
	const resolved = resolveDirections(
		parsed.lines,
		params.get('sens') ?? (parsed.key === 'grenette' ? GRENETTE_SENS : null),
	);
	const sensOptions = directionOptions(parsed.lines);
	const sensLabel = sensOptions.find((option) => option.value === resolved.sens)?.label;
	const selection: Selection = {
		...parsed,
		...resolved,
		label: sensLabel ? `${parsed.label}, ${sensLabel}` : parsed.label,
	};
	const dayRows = db.prepare('SELECT * FROM days ORDER BY day').all() as DayRow[];
	const days = dayRows.map((row) => row.day);
	const ranges = parseRanges(params, days);
	const dayType = parseDayType(params.get('jours'));
	const weekdays: readonly number[] | null = dayType ? DAY_TYPES[dayType] : null;
	const counted = new Set(
		weekdays ? days.filter((day) => weekdays.includes(weekdayOf(day))) : days,
	);
	const { hours, windows } = parseWindows(params);
	const scope: Scope = { selection, days, counted, weekdays, ranges, windows };
	const stamp = dayRows.reduce(
		(latest, row) => (row.computed_at > latest ? row.computed_at : latest),
		'',
	);
	const minJourneys = minJourneysFor(counted.size);
	const collector = getTclStatus();
	const showRoutes = selection.lines !== null && selection.lines.length <= MAX_ROUTE_LINES;
	const approachLines = (selection.lines ?? grenette).filter((line) => grenette.includes(line));
	const approachStops = approachPairs(approachLines);
	const routes: RouteCollection = showRoutes
		? filterRoutes(await getTclRoutes(selection.lines ?? []), selection.directions)
		: { type: 'FeatureCollection', features: [] };

	return {
		reopeningDay: REOPENING_DAY,
		ranges,
		windows: Object.fromEntries(
			Object.entries(windows).map(([key, window]) => [key, window.label]),
		) as Record<WindowKey, string>,
		hours,
		dayType,
		selection,
		linesLabel: parsed.label,
		grenette,
		groups: lineGroups(),
		cell: CELL,
		minJourneys,
		collector: {
			enabled: collector.enabled,
			startedAt: collector.startedAt,
			feeds: collector.feeds,
		},
		summaries: getTclSummaryStatus(),
		lastComputedAt: stamp || null,
		days: dayRows.map((row) => ({
			day: row.day,
			complete: row.complete === 1,
			coverage: Math.min(1, (row.vm_records * 30) / 86400),
			vmMaxGapS: row.vm_max_gap_s,
			bytes: row.vm_bytes + row.et_bytes + row.sx_bytes + row.stops_bytes,
		})),
		delays: delayData(scope),
		ignored: ignoredData(scope, grenette),
		crossings: crossingData(scope, approachStops),
		approach: approachData(scope, approachLines, approachStops),
		cells: {
			before: cells(selection, ranges.before, minJourneys, stamp, dayType),
			after: cells(selection, ranges.after, minJourneys, stamp, dayType),
		},
		directionOptions: sensOptions,
		routes,
		showRoutes,
		profiles: showRoutes
			? routeProfiles({
					cacheKey: [
						selection.key,
						selection.sens,
						dayType,
						hours?.from,
						hours?.to,
						ranges.before.from,
						ranges.before.to,
						ranges.after.from,
						ranges.after.to,
						stamp,
					].join('|'),
					lines: selection.lines ?? [],
					directions: selection.directions,
					ranges,
					counted,
					windows: perWindow(windows, (list) => list),
					routes,
				})
			: [],
		ridges: showRoutes
			? ridgeProfiles({
					cacheKey: [
						selection.key,
						selection.sens,
						dayType,
						ranges.before.from,
						ranges.before.to,
						ranges.after.from,
						ranges.after.to,
						stamp,
						minJourneys,
					].join('|'),
					lines: selection.lines ?? [],
					directions: selection.directions,
					ranges,
					weekdays,
					routes,
					cell: CELL,
					minJourneys,
				})
			: [],
		stops: mapStops(selection),
		selectedStops: {
			from: Number(params.get('de')) || null,
			to: Number(params.get('a')) || null,
		},
		gtfs: getGtfsStatus(),
		stopOptions: stopOptions(selection),
		segment: segment(scope, params.get('de'), params.get('a')),
	};
}

export type TclReport = Awaited<ReturnType<typeof buildTclReport>>;
