/* Chronus Tabula — nucleo.js
   Estado global, constantes, preferencias y utilidades básicas.
   Los ficheros de js/ comparten ámbito global y se cargan en el orden de mapa.html. */

/* Mapa Mundi Anual — visor de fronteras históricas.
   Datos de fronteras: aourednik/historical-basemaps (GeoJSON por año, en data/geojson).
   Datos curados (gobernantes, población, conflictos, batallas, eventos): data/historia.json. */

const state = {
	years: [], // años con datos, ordenados
	shownYear: null, // snapshot actualmente dibujado
	colorYear: null, // año del mapa cuyos colores (data/colores.json) se aplican
	requestedYear: 1492, // año exacto elegido por el usuario (no el del snapshot)
	layer: null, // capa GeoJSON activa
	cache: new Map(), // año -> GeoJSON (máx. CACHE_MAX entradas)
	loadToken: 0, // para descartar cargas obsoletas
	labelLayer: null,
	battleLayer: null,
	eventLayer: null,
	territoryLayer: null,
	lastTerrYear: null,
	warLayer: null,
	lastWarYear: null,
	labelData: null,
	lastBattleYear: null,
	lastEventYear: null,
	areaByName: new Map(), // NAME -> km² estimados (año mostrado)
	legendData: [], // entidades del año por superficie
	follow: null, // entrada de 'paises' que se sigue, o null
	playTimer: null
};
const CACHE_MAX = 6;
const INITIAL_YEAR = 1492;
const MAX_YEAR = 2026; // último año navegable (conflictos y eventos actuales)
let LAST_MAP_YEAR = 2011; // último mapa de fronteras disponible (se lee de data/years.json al
// arrancar): los años posteriores reutilizan ese mapa y la barra dice de qué año son las fronteras
const DEG2_TO_KM2 = 111.195 * 111.195; // 1º×1º en el ecuador ≈ 12364 km²
let map;

/* Preferencias de capas (persisten en el navegador) */
const prefs = {
	batallas: true,
	eventos: true,
	zonas: true,
	nombres: true,
	escudos: true, // mostrar emblema junto al nombre
	emblema: 'escudo', // cuál: 'escudo' (P94) o 'bandera' (P41), uno u otro
	relleno: true,
	territorios: true,
	territorial: false, // al seguir un reino, incluir sus antecesores territoriales
	margen: 0
};
try {
	const saved = JSON.parse(localStorage.getItem('mapamundi.prefs') || '{}');
	Object.assign(prefs, saved);
} catch (e) {
	/* sin almacenamiento */
}
function savePrefs() {
	try {
		localStorage.setItem('mapamundi.prefs', JSON.stringify(prefs));
	} catch (e) {}
}

/* ---------- iconos ----------
   SVG de trazo 1,6 en el color del texto (DESIGN.md: nada de emojis ni caracteres
   Unicode como icono). icono('espadas') devuelve el SVG listo para insertar. */
const ICONOS = {
	espadas: '<path d="M5 3l11 11M3 5l2-2M14 14l-2 2 4 4 2-2-4-4M19 3 8 14M21 5l-2-2M10 14l2 2-4 4-2-2 4-4"/>',
	estrella: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>',
	bombilla: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/>',
	llama: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.5 1 2.5 2 3 .5-2.5-.5-5 1-8.5Z"/>',
	aviso: '<path d="M12 4 2.5 20h19L12 4Z"/><path d="M12 10v4.5M12 17.2h.01"/>',
	externo: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
	cerrar: '<path d="M6 6l12 12M18 6 6 18"/>',
	chevron: '<path d="m6 9 6 6 6-6"/>',
	atras: '<path d="m15 6-6 6 6 6"/>',
	adelante: '<path d="m9 6 6 6-6 6"/>',
	play: '<path d="M7 4.5v15l12-7.5L7 4.5Z"/>',
	pausa: '<path d="M8 5v14M16 5v14"/>'
};
function icono(nombre, clase = '') {
	return `<svg class="ico${clase ? ' ' + clase : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONOS[nombre] || ''}</svg>`;
}

/* ---------- utilidades ---------- */

