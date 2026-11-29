<script lang="ts">
	type Totals = { records: number; stale: number; offRoute: number };

	interface Props {
		lines: (Totals & { line: string; share: number })[];
		total: Totals;
		minShare: number;
	}

	let { lines, total, minShare }: Props = $props();

	const numberFormat = new Intl.NumberFormat('fr-FR');
	const shareFormat = new Intl.NumberFormat('fr-FR', {
		style: 'percent',
		maximumFractionDigits: 1,
	});

	const totalShare = $derived(
		total.records > 0 ? (total.stale + total.offRoute) / total.records : null,
	);
</script>

<h3 class="mt-8 font-semibold text-gray-900">Relevés de retard écartés</h3>
<p class="mt-1 mb-3 max-w-3xl text-sm text-gray-600">
	Un relevé ne compte pas dans les retards quand le retard annoncé reste figé alors que le véhicule
	a parcouru 500&nbsp;m ou plus, ou quand le véhicule est signalé hors itinéraire.
	{#if totalShare !== null}
		Depuis le début de la collecte, c'est le cas de {shareFormat.format(totalShare)} des relevés du réseau.
	{/if}
	Le tableau montre les lignes de la rue Grenette et celles qui perdent au moins {shareFormat.format(
		minShare,
	)} de leurs relevés.
</p>
{#if lines.length > 0}
	<div class="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs">
		<table class="min-w-full text-sm">
			<thead class="bg-gray-50 text-left text-gray-600">
				<tr>
					<th class="sticky left-0 bg-gray-50 px-3 py-2 font-medium">Ligne</th>
					<th class="px-3 py-2 text-right font-medium">Relevés</th>
					<th class="px-3 py-2 text-right font-medium">Part écartée</th>
					<th class="px-3 py-2 text-right font-medium">Retard figé</th>
					<th class="px-3 py-2 text-right font-medium">Hors itinéraire</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-gray-100">
				{#each lines as row (row.line)}
					<tr>
						<td
							class="sticky left-0 bg-white px-3 py-2 font-medium whitespace-nowrap text-gray-900"
						>
							{row.line}
						</td>
						<td class="px-3 py-2 text-right text-gray-700 tabular-nums">
							{numberFormat.format(row.records)}
						</td>
						<td class="px-3 py-2 text-right text-gray-700 tabular-nums">
							{shareFormat.format(row.share)}
						</td>
						<td class="px-3 py-2 text-right text-gray-700 tabular-nums">
							{numberFormat.format(row.stale)}
						</td>
						<td class="px-3 py-2 text-right text-gray-700 tabular-nums">
							{numberFormat.format(row.offRoute)}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
