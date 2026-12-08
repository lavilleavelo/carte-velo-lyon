import { env } from '$env/dynamic/private';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
	PRAGMA journal_mode = WAL;

	CREATE TABLE IF NOT EXISTS days (
		day TEXT PRIMARY KEY,
		version INTEGER NOT NULL,
		computed_at TEXT NOT NULL,
		complete INTEGER NOT NULL,
		vm_records INTEGER NOT NULL,
		vm_max_gap_s INTEGER,
		vm_bytes INTEGER NOT NULL,
		et_bytes INTEGER NOT NULL,
		sx_bytes INTEGER NOT NULL,
		stops_bytes INTEGER NOT NULL,
		gtfs_trips INTEGER
	);

	CREATE TABLE IF NOT EXISTS crossings (
		day TEXT NOT NULL,
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		entered_at INTEGER NOT NULL,
		hour INTEGER NOT NULL,
		seconds INTEGER NOT NULL
	);
	CREATE INDEX IF NOT EXISTS crossings_line_day ON crossings (line, day);
	CREATE INDEX IF NOT EXISTS crossings_day ON crossings (day);

	CREATE TABLE IF NOT EXISTS approaches (
		day TEXT NOT NULL,
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		entered_at INTEGER NOT NULL,
		hour INTEGER NOT NULL,
		seconds INTEGER NOT NULL
	);
	CREATE INDEX IF NOT EXISTS approaches_line_day ON approaches (line, day);
	CREATE INDEX IF NOT EXISTS approaches_day ON approaches (day);

	CREATE TABLE IF NOT EXISTS delays (
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		day TEXT NOT NULL,
		hour INTEGER NOT NULL,
		count INTEGER NOT NULL,
		total_s INTEGER NOT NULL,
		histogram TEXT NOT NULL,
		PRIMARY KEY (line, direction, day, hour)
	) WITHOUT ROWID;
	CREATE INDEX IF NOT EXISTS delays_day ON delays (day);

	CREATE TABLE IF NOT EXISTS ignored_delays (
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		day TEXT NOT NULL,
		hour INTEGER NOT NULL,
		stale INTEGER NOT NULL,
		off_route INTEGER NOT NULL,
		PRIMARY KEY (line, direction, day, hour)
	) WITHOUT ROWID;
	CREATE INDEX IF NOT EXISTS ignored_delays_day ON ignored_delays (day);

	CREATE TABLE IF NOT EXISTS cells (
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		day TEXT NOT NULL,
		lat_index INTEGER NOT NULL,
		lon_index INTEGER NOT NULL,
		journeys INTEGER NOT NULL,
		lost_s INTEGER NOT NULL,
		bus_s INTEGER NOT NULL,
		PRIMARY KEY (line, direction, day, lat_index, lon_index)
	) WITHOUT ROWID;
	CREATE INDEX IF NOT EXISTS cells_day ON cells (day);

	CREATE TABLE IF NOT EXISTS ridge_paths (
		id INTEGER PRIMARY KEY,
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		points TEXT NOT NULL,
		UNIQUE (line, direction, points)
	);

	CREATE TABLE IF NOT EXISTS ridges (
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		day TEXT NOT NULL,
		path INTEGER NOT NULL,
		passes TEXT NOT NULL,
		lost TEXT NOT NULL,
		spent TEXT NOT NULL,
		PRIMARY KEY (line, direction, day)
	) WITHOUT ROWID;
	CREATE INDEX IF NOT EXISTS ridges_day ON ridges (day);

	CREATE TABLE IF NOT EXISTS stops (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		lat REAL NOT NULL,
		lon REAL NOT NULL,
		lines TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS passages (
		day TEXT NOT NULL,
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		journey TEXT NOT NULL,
		stop_id INTEGER NOT NULL,
		stop_order INTEGER NOT NULL,
		aimed INTEGER NOT NULL,
		actual INTEGER NOT NULL,
		near INTEGER
	);
	CREATE INDEX IF NOT EXISTS passages_stop_day ON passages (stop_id, day);
	CREATE INDEX IF NOT EXISTS passages_day ON passages (day);
	CREATE INDEX IF NOT EXISTS passages_line ON passages (line, direction);
	CREATE INDEX IF NOT EXISTS passages_journey ON passages (day, journey);

	CREATE TABLE IF NOT EXISTS journeys (
		day TEXT NOT NULL,
		vehicle TEXT NOT NULL,
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		journey TEXT NOT NULL,
		trip TEXT,
		service_day TEXT,
		first_at INTEGER NOT NULL,
		last_at INTEGER NOT NULL,
		samples INTEGER NOT NULL,
		delay INTEGER,
		cancelled INTEGER NOT NULL
	);
	CREATE INDEX IF NOT EXISTS journeys_day ON journeys (day);
	CREATE INDEX IF NOT EXISTS journeys_vehicle ON journeys (vehicle, day);
	CREATE INDEX IF NOT EXISTS journeys_line ON journeys (line, day);

	CREATE TABLE IF NOT EXISTS runs (
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		day TEXT NOT NULL,
		hour INTEGER NOT NULL,
		planned INTEGER NOT NULL,
		seen INTEGER NOT NULL,
		cancelled INTEGER NOT NULL,
		PRIMARY KEY (line, direction, day, hour)
	) WITHOUT ROWID;
	CREATE INDEX IF NOT EXISTS runs_day ON runs (day);

	CREATE TABLE IF NOT EXISTS gtfs_meta (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS gtfs_versions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		imported_at TEXT NOT NULL,
		content_hash TEXT NOT NULL,
		feed_version TEXT,
		valid_from TEXT,
		valid_to TEXT,
		trips INTEGER NOT NULL,
		lines INTEGER NOT NULL,
		changes TEXT,
		recomputed_from TEXT,
		recomputed_to TEXT,
		archive TEXT,
		diff TEXT,
		planned INTEGER
	);

	CREATE TABLE IF NOT EXISTS planned_days (
		day TEXT PRIMARY KEY,
		version INTEGER NOT NULL
	) WITHOUT ROWID;

	CREATE TABLE IF NOT EXISTS planned_calls (
		day TEXT NOT NULL,
		stop_id INTEGER NOT NULL,
		line TEXT NOT NULL,
		hour INTEGER NOT NULL,
		trips INTEGER NOT NULL,
		PRIMARY KEY (day, stop_id, line, hour)
	) WITHOUT ROWID;

	CREATE TABLE IF NOT EXISTS planned_approaches (
		day TEXT NOT NULL,
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		hour INTEGER NOT NULL,
		seconds INTEGER NOT NULL,
		trips INTEGER NOT NULL,
		PRIMARY KEY (day, line, direction, hour, seconds)
	) WITHOUT ROWID;

	CREATE TABLE IF NOT EXISTS gtfs_lines (
		route_id TEXT PRIMARY KEY,
		line TEXT NOT NULL
	) WITHOUT ROWID;

	CREATE TABLE IF NOT EXISTS gtfs_trips (
		id INTEGER PRIMARY KEY,
		trip_id TEXT NOT NULL UNIQUE,
		line TEXT NOT NULL,
		direction TEXT NOT NULL,
		service_id TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS gtfs_stop_times (
		trip INTEGER NOT NULL,
		seq INTEGER NOT NULL,
		stop_id INTEGER NOT NULL,
		arrival INTEGER NOT NULL,
		PRIMARY KEY (trip, seq)
	) WITHOUT ROWID;
	CREATE INDEX IF NOT EXISTS gtfs_stop_times_stop ON gtfs_stop_times (stop_id, arrival);

	CREATE TABLE IF NOT EXISTS gtfs_stops (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		lat REAL NOT NULL,
		lon REAL NOT NULL
	);

	CREATE TABLE IF NOT EXISTS gtfs_calendar (
		service_id TEXT PRIMARY KEY,
		days TEXT NOT NULL,
		start_date TEXT NOT NULL,
		end_date TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS gtfs_calendar_dates (
		service_id TEXT NOT NULL,
		date TEXT NOT NULL,
		type INTEGER NOT NULL,
		PRIMARY KEY (service_id, date)
	) WITHOUT ROWID;
	CREATE INDEX IF NOT EXISTS gtfs_calendar_dates_date ON gtfs_calendar_dates (date);

	CREATE TABLE IF NOT EXISTS routes (
		line TEXT PRIMARY KEY,
		fetched_at INTEGER NOT NULL,
		features TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS traces (
		line TEXT PRIMARY KEY,
		fetched_at INTEGER NOT NULL,
		paths TEXT NOT NULL
	);
`;

let db: DatabaseSync | null = null;

export function getTclDb(): DatabaseSync {
	if (!db) {
		const dir = env.TCL_DATA_DIR || '.data/tcl';
		mkdirSync(dir, { recursive: true });
		db = new DatabaseSync(join(dir, 'tcl.sqlite'));
		for (const table of ['delays', 'cells']) {
			const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
			if (columns.length > 0 && !columns.some((column) => column.name === 'direction')) {
				db.exec(`DROP TABLE ${table}`);
			}
		}
		db.exec(SCHEMA);
		const days = db.prepare('PRAGMA table_info(days)').all() as { name: string }[];
		if (!days.some((column) => column.name === 'gtfs_trips')) {
			db.exec('ALTER TABLE days ADD COLUMN gtfs_trips INTEGER');
		}
		const versions = db.prepare('PRAGMA table_info(gtfs_versions)').all() as { name: string }[];
		for (const [column, type] of [
			['diff', 'TEXT'],
			['planned', 'INTEGER'],
		]) {
			if (!versions.some((item) => item.name === column)) {
				db.exec(`ALTER TABLE gtfs_versions ADD COLUMN ${column} ${type}`);
			}
		}
		const passages = db.prepare('PRAGMA table_info(passages)').all() as { name: string }[];
		if (!passages.some((column) => column.name === 'near')) {
			db.exec('ALTER TABLE passages ADD COLUMN near INTEGER');
		}
		const stops = db.prepare('PRAGMA table_info(stops)').all() as { name: string }[];
		for (const column of ['pmr', 'lift', 'escalator']) {
			if (!stops.some((item) => item.name === column)) {
				db.exec(`ALTER TABLE stops ADD COLUMN ${column} INTEGER`);
			}
		}
	}
	return db;
}
