import { flushSync, mount, unmount, type Component } from 'svelte';

const WIDTH = 1000;
const PIXEL_RATIO = 4;
const MAX_PIXELS = 16_000_000;
const PAD_X = 24;
const PAD_Y = 20;
const CONTENT = WIDTH - 2 * PAD_X;
const TITLE_SIZE = 20;
const TITLE_LINE = 26;
const TEXT_SIZE = 13;
const TEXT_LINE = 18;
const ROW_HEIGHT = 28;
const COLUMNS_HEIGHT = 18;
const SECTION_GAP = 12;
const FOOTER_HEIGHT = 24;
const LOGO_HEIGHT = 22;
const LOGO_GAP = 6;
const LOGO_NAME_SIZE = 13;
const LOGO_TAGLINE_SIZE = 9;
const LOGO_LINE_GAP = 2;
const ADDRESS_GAP = 16;
const KEY_DOT = 4;
const LEGEND_HEIGHT = 22;
const LEGEND_DOT = 5;
const LEGEND_DOT_GAP = 6;
const LEGEND_ITEM_GAP = 16;
const BRAND_COLOR = '#23356b';
const MUTED_COLOR = '#6b7280';
const DOT_COLOR = '#9ca3af';
const BORDER_COLOR = '#e5e7eb';
const LOGO_URL = '/logo_lvv_mark.png';
const LOGO_NAME = 'Carte Velo Lyon';
const LOGO_TAGLINE = [
	{ text: 'par ', scale: 0.85 },
	{ text: 'la ville à vélo', scale: 1 },
];
const MAX_FILENAME_LENGTH = 80;
const REVOKE_DELAY_MS = 1000;

export type ChartImageSpec<Props extends Record<string, unknown>> = {
	component: Component<Props & { fixedWidth?: number }>;
	props: Props;
	title: string;
	subtitle: string;
	source: string;
};

type Run = { text: string; font: string; color: string; dx: number };
type Stroke = { color: string; width: number };

const collapse = (text: string) => text.replace(/[\t\n\r ]+/g, ' ');

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(`Impossible de charger ${src}`));
		image.src = src;
	});
}

function runsOf(root: Element, paint: 'fill' | 'color'): Run[] {
	const found: Run[] = [];
	const visit = (node: Node, dx: number) => {
		if (node instanceof Text) {
			if (!node.parentElement) return;
			const style = getComputedStyle(node.parentElement);
			const text = collapse(node.data);
			found.push({
				text: style.textTransform === 'uppercase' ? text.toLocaleUpperCase('fr') : text,
				font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
				color: style.getPropertyValue(paint),
				dx,
			});
		} else if (node instanceof Element) {
			let lead = dx + (Number(node.getAttribute('dx')) || 0);
			for (const child of node.childNodes) {
				visit(child, lead);
				lead = 0;
			}
		}
	};
	for (const child of root.childNodes) visit(child, 0);

	const runs: Run[] = [];
	for (const run of found) {
		const previous = runs.at(-1);
		const text = !previous || previous.text.endsWith(' ') ? run.text.replace(/^ /, '') : run.text;
		if (text) runs.push({ ...run, text });
	}
	const last = runs.at(-1);
	if (last) last.text = last.text.replace(/ $/, '');
	return runs.filter((run) => run.text);
}

function drawRuns(
	context: CanvasRenderingContext2D,
	runs: Run[],
	at: { x: number; y: number; anchor?: string; stroke?: Stroke | null },
) {
	const widths = runs.map((run) => {
		context.font = run.font;
		return context.measureText(run.text).width;
	});
	const total = runs.reduce((sum, run, i) => sum + run.dx + widths[i], 0);
	let x = at.anchor === 'end' ? at.x - total : at.anchor === 'middle' ? at.x - total / 2 : at.x;
	const starts = runs.map((run, i) => {
		x += run.dx;
		const start = x;
		x += widths[i];
		return start;
	});
	context.textBaseline = 'middle';
	context.textAlign = 'left';
	context.lineJoin = 'round';
	if (at.stroke) {
		context.strokeStyle = at.stroke.color;
		context.lineWidth = at.stroke.width;
		runs.forEach((run, i) => {
			context.font = run.font;
			context.strokeText(run.text, starts[i], at.y);
		});
	}
	runs.forEach((run, i) => {
		context.font = run.font;
		context.fillStyle = run.color;
		context.fillText(run.text, starts[i], at.y);
	});
}

