import { getTclDb } from './db';
import { getGtfsStatus } from './gtfs';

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

export function nextStop(line: string, direction: string, stop: number | null): number | null {
	const current = getGtfsStatus().importedAt ?? '';
	if (current !== version) {
		version = current;
		successors.clear();
		ready.clear();
		pending.clear();
	}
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
