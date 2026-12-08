<script lang="ts">
	import type { GtfsVersion, VersionDiff } from '$lib/server/tcl/gtfs';
	import TclGtfsComparison from './TclGtfsComparison.svelte';
	import TclGtfsDates from './TclGtfsDates.svelte';

	interface Props {
		versions: GtfsVersion[];
		colors: Record<string, { color: string; text: string }>;
		followed: string[];
		pivot: string;
	}

	let { versions, colors, followed, pivot }: Props = $props();

	const MAX_TOP = 5;

	const timeFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Paris',
	});
	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		timeZone: 'Europe/Paris',
	});
	const yearDayFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'Europe/Paris',
	});
	const numberFormat = new Intl.NumberFormat('fr-FR');
	const signedFormat = new Intl.NumberFormat('fr-FR', { signDisplay: 'exceptZero' });

	const archived = $derived(versions.filter((version) => version.archived));
	let picked = $state<{ before: number | null; after: number | null }>({
		before: null,
		after: null,
	});
	const beforeId = $derived(picked.before ?? archived[1]?.id ?? null);
	const afterId = $derived(picked.after ?? archived[0]?.id ?? null);
	let comparisonTop = $state<HTMLElement | null>(null);

	function noonOf(day: string): Date {
		return new Date(`${day}T12:00:00`);
	}

	function previousOf(version: GtfsVersion): GtfsVersion | undefined {
		return archived[archived.findIndex((item) => item.id === version.id) + 1];
	}

	function daysText(days: { day: string }[]): string {
		if (days.length === 0) {
			return 'temps de parcours seulement';
		}
		if (days.length > 3) {
			return `${days.length} jours, du ${dayFormat.format(noonOf(days[0].day))} au ${dayFormat.format(noonOf(days.at(-1)!.day))}`;
		}
		return days.map((entry) => dayFormat.format(noonOf(entry.day))).join(', ');
	}

	function linesText(diff: Extract<VersionDiff, { lines: number }>): string {
		const top = diff.top
			.slice(0, MAX_TOP)
			.map((change) => `${change.line} ${signedFormat.format(change.delta)}`)
			.join(', ');
		const mine = diff.names.filter((line) => followed.includes(line));
		return [
			top + (diff.top.length > MAX_TOP ? '…' : ''),
			mine.length > 0 && `dont ${mine.join(', ')}`,
		]
			.filter(Boolean)
			.join(' · ');
	}

	function compare(version: GtfsVersion) {
		const previous = previousOf(version);
		if (!previous) {
			return;
		}
		picked = { before: previous.id, after: version.id };
		comparisonTop?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function pick(side: 'before' | 'after', id: number) {
		picked = { before: beforeId, after: afterId, [side]: id };
	}
</script>

{#if versions.length > 0}
	<h3 class="mt-8 font-semibold text-gray-900">Versions des horaires théoriques</h3>
	<p class="mt-1 mb-3 max-w-3xl text-sm text-gray-600">
		Une ligne apparaît quand des courses, des arrêts ou des calendriers changent. Chaque version est
		archivée. Parmi les 14 derniers jours, seuls ceux qu'elle couvre encore autant que la précédente
		sont recalculés : le fichier publié retire vite les courses passées, et un recalcul effacerait
		les passages déjà mesurés.
	</p>
	<div class="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs">
		<table class="min-w-full text-sm">
			<thead class="bg-gray-50 text-left text-gray-600">
				<tr>
					<th class="sticky left-0 bg-gray-50 px-3 py-2 font-medium">Chargée le</th>
					<th class="px-3 py-2 font-medium">Valable</th>
					<th class="px-3 py-2 text-right font-medium">Courses</th>
					<th class="px-3 py-2 font-medium">Changements à venir</th>
					<th class="px-3 py-2 font-medium">Jours recalculés</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-gray-100">
				{#each versions as version (version.id)}
					{@const diff = version.diff}
					{@const selected = version.id === afterId && previousOf(version)?.id === beforeId}
					<tr class={[selected && 'bg-sky-50']}>
						<td
							class={[
								'sticky left-0 px-3 py-2 whitespace-nowrap text-gray-900',
								selected ? 'bg-sky-50' : 'bg-white',
							]}
						>
							{timeFormat.format(new Date(version.importedAt))}
						</td>
						<td class="px-3 py-2 whitespace-nowrap text-gray-700">
							{version.validFrom && version.validTo
								? `du ${yearDayFormat.format(noonOf(version.validFrom))} au ${yearDayFormat.format(noonOf(version.validTo))}`
								: '—'}
						</td>
						<td class="px-3 py-2 text-right text-gray-700 tabular-nums">
							{numberFormat.format(version.trips)}
						</td>
						<td class="px-3 py-2 text-gray-700">
							{#if !previousOf(version)}
								première version chargée
							{:else if diff === null}
								<span class="text-gray-500">comparaison en attente</span>
							{:else if 'error' in diff}
								<span class="text-gray-500">comparaison impossible</span>
							{:else if diff.lines === 0}
								<button
									type="button"
									class="text-gray-500 hover:text-gray-800 hover:underline"
									onclick={() => compare(version)}
								>
									rien ne change
								</button>
							{:else}
								<button
									type="button"
									class="text-left font-medium text-brand-navy hover:underline"
									onclick={() => compare(version)}
								>
									{diff.lines} ligne{diff.lines > 1 ? 's' : ''} · {daysText(diff.days)}
								</button>
								<span class="block text-xs text-gray-500">{linesText(diff)}</span>
							{/if}
						</td>
						<td class="px-3 py-2 whitespace-nowrap text-gray-700">
							{version.recomputedFrom && version.recomputedTo
								? `du ${dayFormat.format(noonOf(version.recomputedFrom))} au ${dayFormat.format(noonOf(version.recomputedTo))}`
								: '—'}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p class="mt-2 text-xs text-gray-500">
		Changements à venir : lignes dont le nombre de courses ou le temps de parcours prévu change, par
		rapport à la version précédente, sur les quatre semaines qui suivent le chargement. Les courses
		des jours déjà passés, que chaque fichier retire, ne comptent pas. Cliquez pour comparer.
	</p>

	{#if archived.length >= 2 && beforeId !== null && afterId !== null}
		<h3 bind:this={comparisonTop} class="mt-8 scroll-mt-32 font-semibold text-gray-900">
			Comparer deux versions
		</h3>
		<p class="mt-1 mb-3 max-w-3xl text-sm text-gray-600">
			Les lignes sont comparées sur les quatre semaines qui suivent le chargement de la version la
			plus récente des deux.
		</p>
		<TclGtfsComparison {archived} {beforeId} {afterId} onpick={pick} {colors} {followed} />
	{/if}

	{#if archived.length > 0}
		<h3 class="mt-8 font-semibold text-gray-900">Comparer les horaires de deux dates</h3>
		<p class="mt-1 mb-3 max-w-3xl text-sm text-gray-600">
			Un changement d'horaires annoncé à l'avance figure déjà dans le fichier quand il est archivé :
			il n'apparaît donc pas d'une version à l'autre. Ici, chaque ligne est comparée course par
			course entre deux jours. Chaque date est lue dans la dernière version chargée avant ce jour,
			la seule qui le contienne encore en entier.
		</p>
		<TclGtfsDates {pivot} {colors} {followed} />
	{/if}
{/if}