function drawSvg(context: CanvasRenderingContext2D, svg: SVGSVGElement) {
	const number = (element: Element, name: string) => Number(element.getAttribute(name)) || 0;
	const visit = (element: Element, alpha: number) => {
		const style = getComputedStyle(element);
		if (style.display === 'none') return;
		const own = Number.parseFloat(style.opacity);
		const opacity = alpha * (Number.isFinite(own) ? own : 1);
		context.globalAlpha = opacity;
		if (element instanceof SVGPathElement) {
			context.fillStyle = style.fill;
			context.fill(new Path2D(element.getAttribute('d') ?? ''));
		} else if (element instanceof SVGRectElement) {
			const width = number(element, 'width');
			const height = number(element, 'height');
			const radius = Math.min(number(element, 'rx'), width / 2, height / 2);
			context.fillStyle = style.fill;
			context.beginPath();
			context.roundRect(number(element, 'x'), number(element, 'y'), width, height, radius);
			context.fill();
		} else if (element instanceof SVGCircleElement) {
			const ring = Number.parseFloat(style.strokeWidth);
			context.beginPath();
			context.arc(
				number(element, 'cx'),
				number(element, 'cy'),
				number(element, 'r'),
				0,
				2 * Math.PI,
			);
			if (style.fill !== 'none') {
				context.fillStyle = style.fill;
				context.fill();
			}
			if (style.stroke !== 'none' && ring > 0) {
				context.strokeStyle = style.stroke;
				context.lineWidth = ring;
				context.stroke();
			}
		} else if (element instanceof SVGTextElement) {
			const strokeWidth = Number.parseFloat(style.strokeWidth);
			drawRuns(context, runsOf(element, 'fill'), {
				x: number(element, 'x'),
				y: number(element, 'y'),
				anchor: style.textAnchor,
				stroke:
					style.stroke !== 'none' && strokeWidth > 0
						? { color: style.stroke, width: strokeWidth }
						: null,
			});
		} else {
			for (const child of element.children) visit(child, opacity);
		}
	};
	for (const child of svg.children) visit(child, 1);
	context.globalAlpha = 1;
}

function drawLegend(context: CanvasRenderingContext2D, items: Element[], x: number, y: number) {
	for (const item of items) {
		const swatch = item.firstElementChild;
		if (swatch) {
			const style = getComputedStyle(swatch);
			const border = Number.parseFloat(style.borderTopWidth) || 0;
			const opacity = Number.parseFloat(style.opacity);
			context.globalAlpha = Number.isFinite(opacity) ? opacity : 1;
			context.beginPath();
			context.arc(x + LEGEND_DOT, y, LEGEND_DOT - border / 2, 0, 2 * Math.PI);
			if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') {
				context.fillStyle = style.backgroundColor;
				context.fill();
			}
			if (border > 0) {
				context.strokeStyle = style.borderTopColor;
				context.lineWidth = border;
				context.stroke();
			}
			context.globalAlpha = 1;
		}
		const runs = runsOf(item, 'color');
		const textX = x + 2 * LEGEND_DOT + LEGEND_DOT_GAP;
		drawRuns(context, runs, { x: textX, y });
		const width = runs.reduce((sum, run) => {
			context.font = run.font;
			return sum + run.dx + context.measureText(run.text).width;
		}, 0);
		x = textX + width + LEGEND_ITEM_GAP;
	}
}

function wrap(
	context: CanvasRenderingContext2D,
	text: string,
	font: string,
	maxWidth: number,
): string[] {
	context.font = font;
	const lines: string[] = [];
	let line = '';
	for (const word of collapse(text).trim().split(' ')) {
		const next = line ? `${line} ${word}` : word;
		if (line && context.measureText(next).width > maxWidth) {
			lines.push(line);
			line = word;
		} else {
			line = next;
		}
	}
	if (line) lines.push(line);
	return lines;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob(
			(blob) => (blob ? resolve(blob) : reject(new Error("Impossible de générer l'image"))),
			'image/png',
		);
	});
}

