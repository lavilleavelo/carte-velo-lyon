<script lang="ts">
	import type { GtfsLineComparison } from '$lib/server/tcl/gtfsDiff';
	import TclLineChart from './TclLineChart.svelte';
	import { PERIOD_COLORS } from './delayMap';

	interface Props {
		beforeId: number;
		afterId: number;
		line: string;
	}

	let { beforeId, afterId, line }: Props = $props();

	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'Europe/Paris',
	});
	const numberFormat = new Intl.NumberFormat('fr-FR');
	const signedFormat = new Intl.NumberFormat('fr-FR', { signDisplay: 'exceptZero' });

	let detail = $state<GtfsLineComparison | null>(null);
	let failed = $state<string | null>(null);
	let pickedDay = $state<string | null>(null);

	$effect(() => {
		const controller = new AbortController();
		detail = null;
		failed = null;
		const query = new URLSearchParams({
			avant: String(beforeId),
			apres: String(afterId),
			ligne: line,
		});
		fetch(`/api/tcl/gtfs/comparaison/ligne?${query}`, { signal: controller.signal })
			.then(async (response) => {
				if (!response.ok) {
					throw new Error(`HTTP ${response.status}`);
				}
				detail = (await response.json()) as GtfsLineComparison;
			})
			.catch((error: unknown) => {
				if (!controller.signal.aborted) {
					failed = error instanceof Error ? error.message : String(error);
				}
			});
		return () => controller.abort();
	});

	const changedDays = $derived(detail ? detail.days.filter((row) => row.before !== row.after) : []);
	const biggest = $derived(
		changedDays.reduce<(typeof changedDays)[number] | null>(
			(best, row) =>
				!best || Math.abs(row.after - row.before) > Math.abs(best.after - best.before) ? row : best,
			null,
		),
	);
	const shownDay = $derived(
		pickedDay && changedDays.some((row) => row.day === pickedDay) ? pickedDay : biggest?.day,
	);
	const shown = $derived(detail?.changes.find((change) => change.day === shownDay));

	function noonOf(day: string): Date {
		return new Date(`${day}T12:00:00`);
	}

	function formatHour(value: unknown): string {
		return Number.isInteger(value) ? `${Number(value) % 24} h` : '';
	}
</script>

<div class="space-y-4 py-2 text-sm text-gray-700">
	{#if failed}
		<p class="text-red-700">Détail indisponible : {failed}</p>
	{:else if !detail}
		<p class="text-gray-500">Chargement du détail de la ligne…</p>
	{:else if changedDays.length === 0}
		<p>Même nombre de courses chaque jour ; seul le temps de parcours prévu change.</p>
	{:else}
		<div>
			<h5 class="font-medium text-gray-900">Jours où le nombre de courses change</h5>
			<div class="mt-1 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Jour affiché">
				{#each changedDays as row (row.day)}
					<button
						type="button"
						role="radio"
						aria-checked={row.day === shownDay}
						class={[
							'rounded-lg border px-2 py-1 text-left text-xs tabular-nums',
							row.day === shownDay
								? 'border-brand-navy bg-brand-navy text-white'
								: 'border-gray-200 bg-white text-gray-700 hover:border-gray-400',
						]}
						onclick={() => (pickedDay = row.day)}
					>
						<span class="block font-medium">{dayFormat.format(noonOf(row.day))}</span>
						{numberFormat.format(row.before)} → {numberFormat.format(row.after)}
						({signedFormat.format(row.after - row.before)})
					</button>
				{/each}
			</div>
		</div>

		{#if shown && shownDay}
			<div class="grid gap-4 lg:grid-cols-2">
				<div>
					<h5 class="font-medium text-gray-900">
						Courses par heure de départ, {dayFormat.format(noonOf(shownDay))}
					</h5>
					{#if shown.hours.length > 0}
						<TclLineChart
							data={shown.hours}
							x="hour"
							series={[
								{ key: 'before', label: 'Version de référence', color: PERIOD_COLORS.before },
								{ key: 'after', label: 'Version comparée', color: PERIOD_COLORS.after },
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
				<div>
					<h5 class="font-medium text-gray-900">
						Arrêts desservis, {dayFormat.format(noonOf(shownDay))}
					</h5>
					<p class="text-xs text-gray-500">
						Passages prévus aux arrêts dont la desserte change d'au moins 10 %.
					</p>
					<div class="mt-2 space-y-3">
						{#each shown.directions as direction (direction.direction)}
							<div>
								<p class="font-medium text-gray-900">
									Vers {direction.terminus}
									<span class="font-normal text-gray-600 tabular-nums">
										· {numberFormat.format(direction.trips.before)} → {numberFormat.format(
											direction.trips.after,
										)} courses
									</span>
								</p>
								{#if direction.trips.after === 0}
									<p class="mt-0.5 text-red-700">
										Aucune course ce jour-là dans la version comparée.
									</p>
								{:else if direction.trips.before === 0}
									<p class="mt-0.5 text-emerald-700">
										Aucune course ce jour-là dans la version de référence.
									</p>
								{:else if direction.stops.length === 0}
									<p class="mt-0.5 text-gray-600">
										Aucun arrêt ne change de plus de 10 % : les courses retirées ou ajoutées se
										répartissent sur tout le parcours.
									</p>
								{:else}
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
									<p class="mt-0.5 text-xs text-gray-500">
										{direction.steady} autres arrêts sans changement notable.
									</p>
								{/if}
							</div>
						{/each}
					</div>
				</div>
			</div>
		{/if}
	{/if}
</div>
