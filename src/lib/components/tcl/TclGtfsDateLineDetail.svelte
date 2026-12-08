<script lang="ts">
	import type { GtfsDateLineComparison } from '$lib/server/tcl/gtfsDiff';
	import TclGtfsDateGrid from './TclGtfsDateGrid.svelte';
	import TclLineChart from './TclLineChart.svelte';
	import { PERIOD_COLORS } from './delayMap';

	type Direction = GtfsDateLineComparison['directions'][number];

	interface Props {
		beforeDay: string;
		afterDay: string;
		line: string;
	}

	let { beforeDay, afterDay, line }: Props = $props();

	const WINDOW_LABELS: Record<Direction['durations'][number]['window'], string> = {
		day: 'Trajet complet, journée',
		morning: 'Trajet complet, 7 h à 9 h',
		evening: 'Trajet complet, 16 h à 19 h',
	};

	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
	});
	const numberFormat = new Intl.NumberFormat('fr-FR');
	const minuteFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
	const signedMinuteFormat = new Intl.NumberFormat('fr-FR', {
		maximumFractionDigits: 1,
		signDisplay: 'exceptZero',
	});

	let detail = $state<GtfsDateLineComparison | null>(null);
	let failed = $state<string | null>(null);

	$effect(() => {
		const controller = new AbortController();
		detail = null;
		failed = null;
		const query = new URLSearchParams({ du: beforeDay, au: afterDay, ligne: line });
		fetch(`/api/tcl/gtfs/comparaison/dates/ligne?${query}`, { signal: controller.signal })
			.then(async (response) => {
				if (!response.ok) {
					throw new Error(`HTTP ${response.status}`);
				}
				detail = (await response.json()) as GtfsDateLineComparison;
			})
			.catch((error: unknown) => {
				if (!controller.signal.aborted) {
					failed = error instanceof Error ? error.message : String(error);
				}
			});
		return () => controller.abort();
	});

	const beforeLabel = $derived(dayFormat.format(new Date(`${beforeDay}T12:00:00`)));
	const afterLabel = $derived(dayFormat.format(new Date(`${afterDay}T12:00:00`)));

	function formatHour(value: unknown): string {
		return Number.isInteger(value) ? `${Number(value) % 24} h` : '';
	}

	function minutes(seconds: number | null): string {
		return seconds === null ? '—' : `${minuteFormat.format(seconds / 60)} min`;
	}

	function clock(seconds: number | null): string {
		if (seconds === null) {
			return '—';
		}
		const total = Math.floor(seconds / 60);
		return `${Math.floor(total / 60) % 24} h ${String(total % 60).padStart(2, '0')}`;
	}

	function gap(before: number | null, after: number | null): string {
		return before === null || after === null || before === after
			? ''
			: `${signedMinuteFormat.format((after - before) / 60)} min`;
	}

	function unchanged(count: number): string {
		return count === 0
			? 'aucune inchangée'
			: `dont ${numberFormat.format(count)} inchangée${count > 1 ? 's' : ''}`;
	}

	function rows(direction: Direction) {
		return [
			...direction.durations.map((duration) => ({
				label: WINDOW_LABELS[duration.window],
				before: minutes(duration.before),
				after: minutes(duration.after),
				gap: gap(duration.before, duration.after),
			})),
			{
				label: 'Premier départ',
				before: clock(direction.first.before),
				after: clock(direction.first.after),
				gap: gap(direction.first.before, direction.first.after),
			},
			{
				label: 'Dernier départ',
				before: clock(direction.last.before),
				after: clock(direction.last.after),
				gap: gap(direction.last.before, direction.last.after),
			},
		];
	}
</script>

