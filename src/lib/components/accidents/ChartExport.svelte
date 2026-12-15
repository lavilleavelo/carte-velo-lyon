<script lang="ts">
	import { onDestroy } from 'svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import Copy from '@lucide/svelte/icons/copy';
	import Download from '@lucide/svelte/icons/download';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Share2 from '@lucide/svelte/icons/share-2';
	import { downloadBlob } from './chartImage';

	type DataExport = { label: string; filename: string; create: () => Blob };

	let {
		render,
		filename,
		data,
	}: { render: () => Promise<Blob>; filename: string; data?: DataExport } = $props();

	type Status =
		| 'idle'
		| 'working'
		| 'copied'
		| 'copyFailed'
		| 'shareFailed'
		| 'downloadFailed'
		| 'dataFailed';

	const FEEDBACK_MS = 2500;
	const FEEDBACK: Partial<Record<Status, string>> = {
		copied: 'Image copiée',
		copyFailed: "Copie impossible, téléchargez l'image",
		shareFailed: "Partage impossible, téléchargez l'image",
		downloadFailed: "Création de l'image impossible",
		dataFailed: 'Export des données impossible',
	};
	let status = $state<Status>('idle');
	let timer: ReturnType<typeof setTimeout> | undefined;
	const feedback = $derived(FEEDBACK[status] ?? '');

	const canCopy = () =>
		typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';

	const imageFile = (parts: BlobPart[]) => new File(parts, filename, { type: 'image/png' });
	const canShare = () =>
		typeof navigator.share === 'function' &&
		typeof navigator.canShare === 'function' &&
		navigator.canShare({ files: [imageFile([])] });

	function setStatus(next: Status) {
		clearTimeout(timer);
		status = next;
		if (next !== 'idle' && next !== 'working') {
			timer = setTimeout(() => (status = 'idle'), FEEDBACK_MS);
		}
	}

	async function run(action: () => Promise<void>, success: Status, failure: Status) {
		setStatus('working');
		try {
			await action();
			setStatus(success);
		} catch (error) {
			console.error(error);
			setStatus(failure);
		}
	}

	function copy() {
		run(
			() => navigator.clipboard.write([new ClipboardItem({ 'image/png': render() })]),
			'copied',
			'copyFailed',
		);
	}

	function share() {
		run(
			async () => {
				const files = [imageFile([await render()])];
				try {
					await navigator.share({ files });
				} catch (error) {
					if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
				}
			},
			'idle',
			'shareFailed',
		);
	}

	function download() {
		run(async () => downloadBlob(await render(), filename), 'idle', 'downloadFailed');
	}

	function downloadData(source: DataExport) {
		run(async () => downloadBlob(source.create(), source.filename), 'idle', 'dataFailed');
	}

	onDestroy(() => clearTimeout(timer));
</script>

<div class="relative">
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-brand-navy hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
		>
			{#if status === 'working'}
				<LoaderCircle class="size-3.5 animate-spin" />
			{:else}
				<Share2 class="size-3.5" />
			{/if}
			Partager ou télécharger
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="start" class="w-64">
			{#if canShare()}
				<DropdownMenu.Item class="cursor-pointer" onSelect={share}>
					<Share2 />
					Partager l'image
				</DropdownMenu.Item>
			{/if}
			{#if canCopy()}
				<DropdownMenu.Item class="cursor-pointer" onSelect={copy}>
					<Copy />
					Copier l'image
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Item class="cursor-pointer" onSelect={download}>
				<Download />
				Télécharger l'image
			</DropdownMenu.Item>
			{#if data}
				<DropdownMenu.Separator />
				<DropdownMenu.Item class="cursor-pointer" onSelect={() => downloadData(data)}>
					<FileSpreadsheet />
					{data.label}
				</DropdownMenu.Item>
			{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
	<span
		role="status"
		class={[
			'absolute top-full left-0 z-10 mt-1 rounded bg-gray-800 px-2 py-1 text-xs whitespace-nowrap text-white',
			!feedback && 'sr-only',
		]}
	>
		{feedback}
	</span>
</div>
