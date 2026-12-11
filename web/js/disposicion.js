/* Chronus Tabula — disposicion.js
   Propuesta de nueva interfaz (mapa-nuevo.html): barra lateral con secciones y
   panel de información a la derecha. La ficha de lo que se pulsa en el mapa ya
   no sale en un globo encima del país: se escribe en ese panel.
   Se carga antes de arranque.js; el resto de módulos no cambia (solo fichas.js
   pregunta por window.fichaEnPanel al abrirse un globo). */

const NV = {
	vista: 'ficha',
	marca: null, // anillo sobre la batalla o el acontecimiento elegido
	territorio: null, // capa del país elegido (se perfila mientras dure la ficha)
	clave: null, // de quién depende (SUBJECTO), para volver a encontrarlo cuando cambia el año
	nombre: null, // y el nombre de la pieza pulsada (una metrópoli y sus dominios comparten clave)
	punto: null, // dónde está la batalla o el acontecimiento elegido
	atras: [] // por dónde se ha llegado a lo que enseña el panel (botón «volver»)
};

const NV_TITULOS = { ficha: 'nv.ficha', anio: 'nv.anio', entidades: 'nv.entidades', capas: 'nv.capas' };
const NV_GUARDA = 'mapamundi.nv';

function nvTexto(clave, porDefecto) {
	const t = i18n.t(clave);
	return t === clave ? porDefecto : t;
}

/* ---------- secciones del panel ---------- */

function nvPanelAbierto() {
	return !document.body.classList.contains('sin-panel');
}

function nvMostrar(vista, { enfocar = false } = {}) {
	if (!NV_TITULOS[vista]) vista = 'ficha';
	NV.vista = vista;
	document.body.classList.remove('sin-panel');
	document.querySelectorAll('.nv-tab').forEach(b => {
		const sel = b.dataset.vista === vista;
		b.setAttribute('aria-selected', sel ? 'true' : 'false');
		b.tabIndex = sel ? 0 : -1;
	});
	document.querySelectorAll('.nv-vista').forEach(v => {
		v.hidden = v.id !== 'nvVista-' + vista;
	});
	// el título lleva su clave: i18n.js lo traduce al cargar el idioma, como al resto
	const boton = document.getElementById('nvTab-' + vista);
	const titulo = document.getElementById('nvTitulo');
	titulo.dataset.i18n = NV_TITULOS[vista];
	titulo.textContent = nvTexto(NV_TITULOS[vista], boton.querySelector('span').textContent);
	nvGuardar();
	if (enfocar) document.getElementById('nvVista-' + vista).focus({ preventScroll: true });
}

function nvOcultarPanel() {
	document.body.classList.add('sin-panel');
	document.querySelectorAll('.nv-tab').forEach(b => b.setAttribute('aria-selected', 'false'));
	nvGuardar();
}

function nvGuardar() {
	try {
		localStorage.setItem(NV_GUARDA, JSON.stringify({ vista: NV.vista, abierto: nvPanelAbierto() }));
	} catch (e) {}
}

/* ---------- la ficha, en el panel ---------- */

function nvQuitarSeleccion() {
	if (NV.marca) {
		NV.marca.remove();
		NV.marca = null;
	}
	if (NV.territorio) {
		resaltarTerritorio(NV.territorio, false);
		NV.territorio = null;
	}
	NV.clave = null;
	NV.nombre = null;
	NV.punto = null;
}

function nvCerrarFicha() {
	nvQuitarSeleccion();
	const caja = document.getElementById('nvFicha');
	caja.innerHTML = '';
	caja.hidden = true;
	document.getElementById('nvFichaVacia').hidden = false;
	document.getElementById('nvFichaCerrar').hidden = true;
	document.getElementById('nvTab-ficha').classList.remove('con-dato');
}

/* un anillo de HTML, no un círculo de Leaflet: con preferCanvas un círculo crea
   un lienzo que cubre el mapa entero y se queda con todos los clics */
function nvAnillo(latlng) {
	NV.punto = latlng;
	NV.marca = L.marker(latlng, {
		icon: L.divIcon({ className: 'nv-anillo', iconSize: [34, 34], iconAnchor: [17, 17] }),
		interactive: false,
		keyboard: false,
		zIndexOffset: -1000
	}).addTo(map);
}

/* ---------- volver: el panel recuerda por dónde se ha llegado ---------- */

