const $ = selector => document.querySelector(selector);
const viewer = $('#viewer'), list = $('#list'), query = $('#query'), bouquet = $('#bouquet');
const directory = $('#folder'), sort = $('#sort'), wide = $('#wide'), power = $('#power');
const labels = $('#tv').dataset, dialog = $('dialog');
let locale;
try {
	locale = Intl.getCanonicalLocales(document.documentElement.lang)[0];
} catch { /* Fall back to the browser locale. */ }
const clock = new Intl.DateTimeFormat(locale, {hour:'2-digit', minute:'2-digit'});
const time = seconds => clock.format(seconds * 1000);
const now = () => Math.floor(Date.now() / 1000);
const secure = location.protocol === 'https:';
const player = new PlayerObj();
let status, selection, pending, records = [], channels = [], movies = secure;
const folders = new Set();

function node(tag, text = '', cls = '') {
	const el = document.createElement(tag);
	el.className = cls;
	el.textContent = text ?? '';
	return el;
}

function button(text, click, cls) {
	const el = node('button', text, cls);
	el.type = 'button';
	el.onclick = click;
	return el;
}

function icon(name) {
	const el = node('i', name, 'material-icons');
	el.setAttribute('aria-hidden', 'true');
	return el;
}

const end = event => event.begin_timestamp + event.duration_sec;
const playing = (event, now) => event.begin_timestamp <= now && end(event) > now;

