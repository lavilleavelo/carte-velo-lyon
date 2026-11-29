<script lang="ts" module>
	import type * as maplibregl from 'maplibre-gl';

	export type RidgeLine = {
		key: string;
		positions: [number, number][];
		values: (number | null)[];
	};

	export type RidgeHit = { key: string; bin: number; lngLat: maplibregl.LngLat };
</script>

<script lang="ts">
	import { CustomLayer } from 'svelte-maplibre-gl';
	import { MercatorCoordinate } from 'maplibre-gl';
	import type * as ThreeNS from 'three';

	interface Props {
		map: maplibregl.Map;
		lines: RidgeLine[];
		ramp: { value: number; color: string }[];
		peak: number;
		beforeId?: string;
		onHover?: (hit: RidgeHit | null) => void;
	}

	let { map, lines, ramp, peak, beforeId, onHover }: Props = $props();

	const ORIGIN = { lng: 4.85, lat: 45.76 };
	const EARTH_M = 40_075_016.686;
	const TILE_PX = 512;
	const PEAK_PX = 110;
	const PEAK_ZOOM = 13;
	const SHRINK = 0.75;
	const GROW = 0.5;
	const MIN_PEAK_PX = 24;
	const MAX_PEAK_PX = 200;
	const OFFSET_PX = 3;
	const HIT_PX = 9;
	const MAX_STOPS = 8;

	const VERTEX = `
		attribute float aValue;
		attribute float aTop;
		attribute vec2 aSide;
		uniform float uScale;
		uniform float uOffset;
		varying float vValue;
		varying float vTop;
		void main() {
			vec3 p = position;
			p.y *= uScale;
			p.xz += aSide * uOffset;
			vValue = aValue;
			vTop = aTop;
			gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
		}
	`;

	const FRAGMENT = `
		uniform vec3 uColors[${MAX_STOPS}];
		uniform float uStops[${MAX_STOPS}];
		uniform int uCount;
		uniform float uPixel;
		varying float vValue;
		varying float vTop;
		void main() {
			vec3 color = uColors[0];
			for (int i = 1; i < ${MAX_STOPS}; i++) {
				if (i >= uCount) {
					break;
				}
				float span = max(uStops[i] - uStops[i - 1], 0.0001);
				color = mix(color, uColors[i], clamp((vValue - uStops[i - 1]) / span, 0.0, 1.0));
			}
			float edge = (vTop - vValue) / max(fwidth(vValue) * uPixel, 0.000001);
			color = mix(color * 0.5, color, smoothstep(1.0, 2.0, edge));
			gl_FragColor = vec4(color, 1.0);
			#include <colorspace_fragment>
		}
	`;

	type Built = {
		key: string;
		x: Float32Array;
		z: Float32Array;
		sideX: Float32Array;
		sideZ: Float32Array;
		height: Float32Array;
		measured: Uint8Array;
	};

	let THREE = $state.raw<typeof ThreeNS | null>(null);
	let scene = $state.raw<ThreeNS.Scene | null>(null);
	let camera: ThreeNS.Camera | undefined;
	let renderer: ThreeNS.WebGLRenderer | undefined;
	let rootMatrix: ThreeNS.Matrix4 | undefined;
	let mesh: ThreeNS.Mesh<ThreeNS.BufferGeometry, ThreeNS.ShaderMaterial> | undefined;
	let built: Built[] = [];
	let view: { matrix: number[]; scale: number; offset: number } | null = null;

	$effect(() => {
		void import('three').then((module) => (THREE = module));
	});

	const floor = $derived(ramp[0]?.value ?? 0);
	const ceiling = $derived(floor + (peak - floor) * 2);

	function clamp(value: number, low: number, high: number): number {
		return Math.min(high, Math.max(low, value));
	}

	function build(source: RidgeLine[]): {
		built: Built[];
		position: Float32Array;
		value: Float32Array;
		top: Float32Array;
		side: Float32Array;
		index: number[];
	} {
		const origin = MercatorCoordinate.fromLngLat(ORIGIN, 0);
		const meter = origin.meterInMercatorCoordinateUnits();
		const columns = source.reduce((sum, line) => sum + line.positions.length, 0);
		const position = new Float32Array(columns * 6);
		const value = new Float32Array(columns * 2);
		const top = new Float32Array(columns * 2);
		const side = new Float32Array(columns * 4);
		const index: number[] = [];
		const result: Built[] = [];
		let column = 0;
		for (const line of source) {
			const count = line.positions.length;
			const item: Built = {
				key: line.key,
				x: new Float32Array(count),
				z: new Float32Array(count),
				sideX: new Float32Array(count),
				sideZ: new Float32Array(count),
				height: new Float32Array(count),
				measured: new Uint8Array(count),
			};
			line.positions.forEach(([lng, lat], bin) => {
				const point = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
				item.x[bin] = (point.x - origin.x) / meter;
				item.z[bin] = (point.y - origin.y) / meter;
			});
			for (let bin = 0; bin < count; bin++) {
				const before = Math.max(0, bin - 1);
				const after = Math.min(count - 1, bin + 1);
				const dx = item.x[after] - item.x[before];
				const dz = item.z[after] - item.z[before];
				const length = Math.hypot(dx, dz) || 1;
				item.sideX[bin] = -dz / length;
				item.sideZ[bin] = dx / length;
				const raw = line.values[bin];
				const capped = raw === null ? floor : clamp(raw, floor, ceiling);
				item.measured[bin] = raw === null ? 0 : 1;
				item.height[bin] = capped - floor;
				const at = column + bin;
				position.set(
					[item.x[bin], 0, item.z[bin], item.x[bin], item.height[bin], item.z[bin]],
					at * 6,
				);
				value.set([floor, capped], at * 2);
				top.set([capped, capped], at * 2);
				side.set([item.sideX[bin], item.sideZ[bin], item.sideX[bin], item.sideZ[bin]], at * 4);
				if (bin > 0 && item.measured[bin] && item.measured[bin - 1]) {
					const a = (at - 1) * 2;
					const b = at * 2;
					index.push(a, a + 1, b + 1, a, b + 1, b);
				}
			}
			column += count;
			result.push(item);
		}
		return { built: result, position, value, top, side, index };
	}

	$effect(() => {
		const T = THREE;
		const target = scene;
		if (!T || !target) {
			return;
		}
		const data = build(lines);
		const geometry = new T.BufferGeometry();
		geometry.setAttribute('position', new T.BufferAttribute(data.position, 3));
		geometry.setAttribute('aValue', new T.BufferAttribute(data.value, 1));
		geometry.setAttribute('aTop', new T.BufferAttribute(data.top, 1));
		geometry.setAttribute('aSide', new T.BufferAttribute(data.side, 2));
		geometry.setIndex(data.index);
		const stops = ramp.slice(0, MAX_STOPS);
		const filled = Array.from(
			{ length: MAX_STOPS },
			(_, at) => stops[Math.min(at, stops.length - 1)],
		);
		const material = new T.ShaderMaterial({
			uniforms: {
				uScale: { value: 1 },
				uOffset: { value: 0 },
				uPixel: { value: 1 },
				uCount: { value: stops.length },
				uStops: { value: filled.map((stop) => stop.value) },
				uColors: { value: filled.map((stop) => new T.Color(stop.color)) },
			},
			vertexShader: VERTEX,
			fragmentShader: FRAGMENT,
			side: T.DoubleSide,
		});
		const created = new T.Mesh(geometry, material);
		created.frustumCulled = false;
		target.add(created);
		mesh = created;
		built = data.built;
		map.triggerRepaint();
		return () => {
			target.remove(created);
			geometry.dispose();
			material.dispose();
			if (mesh === created) {
				mesh = undefined;
				built = [];
			}
		};
	});

	function inTriangle(
		px: number,
		py: number,
		ax: number,
		ay: number,
		bx: number,
		by: number,
		cx: number,
		cy: number,
	): boolean {
		const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
		const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
		const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
		const negative = d1 < 0 || d2 < 0 || d3 < 0;
		const positive = d1 > 0 || d2 > 0 || d3 > 0;
		return !(negative && positive);
	}

	function pick(px: number, py: number): { key: string; bin: number } | null {
		if (!view) {
			return null;
		}
		const { matrix: m, scale, offset } = view;
		const { clientWidth: width, clientHeight: height } = map.getContainer();
		let best: { key: string; bin: number } | null = null;
		let bestDepth = Infinity;
		let near: { key: string; bin: number } | null = null;
		let nearDistance = HIT_PX;
		for (const line of built) {
			const count = line.x.length;
			let previous: { bx: number; by: number; tx: number; ty: number; w: number } | null = null;
			for (let bin = 0; bin < count; bin++) {
				if (!line.measured[bin]) {
					previous = null;
					continue;
				}
				const x = line.x[bin] + line.sideX[bin] * offset;
				const z = line.z[bin] + line.sideZ[bin] * offset;
				const y = line.height[bin] * scale;
				const w = m[3] * x + m[11] * z + m[15];
				const topW = w + m[7] * y;
				if (w <= 0 || topW <= 0) {
					previous = null;
					continue;
				}
				const current = {
					bx: (((m[0] * x + m[8] * z + m[12]) / w) * 0.5 + 0.5) * width,
					by: (0.5 - ((m[1] * x + m[9] * z + m[13]) / w) * 0.5) * height,
					tx: (((m[0] * x + m[4] * y + m[8] * z + m[12]) / topW) * 0.5 + 0.5) * width,
					ty: (0.5 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / topW) * 0.5) * height,
					w,
				};
				if (previous) {
					const dx = current.bx - previous.bx;
					const dy = current.by - previous.by;
					const squared = dx * dx + dy * dy;
					const u =
						squared === 0
							? 0
							: clamp(((px - previous.bx) * dx + (py - previous.by) * dy) / squared, 0, 1);
					const hit = { key: line.key, bin: u < 0.5 ? bin - 1 : bin };
					const inside =
						inTriangle(
							px,
							py,
							previous.bx,
							previous.by,
							previous.tx,
							previous.ty,
							current.tx,
							current.ty,
						) ||
						inTriangle(
							px,
							py,
							previous.bx,
							previous.by,
							current.tx,
							current.ty,
							current.bx,
							current.by,
						);
					if (inside && current.w < bestDepth) {
						bestDepth = current.w;
						best = hit;
					}
					const distance = Math.hypot(previous.bx + u * dx - px, previous.by + u * dy - py);
					if (distance < nearDistance) {
						nearDistance = distance;
						near = hit;
					}
				}
				previous = current;
			}
		}
		return best ?? near;
	}

	$effect(() => {
		let frame = 0;
		let pending: maplibregl.MapMouseEvent | null = null;
		const flush = () => {
			frame = 0;
			const event = pending;
			if (!event) {
				return;
			}
			const hit = pick(event.point.x, event.point.y);
			onHover?.(hit ? { ...hit, lngLat: event.lngLat } : null);
		};
		const move = (event: maplibregl.MapMouseEvent) => {
			pending = event;
			frame ||= requestAnimationFrame(flush);
		};
		const leave = () => {
			pending = null;
			onHover?.(null);
		};
		map.on('mousemove', move);
		map.on('click', move);
		map.on('mouseout', leave);
		return () => {
			cancelAnimationFrame(frame);
			map.off('mousemove', move);
			map.off('click', move);
			map.off('mouseout', leave);
			onHover?.(null);
		};
	});

	function makeImplementation(
		T: typeof ThreeNS,
	): Omit<maplibregl.CustomLayerInterface, 'id' | 'type'> {
		return {
			renderingMode: '3d',
			onAdd(target, gl) {
				camera = new T.Camera();
				const origin = MercatorCoordinate.fromLngLat(ORIGIN, 0);
				const meter = origin.meterInMercatorCoordinateUnits();
				rootMatrix = new T.Matrix4()
					.makeTranslation(origin.x, origin.y, origin.z)
					.scale(new T.Vector3(meter, -meter, meter))
					.multiply(new T.Matrix4().makeRotationX(Math.PI / 2));
				renderer = new T.WebGLRenderer({ canvas: target.getCanvas(), context: gl });
				renderer.autoClear = false;
				scene = new T.Scene();
			},
			render(_gl, args) {
				if (!renderer || !scene || !camera || !rootMatrix || !mesh) {
					return;
				}
				const zoom = map.getZoom();
				const meterPerPixel =
					(EARTH_M * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (TILE_PX * 2 ** zoom);
				const peakPixels = clamp(
					PEAK_PX * 2 ** ((zoom - PEAK_ZOOM) * (zoom < PEAK_ZOOM ? SHRINK : GROW)),
					MIN_PEAK_PX,
					MAX_PEAK_PX,
				);
				const scale = (peakPixels * meterPerPixel) / Math.max(peak - floor, 0.001);
				const offset = OFFSET_PX * meterPerPixel;
				mesh.material.uniforms.uScale.value = scale;
				mesh.material.uniforms.uOffset.value = offset;
				const canvas = map.getCanvas();
				mesh.material.uniforms.uPixel.value = canvas.width / Math.max(canvas.clientWidth, 1);
				camera.projectionMatrix = new T.Matrix4()
					.fromArray(args.defaultProjectionData.mainMatrix as number[])
					.multiply(rootMatrix);
				view = { matrix: camera.projectionMatrix.toArray(), scale, offset };
				renderer.resetState();
				renderer.render(scene, camera);
			},
			onRemove() {
				renderer?.dispose();
				renderer = undefined;
				camera = undefined;
				scene = null;
				view = null;
			},
		};
	}
</script>

{#if THREE}
	<CustomLayer id="tcl-ridges" {beforeId} implementation={makeImplementation(THREE)} />
{/if}