/* lo que el panel enseña ahora mismo, para poder volver a ello */
function nvEstado() {
	const caja = document.getElementById('nvFicha');
	const vista = document.getElementById('nvVista-' + NV.vista);
	const e = { vista: NV.vista, scroll: vista ? vista.scrollTop : 0 };
	if (NV.vista === 'ficha') {
		if (caja.hidden) return null; // la ficha vacía no es un sitio al que volver
		e.html = caja.innerHTML;
		e.clave = NV.clave;
		e.nombre = NV.nombre;
		e.punto = NV.punto;
	}
	return e;
}

function nvPintarAtras() {
	document.getElementById('nvAtras').hidden = !NV.atras.length;
}

function nvOlvidarCamino() {
	NV.atras = [];
	nvPintarAtras();
}

function nvVolver() {
	const e = NV.atras.pop();
	nvPintarAtras();
	if (!e) return;
	if (e.vista === 'ficha') {
		// la ficha anterior, con su selección en el mapa
		nvQuitarSeleccion();
		const caja = document.getElementById('nvFicha');
		caja.innerHTML = e.html;
		caja.hidden = false;
		document.getElementById('nvFichaVacia').hidden = true;
		document.getElementById('nvFichaCerrar').hidden = false;
		if (e.clave) {
			NV.clave = e.clave;
			NV.nombre = e.nombre;
			nvAnioFicha = state.requestedYear;
			nvCapaFicha = state.layer;
			nvRepintarSeleccion(); // la perfila y la pone al día del año que se esté viendo
		} else {
			if (e.punto) nvAnillo(e.punto);
			cargarExtracto(caja);
		}
	}
	nvMostrar(e.vista);
	document.getElementById('nvVista-' + e.vista).scrollTop = e.scroll;
	// el botón puede haberse ocultado: el foco no se pierde
	const atras = document.getElementById('nvAtras');
	(atras.hidden ? document.getElementById('nvVista-' + e.vista) : atras).focus({ preventScroll: true });
}

/* la llama fichas.js cuando Leaflet va a abrir un globo: recibe su HTML y el globo */
window.fichaEnPanel = function (html, popup) {
	// de dónde se viene: la lista de «Este año», otra ficha…
	const antes = nvPanelAbierto() ? nvEstado() : null;
	if (antes) NV.atras.push(antes);
	if (NV.atras.length > 30) NV.atras.shift();
	nvPintarAtras();
	nvQuitarSeleccion();
	// qué se ha elegido: un territorio se perfila; un punto (batalla, evento) lleva un anillo
	const origen = popup && popup._source;
	if (origen && origen.feature && origen.setStyle) {
		NV.territorio = origen;
		const p = origen.feature.properties || {};
		NV.clave = p.SUBJECTO || p.NAME || null;
		NV.nombre = p.NAME || null;
		nvAnioFicha = state.requestedYear;
		nvCapaFicha = state.layer;
		resaltarTerritorio(origen, true);
	} else if (popup && popup.getLatLng()) {
nvAnillo(popup.getLatLng());
	}
	const caja = document.getElementById('nvFicha');
	caja.innerHTML = html;
	caja.hidden = false;
	document.getElementById('nvFichaVacia').hidden = true;
	document.getElementById('nvFichaCerrar').hidden = false;
	document.getElementById('nvTab-ficha').classList.add('con-dato');
	// en modo aula no hay panel: la ficha espera en su sección hasta que se salga de él
	nvMostrar('ficha');
	document.getElementById('nvVista-ficha').scrollTop = 0;
	cargarExtracto(caja);
};

/* al cambiar de año Leaflet vuelve a pintar las fronteras: el país elegido se perfila
   otra vez y su ficha se reescribe con los datos del año nuevo (gobernante, población…).
   Así se sigue a un país en el tiempo sin volver a pulsarlo. */
function nvRepintarSeleccion() {
	if (!NV.clave || !state.layer) return;
	// primero la misma pieza (mismo nombre); si ese año no está, otra de la misma entidad
	let nueva = null,
		otra = null;
	state.layer.eachLayer(l => {
		const p = l.feature && l.feature.properties;
		if (!p || (p.SUBJECTO || p.NAME) !== NV.clave) return;
		if (!nueva && p.NAME === NV.nombre) nueva = l;
		if (!otra) otra = l;
	});
	nueva = nueva || otra;
	NV.territorio = nueva;
	const caja = document.getElementById('nvFicha');
	const aviso = caja.querySelector('.nv-ausente');
	if (nueva) {
		resaltarTerritorio(nueva, true);
		const arriba = document.getElementById('nvVista-ficha').scrollTop;
		caja.innerHTML = popupHtml(nueva.feature.properties);
		document.getElementById('nvVista-ficha').scrollTop = arriba;
		cargarExtracto(caja);
	} else if (!aviso) {
		// ese año no está en el mapa: la ficha se queda, con el aviso de que es de otro año
		const p = document.createElement('p');
		p.className = 'nv-ausente';
		p.textContent = nvTexto('nv.ausente', 'No aparece en el mapa de este año: la ficha es de otro momento.');
		caja.prepend(p);
	}
}

