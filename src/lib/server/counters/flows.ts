import { getCountersDb } from './db';
import { SCOOTER_PRACTICE } from './ecoCounter';

// days: days of the month with at least one passage
export type CounterFlow = {
	id: number;
	practice: 'bike' | 'scooter';
	name: string | null;
	direction: string | null;
	firstDay: string | null;
	lastDay: string | null;
	monthly: { month: string; total: number; days: number }[];
};

// lastDay: last day with passages on any flow of the counter
export type CounterFlows = {
	idPdc: number;
	lastDay: string | null;
	flows: CounterFlow[];
};

// values: one entry per day from `start`, null when the flow counted nothing that day
export type CounterFlowDays = {
	idPdc: number;
	start: string | null;
	flows: { id: number; values: (number | null)[] }[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

export function getCounterFlowDays(idPdc: number, from = ''): CounterFlowDays | null {
	const db = getCountersDb();
	const flowIds = (
		db
			.prepare(
				'SELECT flow_id AS id FROM counter_flows WHERE id_pdc = ? ORDER BY practice, flow_id',
			)
			.all(idPdc) as { id: number }[]
	).map((flow) => flow.id);
	if (flowIds.length === 0) {
		return null;
	}

	// Days at 0 are flow outages, not days without any bike
	const rows = db
		.prepare(
			`SELECT flow_id AS id, day, total FROM counter_flow_days
			WHERE id_pdc = ? AND day >= ? AND total > 0 ORDER BY day`,
		)
		.all(idPdc, from) as { id: number; day: string; total: number }[];
	const start = rows[0]?.day ?? null;
	const length = start ? daysBetween(start, rows[rows.length - 1].day) + 1 : 0;
	const valuesByFlow = new Map(
		flowIds.map((id) => [id, Array<number | null>(length).fill(null)] as const),
	);
	for (const row of rows) {
		const values = valuesByFlow.get(row.id);
		if (values && start) {
			values[daysBetween(start, row.day)] = row.total;
		}
	}

	return {
		idPdc,
		start,
		flows: flowIds.map((id) => ({ id, values: valuesByFlow.get(id) ?? [] })),
	};
}

export function getCounterFlows(idPdc: number): CounterFlows | null {
	const db = getCountersDb();
	const flows = db
		.prepare(
			`SELECT f.flow_id AS id, f.practice, f.name, f.direction,
				MIN(CASE WHEN d.total > 0 THEN d.day END) AS firstDay,
				MAX(CASE WHEN d.total > 0 THEN d.day END) AS lastDay
			FROM counter_flows f
			LEFT JOIN counter_flow_days d ON d.id_pdc = f.id_pdc AND d.flow_id = f.flow_id
			WHERE f.id_pdc = ? GROUP BY f.flow_id ORDER BY f.practice, f.flow_id`,
		)
		.all(idPdc) as {
		id: number;
		practice: number;
		name: string | null;
		direction: string | null;
		firstDay: string | null;
		lastDay: string | null;
	}[];
	if (flows.length === 0) {
		return null;
	}

	const months = db
		.prepare(
			`SELECT flow_id AS id, substr(day, 1, 7) AS month, SUM(total) AS total, SUM(total > 0) AS days
			FROM counter_flow_days WHERE id_pdc = ? GROUP BY flow_id, month ORDER BY month`,
		)
		.all(idPdc) as { id: number; month: string; total: number; days: number }[];
	const monthsByFlow = Map.groupBy(months, (row) => row.id);

	return {
		idPdc,
		lastDay: flows.reduce<string | null>(
			(last, flow) => (flow.lastDay && (!last || flow.lastDay > last) ? flow.lastDay : last),
			null,
		),
		flows: flows.map((flow) => ({
			...flow,
			practice: flow.practice === SCOOTER_PRACTICE ? 'scooter' : 'bike',
			monthly: (monthsByFlow.get(flow.id) ?? []).map(({ month, total, days }) => ({
				month,
				total,
				days,
			})),
		})),
	};
}
