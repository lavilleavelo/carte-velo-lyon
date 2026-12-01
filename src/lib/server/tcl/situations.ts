import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { addDays, todayInParis } from '$lib/server/counters/calendar';
import { readRecords, tclDataDir } from './files';
import { lineOfRef } from './siri';

const UPCOMING_MS = 7 * 24 * 60 * 60 * 1000;

type Period = { from: number | null; to: number | null };

type Situation = {
	id: string;
	lines: Set<string>;
	title: string;
	text: string;
	closed: boolean;
	periods: Period[];
};

export type LineSituation = {
	id: string;
	title: string;
	text: string;
	from: number | null;
	to: number | null;
	active: boolean;
};

let cache: { signature: string; situations: Situation[] } | null = null;

function list(value: unknown): unknown[] {
	if (Array.isArray(value)) {
		return value;
	}
	return value === undefined || value === null ? [] : [value];
}

function texts(value: unknown): string[] {
	return list(value).flatMap((item) => {
		if (typeof item === 'string') {
			return [item];
		}
		const inner = (item as { value?: unknown } | null)?.value;
		return typeof inner === 'string' ? [inner] : [];
	});
}

function lineRefs(node: unknown, found: string[] = []): string[] {
	if (Array.isArray(node)) {
		for (const item of node) {
			lineRefs(item, found);
		}
	} else if (node && typeof node === 'object') {
		for (const [key, value] of Object.entries(node)) {
			if (key === 'LineRef') {
				found.push(...texts(value));
			} else {
				lineRefs(value, found);
			}
		}
	}
	return found;
}

function plain(html: string): string {
	return html
		.replace(/<(br|\/p|\/li|\/div)\s*\/?>/gi, '\n')
		.replace(/<[^>]*>/g, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/[ \t]+/g, ' ')
		.replace(/\s*\n\s*/g, '\n')
		.trim();
}

function epoch(value: unknown): number | null {
	const time = typeof value === 'string' ? Date.parse(value) : NaN;
	return Number.isNaN(time) ? null : time;
}

function parse(item: Record<string, unknown>, index: number): Situation {
	const description = plain(texts(item.Description)[0] ?? '').replace(
		/([a-zà-ÿ0-9)][.!?])(?=[A-ZÀ-ÖØ-Ý])/g,
		'$1 ',
	);
	return {
		id: texts(item.SituationNumber)[0] ?? String(index),
		lines: new Set(lineRefs([item.Affects, item.Consequences]).map(lineOfRef)),
		title: plain(texts(item.Summary)[0] ?? ''),
		text: description,
		closed: item.Progress === 'CLOSED',
		periods: list(item.ValidityPeriod).map((period) => ({
			from: epoch((period as Record<string, unknown> | null)?.StartTime),
			to: epoch((period as Record<string, unknown> | null)?.EndTime),
		})),
	};
}

async function latest(): Promise<Situation[]> {
	const dir = join(tclDataDir(), 'sx');
	let files: string[];
	try {
		files = (await readdir(dir)).filter((file) => /^\d{4}-\d{2}-\d{2}\.jsonl\.gz$/.test(file));
	} catch {
		return [];
	}
	const file = files.sort().at(-1);
	if (!file || file.slice(0, 10) < addDays(todayInParis(), -1)) {
		return [];
	}
	const path = join(dir, file);
	const info = await stat(path);
	const signature = `${file}:${info.size}:${info.mtimeMs}`;
	if (cache?.signature !== signature) {
		let items: unknown[] = [];
		for await (const record of readRecords(path)) {
			if (Array.isArray(record.items)) {
				items = record.items;
			}
		}
		cache = {
			signature,
			situations: items
				.filter((item) => item && typeof item === 'object')
				.map((item, index) => parse(item as Record<string, unknown>, index)),
		};
	}
	return cache.situations;
}

export type CurrentSituation = LineSituation & { lines: string[] };

export async function currentSituations(): Promise<CurrentSituation[]> {
	const now = Date.now();
	let situations: Situation[];
	try {
		situations = await latest();
	} catch (error) {
		console.error('[tcl] situations failed:', error);
		return [];
	}
	return situations
		.filter((situation) => !situation.closed && situation.lines.size > 0)
		.flatMap((situation): CurrentSituation[] => {
			const periods = situation.periods.filter((period) => period.to === null || period.to >= now);
			if (situation.periods.length > 0 && periods.length === 0) {
				return [];
			}
			const period = periods.sort((a, b) => (a.from ?? 0) - (b.from ?? 0))[0] ?? null;
			const from = period?.from ?? null;
			if (from !== null && from - now > UPCOMING_MS) {
				return [];
			}
			return [
				{
					id: situation.id,
					title: situation.title,
					text: situation.text,
					from,
					to: period?.to ?? null,
					active: from === null || from <= now,
					lines: [...situation.lines].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })),
				},
			];
		})
		.filter((situation) => situation.title !== '' || situation.text !== '')
		.sort((a, b) => Number(b.active) - Number(a.active) || (a.from ?? 0) - (b.from ?? 0));
}

export async function lineSituations(line: string): Promise<LineSituation[]> {
	return (await currentSituations())
		.filter((situation) => situation.lines.includes(line))
		.map((situation) => ({
			id: situation.id,
			title: situation.title,
			text: situation.text,
			from: situation.from,
			to: situation.to,
			active: situation.active,
		}));
}