/* La ficha es la del país EN EL AÑO ELEGIDO, y el año cambia más a menudo que el
   mapa de fronteras (entre 1492 y 1499 el mapa es el mismo; el rey, no). paneles.js
   repinta «Este año» en cada cambio de año, también al arrastrar la barra: ahí se
   engancha la ficha. Se espera un instante para no reescribirla en cada paso del arrastre. */
let nvAnioFicha = null,
	nvCapaFicha = null,
	nvEspera = 0;
const nvPanelAnio = updateYearPanel;
updateYearPanel = function () {
	nvPanelAnio.apply(this, arguments);
	if (!NV.clave) return;
	clearTimeout(nvEspera);
	nvEspera = setTimeout(() => {
		if (!NV.clave) return;
		if (state.requestedYear === nvAnioFicha && state.layer === nvCapaFicha) return;
		nvAnioFicha = state.requestedYear;
		nvCapaFicha = state.layer;
		nvRepintarSeleccion();
	}, 120);
};

/* ---------- arranque ---------- */

function nvMontar() {
	const tabs = Array.from(document.querySelectorAll('.nv-tab'));
	tabs.forEach(b => {
		b.addEventListener('click', () => {
			// pulsar la sección abierta pliega el panel: el mapa gana todo el ancho
			nvOlvidarCamino(); // las secciones son el primer nivel: no hay «atrás» entre ellas
			if (nvPanelAbierto() && NV.vista === b.dataset.vista) nvOcultarPanel();
			else nvMostrar(b.dataset.vista);
		});
		// pestañas verticales: flechas arriba/abajo, Inicio y Fin
		b.addEventListener('keydown', ev => {
			const i = tabs.indexOf(b);
			let j = -1;
			if (ev.key === 'ArrowDown') j = (i + 1) % tabs.length;
			else if (ev.key === 'ArrowUp') j = (i - 1 + tabs.length) % tabs.length;
			else if (ev.key === 'Home') j = 0;
			else if (ev.key === 'End') j = tabs.length - 1;
			if (j < 0) return;
			ev.preventDefault();
			ev.stopPropagation();
			nvOlvidarCamino();
			nvMostrar(tabs[j].dataset.vista);
			tabs[j].focus();
		});
	});
	document.getElementById('nvAtras').addEventListener('click', nvVolver);
	document.getElementById('nvFichaCerrar').addEventListener('click', nvCerrarFicha);

	// «/» enfoca el buscador (tiempo.js): si el panel está plegado, se abre antes
	document.addEventListener(
		'keydown',
		ev => {
			if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
			if (/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
			if (!nvPanelAbierto()) nvMostrar(NV.vista);
		},
		true
	);
	// Escape, fuera de un campo: quita la selección
	document.addEventListener('keydown', ev => {
		if (ev.key !== 'Escape' || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
		if (!document.getElementById('nvFicha').hidden) nvCerrarFicha();
	});

	let guardado = null;
	try {
		guardado = JSON.parse(localStorage.getItem(NV_GUARDA) || 'null');
	} catch (e) {}
	// se arranca en «Este año»: con el panel recién abierto es lo que hay que leer
	nvMostrar(guardado && guardado.vista && guardado.vista !== 'ficha' ? guardado.vista : 'anio');
	if (guardado && guardado.abierto === false) nvOcultarPanel();

	// el mapa ya no ocupa la ventana entera: cuando su hueco cambia (se pliega el panel,
	// modo aula, tamaño de la ventana) Leaflet tiene que volver a medirlo
	const hueco = document.getElementById('map');
	const esperarMapa = setInterval(() => {
		if (typeof map === 'undefined' || !map) return;
		clearInterval(esperarMapa);
		if ('ResizeObserver' in window) new ResizeObserver(() => map.invalidateSize({ animate: false })).observe(hueco);
	}, 100);
}

nvMontar();
