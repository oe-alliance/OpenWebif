import {
	afterEventOptions, buildEditParams, buildSettingsParams, canonicalServiceRef,
	dayOptions, defaultAutoTimer, dupModeOptions, filterFieldOptions,
	parseAutoTimersXml, parsePreviewXml, parseSettingsXml, parseSimpleXmlResult,
	searchTypeOptions, summarizeAdvanced, summarizeAutoTimer, summarizeRecording
} from './autotimers-model.js';

const $ = s => document.querySelector(s);
const listEl = $('#list'), editorEl = $('#editor'), searchEl = $('#search'), noticeEl = $('#notice');

let I18N = {};
try { I18N = JSON.parse($('#at-i18n')?.textContent || '{}'); } catch { I18N = {}; }
const T = (key, fallback) => I18N[key] || fallback;

let CAPS = {hasVPS: true, hasSeriesPlugin: true, hasTest: true, hasChange: true, showIptv: true, searchTypes: []};
try {
	const raw = JSON.parse($('#at-config')?.textContent || '{}');
	if (raw && typeof raw === 'object') CAPS = {...CAPS, ...raw};
} catch { /* Keep defaults. */ }

let locale;
try {
	const tag = (document.documentElement.lang || '').replace(/_/g, '-');
	locale = tag && Intl.DateTimeFormat.supportedLocalesOf([tag]).length ? tag : undefined;
} catch { locale = undefined; }

