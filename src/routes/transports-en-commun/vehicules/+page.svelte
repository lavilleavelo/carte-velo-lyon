<script lang="ts">
	import TclInfo from '$lib/components/tcl/TclInfo.svelte';
	import TclLineBadge from '$lib/components/tcl/TclLineBadge.svelte';
	import { containsFilter } from '$lib/components/tcl/search';
	import Search from '@lucide/svelte/icons/search';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const MAX_BADGES = 4;
	const FALLBACK = { color: '#6b7280', text: '#ffffff' };

	const numberFormat = new Intl.NumberFormat('fr-FR');
	const lastFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Paris',
	});
	const sinceFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'long',
		timeZone: 'Europe/Paris',
	});

	let search = $state(page.url.searchParams.get('numero') ?? '');
	let line = $state(page.url.searchParams.get('ligne')?.toUpperCase() ?? '');

	afterNavigate(({ to }) => {
		if (to) {
			search = to.url.searchParams.get('numero') ?? '';
			line = to.url.searchParams.get('ligne')?.toUpperCase() ?? '';
		}
	});

	$effect(() => {
		const params = new URLSearchParams();
		if (search.trim()) {
			params.set('numero', search.trim());
		}
		if (line) {
			params.set('ligne', line);
		}
		const query = params.toString();
		const target = `${page.url.pathname}${query ? `?${query}` : ''}`;
		const timer = setTimeout(() => {
			if (target !== location.pathname + location.search) {
				replaceState(target, page.state);
			}
		}, 300);
		return () => clearTimeout(timer);
	});

	function label(code: string): string {
		return code.startsWith('NAVI') || code === '7601' ? 'Navigône' : code;
	}

	function compare(a: string, b: string): number {
		return a.localeCompare(b, 'fr', { numeric: true });
	}

	const lines = $derived(
		[...new Set(data.vehicles.flatMap((vehicle) => vehicle.lines.map((item) => item.line)))].sort(
			compare,
		),
	);

	const shown = $derived(
		data.vehicles.filter(
			(vehicle) =>
				(line === '' || vehicle.lines.some((item) => item.line === line)) &&
				containsFilter(vehicle.vehicle, search) === 1,
		),
	);

	const liveCount = $derived(shown.filter((vehicle) => vehicle.live !== null).length);
</script>

<div class="py-4 md:py-6">
	<header
		class="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 rounded-2xl bg-brand-navy px-5 py-4 text-white shadow-lg md:px-8 md:py-5"
	>
		<div class="min-w-0">
			<h1 class="text-2xl font-bold md:text-3xl">Véhicules TCL</h1>
			<p class="mt-1 text-sm text-white/90">
				Les bus et trams vus dans le flux temps réel depuis le {sinceFormat.format(
					new Date(`${data.since}T12:00:00`),
				)}, et les lignes sur lesquelles ils ont circulé.
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<a
				href={resolve('/transports-en-commun/lignes')}
				class="inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20"
				>Lignes →</a
			>
			<a
				href={resolve('/transports-en-commun')}
				class="inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20"
				>Carte en direct →</a
			>
		</div>
	</header>

	{#if data.vehicles.length === 0}
		<p class="text-sm text-gray-600">
			Aucun véhicule relevé pour l’instant. La liste se remplit au fil de la collecte.
		</p>
	{:else}
		<div class="mb-4 flex flex-wrap items-end gap-3">
			<label class="relative block w-full max-w-xs">
				<span class="sr-only">Rechercher un numéro de véhicule</span>
				<Search
					class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-gray-500"
				/>
				<input
					type="search"
					bind:value={search}
					inputmode="numeric"
					placeholder="Numéro (ex. 2031)"
					class="h-10 w-full rounded-lg border border-gray-300 bg-white pr-3 pl-9 text-sm text-gray-900 placeholder:text-gray-500 focus:border-brand-navy focus:ring-brand-navy"
				/>
			</label>
			<label class="block">
				<span class="mb-1 block text-xs font-medium text-gray-600">Ligne</span>
				<select
					bind:value={line}
					class="h-10 min-w-40 rounded-lg border border-gray-300 bg-white py-0 pr-8 pl-3 text-sm text-gray-900"
				>
					<option value="">Toutes les lignes</option>
					{#each lines as item (item)}
						<option value={item}>{label(item)}</option>
					{/each}
				</select>
			</label>
			<p class="flex items-center gap-1 text-sm text-gray-600">
				{numberFormat.format(shown.length)} véhicule{shown.length > 1 ? 's' : ''}, dont {numberFormat.format(
					liveCount,
				)} en circulation
				<TclInfo title="D’où viennent ces numéros">
					<p>
						Le numéro est celui que TCL donne à chaque véhicule dans son flux temps réel, en général
						son numéro de parc. Seuls les véhicules qui émettent leur position apparaissent : les
						métros et funiculaires n’en font pas partie.
					</p>
					<p>
						Une course compte pour un véhicule dès qu’il l’a annoncée dans le flux. Les jours sont
						ceux où le véhicule a été vu au moins une fois.
					</p>
				</TclInfo>
			</p>
		</div>

		{#if shown.length === 0}
			<p class="text-sm text-gray-600">Aucun véhicule ne correspond à cette recherche.</p>
		{:else}
			<div class="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs">
				<table class="w-full text-sm">
					<thead class="bg-gray-50 text-left text-xs text-gray-600">
						<tr>
							<th class="px-3 py-2 font-medium">Véhicule</th>
							<th class="px-3 py-2 font-medium">Lignes</th>
							<th class="px-3 py-2 text-right font-medium">Jours</th>
							<th class="px-3 py-2 text-right font-medium">Courses</th>
							<th class="px-3 py-2 font-medium max-sm:hidden">Vu pour la dernière fois</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-gray-100">
						{#each shown as vehicle (vehicle.vehicle)}
							<tr class="hover:bg-gray-50">
								<td class="px-3 py-1.5 whitespace-nowrap">
									<a
										href={resolve('/transports-en-commun/vehicules/[numero]', {
											numero: vehicle.vehicle,
										})}
										class="inline-flex items-center gap-1.5 font-medium text-brand-navy tabular-nums underline-offset-2 hover:underline"
									>
										{#if vehicle.live}
											<span
												class="size-2 rounded-full bg-emerald-500"
												title={`En circulation sur la ligne ${label(vehicle.live)}`}
											></span>
										{/if}
										n° {vehicle.vehicle}
									</a>
								</td>
								<td class="px-3 py-1.5">
									<span class="flex flex-wrap items-center gap-1">
										{#each vehicle.lines.slice(0, MAX_BADGES) as item (item.line)}
											{@const colors = data.colors[item.line] ?? FALLBACK}
											<TclLineBadge
												line={item.line}
												label={label(item.line)}
												color={colors.color}
												text={colors.text}
												class="min-w-9 px-1 py-0.5 text-xs"
											/>
										{/each}
										{#if vehicle.lines.length > MAX_BADGES}
											<span class="text-xs text-gray-500">+{vehicle.lines.length - MAX_BADGES}</span
											>
										{/if}
									</span>
								</td>
								<td class="px-3 py-1.5 text-right text-gray-700 tabular-nums">{vehicle.days}</td>
								<td class="px-3 py-1.5 text-right text-gray-700 tabular-nums"
									>{numberFormat.format(vehicle.trips)}</td
								>
								<td class="px-3 py-1.5 whitespace-nowrap text-gray-600 max-sm:hidden">
									{vehicle.live ? 'en ce moment' : lastFormat.format(vehicle.last * 1000)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	{/if}
</div>
