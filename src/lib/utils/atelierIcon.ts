export const ATELIER_COLOR = '#ea580c';
export const ATELIER_ICON_PIXEL_RATIO = 2;

const SIZE = 40;
const GLYPH_SIZE = 22;
const GLYPH_OFFSET = (SIZE - GLYPH_SIZE) / 2;
const GLYPH_SCALE = GLYPH_SIZE / 24;
const WRENCH_PATH =
	'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z';

export const atelierLegendIcon = `data:image/svg+xml,${encodeURIComponent(
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">` +
		`<circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${SIZE / 2 - 2}" fill="${ATELIER_COLOR}" stroke="#fff" stroke-width="2"/>` +
		`<path transform="translate(${GLYPH_OFFSET} ${GLYPH_OFFSET}) scale(${GLYPH_SCALE})" d="${WRENCH_PATH}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
		'</svg>',
)}`;

export function createAtelierIcon(): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = SIZE * ATELIER_ICON_PIXEL_RATIO;
	canvas.height = SIZE * ATELIER_ICON_PIXEL_RATIO;
	const ctx = canvas.getContext('2d')!;
	ctx.scale(ATELIER_ICON_PIXEL_RATIO, ATELIER_ICON_PIXEL_RATIO);

	ctx.beginPath();
	ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 2, 0, Math.PI * 2);
	ctx.fillStyle = ATELIER_COLOR;
	ctx.fill();
	ctx.strokeStyle = '#ffffff';
	ctx.lineWidth = 2;
	ctx.stroke();

	ctx.translate(GLYPH_OFFSET, GLYPH_OFFSET);
	ctx.scale(GLYPH_SCALE, GLYPH_SCALE);
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	ctx.stroke(new Path2D(WRENCH_PATH));

	return canvas;
}