const fmtDateTime = sec => sec > 0 ? new Date(sec * 1000).toLocaleString(locale, {weekday:'short', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'}) : '';
const fmtTime = sec => sec > 0 ? new Date(sec * 1000).toLocaleTimeString(locale, {hour:'2-digit', minute:'2-digit'}) : '';

let timers = [], locations = [], allTags = [], allBouquets = [], allChannels = [];
let selectedId = null, draft = null, dirty = false, filterMode = 'all';
let openRecording = false, openAdvanced = false, preview = null, busy = false, auxLoaded = false;
let loadCtrl, noticeTimer, testSeq = 0, activePickerRefresh = null;

function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

function node(tag, text = '', cls = '') {
	const el = document.createElement(tag);
	if (cls) el.className = cls;
	if (text) el.textContent = text;
	return el;
}

function button(text, click, cls = '') {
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

function link(text, href, cls = '') {
	const el = node('a', text, cls);
	el.href = href;
	return el;
}

function openDialog(title, ...children) {
	const dialog = $('dialog');
	$('#heading').textContent = title;
	$('#details').replaceChildren(...children);
	setDialogFeedback('');
	if (!dialog.open) dialog.showModal();
}

function closeDialog() { activePickerRefresh = null; $('dialog').close(); }
$('dialog').addEventListener('close', () => { activePickerRefresh = null; });

function setDialogFeedback(text, isStatus = false) {
	const el = $('#feedback');
	el.classList.toggle('status', isStatus);
	el.textContent = text;
}

function confirmAction(title, bodyText, confirmLabel, onConfirm) {
	const wrap = node('div');
	if (bodyText) wrap.append(node('p', bodyText));
	const actions = node('div', '', 'actions');
	const go = button(confirmLabel, async () => {
		go.disabled = true;
		try {
			await onConfirm();
			closeDialog();
		} catch (err) {
			setDialogFeedback(err.message);
			go.disabled = false;
		}
	}, 'primary');
	actions.append(button(T('cancel', 'Cancel'), closeDialog), go);
	wrap.append(actions);
	openDialog(title, wrap);
}

function showNotice(text, isError = false) {
	clearTimeout(noticeTimer);
	noticeEl.classList.toggle('err', isError);
	noticeEl.textContent = text;
	noticeEl.title = isError ? T('close', 'Close') : '';
	if (!isError && text) noticeTimer = setTimeout(() => { noticeEl.textContent = ''; }, 4000);
}
noticeEl.onclick = () => { clearTimeout(noticeTimer); noticeEl.textContent = ''; noticeEl.classList.remove('err'); };

async function apiJson(path, params = {}, signal) {
	const qs = new URLSearchParams(params).toString();
	const res = await fetch(qs ? `${path}?${qs}` : path, {cache: 'no-store', signal});
	if (!res.ok) throw Error(`HTTP ${res.status}`);
	return res.json();
}

async function xmlRequest(url, options = {}) {
	const res = await fetch(url, {cache: 'no-store', ...options});
	const text = await res.text();
	if (!res.ok) throw Error(`HTTP ${res.status}`);
	return text;
}

function makeSwitch(checked, label, onToggle) {
	const sw = node('button', '', 'switch');
	sw.type = 'button';
	sw.setAttribute('role', 'switch');
	sw.setAttribute('aria-checked', String(Boolean(checked)));
	sw.setAttribute('aria-label', label);
	sw.onclick = e => {
		e.stopPropagation();
		const next = sw.getAttribute('aria-checked') !== 'true';
		onToggle(next, sw);
	};
	return sw;
}

function makeSelect(options, value, onChange, ariaLabel = '') {
	const sel = node('select');
	if (ariaLabel) sel.setAttribute('aria-label', ariaLabel);
	for (const [val, label] of options) sel.add(new Option(label, val));
	if (value && ![...sel.options].some(o => o.value === value)) sel.add(new Option(value, value));
	sel.value = value ?? '';
	sel.onchange = () => onChange(sel.value);
	return sel;
}

function setDirty(flag = true) {
	dirty = flag;
	const note = editorEl.querySelector('.dirty-note');
	if (note) {
		note.textContent = dirty ? T('at_unsaved', 'Unsaved changes') : T('at_saved_state', 'All changes saved');
		note.classList.toggle('changed', dirty);
	}
	const discard = editorEl.querySelector('#discardBtn');
	if (discard) discard.hidden = !dirty;
}

function updateCounts() {
	const active = timers.filter(t => t.enabled).length;
	const paused = timers.length - active;
	const badge = $('#counterBadge');
	badge.textContent = `${active}/${timers.length}`;
	badge.hidden = !timers.length;
	$('#filterAll').textContent = `${T('all', 'All')} (${timers.length})`;
	$('#filterActive').textContent = `${T('at_active', 'Active')} (${active})`;
	$('#filterPaused').textContent = `${T('at_paused', 'Paused')} (${paused})`;
	$('#filterAll').setAttribute('aria-pressed', filterMode === 'all');
	$('#filterActive').setAttribute('aria-pressed', filterMode === 'active');
	$('#filterPaused').setAttribute('aria-pressed', filterMode === 'paused');
}

function visibleTimers() {
	const q = searchEl.value.trim().toLowerCase();
	return timers.filter(t => {
		if (filterMode === 'active' && !t.enabled) return false;
		if (filterMode === 'paused' && t.enabled) return false;
		if (!q) return true;
		const hay = [t.name, t.match, ...t.services.map(s => s.name), ...t.bouquets.map(b => b.name), ...t.tags].join(' ').toLowerCase();
		return hay.includes(q);
	});
}

function renderList() {
	updateCounts();
	const items = visibleTimers();
	const frag = document.createDocumentFragment();
	for (const t of items) {
		const isCurrent = draft && !draft.isNew && t.id === selectedId;
		const row = node('div', '', `at-row${isCurrent ? ' active' : ''}${t.enabled ? '' : ' paused'}`);
		const main = button('', e => { e.stopPropagation(); selectTimer(t.id); }, 'at-row-main');
		main.append(node('span', t.name || t.match || '(Unnamed)', 'at-name'), node('span', summarizeAutoTimer(t, I18N), 'at-meta'));
		const sw = makeSwitch(t.enabled, `${T('at_enabled', 'Enabled')}: ${t.name || t.match}`, next => toggleEnabled(t, next));
		row.onclick = () => selectTimer(t.id);
		row.append(main, sw);
		frag.append(row);
	}
	listEl.replaceChildren(frag.childElementCount ? frag : node('p', searchEl.value.trim() ? T('at_no_results', 'No results') : T('at_no_autotimers', 'No AutoTimers configured.'), 'empty-state'));
}

function guardDirty(proceed) {
	if (!dirty) return proceed();
	confirmAction(T('at_discard_confirm', 'Discard unsaved changes?'), T('at_unsaved', 'Unsaved changes'), T('at_discard', 'Discard'), async () => {
		dirty = false;
		proceed();
	});
}

function selectTimer(id) {
	if (draft && !draft.isNew && id === selectedId) return;
	guardDirty(() => {
		const found = timers.find(t => t.id === id);
		if (!found) return;
		selectedId = found.id;
		draft = clone(found);
		dirty = false;
		++testSeq;
		preview = null;
		renderList();
		renderEditor();
	});
}

function startNew(template = null) {
	guardDirty(() => {
		selectedId = null;
		draft = template ? {...clone(template), id: '', isNew: true, name: `${template.name} (${T('at_duplicate', 'Duplicate')})`} : defaultAutoTimer();
		dirty = true;
		++testSeq;
		preview = null;
		renderList();
		renderEditor();
		editorEl.querySelector('#atName')?.focus();
	});
}

async function toggleEnabled(t, next) {
	if (busy) return;
	busy = true;
	try {
		let ok = false, msg = '';
		if (CAPS.hasChange) {
			try {
				const res = await fetch(`/autotimer/change?id=${encodeURIComponent(t.id)}&enabled=${next ? '1' : '0'}`, {cache: 'no-store'});
				if (res.ok) ({ok, message: msg} = parseSimpleXmlResult(await res.text()));
			} catch { /* Fallback to full edit below. */ }
		}
		if (!ok) {
			const xml = await xmlRequest('/autotimer/edit', {method: 'POST', body: buildEditParams({...clone(t), enabled: next})});
			({ok, message: msg} = parseSimpleXmlResult(xml));
		}
		if (!ok) throw Error(msg || T('error', 'Error'));
		t.enabled = next;
		if (draft && !draft.isNew && draft.id === t.id) {
			draft.enabled = next;
			renderEditor();
		}
		renderList();
		showNotice(`${t.name || t.match}: ${next ? T('at_active', 'Active') : T('at_paused', 'Paused')}`);
	} catch (err) {
		showNotice(err.message, true);
	} finally { busy = false; }
}

async function saveDraft() {
	if (!draft || busy) return;
	let params;
	try { params = buildEditParams(draft); } catch (err) { return showNotice(err.message, true); }
	busy = true;
	const saveBtn = editorEl.querySelector('#saveBtn');
	if (saveBtn) saveBtn.disabled = true;
	try {
		const xml = await xmlRequest('/autotimer/edit', {method: 'POST', body: params});
		const {ok, message} = parseSimpleXmlResult(xml);
		if (!ok) throw Error(message || T('error', 'Error'));
		const savedName = (draft.name || draft.match).trim();
		const keepId = draft.isNew ? null : draft.id;
		dirty = false;
		await reload(keepId, savedName);
		showNotice(message || T('at_saved_state', 'All changes saved'));
	} catch (err) {
		showNotice(err.message, true);
	} finally {
		busy = false;
		if (saveBtn?.isConnected) saveBtn.disabled = false;
	}
}

function confirmDelete() {
	if (!draft || draft.isNew) {
		draft = timers[0] ? clone(timers[0]) : null;
		selectedId = draft?.id || null;
		dirty = false;
		renderList();
		renderEditor();
		return;
	}
	const target = draft;
	confirmAction(T('at_del', 'Delete'), `${T('at_delete_autotimer_question', 'Are you sure you want to delete this AutoTimer?')} (${target.name || target.match})`, T('at_del', 'Delete'), async () => {
		const xml = await xmlRequest(`/autotimer/remove?id=${encodeURIComponent(target.id)}`);
		const {ok, message} = parseSimpleXmlResult(xml);
		if (!ok) throw Error(message || T('error', 'Error'));
		dirty = false;
		selectedId = null;
		draft = null;
		await reload();
		showNotice(message || T('at_del', 'Delete'));
	});
}

async function testCurrent() {
	if (!draft || draft.isNew) return showNotice(T('at_save_first', 'Save the new AutoTimer first.'), true);
	const seq = ++testSeq;
	const targetId = draft.id;
	preview = {loading: true, rows: []};
	renderEditor();
	try {
		const xml = await xmlRequest(`/autotimer/test?id=${encodeURIComponent(targetId)}`);
		if (seq !== testSeq || !draft || draft.id !== targetId) return;
		preview = {loading: false, rows: parsePreviewXml(xml)};
	} catch (err) {
		if (seq !== testSeq || !draft || draft.id !== targetId) return;
		preview = {loading: false, error: err.message, rows: []};
	}
	renderEditor();
}

async function runSimulate() {
	openDialog(T('at_simulate', 'Simulate'), node('p', `${T('loading', 'loading')} …`, 'help'));
	try {
		const xml = await xmlRequest('/autotimer/simulate');
		const rows = parsePreviewXml(xml);
		const box = node('div');
		if (!rows.length) box.append(node('p', T('at_no_matches', 'No matches were found in the EPG')));
		else for (const r of rows) {
			const line = node('div', '', 'preview-item');
			const left = node('div');
			left.append(node('strong', r.title || r.autotimerName), node('div', [r.autotimerName, r.serviceName, r.state].filter(Boolean).join(' · '), 'help'));
			line.append(left, node('small', `${fmtDateTime(r.begin)}–${fmtTime(r.end)}`));
			box.append(line);
		}
		openDialog(`${T('at_simulate', 'Simulate')} (${rows.length})`, box);
	} catch (err) {
		setDialogFeedback(err.message);
	}
}

async function runParse() {
	if (busy) return;
	busy = true;
	$('#parseBtn').disabled = true;
	showNotice(`${T('at_process', 'Process')} …`);
	try {
		const xml = await xmlRequest('/autotimer/parse');
		const {ok, message} = parseSimpleXmlResult(xml);
		if (!ok) throw Error(message || T('error', 'Error'));
		showNotice(message || T('at_process', 'Process'));
	} catch (err) {
		showNotice(err.message, true);
	} finally {
		busy = false;
		$('#parseBtn').disabled = false;
	}
}

function openChannelPicker() {
	let mode = 'channels';
	const chosenSvc = new Map(draft.services.map(s => [s.sRef, s]));
	const chosenBq = new Map(draft.bouquets.map(b => [b.sRef, b]));
	const wrap = node('div');
	const tabs = node('div', '', 'modes');
	const tCh = button(T('channels', 'Channels'), () => { mode = 'channels'; draw(); });
	const tBq = button(T('bouquets', 'Bouquets'), () => { mode = 'bouquets'; draw(); });
	tabs.append(tCh, tBq);
	const filter = node('input');
	filter.type = 'search';
	filter.placeholder = T('search', 'Search');
	filter.setAttribute('aria-label', T('search', 'Search'));
	const box = node('div', '', 'picker-list');
	const actions = node('div', '', 'actions');
	actions.append(button(T('cancel', 'Cancel'), closeDialog), button(T('at_apply', 'Apply'), () => {
		draft.services = [...chosenSvc.values()];
		draft.bouquets = [...chosenBq.values()];
		setDirty(true);
		closeDialog();
		renderEditor();
	}, 'primary'));
	wrap.append(tabs, filter, box, actions);

	function draw() {
		tCh.setAttribute('aria-pressed', mode === 'channels');
		tBq.setAttribute('aria-pressed', mode === 'bouquets');
		const q = filter.value.trim().toLowerCase();
		const source = mode === 'channels' ? allChannels : allBouquets;
		const map = mode === 'channels' ? chosenSvc : chosenBq;
		const matches = source.filter(x => !q || x.name.toLowerCase().includes(q)).slice(0, 200);
		box.replaceChildren();
		if (!matches.length) {
			box.append(node('p', auxLoaded || source.length ? T('at_no_results', 'No results') : `${T('loading', 'loading')} …`, 'empty-state'));
			return;
		}
		for (const item of matches) {
			const row = node('label', '', 'picker-item');
			const cb = node('input');
			cb.type = 'checkbox';
			cb.checked = map.has(item.sRef);
			cb.onchange = () => { if (cb.checked) map.set(item.sRef, item); else map.delete(item.sRef); };
			row.append(cb, node('span', item.name));
			box.append(row);
		}
	}
	filter.oninput = draw;
	activePickerRefresh = draw;
	draw();
	openDialog(T('at_choose_channels', 'Choose channels / bouquets'), wrap);
	filter.focus();
}

async function openSettingsDialog() {
	openDialog(T('ats_auto_timer_settings', 'AutoTimer Settings'), node('p', `${T('loading', 'loading')} …`, 'help'));
	try {
		const xml = await xmlRequest('/autotimer/get');
		const cfg = parseSettingsXml(xml);
		const form = node('div', '', 'panel');
		const checks = [
			['autopoll', T('ats_autopoll', 'AutoPoll')],
			['try_guessing', T('ats_try_guessing', 'Try guessing')],
			['fastscan', T('ats_fastscan', 'Fastscan')],
			['disabled_on_conflict', T('ats_disabled_on_conflict', 'Disabled on conflict')],
			['addsimilar_on_conflict', T('ats_addsimilar_on_conflict', 'Add similar on conflict')],
			['notifconflict', T('ats_notifconflict', 'Notify if Conflict')],
			['notifsimilar', T('ats_notifsimilar', 'Notify if Similar')],
			['add_autotimer_to_tags', T('ats_add_autotimer_to_tags', 'Add AutoTimer to tags')],
			['add_name_to_tags', T('ats_add_name_to_tags', 'Add AutoTimer name to tags')],
			['show_in_extensionsmenu', T('ats_show_in_extensionsmenu', 'Show in Extensions menu')]
		];
		for (const [key, title] of checks) {
			const r = node('div', '', 'row');
			const s = node('div', '', 'setting');
			const sw = makeSwitch(Boolean(cfg[key]), title, val => { cfg[key] = val; sw.setAttribute('aria-checked', String(val)); });
			s.append(node('strong', title), sw);
			r.append(s);
			form.append(r);
		}
		const numRow = node('div', '', 'row grid-2');
		const intWrap = node('div');
		const intLbl = node('label', T('ats_interval', 'Interval'), 'field-label'); intLbl.htmlFor = 'atsInterval';
		const intInp = node('input');
		intInp.id = 'atsInterval'; intInp.type = 'number'; intInp.min = '1'; intInp.value = String(cfg.interval ?? '3');
		intInp.oninput = () => { cfg.interval = intInp.value; };
		intWrap.append(intLbl, intInp);
		const dayWrap = node('div');
		const dayLbl = node('label', T('ats_maxdaysinfuture', 'Max Days'), 'field-label'); dayLbl.htmlFor = 'atsMaxDays';
		const dayInp = node('input');
		dayInp.id = 'atsMaxDays'; dayInp.type = 'number'; dayInp.min = '0'; dayInp.value = String(cfg.maxdaysinfuture ?? '0');
		dayInp.oninput = () => { cfg.maxdaysinfuture = dayInp.value; };
		dayWrap.append(dayLbl, dayInp);
		numRow.append(intWrap, dayWrap);
		form.append(numRow);

		const selRow = node('div', '', 'row grid-2');
		const refWrap = node('div');
		refWrap.append(node('label', T('ats_refresh', 'Refresh'), 'field-label'),
			makeSelect([['none', T('ats_refresh_none', 'None')], ['auto', T('ats_refresh_auto', 'Auto')], ['all', T('ats_refresh_all', 'All')]],
				cfg.refresh || 'none', v => { cfg.refresh = v; }, T('ats_refresh', 'Refresh')));
		const edWrap = node('div');
		edWrap.append(node('label', T('ats_editor', 'Editor'), 'field-label'),
			makeSelect([['plain', T('ats_editor_plain', 'Plain')], ['wizzard', T('ats_editor_wizard', 'Wizard')]],
				cfg.editor || 'plain', v => { cfg.editor = v; }, T('ats_editor', 'Editor')));
		selRow.append(refWrap, edWrap);
		form.append(selRow);

		const actions = node('div', '', 'actions');
		actions.append(button(T('cancel', 'Cancel'), closeDialog), button(T('save', 'Save'), async () => {
			setDialogFeedback(`${T('save', 'Save')} …`, true);
			try {
				const resXml = await xmlRequest('/autotimer/set', {method: 'POST', body: buildSettingsParams(cfg)});
				const {ok, message} = parseSimpleXmlResult(resXml);
				if (!ok) throw Error(message || T('error', 'Error'));
				closeDialog();
				showNotice(message || T('at_saved_state', 'All changes saved'));
			} catch (err) { setDialogFeedback(err.message); }
		}, 'primary'));
		openDialog(T('ats_auto_timer_settings', 'AutoTimer Settings'), form, actions);
	} catch (err) {
		setDialogFeedback(err.message);
	}
}

async function exportBackup() {
	try {
		const xml = await xmlRequest('/autotimer/backup');
		const {ok, message} = parseSimpleXmlResult(xml);
		if (!ok) throw Error(message || T('error', 'Error'));
		window.open('/autotimer/tmp/autotimer_backup.tar', '_blank', 'noopener');
		showNotice(T('at_backup_export', 'Export backup (.tar)'));
	} catch (err) {
		showNotice(err.message, true);
	}
}

function openToolsMenu() {
	const list = node('div', '', 'menu-list');
	const item = (ic, text, fn) => {
		const b = button('', () => { closeDialog(); fn(); });
		b.append(icon(ic), node('span', text));
		list.append(b);
	};
	item('preview', T('at_simulate', 'Simulate'), runSimulate);
	item('refresh', T('reload', 'Reload'), () => guardDirty(() => reload(selectedId)));
	item('settings', T('ats_auto_timer_settings', 'AutoTimer Settings'), openSettingsDialog);
	item('download', T('at_backup_export', 'Export backup (.tar)'), exportBackup);
	item('upload', T('at_backup_restore', 'Restore backup'), () => $('#importFile').click());
	const classicLink = link('', '/#at');
	classicLink.append(icon('open_in_new'), node('span', T('at_classic_view', 'Classic AutoTimer view')));
	list.append(classicLink);
	openDialog(T('at_more_actions', 'More actions'), list);
}

function openEntryMenu() {
	const list = node('div', '', 'menu-list');
	if (!draft.isNew) {
		const dup = button('', () => { closeDialog(); startNew(draft); });
		dup.append(icon('content_copy'), node('span', T('at_duplicate', 'Duplicate')));
		list.append(dup);
	}
	const del = button('', () => { closeDialog(); confirmDelete(); }, 'danger');
	del.append(icon('delete_outline'), node('span', draft.isNew ? T('at_discard', 'Discard') : T('at_del', 'Delete')));
	list.append(del);
	openDialog(draft.name || draft.match || T('at_list', 'AutoTimers'), list);
}

function buildPreviewBox() {
	const pBox = node('div', '', 'preview-box');
	const pHead = node('div', '', 'preview-head');
	const pClose = button('×', () => { ++testSeq; preview = null; renderEditor(); }, 'ghost icon-only');
	pClose.setAttribute('aria-label', T('close', 'Close'));
	const title = preview.loading ? `${T('loading', 'loading')} …` : preview.error ? T('error', 'Error') : `${T('at_preview', 'Preview')}: ${preview.rows.length}`;
	pHead.append(node('span', title), pClose);
	pBox.append(pHead);
	if (preview.error) pBox.append(node('p', preview.error, 'help'));
	else if (!preview.loading && !preview.rows.length) pBox.append(node('p', T('at_no_matches', 'No matches were found in the EPG'), 'help'));
	else for (const r of preview.rows) {
		const row = node('div', '', 'preview-item');
		row.append(node('span', `${r.title}${r.serviceName ? ' · ' + r.serviceName : ''}${r.state ? ' (' + r.state + ')' : ''}`),
			node('small', `${fmtDateTime(r.begin)}–${fmtTime(r.end)}`));
		pBox.append(row);
	}
	return pBox;
}

function buildSearchSection(heading) {
	const sec = node('div');
	sec.append(node('h2', T('at_search_section', 'Search and matching'), 'sec-title'));
	const panel = node('div', '', 'panel');

	const rEnabled = node('div', '', 'row');
	const sEnabled = node('div', '', 'setting');
	sEnabled.append(node('strong', T('at_enabled', 'Enabled')),
		makeSwitch(draft.enabled, T('at_enabled', 'Enabled'), v => { draft.enabled = v; setDirty(true); renderEditor(); }));
	rEnabled.append(sEnabled);

	const rName = node('div', '', 'row');
	const lName = node('label', T('name', 'Name'), 'field-label'); lName.htmlFor = 'atName';
	const iName = node('input'); iName.id = 'atName'; iName.value = draft.name; iName.placeholder = T('at_name_hint', 'Enter a name for this AutoTimer');
	iName.oninput = () => { draft.name = iName.value; heading.textContent = draft.name || draft.match || T('at_new', 'New'); setDirty(true); };
	rName.append(lName, iName);

	const rMatch = node('div', '', 'row');
	const lMatch = node('label', T('at_text_match', 'Match text'), 'field-label'); lMatch.htmlFor = 'atMatch';
	const iMatch = node('input'); iMatch.id = 'atMatch'; iMatch.value = draft.match; iMatch.placeholder = T('at_text_hint', 'Enter the text to find in the EPG');
	iMatch.oninput = () => { draft.match = iMatch.value; setDirty(true); };
	const gMatch = node('div', '', 'grid-2 dependent');
	const cType = node('div'); cType.append(node('label', T('at_search_type', 'Search type'), 'field-label'),
		makeSelect(searchTypeOptions(I18N, CAPS.searchTypes), draft.searchType, v => { draft.searchType = v; setDirty(true); }, T('at_search_type', 'Search type')));
	const cCase = node('div'); cCase.append(node('label', T('at_search_strictness', 'Search strictness'), 'field-label'),
		makeSelect([['insensitive', T('at_case_insensitive', 'case-insensitive')], ['sensitive', T('at_case_sensitive', 'case-sensitive')]],
			draft.searchCase, v => { draft.searchCase = v; setDirty(true); }, T('at_search_strictness', 'Search strictness')));
	gMatch.append(cType, cCase);
	rMatch.append(lMatch, iMatch, gMatch);

	const rType = node('div', '', 'row grid-2');
	const cTimer = node('div'); cTimer.append(node('label', T('at_timer_type', 'Timer type'), 'field-label'),
		makeSelect([['0', T('at_record', 'record')], ['1', T('at_zap', 'zap')], ['2', T('at_record_and_zap', 'Record and zap')]],
			draft.timerType, v => { draft.timerType = v; setDirty(true); }, T('at_timer_type', 'Timer type')));
	const cAlt = node('div', '', 'setting');
	cAlt.append(node('strong', T('at_override_alt', 'Override found with alternative service')),
		makeSwitch(draft.overrideAlternatives, T('at_override_alt', 'Override found with alternative service'), v => { draft.overrideAlternatives = v; setDirty(true); renderEditor(); }));
	rType.append(cTimer, cAlt);

	panel.append(rEnabled, rName, rMatch, rType);
	sec.append(panel);
	return sec;
}

function buildChannelsSection() {
	const sec = node('div');
	sec.append(node('h2', T('at_channels_section', 'Channels and time window'), 'sec-title'));
	const panel = node('div', '', 'panel');

	const rTime = node('div', '', 'row');
	const sTime = node('div', '', 'setting');
	sTime.append(node('strong', T('at_timespan', 'Only match during timespan')),
		makeSwitch(draft.timeSpanEnabled, T('at_timespan', 'Only match during timespan'), v => { draft.timeSpanEnabled = v; setDirty(true); renderEditor(); }));
	rTime.append(sTime);
	if (draft.timeSpanEnabled) {
		const gTime = node('div', '', 'grid-2 dependent');
		const fBox = node('div'), tBox = node('div');
		const iFrom = node('input'); iFrom.type = 'time'; iFrom.value = draft.from; iFrom.setAttribute('aria-label', T('at_timespan_begin', 'Beginning of timespan'));
		iFrom.oninput = () => { draft.from = iFrom.value; setDirty(true); };
		const iTo = node('input'); iTo.type = 'time'; iTo.value = draft.to; iTo.setAttribute('aria-label', T('at_timespan_end', 'End of timespan'));
		iTo.oninput = () => { draft.to = iTo.value; setDirty(true); };
		fBox.append(node('label', T('at_timespan_begin', 'Beginning of timespan'), 'field-label'), iFrom);
		tBox.append(node('label', T('at_timespan_end', 'End of timespan'), 'field-label'), iTo);
		gTime.append(fBox, tBox);
		rTime.append(gTime);
	}

	const rChan = node('div', '', 'row');
	rChan.append(node('div', `${T('channels', 'Channels')} / ${T('bouquets', 'Bouquets')}`, 'field-label'));
	const chips = node('div', '', 'chips');
	if (!draft.services.length && !draft.bouquets.length) chips.append(node('span', T('at_all_channels', 'All channels'), 'badge'));
	for (const s of draft.services) {
		const ch = node('span', '', 'chip');
		const rm = button('×', () => { draft.services = draft.services.filter(x => x.sRef !== s.sRef); setDirty(true); renderEditor(); });
		rm.setAttribute('aria-label', `${T('delete', 'Delete')}: ${s.name}`);
		ch.append(node('span', s.name), rm);
		chips.append(ch);
	}
	for (const b of draft.bouquets) {
		const ch = node('span', '', 'chip');
		const rm = button('×', () => { draft.bouquets = draft.bouquets.filter(x => x.sRef !== b.sRef); setDirty(true); renderEditor(); });
		rm.setAttribute('aria-label', `${T('delete', 'Delete')}: ${b.name}`);
		ch.append(node('span', `${T('bouquets', 'Bouquets')}: ${b.name}`), rm);
		chips.append(ch);
	}
	chips.append(button(`+ ${T('at_choose_channels', 'Choose channels / bouquets')}`, openChannelPicker));
	rChan.append(chips);
	panel.append(rTime, rChan);
	sec.append(panel);
	return sec;
}

function buildRecordingSection() {
	const fold = node('details', '', 'fold');
	fold.open = openRecording;
	fold.ontoggle = () => { openRecording = fold.open; };
	const sum = node('summary');
	const sumL = node('div');
	sumL.append(node('strong', T('at_recording_section', 'Recording and destination')), node('small', summarizeRecording(draft, I18N)));
	const chev = icon('expand_more'); chev.classList.add('chev');
	sum.append(sumL, chev);
	const body = node('div', '', 'fold-body');

	const rDupAe = node('div', '', 'row grid-2');
	const dWrap = node('div'); dWrap.append(node('label', T('at_avoid_dup', 'Require description to be unique'), 'field-label'),
		makeSelect(dupModeOptions(I18N), draft.avoidDuplicateDescription, v => { draft.avoidDuplicateDescription = v; setDirty(true); renderEditor(); }, T('at_avoid_dup', 'Require description to be unique')));
	const aWrap = node('div'); aWrap.append(node('label', T('after_event', 'After event'), 'field-label'),
		makeSelect(afterEventOptions(I18N), draft.afterevent, v => { draft.afterevent = v; setDirty(true); renderEditor(); }, T('after_event', 'After event')));
	rDupAe.append(dWrap, aWrap);
	body.append(rDupAe);

	if (draft.afterevent) {
		const rAeSpan = node('div', '', 'row');
		const sAe = node('div', '', 'setting');
		sAe.append(node('strong', T('at_event_timespan', 'Execute "After event" during timespan')),
			makeSwitch(draft.aftereventTimeSpan, T('at_event_timespan', 'Execute "After event" during timespan'), v => { draft.aftereventTimeSpan = v; setDirty(true); renderEditor(); }));
		rAeSpan.append(sAe);
		if (draft.aftereventTimeSpan) {
			const gAe = node('div', '', 'grid-2 dependent');
			const iAf = node('input'); iAf.type = 'time'; iAf.value = draft.aftereventFrom; iAf.setAttribute('aria-label', T('at_event_timespan_begin', 'Begin of "After event" timespan'));
			iAf.oninput = () => { draft.aftereventFrom = iAf.value; setDirty(true); };
			const iAt = node('input'); iAt.type = 'time'; iAt.value = draft.aftereventTo; iAt.setAttribute('aria-label', T('at_event_timespan_end', 'End of "After event" timespan'));
			iAt.oninput = () => { draft.aftereventTo = iAt.value; setDirty(true); };
			const w1 = node('div'), w2 = node('div');
			w1.append(node('label', T('at_event_timespan_begin', 'Begin'), 'field-label'), iAf);
			w2.append(node('label', T('at_event_timespan_end', 'End'), 'field-label'), iAt);
			gAe.append(w1, w2);
			rAeSpan.append(gAe);
		}
		body.append(rAeSpan);
	}

	const rLoc = node('div', '', 'row');
	const sLoc = node('div', '', 'setting');
	sLoc.append(node('strong', T('at_location', 'Use a custom location')), makeSwitch(draft.locationEnabled, T('at_location', 'Use a custom location'), v => {
		draft.locationEnabled = v;
		if (v && !draft.location) draft.location = locations[0] || '/media/hdd/movie/';
		setDirty(true); renderEditor();
	}));
	rLoc.append(sLoc);
	if (draft.locationEnabled) {
		const locOpts = [...new Set([...locations, draft.location].filter(Boolean))].map(p => [p, p]);
		const dep = node('div', '', 'dependent');
		const locSel = makeSelect(locOpts.length ? locOpts : [['/media/hdd/movie/', '/media/hdd/movie/']], draft.location, v => { draft.location = v; setDirty(true); }, T('at_location', 'Use a custom location'));
		locSel.id = 'atLocationSelect';
		dep.append(locSel);
		rLoc.append(dep);
	}
	body.append(rLoc);

	const rTags = node('div', '', 'row');
	rTags.append(node('div', T('at_tags', 'Tags'), 'field-label'));
	const tChips = node('div', '', 'chips');
	for (const tg of draft.tags) {
		const ch = node('span', '', 'chip');
		const rm = button('×', () => { draft.tags = draft.tags.filter(x => x !== tg); setDirty(true); renderEditor(); });
		rm.setAttribute('aria-label', `${T('delete', 'Delete')}: ${tg}`);
		ch.append(node('span', tg), rm);
		tChips.append(ch);
	}
	const addTagWrap = node('div', '', 'grid-2 dependent');
	const tagOpts = [['', T('at_select_tags', 'select tags')], ...allTags.filter(t => !draft.tags.includes(t)).map(t => [t, t])];
	const tagSel = makeSelect(tagOpts, '', v => {
		if (v && !draft.tags.includes(v)) { draft.tags.push(v); setDirty(true); renderEditor(); }
	}, T('at_select_tags', 'select tags'));
	tagSel.id = 'atTagSelect';
	const tagInp = node('input'); tagInp.placeholder = T('at_new_tag_hint', 'New tag + Enter'); tagInp.setAttribute('aria-label', T('at_new_tag_hint', 'New tag + Enter'));
	tagInp.onkeydown = e => {
		if (e.key === 'Enter' && tagInp.value.trim()) {
			e.preventDefault();
			const v = tagInp.value.trim();
			if (!draft.tags.includes(v)) draft.tags.push(v);
			setDirty(true); renderEditor();
		}
	};
	addTagWrap.append(tagSel, tagInp);
	rTags.append(tChips, addTagWrap);
	body.append(rTags);

	fold.append(sum, body);
	return fold;
}

function buildAdvancedSection() {
	const fold = node('details', '', 'fold');
	fold.open = openAdvanced;
	fold.ontoggle = () => { openAdvanced = fold.open; };
	const sum = node('summary');
	const sumL = node('div');
	sumL.append(node('strong', T('at_advanced_section', 'Advanced and filters')), node('small', summarizeAdvanced(draft, I18N)));
	const chev = icon('expand_more'); chev.classList.add('chev');
	sum.append(sumL, chev);
	const body = node('div', '', 'fold-body');

	const rOff = node('div', '', 'row');
	const sOff = node('div', '', 'setting');
	sOff.append(node('strong', T('at_timer_offset', 'Custom offset')), makeSwitch(draft.timerOffsetEnabled, T('at_timer_offset', 'Custom offset'), v => { draft.timerOffsetEnabled = v; setDirty(true); renderEditor(); }));
	rOff.append(sOff);
	if (draft.timerOffsetEnabled) {
		const gOff = node('div', '', 'grid-2 dependent');
		const iOb = node('input'); iOb.type = 'number'; iOb.min = '0'; iOb.value = draft.offsetBefore; iOb.setAttribute('aria-label', T('at_timer_offset_before', 'Offset before recording (mins)'));
		iOb.oninput = () => { draft.offsetBefore = iOb.value; setDirty(true); };
		const iOa = node('input'); iOa.type = 'number'; iOa.min = '0'; iOa.value = draft.offsetAfter; iOa.setAttribute('aria-label', T('at_timer_offset_after', 'Offset after recording (mins)'));
		iOa.oninput = () => { draft.offsetAfter = iOa.value; setDirty(true); };
		const obW = node('div'), oaW = node('div');
		obW.append(node('label', T('at_timer_offset_before', 'Offset before recording (mins)'), 'field-label'), iOb);
		oaW.append(node('label', T('at_timer_offset_after', 'Offset after recording (mins)'), 'field-label'), iOa);
		gOff.append(obW, oaW);
		rOff.append(gOff);
	}
	body.append(rOff);

	const rDur = node('div', '', 'row');
	const sDur = node('div', '', 'setting');
	sDur.append(node('strong', T('at_max_duration', 'Set maximum duration')), makeSwitch(draft.maxDurationEnabled, T('at_max_duration', 'Set maximum duration'), v => { draft.maxDurationEnabled = v; setDirty(true); renderEditor(); }));
	rDur.append(sDur);
	if (draft.maxDurationEnabled) {
		const dBox = node('div', '', 'dependent');
		const iDur = node('input'); iDur.type = 'number'; iDur.min = '0'; iDur.max = '999'; iDur.value = draft.maxDuration;
		iDur.setAttribute('aria-label', `${T('at_max_duration', 'Set maximum duration')} ${T('at_in_minutes', '(in minutes)')}`);
		iDur.oninput = () => { draft.maxDuration = iDur.value; setDirty(true); };
		dBox.append(node('label', `${T('at_max_duration', 'Set maximum duration')} ${T('at_in_minutes', '(in minutes)')}`, 'field-label'), iDur);
		rDur.append(dBox);
	}
	body.append(rDur);

	const rDate = node('div', '', 'row');
	const sDate = node('div', '', 'setting');
	sDate.append(node('strong', T('at_datespan', 'Only match between dates')), makeSwitch(draft.timeFrameEnabled, T('at_datespan', 'Only match between dates'), v => { draft.timeFrameEnabled = v; setDirty(true); renderEditor(); }));
	rDate.append(sDate);
	if (draft.timeFrameEnabled) {
		const gDate = node('div', '', 'grid-2 dependent');
		const iAfter = node('input'); iAfter.type = 'date'; iAfter.value = draft.afterDate; iAfter.setAttribute('aria-label', T('at_datespan_from', 'From date'));
		iAfter.oninput = () => { draft.afterDate = iAfter.value; setDirty(true); };
		const wAfter = node('div'); wAfter.append(node('label', T('at_datespan_from', 'From date'), 'field-label'), iAfter);
		const wBefore = node('div');
		const sEnd = node('div', '', 'setting');
		sEnd.append(node('span', T('at_datespan_to', 'To date'), 'field-label'), makeSwitch(draft.beforeDateEnabled, T('at_datespan_to', 'To date'), v => { draft.beforeDateEnabled = v; setDirty(true); renderEditor(); }));
		wBefore.append(sEnd);
		if (draft.beforeDateEnabled) {
			const iBefore = node('input'); iBefore.type = 'date'; iBefore.value = draft.beforeDate; iBefore.setAttribute('aria-label', T('at_datespan_to', 'To date'));
			iBefore.oninput = () => { draft.beforeDate = iBefore.value; setDirty(true); };
			wBefore.append(iBefore);
		}
		gDate.append(wAfter, wBefore);
		rDate.append(gDate);
	}
	body.append(rDate);

	const rCnt = node('div', '', 'row grid-2');
	const cntW = node('div');
	const lCnt = node('label', T('at_max_counter', 'Record a maximum of # times'), 'field-label'); lCnt.htmlFor = 'atCounter';
	const iCnt = node('input'); iCnt.id = 'atCounter'; iCnt.type = 'number'; iCnt.min = '0'; iCnt.max = '99'; iCnt.value = draft.counter;
	iCnt.oninput = () => {
		draft.counter = iCnt.value;
		setDirty(true);
		const meta = sumL.querySelector('small');
		if (meta) meta.textContent = summarizeAdvanced(draft, I18N);
	};
	cntW.append(lCnt, iCnt);
	const rstW = node('div');
	rstW.append(node('label', T('at_reset_count', 'Reset count'), 'field-label'),
		makeSelect([['', T('at_never', 'Never')], ['%m', T('at_monthly', 'Monthly')], ['%W', T('at_weekly_mon', 'Weekly (Monday)')], ['%U', T('at_weekly_sun', 'Weekly (Sunday)')]],
			draft.counterFormat, v => { draft.counterFormat = v; setDirty(true); }, T('at_reset_count', 'Reset count')));
	rCnt.append(cntW, rstW);
	body.append(rCnt);

	const rFilt = node('div', '', 'row');
	const fHead = node('div', '', 'setting');
	fHead.append(node('strong', T('at_filter', 'Enable filtering')), button(`+ ${T('at_add_filters', 'Add filters')}`, () => {
		draft.filters.push({type: 'exclude', where: 'title', value: ''});
		setDirty(true); renderEditor();
	}));
	rFilt.append(fHead);
	if (!draft.filters.length) rFilt.append(node('p', T('at_filters_empty', 'No text or weekday filters configured.'), 'help'));
	const dOpts = dayOptions(I18N), fOpts = filterFieldOptions(I18N);
	draft.filters.forEach((f, idx) => {
		const fr = node('div', '', 'filter-row');
		const sKind = makeSelect([['include', T('at_filter_include', 'Include when')], ['exclude', T('at_filter_exclude', 'Exclude when')]],
			f.type, v => { f.type = v; setDirty(true); }, T('at_filter', 'Enable filtering'));
		const sWhere = makeSelect(fOpts, f.where, v => {
			f.where = v;
			if (v === 'dayofweek' && !dOpts.some(([d]) => d === f.value)) f.value = '0';
			setDirty(true); renderEditor();
		}, T('at_search_type', 'Search type'));
		let valCtrl;
		if (f.where === 'dayofweek') {
			valCtrl = makeSelect(dOpts, f.value || '0', v => { f.value = v; setDirty(true); }, T('at_filter_day', 'on weekday'));
		} else {
			valCtrl = node('input'); valCtrl.value = f.value; valCtrl.placeholder = T('at_text_match', 'Match text');
			valCtrl.setAttribute('aria-label', T('at_text_match', 'Match text'));
			valCtrl.oninput = () => { f.value = valCtrl.value; setDirty(true); };
		}
		const delBtn = button('×', () => { draft.filters.splice(idx, 1); setDirty(true); renderEditor(); }, 'ghost danger icon-only');
		delBtn.setAttribute('aria-label', T('at_remove_filter', 'Remove filter'));
		fr.append(sKind, sWhere, valCtrl, delBtn);
		rFilt.append(fr);
	});
	body.append(rFilt);

	if (CAPS.hasVPS || draft.vps || CAPS.hasSeriesPlugin || draft.seriesLabeling) {
		const rVps = node('div', '', 'row');
		if (CAPS.hasVPS || draft.vps) {
			const sVps = node('div', '', 'setting');
			sVps.append(node('strong', T('at_vps', 'Use VPS')), makeSwitch(draft.vps, T('at_vps', 'Use VPS'), v => { draft.vps = v; setDirty(true); renderEditor(); }));
			rVps.append(sVps);
			if (draft.vps) {
				const sSafe = node('div', '', 'setting dependent');
				sSafe.append(node('span', T('at_vps_safe', 'VPS safe mode')), makeSwitch(draft.vpsSafeMode, T('at_vps_safe', 'VPS safe mode'), v => { draft.vpsSafeMode = v; setDirty(true); renderEditor(); }));
				rVps.append(sSafe);
			}
		}
		if (CAPS.hasSeriesPlugin || draft.seriesLabeling) {
			const sSer = node('div', '', `setting${CAPS.hasVPS || draft.vps ? ' dependent' : ''}`);
			sSer.append(node('strong', T('at_label_series', 'Label series')), makeSwitch(draft.seriesLabeling, T('at_label_series', 'Label series'), v => { draft.seriesLabeling = v; setDirty(true); renderEditor(); }));
			rVps.append(sSer);
		}
		body.append(rVps);
	}

	fold.append(sum, body);
	return fold;
}

function renderEditor() {
	if (!draft) {
		editorEl.replaceChildren(node('p', T('at_no_autotimers', 'No AutoTimers configured.'), 'empty-state'));
		return;
	}
	const frag = document.createDocumentFragment();
	const head = node('div', '', 'ed-head');
	const left = node('div');
	const heading = node('h1', draft.isNew ? (draft.name || T('at_new', 'New')) : (draft.name || draft.match || '(Unnamed)'));
	const badges = node('div', '', 'ed-badges');
	badges.append(node('span', draft.enabled ? T('at_active', 'Active') : T('at_paused', 'Paused'), `badge${draft.enabled ? ' ok' : ''}`));
	if (draft.isNew) badges.append(node('span', T('at_new', 'New'), 'badge'));
	left.append(heading, badges);
	const edActions = node('div', '', 'ed-actions');
	if (CAPS.hasTest) {
		const testBtn = button('', testCurrent);
		testBtn.disabled = draft.isNew;
		testBtn.append(icon('play_arrow'), node('span', T('at_preview', 'Preview')));
		edActions.append(testBtn);
	}
	const moreBtn = button('', openEntryMenu, 'icon-only');
	moreBtn.setAttribute('aria-label', T('at_more_actions', 'More actions'));
	moreBtn.append(icon('more_horiz'));
	edActions.append(moreBtn);
	head.append(left, edActions);
	frag.append(head);

	if (preview) frag.append(buildPreviewBox());
	frag.append(buildSearchSection(heading), buildChannelsSection(), buildRecordingSection(), buildAdvancedSection());

	const bar = node('div', '', 'save-bar');
	const note = node('span', dirty ? T('at_unsaved', 'Unsaved changes') : T('at_saved_state', 'All changes saved'), `dirty-note${dirty ? ' changed' : ''}`);
	const sActs = node('div', '', 'save-actions');
	const discard = button(T('at_discard', 'Discard'), () => {
		if (draft.isNew) {
			draft = timers[0] ? clone(timers[0]) : null;
			selectedId = draft?.id || null;
		} else {
			const orig = timers.find(t => t.id === selectedId);
			draft = orig ? clone(orig) : null;
		}
		dirty = false;
		renderList();
		renderEditor();
	}, 'ghost');
	discard.id = 'discardBtn';
	discard.hidden = !dirty;
	const saveBtn = button(T('at_save', 'Save'), saveDraft, 'primary');
	saveBtn.id = 'saveBtn';
	sActs.append(discard, saveBtn);
	bar.append(note, sActs);
	frag.append(bar);

	editorEl.replaceChildren(frag);
}

function syncAuxSelects() {
	const locSel = editorEl.querySelector('#atLocationSelect');
	if (locSel && draft) {
		const opts = [...new Set([...locations, draft.location].filter(Boolean))];
		if (opts.length) {
			locSel.replaceChildren(...opts.map(p => new Option(p, p)));
			locSel.value = draft.location || opts[0];
		}
	}
	const tagSel = editorEl.querySelector('#atTagSelect');
	if (tagSel && draft) {
		const opts = [['', T('at_select_tags', 'select tags')], ...allTags.filter(t => !draft.tags.includes(t)).map(t => [t, t])];
		tagSel.replaceChildren(...opts.map(([v, l]) => new Option(l, v)));
		tagSel.value = '';
	}
	if (activePickerRefresh && $('dialog').open) activePickerRefresh();
}

async function loadAuxiliary(signal) {
	const svcParams = {nolastscanned: 1, removenamefromsref: 1};
	if (CAPS.showIptv === false) svcParams.noiptv = 1;
	const [locData, tagsData, tvData, radioData] = await Promise.all([
		apiJson('/api/getlocations', {}, signal).catch(() => ({locations: []})),
		apiJson('/api/gettags', {}, signal).catch(() => ({tags: []})),
		apiJson('/api/getallservices', svcParams, signal).catch(() => ({services: []})),
		apiJson('/api/getallservices', {...svcParams, type: 'radio'}, signal).catch(() => ({services: []}))
	]);
	if (signal.aborted) return;
	locations = Array.isArray(locData.locations) ? locData.locations.filter(p => p?.startsWith('/')) : [];
	allTags = Array.isArray(tagsData.tags) ? tagsData.tags : [];
	const bqMap = new Map(), chMap = new Map();
	for (const bq of [...(tvData.services || []), ...(radioData.services || [])]) {
		if (bq.servicereference && bq.servicename) bqMap.set(bq.servicereference, {sRef: bq.servicereference, name: bq.servicename});
		for (const svc of bq.subservices || []) {
			if (svc.servicereference && svc.servicename && !svc.servicereference.startsWith('1:64:')) {
				const sRef = canonicalServiceRef(svc.servicereference);
				chMap.set(sRef, {sRef, name: svc.servicename});
			}
		}
	}
	allBouquets = [...bqMap.values()];
	allChannels = [...chMap.values()];
	auxLoaded = true;
	syncAuxSelects();
}

async function reload(preferId = null, preferName = null) {
	loadCtrl?.abort();
	const {signal} = loadCtrl = new AbortController();
	$('#parseBtn').disabled = $('#addBtn').disabled = true;
	listEl.replaceChildren(node('p', `${T('loading', 'loading')} …`, 'empty-state'));
	try {
		const xml = await xmlRequest('/autotimer', {signal});
		if (signal.aborted) return;
		const parsed = parseAutoTimersXml(xml, locale);
		if (parsed.error) throw Error(parsed.error);
		timers = parsed.timers;
		$('#parseBtn').disabled = $('#addBtn').disabled = false;
		let pick = preferId && timers.find(t => t.id === preferId);
		if (!pick && preferName) pick = timers.find(t => t.name === preferName);
		if (!pick) pick = timers[0] || null;
		selectedId = pick?.id || null;
		draft = pick ? clone(pick) : null;
		dirty = false;
		++testSeq;
		preview = null;
		renderList();
		renderEditor();
	} catch (err) {
		if (signal.aborted) return;
		listEl.replaceChildren(node('p', err.message || T('error', 'Error'), 'empty-state'),
			button(T('reload', 'Reload'), () => reload(preferId)));
		editorEl.replaceChildren(node('p', err.message || T('error', 'Error'), 'empty-state'), link(T('at_classic_view', 'Classic AutoTimer view'), '/#at'));
	}
}

$('#search').oninput = renderList;
$('#filterAll').onclick = () => { filterMode = 'all'; renderList(); };
$('#filterActive').onclick = () => { filterMode = 'active'; renderList(); };
$('#filterPaused').onclick = () => { filterMode = 'paused'; renderList(); };
$('#addBtn').onclick = () => startNew();
$('#parseBtn').onclick = runParse;
$('#menuBtn').onclick = openToolsMenu;

$('#importFile').onchange = () => {
	const file = $('#importFile').files[0];
	$('#importFile').value = '';
	if (!file) return;
	confirmAction(T('at_restore_confirm', 'Restore AutoTimer backup?'), file.name, T('at_backup_restore', 'Restore backup'), async () => {
		const fd = new FormData();
		fd.append('rfile', file);
		const upRes = await fetch('/autotimer/uploadfile', {method: 'POST', body: fd});
		if (!upRes.ok) throw Error(`HTTP ${upRes.status}`);
		const upJson = await upRes.json();
		if (!upJson?.Result?.[0]) throw Error(upJson?.Result?.[1] || T('error', 'Error'));
		const rXml = await xmlRequest('/autotimer/restore');
		const {ok, message} = parseSimpleXmlResult(rXml);
		if (!ok) throw Error(message || T('error', 'Error'));
		await reload();
		showNotice(message || T('at_backup_restore', 'Restore backup'));
	});
};

window.addEventListener('keydown', e => {
	if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && draft && !$('dialog').open) {
		e.preventDefault();
		saveDraft();
	}
});

const auxCtrl = new AbortController();
reload();
loadAuxiliary(auxCtrl.signal);
