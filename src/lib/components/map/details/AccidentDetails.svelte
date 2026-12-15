<script lang="ts">
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Calendar from '@lucide/svelte/icons/calendar';
	import User from '@lucide/svelte/icons/user';
	import { victimRole } from '$lib/components/accidents/types';

	let { properties } = $props();

	type GravityKey = 'Tué' | 'Blessé hospitalisé' | 'Blessé léger' | 'Indemne';
	const META: Record<
		GravityKey,
		{ ringClass: string; chipClass: string; iconClass: string; short: string }
	> = {
		Tué: {
			ringClass: 'ring-gray-900/20',
			chipClass: 'bg-gray-900 text-white',
			iconClass: 'bg-gray-100 text-gray-900',
			short: 'mortel',
		},
		'Blessé hospitalisé': {
			ringClass: 'ring-red-500/20',
			chipClass: 'bg-red-600 text-white',
			iconClass: 'bg-red-50 text-red-700',
			short: 'grave',
		},
		'Blessé léger': {
			ringClass: 'ring-yellow-400/30',
			chipClass: 'bg-yellow-400 text-gray-900',
			iconClass: 'bg-yellow-50 text-yellow-700',
			short: 'léger',
		},
		Indemne: {
			ringClass: 'ring-blue-400/30',
			chipClass: 'bg-blue-500 text-white',
			iconClass: 'bg-blue-50 text-blue-700',
			short: 'indemne',
		},
	};

	const gravity = $derived((properties.gravite as GravityKey) || 'Blessé léger');
	const meta = $derived(META[gravity] ?? META['Blessé léger']);

	const MONTHS_FR = [
		'janvier',
		'février',
		'mars',
		'avril',
		'mai',
		'juin',
		'juillet',
		'août',
		'septembre',
		'octobre',
		'novembre',
		'décembre',
	];

	const formattedDate = $derived.by(() => {
		const iso = String(properties.annee ?? '');
		const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
		if (!m) {
			return iso;
		}

		const day = Number(m[3]);
		const monthIdx = Number(m[2]) - 1;
		const year = Number(m[1]);
		if (monthIdx < 0 || monthIdx > 11) {
			return iso;
		}

		return `${day === 1 ? '1ᵉʳ' : day} ${MONTHS_FR[monthIdx]} ${year}`;
	});

	const formattedTime = $derived(String(properties.heure ?? '').replace(/^0?(\d+):/, '$1 h '));

	const victim = $derived.by(() => {
		const role = victimRole(properties.victim_vehicle, properties.categorie);
		const sex = properties.sexe_victime ? String(properties.sexe_victime).toLowerCase() : '';
		const age = Number.isFinite(properties.age) ? `${properties.age} ans` : '';

		return [role, sex, age].filter(Boolean).join(' · ');
	});

	const casualty = $derived.by(() => {
		const t = Number(properties.tues) || 0;
		const h = Number(properties.hospitalises) || 0;
		const b = Number(properties.blesses_legers) || 0;
		const i = Number(properties.indemnes) || 0;
		const total = t + h + b + i;
		if (total <= 1) {
			return null;
		}

		const parts: string[] = [];
		if (t) parts.push(`${t} tué${t > 1 ? 's' : ''}`);
		if (h) parts.push(`${h} hospitalisé${h > 1 ? 's' : ''}`);
		if (b) parts.push(`${b} blessé${b > 1 ? 's' : ''} léger${b > 1 ? 's' : ''}`);
		if (i) parts.push(`${i} indemne${i > 1 ? 's' : ''}`);
		return { total, parts };
	});

	// BAAC resume opens with a sentence we already render via the badge;
	// strip it so we only show the per-vehicle details.
	const resumeTail = $derived.by(() => {
		const raw = properties.resume ? String(properties.resume).replace(/\s+/g, ' ').trim() : '';
		if (!raw) {
			return '';
		}

		const idx = raw.indexOf('. ');
		const tail = idx >= 0 ? raw.slice(idx + 2).trim() : raw;
		return tail;
	});

	const adresse = $derived(properties.adresse ? String(properties.adresse).trim() : '');
	const commune = $derived(
		properties.libelle_commune ? String(properties.libelle_commune).trim() : '',
	);
	const collisionType = $derived(
		properties.collision_type ? String(properties.collision_type) : '',
	);
	function listOf(raw: unknown): string[] {
		if (Array.isArray(raw)) {
			return raw.filter((s: unknown) => typeof s === 'string') as string[];
		}

		if (typeof raw === 'string') {
			try {
				const parsed = JSON.parse(raw);
				return Array.isArray(parsed) ? parsed : [];
			} catch {
				return [];
			}
		}
		return [];
	}

	const otherVehicles = $derived(listOf(properties.other_vehicles));
	const pedestrians = $derived(listOf(properties.pietons));

	const collisionLabel = $derived.by(() => {
		if (otherVehicles.length === 0) {
			return collisionType;
		}

		const counts = new Map<string, number>();
		for (const v of otherVehicles) {
			counts.set(v, (counts.get(v) ?? 0) + 1);
		}

		return [...counts].map(([label, n]) => (n > 1 ? `${label} ×${n}` : label)).join(', ');
	});

	const intersection = $derived(properties.intersection ? String(properties.intersection) : '');
	const collisionShape = $derived(
		properties.collision_shape ? String(properties.collision_shape) : '',
	);

	const manoeuvre = $derived(properties.manoeuvre ? String(properties.manoeuvre) : '');
	const lateral = $derived(Boolean(properties.lateral));

	const conditions = $derived.by(() => {
		const items: { label: string; value: string }[] = [];
		if (intersection) {
			const isCarrefour = intersection !== 'Hors intersection';
			items.push({
				label: isCarrefour ? 'Carrefour' : 'Lieu',
				value: isCarrefour ? intersection : 'Hors intersection',
			});
		}

		if (collisionShape && collisionShape !== 'Sans collision') {
			items.push({
				label: lateral ? 'Choc latéral' : 'Choc',
				value: collisionShape,
			});
		}

		if (manoeuvre) {
			items.push({ label: 'Manœuvre', value: manoeuvre });
		}

		return items;
	});

	const facts = $derived.by(() => {
		const items: { label: string; value: string; strong?: boolean }[] = [];
		if (collisionLabel) {
			const alone = otherVehicles.length === 0 && collisionType === 'Seul';
			items.push({
				label: alone ? 'Collision' : 'Collision avec',
				value: alone ? 'Aucun autre usager' : collisionLabel,
				strong: true,
			});
		}

		if (pedestrians.length > 0) {
			items.push({
				label: pedestrians.length > 1 ? 'Piétons' : 'Piéton',
				value: [...new Set(pedestrians)].join(' ; '),
			});
		}

		items.push(...conditions);
		if (casualty) {
			items.push({ label: 'Bilan', value: casualty.parts.join(' · ') });
		}

		return items;
	});
