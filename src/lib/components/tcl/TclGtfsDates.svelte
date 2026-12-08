<script lang="ts">
	import type { GtfsDateComparison } from '$lib/server/tcl/gtfsDiff';
	import TclGtfsDateLineDetail from './TclGtfsDateLineDetail.svelte';
	import TclLineBadge from './TclLineBadge.svelte';

	type Colors = Record<string, { color: string; text: string }>;
	type Line = GtfsDateComparison['lines'][number];

	interface Props {
		pivot: string;
		colors: Colors;
		followed: string[];
	}

	let { pivot, colors, followed }: Props = $props();

	const VISIBLE_LINES = 15;
	const WEEK = 7;

	const timeFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Paris',
	});
	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
	});
	const numberFormat = new Intl.NumberFormat('fr-FR');
	const signedFormat = new Intl.NumberFormat('fr-FR', { signDisplay: 'exceptZero' });
	const minuteFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
	const signedMinuteFormat = new Intl.NumberFormat('fr-FR', {
		maximumFractionDigits: 1,
		signDisplay: 'exceptZero',
	});

	let picked = $state<{ before: string | null; after: string | null }>({
		before: null,
		after: null,
	});
	const beforeDay = $derived(picked.before ?? shiftDay(pivot, -WEEK));
	const afterDay = $derived(picked.after ?? shiftDay(pivot, WEEK));

	let comparison = $state<GtfsDateComparison | null>(null);
	let loading = $state(false);
	let failed = $state<string | null>(null);
	let showAll = $state(false);
	let openLine = $state<string | null>(null);

	$effect(() => {
		const controller = new AbortController();
		const query = new URLSearchParams({ du: beforeDay, au: afterDay });
		loading = true;
		failed = null;
		openLine = null;
		fetch(`/api/tcl/gtfs/comparaison/dates?${query}`, { signal: controller.signal })
			.then(async (response) => {
				if (response.status === 404) {
					throw new Error('aucun fichier horaire archivé ne couvre ces dates');
				}
				if (!response.ok) {
					throw new Error(`HTTP ${response.status}`);
				}
				comparison = (await response.json()) as GtfsDateComparison;
				loading = false;
			})
			.catch((error: unknown) => {
				if (!controller.signal.aborted) {
					failed = error instanceof Error ? error.message : String(error);
					loading = false;
				}
			});
		return () => controller.abort();
	});

	const followedSet = $derived(new Set(followed));
	const lineOf = $derived(new Map(comparison?.lines.map((line) => [line.line, line]) ?? []));
	const changed = $derived(comparison?.lines.filter(differs) ?? []);
	const orderedLines = $derived([
		...changed.filter((line) => followedSet.has(line.line)),
		...changed.filter((line) => !followedSet.has(line.line)),
	]);
	const visibleLines = $derived(showAll ? orderedLines : orderedLines.slice(0, VISIBLE_LINES));
	const otherWeekday = $derived(noonOf(beforeDay).getDay() !== noonOf(afterDay).getDay());

	function shiftDay(day: string, days: number): string {
		return new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
	}

	function noonOf(day: string): Date {
		return new Date(`${day}T12:00:00`);
	}

	function dayLabel(day: string): string {
		return dayFormat.format(noonOf(day));
	}

	function differs(line: Line): boolean {
		return line.same < Math.max(line.before, line.after);
	}

	function plural(count: number, word: string): string {
		return `${numberFormat.format(count)} ${word}${count > 1 ? 's' : ''}`;
	}

	function minutes(seconds: number | null): string {
		return seconds === null ? '—' : minuteFormat.format(seconds / 60);
	}

	function lineSummary(line: Line | undefined): string {
		if (!line) {
			return 'aucune course prévue ces deux jours';
		}
		if (!differs(line)) {
			return `horaires identiques (${plural(line.after, 'course')})`;
		}
		const parts = [
			line.after !== line.before
				? `${plural(line.after, 'course')} au lieu de ${numberFormat.format(line.before)}`
				: `${plural(line.after - line.same, 'course')} sur ${numberFormat.format(line.after)} à un autre horaire`,
		];
		for (const duration of line.durations) {
			if (duration.before !== null && duration.after !== null) {
				parts.push(
					`${signedMinuteFormat.format((duration.after - duration.before) / 60)} min vers ${duration.to}`,
				);
			}
		}
		return parts.join(', ');
	}

	function badge(line: string) {
		return { color: colors[line]?.color ?? '#e5e7eb', text: colors[line]?.text ?? '#111827' };
	}

	function pick(side: 'before' | 'after', day: string) {
		if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
			picked = { before: beforeDay, after: afterDay, [side]: day };
		}
	}

	function toggle(line: string) {
		openLine = openLine === line ? null : line;
		if (openLine && !showAll && !visibleLines.some((change) => change.line === line)) {
			showAll = true;
		}
	}
</script>

