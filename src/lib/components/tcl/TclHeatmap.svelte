<script lang="ts">
	type Quantiles = { n: number; median: number | null; p90: number | null };

	interface Props {
		rows: { day: string; hours: (Quantiles | null)[] }[];
		metric: 'median' | 'p90';
		bins: { min: number; color: string; label: string }[];
		neutralColor: string;
		dividerDay: string;
		formatDay: (day: string) => string;
		formatValue: (minutes: number) => string;
	}

	let { rows, metric, bins, neutralColor, dividerDay, formatDay, formatValue }: Props = $props();

	type Target = { day: string; hour: number; value: Quantiles };

	let hovered = $state<Target | null>(null);
	let pinned = $state<Target | null>(null);

	const shown = $derived(hovered ?? pinned);

	function pin(target: Target | null) {
		pinned = target && (pinned?.day !== target.day || pinned?.hour !== target.hour) ? target : null;
	}

	const hours = $derived(
		[...Array.from({ length: 19 }, (_, index) => index + 5), 0, 1, 2, 3, 4].filter(
			(hour) => hour >= 5 || rows.some((row) => (row.hours[hour]?.n ?? 0) > 0),
		),
	);

	function color(value: Quantiles | null): string {
		const minutes = value?.[metric];
		if (minutes === null || minutes === undefined) {
			return 'transparent';
		}
		let result = neutralColor;
		for (const bin of bins) {
			if (minutes >= bin.min) {
				result = bin.color;
			}
		}
		return result;
	}
</script>

{#if rows.every((row) => row.hours.every((value) => (value?.n ?? 0) === 0))}
	<p class="p-6 text-sm text-gray-500">Aucune donnée pour l'instant.</p>
{:else}
	<div class="overflow-x-auto">
		<div
			class="grid gap-[2px] text-xs"
			style:grid-template-columns="minmax(6.5rem, auto) repeat({hours.length}, minmax(1.25rem, 1fr))"
		>
			<div class="sticky left-0 z-10 bg-white"></div>
			{#each hours as hour (hour)}
				<div class="text-center text-gray-500 tabular-nums">{hour}</div>
			{/each}
			{#each rows as row (row.day)}
				<div
					class={[
						'sticky left-0 z-10 flex items-center bg-white pr-2 whitespace-nowrap text-gray-700',
						row.day === dividerDay && 'border-t-2 border-gray-500 font-semibold',
					]}
				>
					{formatDay(row.day)}
				</div>
				{#each hours as hour (hour)}
					{@const value = row.hours[hour]}
					{#if value}
						<button
							type="button"
							class={[
								'h-6 cursor-pointer rounded-[2px] focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
								shown?.day === row.day && shown?.hour === hour && 'ring-2 ring-gray-900',
							]}
							style:background={color(value)}
							aria-label={`${formatDay(row.day)}, ${hour} h : ${formatValue(value[metric] ?? 0)}`}
							aria-pressed={pinned?.day === row.day && pinned?.hour === hour}
							onmouseenter={() => (hovered = { day: row.day, hour, value })}
							onmouseleave={() => (hovered = null)}
							onclick={() => pin({ day: row.day, hour, value })}
						></button>
					{:else}
						<div class="h-6 rounded-[2px] bg-gray-50"></div>
					{/if}
				{/each}
			{/each}
		</div>
	</div>
	<p class="mt-2 min-h-8 text-xs text-gray-700 sm:min-h-5" aria-live="polite">
		{#if shown}
			<span class="font-medium">{formatDay(shown.day)}, de {shown.hour} h à {shown.hour + 1} h</span
			>
			: retard habituel {formatValue(shown.value.median ?? 0)}, 1 véhicule sur 10 au-delà de
			{formatValue(shown.value.p90 ?? 0)} ({shown.value.n.toLocaleString('fr-FR')} positions)
		{:else}
			Survolez ou touchez une case pour voir le détail de l’heure.
		{/if}
	</p>
{/if}
