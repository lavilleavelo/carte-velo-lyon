#!/usr/bin/env node

import { writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = resolve(__dirname, '../src/lib/data/ateliers-velo.json');

const UMAP = 'https://umap.openstreetmap.fr/fr';
const UMAP_MAP_ID = 1290555;
const WP = 'https://clavettelyonnaise.org/wp-json/wp/v2';
const MIXITE_TAG_SLUG = 'permanence-en-mixite-choisie';

const POST_SLUG_BY_UMAP_NAME = {
	'Les Bikers': 'les-bikers-de-linsa',
	"La Fabrik' à vélo": 'la-fabrik-a-velos',
	'Janus Vénissieux': 'janus-coblod',
	'Janus 8 ô vélo': 'atelier-8ovelo-janus',
	'La Recyclerie Sportive': 'recyclerie-sportive-duchere',
	'Pédale & Répare - MJC Tassin': 'mjc-tassin',
};

const OVERRIDES = {
	letablicyclette: { email: 'contact@etablicyclette.fr' },
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’' };

async function getJson(url) {
	const response = await fetch(url, { headers: { 'User-Agent': 'carte-velo-lyon' } });
	if (!response.ok) {
		throw new Error(`${response.status} ${url}`);
	}
	return response.json();
}

function decodeEntities(text) {
	return text
		.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
		.replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
		.replace(/&([a-z]+);/gi, (entity, name) => {
			if (!(name in ENTITIES)) {
				throw new Error(`Unknown HTML entity ${entity}`);
			}
			return ENTITIES[name];
		});
}

function clean(text) {
	return (text ?? '').replace(/\s+/g, ' ').trim();
}

function htmlToLines(html) {
	return decodeEntities(html.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, ''))
		.split('\n')
		.map(clean)
		.filter(Boolean);
}

function nameKey(name) {
	return name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((token) => token && !['l', 'le', 'la', 'les'].includes(token))
		.join(' ');
}

function phoneKey(phone) {
	return (phone ?? '').replace(/\D/g, '');
}

function formatPhone(phone) {
	const digits = phoneKey(phone);
	return digits.length === 10 ? digits.replace(/(\d{2})(?=\d)/g, '$1 ') : phone;
}

function normalizeUrl(url) {
	const value = clean(url);
	if (!value || value === '#') {
		return null;
	}
	return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

function field(lines, marker) {
	const line = lines.find((candidate) => candidate.startsWith(marker));
	return line ? clean(line.slice(marker.length)) || null : null;
}

function parseHours(html) {
	const start = html.indexOf('🕦');
	if (start === -1) {
		return null;
	}
	const rest = html.slice(start);
	const end = rest.search(/<(figure|img|picture)\b|<div[^>]*wp-block-uagb-(buttons|image)/);
	const lines = htmlToLines(end === -1 ? rest : rest.slice(0, end))
		.slice(1)
		.filter((line) => !/^[-–•\s]*le \d/i.test(line));
	return lines.join('\n') || null;
}

function parsePost(post, mixiteTagId) {
	const html = post.content.rendered;
	const lines = htmlToLines(html);
	const website = html.match(
		/<a\b[^>]*class="[^"]*uagb-buttons-repeater[^"]*"[^>]*href="([^"]*)"/i,
	);

	return {
		id: post.slug,
		name: clean(decodeEntities(post.title.rendered)),
		address: field(lines, '📍'),
		hours: parseHours(html),
		phone: field(lines, '📞'),
		email: field(lines, '📩'),
		website: website ? normalizeUrl(decodeEntities(website[1])) : null,
		clavetteUrl: post.link,
		mixiteChoisie: post.tags.includes(mixiteTagId),
	};
}

function parseUmapFeature(properties) {
	const [email, phone] = clean(properties['5 Contact']).split(' / ').map(clean);
	return {
		id: nameKey(properties['1 Nom']).replace(/ /g, '-'),
		name: clean(properties['1 Nom']),
		address: clean(properties['3 Adresse']) || null,
		hours: clean(properties['2 Horaires']) || null,
		phone: phone || null,
		email: email?.includes('@') ? email : null,
		website: normalizeUrl(properties['4 Site internet']),
		clavetteUrl: null,
		mixiteChoisie: false,
		membership: clean(properties['6 Informations']) || null,
	};
}

const umapMap = await getJson(`${UMAP}/map/${UMAP_MAP_ID}/geojson/`);
const umapLayers = await Promise.all(
	umapMap.properties.datalayers.map((layer) =>
		getJson(`${UMAP}/datalayer/${UMAP_MAP_ID}/${layer.id}/`),
	),
);
const umapFeatures = umapLayers.flatMap((layer) => layer.features);

const [category] = await getJson(`${WP}/categories?slug=ateliers&_fields=id`);
const [mixiteTag] = await getJson(`${WP}/tags?slug=${MIXITE_TAG_SLUG}&_fields=id`);
const posts = await getJson(
	`${WP}/posts?categories=${category.id}&per_page=100&_fields=slug,link,title,content,tags`,
);
const sites = posts.map((post) => parsePost(post, mixiteTag.id));

const siteBySlug = new Map(sites.map((site) => [site.id, site]));
const siteByName = new Map(sites.map((site) => [nameKey(site.name), site]));
const sitePhoneCounts = Map.groupBy(
	sites.filter((site) => site.phone),
	(site) => phoneKey(site.phone),
);
const usedSites = new Set();

const features = umapFeatures.map((feature) => {
	const umap = parseUmapFeature(feature.properties);
	const site =
		siteBySlug.get(POST_SLUG_BY_UMAP_NAME[umap.name]) ?? siteByName.get(nameKey(umap.name));
	let properties = umap;

	if (site) {
		usedSites.add(site.id);
		properties = { ...site, membership: umap.membership };
		const sharedPhone = sitePhoneCounts.get(phoneKey(site.phone))?.length > 1;
		if (sharedPhone && phoneKey(site.phone) !== phoneKey(umap.phone)) {
			console.warn(`Phone ${site.phone} is on several posts, dropped for "${site.name}"`);
			properties.phone = null;
		}
		for (const key of ['address', 'hours', 'phone', 'email', 'website']) {
			properties[key] ??= umap[key];
		}
	} else {
		console.warn(`No clavettelyonnaise.org post for "${umap.name}"`);
	}

	Object.assign(properties, OVERRIDES[properties.id]);
	if (properties.phone) {
		properties.phone = formatPhone(properties.phone);
	}

	const [lng, lat] = feature.geometry.coordinates;
	return {
		type: 'Feature',
		geometry: { type: 'Point', coordinates: [Number(lng.toFixed(6)), Number(lat.toFixed(6))] },
		properties,
	};
});

for (const site of sites) {
	if (!usedSites.has(site.id)) {
		console.warn(`No uMap marker for post "${site.id}"`);
	}
}

features.sort((a, b) => a.properties.id.localeCompare(b.properties.id));

await writeFile(
	OUT_PATH,
	JSON.stringify({ type: 'FeatureCollection', features }, null, '\t') + '\n',
);
console.log(`Wrote ${features.length} ateliers to ${OUT_PATH}`);
