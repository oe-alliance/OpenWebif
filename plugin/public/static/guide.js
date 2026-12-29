import {decode, end, playing, schedule, slot, span} from './guide-model.js';

const $ = selector => document.querySelector(selector);
const guide = $('#guide'), bouquet = $('#bouquet'), search = $('#search'), message = $('#message');
const labels = guide.dataset, dialog = $('dialog');
const locale = document.documentElement.lang;
const clock = new Intl.DateTimeFormat(locale, {hour: '2-digit', minute: '2-digit'});
const calendar = new Intl.DateTimeFormat(locale, {weekday: 'short', day: 'numeric', month: 'short'});
const now = () => Math.floor(Date.now() / 1000);
const time = seconds => clock.format(seconds * 1000);
const day = seconds => calendar.format(seconds * 1000);
let timeline = false, start, channels = [], pending, updated = 0;

function node(tag, text = '', className = '') {
	const el = document.createElement(tag);
	el.className = className;
	el.textContent = text;
	return el;
}

function programme(channel, event) {
	if (!event) return node('span', labels.noEpg, 'empty');
	const title = decode(event.title), sub = decode(event.shortdesc);
	const times = time(event.begin_timestamp) + ' – ' + time(end(event));
	const el = node('button', '', 'event');
	el.title = [title, sub !== title ? sub : '', times].filter(Boolean).join(' · ');
	el.setAttribute('aria-label', channel + ' · ' + el.title);
	el.append(node('b', title), node('small', timeline ? time(event.begin_timestamp) : times));
	el.onclick = () => {
		$('#heading').textContent = title;
		const details = $('#details');
		details.replaceChildren(node('strong', channel + ' · ' + day(event.begin_timestamp) + ' · ' + times));
		for (const text of new Set([sub, decode(event.longdesc)])) {
			if (text && text !== title) details.append(node('p', text));
		}
		dialog.showModal();
		dialog.scrollTop = 0;
	};
	return el;
}

function render() {
	const instant = now(), scroll = guide.scrollLeft;
	const focused = guide.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
	const filter = search.value.trim().toLocaleLowerCase(locale);
	const panel = node('div', '', timeline ? 'timeline' : '');
	const head = node('div', '', 'line titles');
	head.append(node('span', labels.channel));
	if (timeline) {
		const scale = node('div', '', 'scale');
		for (let i = 0; i < 6; i++) scale.append(node('span', time(start + i * 1800)));
		head.append(scale);
		$('#range').textContent = day(start) + ' · ' + time(start) + ' – ' + time(start + span);
		panel.style.setProperty('--now', (instant - start) * 100 / span + '%');
	} else head.append(node('span', labels.current), node('span', labels.next));
	panel.append(head);
	for (const {name, entries, locked, logo} of channels) {
		if (filter && !name.toLocaleLowerCase(locale).includes(filter) && !entries.some(e =>
			decode([e.title, e.shortdesc].join(' ')).toLocaleLowerCase(locale).includes(filter))) continue;
		const row = node('div', '', 'line');
		const station = node('div', '', 'channel');
		if (logo?.startsWith('/picon/')) {
			const image = node('img');
			image.alt = '';
			image.loading = 'lazy';
			image.onerror = () => image.remove();
			image.src = logo;
			station.append(image);
		}
		station.append(node('b', name));
		row.append(station);
		if (locked || !entries.length) row.append(node('span', locked ? labels.locked : labels.noEpg, 'empty all'));
		else if (timeline) {
			const track = node('div', '', 'track');
			for (const event of entries) {
				const position = slot(event, start);
				const el = programme(name, event);
				el.style.left = position.left + '%';
				el.style.width = position.width + '%';
				track.append(el);
			}
			row.append(track);
		} else {
			row.append(programme(name, entries.find(e => playing(e, instant))),
				programme(name, entries.find(e => e.begin_timestamp > instant)));
		}
		panel.append(row);
	}
	guide.replaceChildren();
	if (panel.childElementCount > 1) guide.append(panel);
	message.textContent = guide.childElementCount ? '' : filter ? message.dataset.noMatches : message.dataset.empty;
	guide.scrollLeft = scroll;
	if (focused) [...panel.querySelectorAll('.event')].find(el => el.getAttribute('aria-label') === focused)?.focus({preventScroll: true});
}

async function load(reset = true) {
	pending?.abort();
	const controller = pending = new AbortController();
	const {signal} = controller;
	async function get(path, args) {
		const response = await fetch(path + '?' + new URLSearchParams(args), {signal, cache: 'no-store'});
		if (!response.ok) throw Error(response.statusText);
		const data = await response.json();
		if (data.result === false) throw Error(path);
		return data;
	}
	if (reset) {
		guide.replaceChildren();
		$('#range').textContent = '';
		search.disabled = true;
		message.textContent = message.dataset.loading;
	}
	$('#retry').hidden = true;
	try {
		if (!bouquet.length) {
			const {bouquets} = await get('/api/bouquets', {stype: 'tv'});
			if (signal.aborted) return;
			for (const [ref, name] of bouquets) bouquet.add(new Option(name, ref));
			if (!bouquet.length) {
				message.textContent = message.dataset.noBouquets;
				$('#retry').hidden = false;
				return;
			}
		}
		const bRef = bouquet.value;
		const [list, epg] = await Promise.all([
			get('/bouqueteditor/api/getservices', {sRef: bRef, picon: 1}),
			timeline ? get('/api/epgbouquet', {bRef, time: start, endTime: span / 60}) : get('/api/epgnownext', {bRef})
		]);
		if (signal.aborted) return;
		channels = schedule(list.services, epg.events || [], start);
		search.disabled = false;
		render();
		updated = now();
	} catch {
		if (signal.aborted) return;
		message.textContent = message.dataset.error;
		$('#retry').hidden = false;
	} finally {
		if (!signal.aborted) pending = null;
	}
}

function change(axis, from) {
	timeline = axis;
	start = from;
	$('#period').hidden = !axis;
	$('#axis').setAttribute('aria-pressed', axis);
	$('#list').setAttribute('aria-pressed', !axis);
	load();
}

$('#axis').onclick = $('#today').onclick = () => change(true, Math.floor(now() / 1800) * 1800);
$('#list').onclick = () => change(false);
$('#previous').onclick = () => change(true, start - span);
$('#next').onclick = () => change(true, start + span);
$('#retry').onclick = () => load();
search.oninput = render;
bouquet.onchange = () => load();

function tick() {
	const instant = now();
	$('#clock').textContent = time(instant);
	$('#date').textContent = day(instant);
	if (updated && instant - updated >= 60 && !pending && !document.hidden && !dialog.open && $('#retry').hidden) load(false);
}
document.addEventListener('visibilitychange', tick);
dialog.onclose = tick;
tick();
setInterval(tick, 30000);
load();