<div class="flex flex-wrap items-end gap-3 text-sm">
	<label class="flex flex-col gap-1 text-gray-700">
		Date de référence
		<input
			type="date"
			class="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900"
			value={beforeDay}
			min={comparison?.range.from}
			max={comparison?.range.to}
			onchange={(event) => pick('before', event.currentTarget.value)}
		/>
	</label>
	<label class="flex flex-col gap-1 text-gray-700">
		Date comparée
		<input
			type="date"
			class="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900"
			value={afterDay}
			min={comparison?.range.from}
			max={comparison?.range.to}
			onchange={(event) => pick('after', event.currentTarget.value)}
		/>
	</label>
	{#if loading}
		<span class="pb-2 text-gray-500">Lecture des fichiers horaires…</span>
	{:else if failed}
		<span class="pb-2 text-red-700">Comparaison impossible : {failed}</span>
	{/if}
</div>

{#if comparison && !failed}
	{@const before = comparison.before}
	{@const after = comparison.after}
	<div class={['mt-4 transition-opacity', loading && 'opacity-50']}>
		<p class="text-sm text-gray-700">
			{dayLabel(before.day)} : {plural(before.trips, 'course')} ;
			{dayLabel(after.day)} : {plural(after.trips, 'course')}.
			{#if changed.length === 0}
				Toutes les lignes ont les mêmes horaires.
			{:else}
				{plural(changed.length, 'ligne')}
				{changed.length > 1 ? "n'ont" : "n'a"} pas les mêmes horaires,
				{plural(comparison.lines.length - changed.length, 'autre')}
				{comparison.lines.length - changed.length > 1 ? 'sont identiques' : 'est identique'} course par
				course.
			{/if}
		</p>
		<p class="mt-1 text-xs text-gray-500">
			{#if before.version.id === after.version.id}
				Les deux dates sont lues dans le fichier chargé le
				{timeFormat.format(new Date(before.version.importedAt))}.
			{:else}
				{dayLabel(before.day)} : fichier chargé le
				{timeFormat.format(new Date(before.version.importedAt))} ;
				{dayLabel(after.day)} : fichier chargé le
				{timeFormat.format(new Date(after.version.importedAt))}.
			{/if}
			{#if otherWeekday}
				Les deux dates ne tombent pas le même jour de la semaine : les écarts mêlent le rythme de la
				semaine et les changements d'horaires.
			{/if}
		</p>

		{#if followed.length > 0}
			<div class="mt-3 rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-xs">
				<p class="font-medium text-gray-900">Lignes sélectionnées en haut de page</p>
				<ul class="mt-2 space-y-1.5">
					{#each followed as line (line)}
						{@const entry = lineOf.get(line)}
						<li class="flex flex-wrap items-center gap-2">
							<TclLineBadge {line} {...badge(line)} />
							{#if entry && differs(entry)}
								<button
									type="button"
									class="text-left text-gray-700 underline decoration-gray-300 underline-offset-2 hover:decoration-gray-600"
									onclick={() => toggle(line)}
								>
									{lineSummary(entry)}
								</button>
							{:else}
								<span class="text-gray-500">{lineSummary(entry)}</span>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if changed.length > 0}
			<div
				class="@container mt-3 overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs"
			>
				<table class="min-w-full text-sm">
					<thead class="bg-gray-50 text-left text-gray-600">
						<tr>
							<th class="px-3 py-2 font-medium">Ligne</th>
							<th class="px-3 py-2 text-right font-medium">Courses</th>
							<th class="px-3 py-2 text-right font-medium">Inchangées</th>
							<th class="min-w-56 px-3 py-2 font-medium">Temps de parcours prévu</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-gray-100">
						{#each visibleLines as line (line.line)}
							{@const delta = line.after - line.before}
							<tr class={[followedSet.has(line.line) && 'bg-amber-50/60']}>
								<td class="px-3 py-2 whitespace-nowrap">
									<button
										type="button"
										class="inline-flex items-center gap-1.5 rounded focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
										aria-expanded={openLine === line.line}
										onclick={() => toggle(line.line)}
									>
										<TclLineBadge line={line.line} {...badge(line.line)} />
										<span class="text-xs text-gray-500" aria-hidden="true">
											{openLine === line.line ? '▾' : '▸'}
										</span>
										<span class="sr-only">Détail de la ligne {line.line}</span>
									</button>
								</td>
								<td class="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
									{numberFormat.format(line.before)} → {numberFormat.format(line.after)}
									{#if delta !== 0}
										<span
											class={['ml-1 font-medium', delta > 0 ? 'text-emerald-700' : 'text-red-700']}
										>
											{signedFormat.format(delta)}
										</span>
									{/if}
								</td>
								<td class="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
									{numberFormat.format(line.same)}
								</td>
								<td class="px-3 py-2 text-gray-700">
									{#each line.durations as duration (duration.direction)}
										<div>
											{duration.from} → {duration.to} :
											<span class="whitespace-nowrap tabular-nums">
												{minutes(duration.before)} → {minutes(duration.after)} min
											</span>
										</div>
									{:else}
										inchangé
									{/each}
								</td>
							</tr>
							{#if openLine === line.line}
								<tr>
									<td colspan="4" class="bg-gray-50 p-0">
										<div class="sticky left-0 w-[100cqw] px-3">
											<TclGtfsDateLineDetail
												beforeDay={before.day}
												afterDay={after.day}
												line={line.line}
											/>
										</div>
									</td>
								</tr>
							{/if}
						{/each}
					</tbody>
				</table>
			</div>
			{#if orderedLines.length > VISIBLE_LINES}
				<button
					type="button"
					class="mt-2 text-sm font-medium text-brand-navy hover:underline"
					onclick={() => (showAll = !showAll)}
				>
					{showAll ? 'Réduire la liste' : `Afficher les ${orderedLines.length} lignes`}
				</button>
			{/if}
			<p class="mt-2 text-xs text-gray-500">
				Cliquez sur une ligne pour le détail par heure, par sens et par tronçon. Courses : nombre
				prévu ce jour-là, référence → comparée. Inchangées : courses de même sens, même heure de
				départ et mêmes temps de parcours jusqu'à chaque arrêt. Temps de parcours : médiane des
				courses du trajet le plus fréquent de chaque sens, de terminus à terminus, affiché s'il
				change d'au moins 30 secondes.
			</p>
		{/if}
	</div>
{/if}