function decode(value) {
	// OpenWebif escapes EPG strings even in JSON. Decode once, never interpret markup.
	const entities = {amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'"};
	return (value || '').replace(/&(amp|lt|gt|quot|#x27);/g, (_, key) => entities[key]);
}

function eventsByService(events) {
	const grouped = new Map();
	for (const event of events) {
		if (!(event.begin_timestamp > 0 && event.duration_sec > 0)) continue;
		if (!grouped.has(event.sref)) grouped.set(event.sref, []);
		grouped.get(event.sref).push(event);
	}
	for (const entries of grouped.values()) entries.sort((a, b) => a.begin_timestamp - b.begin_timestamp);
	return grouped;
}

function schedule(services, events) {
	const grouped = eventsByService(events);
	return services.filter(s => s.ismarker === '0' && !s.servicereference.startsWith('1:7:')).map(service => {
		const ref = service.servicereference;
		const locked = service.isprotected !== '0';
		const entries = locked ? [] : grouped.get(ref) || [];
		return {ref, name: decode(service.servicename), logo: service.picon, locked, entries};
	});
}

const title = movie => movie.eventname || movie.filename_stripped || movie.filename.split('/').pop();
const folder = path => path.replace(/\/+$/, '') + '/';
const recorded = new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short'});

function movieFolders(data, folders) {
	if (!data?.directory?.startsWith('/') || !Array.isArray(data.movies)) return '';
	const current = folder(data.directory);
	folders.add(current);
	for (const name of data.bookmarks || []) {
		if (name && !name.includes('/') && name !== '..' && name !== '.') folders.add(folder(current + name));
	}
	return current;
}

function metadata(movie) {
	return [movie.servicename, movie.recordingtime > 0 && recorded.format(movie.recordingtime * 1000),
		movie.length !== '?:??' && movie.length, movie.filesize_readable].filter(Boolean).join(' · ');
}

function visibleMovies(movies, query, sort) {
	const result = movies.filter(m => [title(m), m.servicename, m.description, m.tags].join(' ').toLocaleLowerCase(locale).includes(query));
	if (sort === 'name') return result.sort((a, b) => title(a).localeCompare(title(b), locale, {numeric: true}));
	return result.sort((a, b) => (a.recordingtime - b.recordingtime) * (sort === 'date' ? 1 : -1));
}

async function api(path, args = {}, signal) {
	const response = await fetch(path + '?' + new URLSearchParams(args), {cache:'no-store', signal});
	if (!response.ok) throw Error(path);
	const data = await response.json();
	if (data.result === false) throw Error(path);
	return data;
}

function logo(channel) {
	const el = node('span', channel.name.slice(0, 2).toUpperCase(), 'logo');
	if (channel.logo?.startsWith('/picon/')) {
		const image = node('img');
		image.alt = '';
		image.loading = 'lazy';
		image.onerror = () => image.remove();
		image.src = channel.logo;
		el.append(image);
	}
	el.setAttribute('aria-hidden', 'true');
	return el;
}

function programme(item) {
	if (item.filename) return {name:title(item), label:metadata(item), text:[item.description, item.descriptionExtended]};
	const event = item.entries.find(e => playing(e, now()));
	const next = item.entries.find(e => e.begin_timestamp > now());
	const times = event ? ' · ' + time(event.begin_timestamp) + ' – ' + time(end(event)) : '';
	return {name:decode(event?.title) || labels.noEpg, label:item.name + times, event, next,
		text:[decode(event?.shortdesc), decode(event?.longdesc)]};
}

function summary() {
	const desc = $('#description'), timing = $('#timing');
	desc.replaceChildren();
	timing.replaceChildren();
	$('#stop').disabled = $('#detailsButton').disabled = !selection;
	$('#idle').hidden = !!selection;
	$('#badge').hidden = !selection;
	$('#badge').classList.toggle('live', !!selection && !selection.filename);
	if (!selection) {
		desc.append(node('h1', labels.webtv), node('small', secure ? labels.secure : labels.playback));
		return;
	}
	const {name, label, event, next} = programme(selection);
	const copy = node('div');
	copy.append(node('small', label), node('h1', name));
	if (!selection.filename) desc.append(logo(selection));
	desc.append(copy);
	if (event) {
		const bar = node('progress');
		bar.setAttribute('aria-label', name);
		bar.max = event.duration_sec;
		bar.value = now() - event.begin_timestamp;
		timing.append(bar, node('small', time(end(event))));
	}
	if (next) timing.append(node('div', time(next.begin_timestamp) + ' · ' + decode(next.title)));
}

function isSelected(item) {
	return item.filename ? item.filename === selection?.filename : item.ref === selection?.ref;
}

function render() {
	if (query.disabled) return;
	const focus = [...list.children].indexOf(document.activeElement);
	const text = query.value.trim().toLocaleLowerCase(locale);
	const items = movies ? visibleMovies(records, text, sort.value === 'named' ? 'name' : sort.value) :
		channels.filter(c => !text || [c.name, ...c.entries.map(e => decode(e.title))].join(' ').toLocaleLowerCase(locale).includes(text));
	if (movies && sort.value === 'named') items.reverse();
	const rows = document.createDocumentFragment();
	for (const item of items) {
		const row = button('', () => play(item), 'station');
		const label = node('span');
		const selected = isSelected(item);
		const caption = item.locked ? labels.locked : movies ? metadata(item) : programme(item).name;
		label.append(node('b', movies ? title(item) : item.name), node('small', caption));
		row.append(movies ? icon('movie') : logo(item), label);
		row.disabled = !!item.locked;
		row.setAttribute('aria-pressed', selected);
		if (selected) row.append(icon('equalizer'));
		rows.append(row);
	}
	list.replaceChildren(rows.childElementCount ? rows : node('p', text ? labels.noResults : labels.empty, 'empty-state'));
	if (focus >= 0) list.children[focus]?.focus({preventScroll:true});
}

function clearSelection(message) {
	selection = null;
	$('#error').textContent = message;
	summary();
	render();
}

function stopFailed() {
	clearSelection(labels.stopError);
	$('#stop').disabled = false;
}

function stop(message = '', leaving = false) {
	++player.switchRequest;
	clearSelection(message);
	const request = player.stop(leaving);
	if (!leaving) request.fail(stopFailed);
}

function play(item) {
	if (item.locked || (secure && !item.filename)) return;
	if (isSelected(item)) return $('#detailsButton').click();
	$('#error').textContent = '';
	selection = item;
	$('#badge').textContent = labels.loading;
	summary();
	render();
	const switching = player.afterStop(request => {
		if (item.filename) {
			player.loadUrl('/file?' + new URLSearchParams({file:item.filename}), false);
			player.play();
		} else if (item.iptv) {
			player.loadUrl(item.iptv, /\.m3u8(?:[?#]|$)/i.test(item.iptv));
			player.play();
		} else player.startLiveChannel(item.ref, item.name, request, status?.currservice_serviceref);
	});
	switching.fail(() => {
		if (selection === item) stopFailed();
	});
}

// Native HLS may replace its video element once the playlist has settled.
viewer.addEventListener('playing', event => {
	if (selection && event.target.id === 'hlsPlayer') $('#badge').textContent = selection.filename ? labels.recording : labels.live;
}, true);
viewer.addEventListener('error', event => {
	if (selection && event.target.id === 'hlsPlayer' && event.target.error) stop(labels.playError);
}, true);
$('#stop').onclick = () => stop();
window.addEventListener('pagehide', () => stop('', true));

async function load() {
	pending?.abort();
	const {signal} = pending = new AbortController();
	const get = (path, params) => api(path, params, signal);
	list.replaceChildren(node('p', labels.loading, 'empty-state'));
	query.disabled = sort.disabled = true;
	try {
		if (movies) {
			const requested = directory.value;
			const [data, locations] = await Promise.all([
				get('/api/movielist', requested ? {dirname:requested} : {}).catch(() => null),
				folders.size ? [] : get('/api/getlocations').then(data => data.locations || []).catch(() => [])
			]);
			if (signal.aborted) return;
			for (const path of locations) if (path?.startsWith('/')) folders.add(folder(path));
			const current = movieFolders(data, folders);
			// Keep other locations selectable even if the recording drive is offline.
			directory.replaceChildren(...Array.from(folders, path => new Option(path, path)));
			directory.value = current || requested;
			if (!current) throw Error();
			records = data.movies;
		} else {
			if (!bouquet.length) {
				const data = await get('/api/bouquets', {stype:'tv'});
				if (signal.aborted) return;
				for (const [ref, name] of data.bouquets) bouquet.add(new Option(name, ref));
				try {
					const saved = localStorage.getItem('webtvbouquet');
					if ([...bouquet.options].some(o => o.value === saved)) bouquet.value = saved;
				} catch { /* Storage is optional. */ }
				if (!bouquet.length) {
					list.replaceChildren(node('p', labels.empty));
					return;
				}
			}
			const bRef = bouquet.value;
			const [services, epg] = await Promise.all([
				get('/bouqueteditor/api/getservices', {sRef:bRef, picon:1}),
				get('/api/epgnownext', {bRef}).catch(() => ({}))
			]);
			if (signal.aborted) return;
			const rows = schedule(services.services, epg.events || []);
			if (rows.some(c => !c.locked && /https?%3a|https?:/i.test(c.ref))) {
				const data = await get('/api/servicelistplayable', {sRef:bRef, includeName:1}).catch(() => ({services:[]}));
				if (signal.aborted) return;
				const urls = new Map(data.services.map(s => [s.servicereference, s.iptvurl]));
				for (const row of rows) {
					const url = urls.get(row.ref);
					if (!row.locked && /^https?:\/\//i.test(url)) row.iptv = url;
				}
			}
			for (const row of rows) row.bouquet = bRef;
			channels = rows;
		}
		query.disabled = sort.disabled = false;
		render();
		list.scrollTop = list.scrollLeft = 0;
	} catch {
		if (!signal.aborted) list.replaceChildren(node('p', labels.failed), button(labels.refresh, load));
	}
}

function source(recordings) {
	movies = recordings;
	$('#channels').setAttribute('aria-pressed', !movies);
	$('#recordings').setAttribute('aria-pressed', movies);
	bouquet.hidden = movies;
	directory.hidden = sort.hidden = !movies;
	query.value = '';
	load();
}

$('#channels').onclick = () => source(false);
$('#recordings').onclick = () => source(true);
bouquet.onchange = () => {
	try { localStorage.setItem('webtvbouquet', bouquet.value); } catch { /* Session only. */ }
	load();
};
directory.onchange = load;
query.oninput = sort.onchange = render;
$('#find').onclick = () => {
	query.hidden = !query.hidden;
	$('#find').setAttribute('aria-expanded', !query.hidden);
	if (!query.hidden) query.focus();
	else if (query.value) { query.value = ''; render(); }
};
wide.onclick = () => {
	const big = $('#tv').classList.toggle('wide');
	wide.setAttribute('aria-pressed', big);
	wide.querySelector('span').textContent = wide.title = big ? wide.dataset.split : wide.dataset.wide;
	const active = list.querySelector('[aria-pressed=true]');
	if (active) {
		const item = active.getBoundingClientRect(), box = list.getBoundingClientRect();
		if (big) list.scrollLeft += item.left - box.left;
		else list.scrollTop += item.top - box.top;
	}
};

function showDialog(name, options) {
	$('#heading').textContent = name;
	$('#options').hidden = !options;
	$('#details').hidden = options;
	dialog.showModal();
	dialog.scrollTop = 0;
}

$('#detailsButton').onclick = () => {
	const {name, label, text} = programme(selection);
	const paragraphs = [...new Set(text)].filter(x => x && x !== name);
	$('#details').replaceChildren(node('strong', label), ...paragraphs.map(x => node('p', x)));
	showDialog(name, false);
};
$('#settings').onclick = () => showDialog(labels.playback, true);
const zap = $('#wzapstream');
zap.checked = false;
zap.onchange = () => $('#settings').classList.toggle('enabled', zap.checked);

async function updateStatus() {
	try {
		status = await api('/api/statusinfo');
		if (!['true','false'].includes(String(status.inStandby))) throw Error();
		const standby = String(status.inStandby) === 'true';
		power.replaceChildren(icon(standby ? 'bedtime' : 'power_settings_new'),
			node('span', standby ? power.dataset.standby : power.dataset.on));
		power.disabled = false;
		power.onclick = async () => {
			if (!confirm(standby ? power.dataset.wake : power.dataset.sleep)) return;
			power.disabled = true;
			try {
				const response = await fetch('/api/powerstate', {method:'POST', body:new URLSearchParams({newstate:standby ? 4 : 5})});
				if (!response.ok || !(await response.json()).result) throw Error();
				setTimeout(updateStatus, 1500);
			} catch {
				power.disabled = false;
				$('#error').textContent = labels.error;
			}
		};
	} catch {
		power.disabled = true;
		power.textContent = labels.error;
	}
}

const settings = $('#hlsPlayer').dataset;
player.attach(settings.auth, settings.port, settings.hls, {
	notunerfree:labels.noTuner, switchchannelquestion:labels.switch
});
player.onFailure = reason => stop(reason === 'cancelled' ? '' : labels.playError);
$('#channels').disabled = $('#settings').disabled = secure;
if (secure) $('#channels').title = labels.secure;
summary();
source(secure);
updateStatus();
setInterval(() => { if (!document.hidden) updateStatus(); }, 15000);

// Keep the playing programme current even while browsing a different bouquet.
async function refreshEPG(bRef) {
	try {
		const {events} = await api('/api/epgnownext', {bRef});
		const grouped = eventsByService(events || []);
		if (!movies && channels[0]?.bouquet === bRef && !query.disabled) {
			for (const c of channels) if (!c.locked) c.entries = grouped.get(c.ref) || [];
			render();
		}
		if (selection?.bouquet === bRef) {
			selection.entries = grouped.get(selection.ref) || [];
			summary();
		}
	} catch { /* Retain the last listings until the next refresh. */ }
}
setInterval(() => {
	if (document.hidden) return;
	const visible = movies ? null : bouquet.value;
	if (visible) refreshEPG(visible);
	if (selection?.bouquet && selection.bouquet !== visible) refreshEPG(selection.bouquet);
}, 60000);