function escHtml(s) {
	return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/* Mapa que se muestra para un año pedido: el ÚLTIMO mapa disponible no
   posterior a ese año (state.years está ordenado). Un mapa fechado en Y
   retrata la situación de Y, que se mantiene hasta la siguiente instantánea;
   elegir el «más cercano» anticipaba hechos aún no ocurridos (en 1942 salía
   la Alemania dividida del mapa de 1945, en 1493 la América del de 1500). Para
   años anteriores al primer mapa se usa el primero. */
function nearestYear(y) {
	let best = state.years[0];
	for (const yr of state.years) {
		if (yr <= y) best = yr;
		else break;
	}
	return best;
}

function fileForYear(y) {
	if (y > LAST_MAP_YEAR) y = LAST_MAP_YEAR; // aún no hay mapas posteriores
	return y < 0 ? `data/geojson/world_bc${-y}.geojson` : `data/geojson/world_${y}.geojson`;
}

/* tintas del mapa mural (css/marca.css): trece colores planos de lámina, cada uno
   en dos tonos (índices i e i+13), repartidos por hash del nombre. Así una entidad
   conserva su color en todos los años. Para que dos vecinas no coincidan,
   api/colorear.py genera data/colores.json con las excepciones de cada mapa
   ({año: {clave: índice}}), que se cargan al arrancar (js/arranque.js). */
const TINTAS_MAPA = [
	// claros: rosa, amarillo, verde, naranja, violeta, celeste, ocre, salvia,
	// frambuesa, turquesa, pervinca, lima, piedra
	'#eaa39b', '#f1d06e', '#a9d18e', '#f2b27a', '#bda6d8', '#9cc7e0', '#d8b48a', '#b3d3c1',
	'#eba8c4', '#8ed3cd', '#aab3e8', '#d2dc8a', '#cfc6b6',
	// oscuros, en el mismo orden
	'#df8f86', '#e6bf52', '#93c077', '#e89e5f', '#a78fc9', '#84b5d3', '#c9a072', '#98c2ab',
	'#dc8cae', '#6fbfb8', '#8e99da', '#b9c66a', '#b5ab97'
];
let COLORES = {}; // año de mapa -> { clave: índice en TINTAS_MAPA } (data/colores.json)
function colorFor(name, anio = state.colorYear) {
	const exc = COLORES[anio];
	if (exc && Object.prototype.hasOwnProperty.call(exc, name)) return TINTAS_MAPA[exc[name]];
	let h = 0;
	for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
	return TINTAS_MAPA[h % TINTAS_MAPA.length];
}

function setLoading(on) {
	document.getElementById('loading').classList.toggle('hidden', !on);
}

function fmtKm2(km2) {
	const v = Math.round(km2);
	return '~' + v.toLocaleString(i18n.lang) + ' km²';
}

/* ---------- URL compartible (#año/lat/lng/zoom/seguirId) ---------- */

let hashApplying = false;

function readHash() {
	const h = location.hash.replace(/^#/, '');
	if (!h) return null;
	const p = h.split('/');
	const y = parseInt(p[0], 10);
	if (isNaN(y)) return null;
	return {
		year: Math.max(-123000, Math.min(MAX_YEAR, y)),
		lat: parseFloat(p[1]),
		lng: parseFloat(p[2]),
		zoom: parseFloat(p[3]),
		follow: p[4] || null
	};
}

function writeHash() {
	if (hashApplying || !map) return;
	const c = map.getCenter();
	const parts = [state.requestedYear, c.lat.toFixed(2), c.lng.toFixed(2), map.getZoom()];
	if (state.follow) parts.push(state.follow.id);
	history.replaceState(null, '', '#' + parts.join('/'));
}

/* ---------- movimiento reducido: la cámara salta al destino, sin vuelo ----------
   flyTo / fitBounds animados desplazan todo el mapa (el mayor movimiento de la
   app); con prefers-reduced-motion se sustituyen por un salto directo. */
const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
function menosMovimiento() {
	return mqReduce.matches;
}
/* Hueco libre del mapa en escritorio: lo que no tapan la cabecera, el panel de
   capas, los paneles de la derecha y la barra de tiempo. Devuelve los márgenes
   [x, y] de arriba-izquierda y abajo-derecha, para que fichas y encuadres caigan
   en la parte visible y no debajo de un panel. En móvil no hay paneles fijos. */
function margenesMapa(extra = 0) {
	const m = { tl: [extra, extra], br: [extra, extra] };
	if (window.matchMedia('(max-width: 720px)').matches) return m;
	// nueva interfaz: los paneles ya no flotan sobre el mapa, no hay nada que esquivar
	if (document.body.classList.contains('nv')) return m;
	const caja = id => {
		const e = document.getElementById(id);
		if (!e || !e.offsetParent) return null;
		const r = e.getBoundingClientRect();
		return r.width && r.height ? r : null;
	};
	const vw = window.innerWidth,
		vh = window.innerHeight;
	const top = caja('topbar'),
		capas = caja('layersPanel'),
		der = caja('rightPanels'),
		barra = caja('timebar');
	if (top) m.tl[1] += Math.round(top.bottom);
	// el panel de capas solo cuenta si está desplegado (plegado es una pestaña pequeña)
	if (capas && capas.height > 80) m.tl[0] += Math.round(capas.right);
	if (der && der.height > 80) m.br[0] += Math.round(vw - der.left);
	if (barra) m.br[1] += Math.round(vh - barra.top);
	// en ventanas pequeñas los márgenes no pueden comerse el mapa entero
	if (vw - m.tl[0] - m.br[0] < 360) m.tl[0] = extra;
	if (vw - m.tl[0] - m.br[0] < 360) m.br[0] = extra;
	return m;
}
function encuadrar(bounds, opts = {}) {
	const { padding, ...resto } = opts;
	const m = margenesMapa(padding ? padding[0] : 0);
	map.fitBounds(bounds, {
		...resto,
		paddingTopLeft: m.tl,
		paddingBottomRight: m.br,
		animate: !menosMovimiento()
	});
}
function volarA(latlng, zoom) {
	if (menosMovimiento()) map.setView(latlng, zoom, { animate: false });
	else map.flyTo(latlng, zoom);
}
