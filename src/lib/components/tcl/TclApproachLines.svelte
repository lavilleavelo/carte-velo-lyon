<script lang="ts">
	import TclGtfsDateGrid from './TclGtfsDateGrid.svelte';
	import TclLineBadge from './TclLineBadge.svelte';
	import { durationLabel, PERIOD_COLORS, shiftDay } from './delayMap';

	type Period = 'before' | 'after';
	type Direction = 'east' | 'west';
	type Side = {
		planned: number | null;
		measured: { n: number; median: number | null; p90: number | null };
	};
	type Row = { line: string; direction: Direction } & Record<Period, Side>;

	interface Props {
		rows: Row[];
		stops: { quay: string; street: string };
		labels: Record<Period, string>;
		hasAfter: boolean;
		colors: Record<string, { color: string; text: string }>;
		pivot: string;
	}

	let { rows, stops, labels, hasAfter, colors, pivot }: Props = $props();

	const CHANGED_S = 30;
	const WEEK = 7;
	const PERIOD_LABELS: Record<Period, string> = { before: 'Avant', after: 'Après' };
	const numberFormat = new Intl.NumberFormat('fr-FR');

	const groups = $derived(
		[
			{ key: 'east' as const, from: stops.quay, to: stops.street },
			{ key: 'west' as const, from: stops.street, to: stops.quay },
		]
			.map((group) => ({ ...group, rows: rows.filter((row) => row.direction === group.key) }))
			.filter((group) => group.rows.length > 0),
	);
	const measuredPeriods = $derived<Period[]>(hasAfter ? ['before', 'after'] : ['before']);
	const metrics = $derived([
		{
			key: 'planned' as const,
			label: 'Prévu à l’horaire',
			periods: ['before', 'after'] as Period[],
		},
		{ key: 'median' as const, label: 'Mesuré, temps habituel', periods: measuredPeriods },
		{ key: 'p90' as const, label: 'Mesuré, 1 bus sur 10 au-delà', periods: measuredPeriods },
	]);
	const columns = $derived(1 + metrics.reduce((sum, metric) => sum + metric.periods.length, 0));

	function plannedShift(row: Row): string | null {
		if (row.before.planned === null || row.after.planned === null) {
			return null;
		}
		const delta = row.after.planned - row.before.planned;
		return Math.abs(delta) < CHANGED_S ? null : `${delta > 0 ? '+' : ''}${durationLabel(delta)}`;
	}
</script>

{#if groups.length > 0}
	<div class="mt-4 rounded-xl border border-gray-200 bg-white shadow-xs md:mt-6">
		<div class="px-3 pt-3 md:px-4 md:pt-4">
			<h3 class="font-semibold text-gray-900">Par ligne : temps prévu et temps mesuré</h3>
			<p class="text-xs text-gray-500">
				Temps inscrit à l'horaire des jours de chaque période, à côté du temps mesuré par GPS :
				avant ({labels.before}), après ({labels.after}). Le bouton «&nbsp;Horaires&nbsp;» affiche
				les heures de passage prévues, bus par bus, à deux dates au choix.
			</p>
		</div>
		<div class="mt-2 overflow-x-auto">
			<table class="min-w-full text-sm tabular-nums">
				<thead class="bg-gray-50 text-gray-600">
					<tr>
						<th
							rowspan="2"
							scope="col"
							class="sticky left-0 bg-gray-50 px-3 py-2 text-left align-bottom font-medium md:pl-4"
						>
							Ligne
						</th>
						{#each metrics as metric (metric.key)}
							<th
								colspan={metric.periods.length}
								scope="colgroup"
								class="border-l border-gray-200 px-3 pt-2 text-right font-medium"
							>
								{metric.label}
							</th>
						{/each}
					</tr>
					<tr class="text-xs">
						{#each metrics as metric (metric.key)}
							{#each metric.periods as period, index (period)}
								<th
									scope="col"
									class={[
										'px-3 pt-1 pb-2 text-right font-normal whitespace-nowrap',
										index === 0 && 'border-l border-gray-200',
									]}
								>
									<span class="inline-flex items-center gap-1.5">
										<span
											class="size-2 shrink-0 rounded-[2px]"
											style:background={PERIOD_COLORS[period]}
										></span>
										{PERIOD_LABELS[period]}
									</span>
								</th>
							{/each}
						{/each}
					</tr>
				</thead>
				{#each groups as group (group.key)}
					<tbody class="divide-y divide-gray-100 border-t border-gray-200">
						<tr>
							<th
								colspan={columns}
								scope="rowgroup"
								class="px-3 pt-2 pb-1 text-left text-xs font-medium text-gray-600 md:pl-4"
							>
								<span class="sticky left-3 inline-block md:left-4">{group.from} → {group.to}</span>
							</th>
						</tr>
						{#each group.rows as row (row.line)}
							{@const shift = plannedShift(row)}
							<tr>
								<th
									scope="row"
									class="sticky left-0 bg-white px-3 py-2 text-left font-normal md:pl-4"
								>
									<div class="flex flex-col items-start gap-1.5">
										<TclLineBadge
											line={row.line}
											color={colors[row.line]?.color ?? '#e5e7eb'}
											text={colors[row.line]?.text ?? '#111827'}
										/>
										<TclGtfsDateGrid
											line={row.line}
											beforeDay={shiftDay(pivot, -WEEK)}
											afterDay={shiftDay(pivot, WEEK)}
											from={group.from}
											to={group.to}
											label="Horaires"
										/>
									</div>
								</th>
								{#each metrics as metric (metric.key)}
									{#each metric.periods as period, index (period)}
										{@const side = row[period]}
										<td
											class={[
												'px-3 py-2 text-right align-top whitespace-nowrap',
												index === 0 && 'border-l border-gray-100',
												metric.key === 'p90' ? 'text-gray-700' : 'text-gray-900',
											]}
										>
											{#if metric.key === 'planned'}
												<span class={[period === 'after' && shift && 'font-semibold']}>
													{durationLabel(side.planned)}
												</span>
												{#if period === 'after' && shift}
													<span class="block text-xs text-gray-600">{shift}</span>
												{/if}
											{:else}
												{durationLabel(side.measured[metric.key])}
												{#if metric.key === 'median' && side.measured.n > 0}
													<span class="block text-xs text-gray-500">
														{numberFormat.format(side.measured.n)} bus
													</span>
												{/if}
											{/if}
										</td>
									{/each}
								{/each}
							</tr>
						{/each}
					</tbody>
				{/each}
			</table>
		</div>
	</div>
{/if}