<div class="space-y-4 py-2 text-sm text-gray-700">
	{#if failed}
		<p class="text-red-700">Détail indisponible : {failed}</p>
	{:else if !detail}
		<p class="text-gray-500">Chargement du détail de la ligne…</p>
	{:else}
		<div class="grid gap-4 lg:grid-cols-2">
			<div>
				<h5 class="font-medium text-gray-900">Courses par heure de départ</h5>
				{#if detail.hours.length > 0}
					<TclLineChart
						data={detail.hours}
						x="hour"
						series={[
							{ key: 'before', label: beforeLabel, color: PERIOD_COLORS.before },
							{ key: 'after', label: afterLabel, color: PERIOD_COLORS.after },
						]}
						yFormat={(value) => numberFormat.format(value)}
						xFormat={formatHour}
						labelFormat={(value) => `de ${formatHour(value)} à ${formatHour(Number(value) + 1)}`}
						pointRadius={2}
						leftPadding={36}
						class="aspect-auto h-[180px] w-full"
					/>
				{/if}
			</div>
			<div class="space-y-4">
				{#each detail.directions as direction (direction.direction)}
					<div>
						<p class="font-medium text-gray-900">
							Vers {direction.terminus}
							<span class="font-normal text-gray-600 tabular-nums">
								· {numberFormat.format(direction.trips.before)} → {numberFormat.format(
									direction.trips.after,
								)} courses{direction.trips.before > 0 && direction.trips.after > 0
									? `, ${unchanged(direction.same)}`
									: ''}
							</span>
						</p>
						<div class="mt-1">
							<TclGtfsDateGrid {beforeDay} {afterDay} {line} direction={direction.direction} />
						</div>
						{#if direction.trips.after === 0}
							<p class="mt-0.5 text-red-700">Aucune course prévue le {afterLabel}.</p>
						{:else if direction.trips.before === 0}
							<p class="mt-0.5 text-emerald-700">Aucune course prévue le {beforeLabel}.</p>
						{:else}
							<table class="mt-1 w-full tabular-nums">
								<thead class="text-left text-xs text-gray-500">
									<tr>
										<th class="py-0.5 font-normal"><span class="sr-only">Mesure</span></th>
										<th class="py-0.5 pl-3 text-right font-normal">{beforeLabel}</th>
										<th class="py-0.5 pl-3 text-right font-normal">{afterLabel}</th>
										<th class="py-0.5 pl-3 text-right font-normal">Écart</th>
									</tr>
								</thead>
								<tbody>
									{#each rows(direction) as row (row.label)}
										<tr>
											<td class="py-0.5">{row.label}</td>
											<td class="py-0.5 pl-3 text-right whitespace-nowrap">{row.before}</td>
											<td class="py-0.5 pl-3 text-right whitespace-nowrap">{row.after}</td>
											<td
												class="py-0.5 pl-3 text-right font-medium whitespace-nowrap text-gray-900"
											>
												{row.gap}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>

							<p class="mt-2 text-xs font-medium tracking-wide text-gray-500 uppercase">
								Tronçons dont le temps prévu change
							</p>
							{#if direction.segments.length > 0}
								<ul class="mt-1 space-y-0.5">
									{#each direction.segments as segment (`${segment.from}>${segment.to}`)}
										<li class="flex justify-between gap-3">
											<span>{segment.from} → {segment.to}</span>
											<span class="whitespace-nowrap tabular-nums">
												{minuteFormat.format(segment.before / 60)} → {minutes(segment.after)}
												<span class="font-medium text-gray-900">
													({signedMinuteFormat.format((segment.after - segment.before) / 60)})
												</span>
											</span>
										</li>
									{/each}
								</ul>
								{#if direction.rest !== null}
									<p class="mt-0.5 text-xs text-gray-500">
										Autres tronçons : {signedMinuteFormat.format(direction.rest / 60)} min au total.
									</p>
								{/if}
							{:else}
								<p class="mt-0.5 text-gray-600">
									Aucun tronçon ne change de 30 secondes ou plus{direction.rest
										? ` ; les autres écarts font ${signedMinuteFormat.format(direction.rest / 60)} min au total`
										: ''}.
								</p>
							{/if}

							{#if direction.stops.length > 0}
								<p class="mt-2 text-xs font-medium tracking-wide text-gray-500 uppercase">
									Arrêts dont la desserte change
								</p>
								<ul class="mt-1 space-y-0.5">
									{#each direction.stops as stop (stop.name)}
										<li class="flex justify-between gap-3">
											<span>{stop.name}</span>
											<span
												class={[
													'whitespace-nowrap tabular-nums',
													stop.after < stop.before ? 'text-red-700' : 'text-emerald-700',
												]}
											>
												{#if stop.after === 0}
													plus desservi ({numberFormat.format(stop.before)} avant)
												{:else if stop.before === 0}
													nouveau ({numberFormat.format(stop.after)})
												{:else}
													{numberFormat.format(stop.before)} → {numberFormat.format(stop.after)}
												{/if}
											</span>
										</li>
									{/each}
								</ul>
							{/if}
						{/if}
					</div>
				{/each}
			</div>
		</div>
		<p class="text-xs text-gray-500">
			Temps de parcours : médiane des courses du trajet le plus fréquent. Tronçons : moyenne des
			courses du jour entre deux arrêts consécutifs, écarts d'au moins 30 secondes.
		</p>
	{/if}
</div>