</script>

<div class="flex flex-col gap-2">
	<div class="flex items-center gap-1.5 text-brand-navy">
		<div
			class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full {meta.iconClass}"
			aria-hidden="true"
		>
			<AlertTriangle size={14} />
		</div>
		<div class="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
			<h3 class="text-sm font-bold tracking-wide whitespace-nowrap uppercase">
				{properties.titre ?? 'Accident vélo'}
			</h3>
			<span
				class="inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold tracking-wide whitespace-nowrap uppercase ring-2 {meta.chipClass} {meta.ringClass}"
			>
				{gravity}
			</span>
		</div>
	</div>

	<div class="space-y-1 rounded-lg border border-gray-100 bg-gray-50/50 px-3 py-2">
		<div class="flex items-start gap-2">
			<User size={14} class="mt-0.5 shrink-0 text-gray-400" />
			<p class="text-sm font-semibold text-gray-900">{victim}</p>
		</div>
		{#if formattedDate}
			<div class="flex items-start gap-2">
				<Calendar size={14} class="mt-0.5 shrink-0 text-gray-400" />
				<p class="text-sm text-gray-700">
					{formattedDate}{formattedTime ? ` à ${formattedTime}` : ''}
				</p>
			</div>
		{/if}
		{#if adresse || commune}
			<div class="flex items-start gap-2">
				<MapPin size={14} class="mt-0.5 shrink-0 text-gray-400" />
				<p class="text-sm text-gray-900">
					{adresse}
					{#if commune}
						<span class="text-xs whitespace-nowrap text-gray-500">{commune}</span>
					{/if}
				</p>
			</div>
		{/if}
	</div>

	{#if facts.length > 0}
		<dl
			class="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5 rounded-lg border border-gray-100 bg-gray-50/50 px-3 py-2 text-xs"
		>
			{#each facts as fact (fact.label)}
				<dt class="text-gray-500">{fact.label}</dt>
				<dd class={fact.strong ? 'font-semibold text-gray-900' : 'text-gray-800'}>
					{fact.value}
				</dd>
			{/each}
		</dl>
	{/if}

	<div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[10px]">
		{#if resumeTail}
			<details class="min-w-0 open:basis-full">
				<summary
					class="cursor-pointer font-bold tracking-wider text-gray-500 uppercase select-none hover:text-gray-700"
				>
					Détails de l'accident
				</summary>
				<p class="mt-1 text-xs leading-relaxed text-gray-600">{resumeTail}</p>
			</details>
		{/if}
		<span class="text-gray-400">
			Données :
			<a
				href="https://www.data.gouv.fr/datasets/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2025"
				target="_blank"
				rel="noopener"
				class="hover:underline">BAAC, data.gouv.fr</a
			>
		</span>
	</div>
</div>