export async function renderChartImage<Props extends Record<string, unknown>>(
	spec: ChartImageSpec<Props>,
): Promise<Blob> {
	const [logo] = await Promise.all([loadImage(LOGO_URL).catch(() => null), document.fonts.ready]);

	const host = document.createElement('div');
	host.inert = true;
	host.setAttribute('aria-hidden', 'true');
	host.style.cssText = `position:fixed;left:-10000px;top:0;width:${CONTENT}px;pointer-events:none;`;
	document.body.append(host);
	const instance = mount(spec.component, {
		target: host,
		props: { ...spec.props, fixedWidth: CONTENT },
	});

	try {
		flushSync();
		const svg = host.querySelector('svg');
		if (!svg) throw new Error('Aucun graphique à exporter');
		const chartHeight = Number(svg.getAttribute('height')) || svg.getBoundingClientRect().height;
		const readout = host.querySelector('[data-export="readout"]');
		const key = host.querySelector('[data-export="key"]');
		const columns = [...(host.querySelector('[data-export="columns"]')?.children ?? [])];
		const legend = [...(host.querySelector('[data-export="legend"]')?.children ?? [])];
		const note = host.querySelector('[data-export="note"]')?.textContent ?? '';

		const canvas = document.createElement('canvas');
		const context = canvas.getContext('2d');
		if (!context) throw new Error('Canvas indisponible');

		const family = getComputedStyle(document.body).fontFamily;
		const titleFont = `700 ${TITLE_SIZE}px ${family}`;
		const textFont = `${TEXT_SIZE}px ${family}`;
		const noteFont = `italic ${TEXT_SIZE}px ${family}`;
		const logoFamily =
			getComputedStyle(document.documentElement).getPropertyValue('--font-lack').trim() || family;

		const titleLines = wrap(context, spec.title, titleFont, CONTENT);
		const subtitleLines = wrap(context, spec.subtitle, textFont, CONTENT);
		const noteLines = wrap(context, note, noteFont, CONTENT);
		const readoutRuns = readout ? runsOf(readout, 'color') : [];
		const keyRuns = key ? runsOf(key, 'color') : [];
		const hasRow = readoutRuns.length > 0 || keyRuns.length > 0;

		const titleTop = PAD_Y;
		const subtitleTop = titleTop + titleLines.length * TITLE_LINE + 2;
		const rowTop = subtitleTop + subtitleLines.length * TEXT_LINE + SECTION_GAP;
		const legendTop = rowTop + (hasRow ? ROW_HEIGHT : 0);
		const columnsTop = legendTop + (legend.length ? LEGEND_HEIGHT : 0);
		const chartTop = columnsTop + (columns.length ? COLUMNS_HEIGHT : 0);
		const noteTop = chartTop + chartHeight + SECTION_GAP;
		const footerTop = noteTop + noteLines.length * TEXT_LINE + (noteLines.length ? SECTION_GAP : 0);
		const totalHeight = Math.ceil(footerTop + 1 + PAD_Y + FOOTER_HEIGHT + PAD_Y);

		const ratio = Math.min(PIXEL_RATIO, Math.sqrt(MAX_PIXELS / (WIDTH * totalHeight)));
		canvas.width = Math.round(WIDTH * ratio);
		canvas.height = Math.round(totalHeight * ratio);
		context.scale(ratio, ratio);
		context.imageSmoothingQuality = 'high';
		context.fillStyle = '#ffffff';
		context.fillRect(0, 0, WIDTH, totalHeight);
		context.textBaseline = 'middle';

		const lines = (items: string[], font: string, color: string, top: number, height: number) => {
			context.font = font;
			context.fillStyle = color;
			context.textAlign = 'left';
			items.forEach((line, i) => context.fillText(line, PAD_X, top + i * height + height / 2));
		};
		lines(titleLines, titleFont, BRAND_COLOR, titleTop, TITLE_LINE);
		lines(subtitleLines, textFont, MUTED_COLOR, subtitleTop, TEXT_LINE);

		if (hasRow) {
			const middle = rowTop + ROW_HEIGHT / 2;
			drawRuns(context, readoutRuns, { x: PAD_X, y: middle });
			if (keyRuns.length) {
				drawRuns(context, keyRuns, { x: WIDTH - PAD_X, y: middle, anchor: 'end' });
				const keyWidth = keyRuns.reduce((sum, run) => {
					context.font = run.font;
					return sum + run.dx + context.measureText(run.text).width;
				}, 0);
				context.fillStyle = DOT_COLOR;
				context.beginPath();
				context.arc(WIDTH - PAD_X - keyWidth - KEY_DOT - 6, middle, KEY_DOT, 0, 2 * Math.PI);
				context.fill();
			}
		}

		if (legend.length) drawLegend(context, legend, PAD_X, legendTop + LEGEND_HEIGHT / 2 - 2);

		columns.forEach((column, i) => {
			const last = columns.length - 1;
			drawRuns(context, runsOf(column, 'color'), {
				x: PAD_X + (last > 0 ? (i / last) * CONTENT : 0),
				y: columnsTop + COLUMNS_HEIGHT / 2,
				anchor: i === 0 ? 'start' : i === last ? 'end' : 'middle',
			});
		});

		context.save();
		context.translate(PAD_X, chartTop);
		drawSvg(context, svg);
		context.restore();

		lines(noteLines, noteFont, MUTED_COLOR, noteTop, TEXT_LINE);

		context.fillStyle = BORDER_COLOR;
		context.fillRect(PAD_X, footerTop, CONTENT, 1);
		const footerMiddle = footerTop + 1 + PAD_Y + FOOTER_HEIGHT / 2;
		let x = PAD_X;
		if (logo) {
			const logoWidth = (logo.naturalWidth * LOGO_HEIGHT) / logo.naturalHeight;
			context.drawImage(logo, x, footerMiddle - LOGO_HEIGHT / 2, logoWidth, LOGO_HEIGHT);
			x += logoWidth + LOGO_GAP;
		}
		const nameFont = `700 ${LOGO_NAME_SIZE}px ${logoFamily}`;
		const tagline = LOGO_TAGLINE.map((part) => {
			const font = `${LOGO_TAGLINE_SIZE * part.scale}px ${logoFamily}`;
			context.font = font;
			return { text: part.text, font, color: BRAND_COLOR, dx: 0 };
		});
		context.font = nameFont;
		const nameWidth = context.measureText(LOGO_NAME).width;
		const taglineWidth = tagline.reduce((sum, run) => {
			context.font = run.font;
			return sum + context.measureText(run.text).width;
		}, 0);
		const logoRight = x + Math.max(nameWidth, taglineWidth);
		const logoTop = footerMiddle - (LOGO_NAME_SIZE + LOGO_LINE_GAP + LOGO_TAGLINE_SIZE) / 2;
		drawRuns(context, [{ text: LOGO_NAME, font: nameFont, color: BRAND_COLOR, dx: 0 }], {
			x: logoRight,
			y: logoTop + LOGO_NAME_SIZE / 2,
			anchor: 'end',
		});
		drawRuns(context, tagline, {
			x: logoRight,
			y: logoTop + LOGO_NAME_SIZE + LOGO_LINE_GAP + LOGO_TAGLINE_SIZE / 2,
			anchor: 'end',
		});
		context.textAlign = 'left';
		context.font = textFont;
		context.fillStyle = MUTED_COLOR;
		context.fillText(
			`${window.location.host}${window.location.pathname}`,
			logoRight + ADDRESS_GAP,
			footerMiddle,
		);
		context.textAlign = 'right';
		context.fillText(`Source des données : ${spec.source}`, WIDTH - PAD_X, footerMiddle);

		return await canvasToBlob(canvas);
	} finally {
		unmount(instance);
		host.remove();
	}
}

export function chartImageFilename(title: string): string {
	const slug = title
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.slice(0, MAX_FILENAME_LENGTH)
		.replace(/^-+|-+$/g, '');
	return `carte-velo-lyon-${slug || 'graphique'}.png`;
}

export function chartDataFilename(title: string): string {
	return chartImageFilename(title).replace(/\.png$/, '.csv');
}

export function downloadBlob(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
