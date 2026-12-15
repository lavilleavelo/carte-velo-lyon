import { victimGroupOfVehicle } from './chartGroups';
import { SCOPE_VICTIM_VEHICLES, type AccidentScope } from './types';

export type FranceCounts = {
	years: number[];
	victims: string[];
	collisions: string[];
	gravities: string[];
	counts: number[];
};

export type Benchmark = Map<string, Map<string, number>>;

export type ChartReference = { label: string; place: string; shares: Map<string, number> };

export function franceBenchmark(
	data: FranceCounts,
	filter: {
		scope: AccidentScope;
		yearFrom: number;
		yearTo: number;
		gravities: ReadonlySet<string>;
		vehicles: ReadonlySet<string>;
		collisions: ReadonlySet<string>;
	},
): Benchmark {
	const victims = data.victims.length;
	const collisions = data.collisions.length;
	const gravities = data.gravities.length;
	const yearSize = 2 * victims * collisions * gravities;
	const scoped = new Set(SCOPE_VICTIM_VEHICLES[filter.scope]);
	const out: Benchmark = new Map();
	data.years.forEach((year, y) => {
		if (year < filter.yearFrom || year > filter.yearTo) return;
		for (let cycle = filter.scope === 'velo' ? 1 : 0; cycle < 2; cycle++) {
			data.victims.forEach((victim, v) => {
				if (!scoped.has(victim) || !filter.vehicles.has(victim)) return;
				const group = victimGroupOfVehicle(victim);
				data.collisions.forEach((collision, c) => {
					if (!filter.collisions.has(collision)) return;
					const base = y * yearSize + ((cycle * victims + v) * collisions + c) * gravities;
					let count = 0;
					data.gravities.forEach((gravity, g) => {
						if (filter.gravities.has(gravity)) count += data.counts[base + g] ?? 0;
					});
					if (count === 0) return;
					let row = out.get(group);
					if (!row) {
						row = new Map();
						out.set(group, row);
					}
					row.set(collision, (row.get(collision) ?? 0) + count);
				});
			});
		}
	});
	return out;
}
