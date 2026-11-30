<script lang="ts">
	import Wrench from '@lucide/svelte/icons/wrench';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Clock from '@lucide/svelte/icons/clock';
	import Euro from '@lucide/svelte/icons/euro';
	import Phone from '@lucide/svelte/icons/phone';
	import Mail from '@lucide/svelte/icons/mail';
	import ExternalLink from '@lucide/svelte/icons/external-link';

	let { properties } = $props();

	const links = $derived(
		[
			{ label: "Site de l'atelier", url: properties.website },
			{ label: 'Fiche CLAVette', url: properties.clavetteUrl },
		].filter((link) => link.url),
	);
</script>

<div class="flex flex-col gap-3">
	<div class="flex items-center gap-2 text-brand-navy">
		<div
			class="flex h-8 w-8 items-center justify-center rounded-full bg-orange-100 text-orange-600"
		>
			<Wrench size={18} />
		</div>
		<h3 class="text-sm font-bold tracking-wide uppercase">Atelier vélo participatif</h3>
	</div>

	<div class="space-y-3 rounded-lg border border-gray-100 bg-gray-50/50 p-3">
		<h4 class="text-lg font-bold text-gray-900">{properties.name}</h4>

		{#if properties.mixiteChoisie}
			<span
				class="inline-flex items-center rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-medium text-purple-700"
			>
				Permanences en mixité choisie
			</span>
		{/if}

		{#if properties.address}
			<div class="flex items-start gap-2 text-gray-600">
				<MapPin size={16} class="mt-0.5 shrink-0" />
				<span class="text-sm">{properties.address}</span>
			</div>
		{/if}

		{#if properties.hours}
			<div class="flex items-start gap-2 text-gray-600">
				<Clock size={16} class="mt-0.5 shrink-0" />
				<span class="text-sm whitespace-pre-line">{properties.hours}</span>
			</div>
		{/if}

		{#if properties.membership}
			<div class="flex items-start gap-2 text-gray-600">
				<Euro size={16} class="mt-0.5 shrink-0" />
				<span class="text-sm">{properties.membership}</span>
			</div>
		{/if}

		{#if properties.phone}
			<div class="flex items-start gap-2 text-gray-600">
				<Phone size={16} class="mt-0.5 shrink-0" />
				<a href="tel:{properties.phone.replaceAll(' ', '')}" class="text-sm hover:underline">
					{properties.phone}
				</a>
			</div>
		{/if}

		{#if properties.email}
			<div class="flex items-start gap-2 text-gray-600">
				<Mail size={16} class="mt-0.5 shrink-0" />
				<a href="mailto:{properties.email}" class="text-sm break-all hover:underline">
					{properties.email}
				</a>
			</div>
		{/if}

		{#if links.length > 0}
			<div class="flex flex-wrap gap-x-4 gap-y-1">
				{#each links as link (link.url)}
					<a
						href={link.url}
						target="_blank"
						rel="noopener"
						class="inline-flex items-center gap-1 text-sm font-medium text-brand-navy hover:underline"
					>
						{link.label}
						<ExternalLink size={12} />
					</a>
				{/each}
			</div>
		{/if}

		<div class="text-xs text-gray-400">
			Horaires indicatifs, à vérifier auprès de l'atelier. Source :
			<a
				href="https://clavettelyonnaise.org/les-ateliers/"
				target="_blank"
				rel="noopener"
				class="hover:underline">CLAVette Lyonnaise</a
			>
		</div>
	</div>
</div>
