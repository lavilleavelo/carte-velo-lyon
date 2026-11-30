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
