const FILTER_KEYS = ['title', 'shortdescription', 'description', 'dayofweek', '!title', '!shortdescription', '!description', '!dayofweek'];
const OPEN_END_UNIX = Math.floor(new Date(2038, 0, 1, 0, 0, 0).getTime() / 1000);

export function searchTypeOptions(t = {}, allowed = null) {
	const known = [
		['partial', t.at_partial_match || 'partial title match'],
		['exact', t.at_exact_match || 'exact title match'],
		['start', t.at_start_match || 'title starts with'],
		['end', t.at_end_match || 'title ends with'],
		['description', t.at_description_match || 'description match'],
		['shortdesc', t.at_shortdesc_match || 'short description match'],
		['title_shortdesc', t.at_title_shortdesc_match || 'title or short description match'],
		['full', t.at_full_match || 'title or description match'],
		['favoritedesc', t.at_favoritedesc_match || 'favourite desc match'],
		['regex', t.at_regex_match || 'regex match (experimental)']
	];
	if (!Array.isArray(allowed) || !allowed.length) return known;
	const byKey = new Map(known);
	return allowed.map(key => [key, byKey.get(key) || t[`at_${key}_match`] || key]);
}

export function dupModeOptions(t = {}) {
	return [
		['0', t.at_avoid_dup_no || 'No'],
		['1', t.at_avoid_dup_same_service || 'On same service'],
		['2', t.at_avoid_dup_any_service || 'On any service'],
		['3', t.at_avoid_dup_any_service_rec || 'Any service/recording']
	];
}

export function afterEventOptions(t = {}) {
	return [
		['', t.at_after_event_standard || 'standard'],
		['none', t.at_after_event_nothing || 'do nothing'],
		['standby', t.at_after_event_standby || 'go to standby'],
		['shutdown', t.at_after_event_deepstandby || 'go to deep standby'],
		['auto', t.at_after_event_auto || 'auto']
	];
}

export function filterFieldOptions(t = {}) {
	return [
		['title', t.at_filter_title || 'title contains'],
		['shortdescription', t.at_filter_short_desc || 'short description contains'],
		['description', t.at_filter_desc || 'description contains'],
		['dayofweek', t.at_filter_day || 'on weekday']
	];
}

export function dayOptions(t = {}) {
	return [
		['0', t.monday || 'Monday'],
		['1', t.tuesday || 'Tuesday'],
		['2', t.wednesday || 'Wednesday'],
		['3', t.thursday || 'Thursday'],
		['4', t.friday || 'Friday'],
		['5', t.saturday || 'Saturday'],
		['6', t.sunday || 'Sunday'],
		['weekday', t.at_filter_weekday || 'weekday'],
		['weekend', t.at_filter_weekend || 'weekend']
	];
}

export function isBouquet(ref) {
	return Boolean(ref && ref.includes('FROM BOUQUET') && !ref.startsWith('1:134:1'));
}

export function canonicalServiceRef(ref) {
	const value = String(ref || '').trim();
	if (value.startsWith('1:0:') && value.includes('::')) return value.slice(0, value.indexOf('::') + 1);
	return value;
}

export function decodeXml(text = '') {
	return String(text).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, key) => {
		if (key === 'amp') return '&';
		if (key === 'lt') return '<';
		if (key === 'gt') return '>';
		if (key === 'quot') return '"';
		if (key === 'apos') return "'";
		const code = key[1] === 'x' || key[1] === 'X' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
		return Number.isFinite(code) && code >= 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : m;
	});
}

function parseAttrs(raw) {
	const attrs = {};
	for (const m of raw.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
		attrs[m[1]] = decodeXml(m[2] ?? m[3] ?? '');
	}
	return attrs;
}

function stripNoise(xml) {
	return String(xml || '')
		.replace(/<\?[\s\S]*?\?>/g, '')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
}

function findElements(xml, tag) {
	const out = [];
	const re = new RegExp(`<${tag}((?:\\s+(?:[^/>"']|"[^"]*"|'[^']*')*)?)\\s*(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g');
	for (const m of xml.matchAll(re)) {
		out.push({attrs: parseAttrs(m[1] || ''), inner: m[2] ?? ''});
	}
	return out;
}

function textOf(xml, tag) {
	const hit = findElements(xml, tag)[0];
	return hit ? decodeXml(hit.inner).trim() : '';
}

export function formatLocalDate(unixSeconds) {
	const sec = Number(unixSeconds);
	if (!Number.isFinite(sec) || sec <= 0) return '';
	const d = new Date(sec * 1000);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseLocalDate(isoDate) {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
	if (!m) return null;
	const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
	return Math.floor(d.getTime() / 1000);
}

export function defaultAutoTimer() {
	return {
		id: '', isNew: true, enabled: true, name: '', match: '',
		searchType: 'partial', searchCase: 'insensitive', timerType: '0',
		overrideAlternatives: true, setEndtime: false,
		timeSpanEnabled: false, from: '20:00', to: '23:15',
		timeFrameEnabled: false, afterDate: formatLocalDate(Date.now() / 1000),
		beforeDateEnabled: false, beforeDate: formatLocalDate(Date.now() / 1000 + 7 * 86400),
		timerOffsetEnabled: false, offsetBefore: '5', offsetAfter: '5',
		maxDurationEnabled: false, maxDuration: '70',
		afterevent: '', aftereventTimeSpan: false, aftereventFrom: '20:15', aftereventTo: '23:15',
		counter: '0', left: '0', counterFormat: '',
		avoidDuplicateDescription: '0',
		locationEnabled: false, location: '',
		tags: [], services: [], bouquets: [], filters: [],
		vps: false, vpsSafeMode: true, seriesLabeling: false
	};
}

export function parseSimpleXmlResult(xmlText) {
	const clean = stripNoise(xmlText);
	const rawState = textOf(clean, 'e2state').toLowerCase();
	const message = textOf(clean, 'e2statetext');
	return {ok: rawState === 'true' || rawState === '1', message};
}

function parseTimerDates(at, attrs) {
	if (!attrs.after && !attrs.before) return;
	const afterUnix = Number(attrs.after);
	const beforeUnix = Number(attrs.before);
	const hasAfter = Number.isFinite(afterUnix) && afterUnix > 0;
	const hasBefore = Number.isFinite(beforeUnix) && beforeUnix > 0;
	if (!hasAfter && !hasBefore) return;
	at.timeFrameEnabled = true;
	const fallbackAfter = hasBefore ? Math.min(Date.now() / 1000, beforeUnix) : Date.now() / 1000;
	at.afterDate = hasAfter ? formatLocalDate(afterUnix) : formatLocalDate(fallbackAfter);
	at.beforeDateEnabled = hasBefore && beforeUnix < OPEN_END_UNIX;
	at.beforeDate = at.beforeDateEnabled ? formatLocalDate(beforeUnix) : formatLocalDate((hasAfter ? afterUnix : fallbackAfter) + 7 * 86400);
}

function parseTimerChildren(at, inner) {
	const ae = findElements(inner, 'afterevent')[0];
	if (ae) {
		const val = decodeXml(ae.inner).trim();
		if (val) {
			at.afterevent = val === 'deepstandby' ? 'shutdown' : val === 'nothing' ? 'none' : val;
			if (ae.attrs.from && ae.attrs.to) {
				at.aftereventTimeSpan = true;
				at.aftereventFrom = ae.attrs.from;
				at.aftereventTo = ae.attrs.to;
			}
		}
	}
	for (const svc of findElements(inner, 'e2service')) {
		const sRef = canonicalServiceRef(textOf(svc.inner, 'e2servicereference'));
		const name = textOf(svc.inner, 'e2servicename') || sRef;
		if (!sRef) continue;
		if (isBouquet(sRef)) at.bouquets.push({sRef, name});
		else at.services.push({sRef, name});
	}
	const tagSet = new Set();
	const explicitTags = findElements(inner, 'e2tag');
	if (explicitTags.length) {
		for (const el of explicitTags) {
			const v = decodeXml(el.inner).trim();
			if (v) tagSet.add(v);
		}
	} else {
		for (const el of findElements(inner, 'e2tags')) {
			for (const part of decodeXml(el.inner).trim().split(/\s+/)) {
				if (part) tagSet.add(part);
			}
		}
	}
	at.tags = [...tagSet];
	for (const kind of ['include', 'exclude']) {
		for (const el of findElements(inner, kind)) {
			const where = el.attrs.where || 'title';
			const value = decodeXml(el.inner).trim();
			if (value) at.filters.push({type: kind, where, value});
		}
	}
}

export function parseAutoTimersXml(xmlText, locale) {
	const clean = stripNoise(xmlText);
	if (textOf(clean, 'e2state').toLowerCase() === 'false') {
		return {timers: [], error: textOf(clean, 'e2statetext') || 'AutoTimer not available.'};
	}
	const timers = findElements(clean, 'timer').map(({attrs, inner}) => {
		const at = defaultAutoTimer();
		at.isNew = false;
		at.id = attrs.id || '';
		at.enabled = attrs.enabled === 'yes' || attrs.enabled === '1';
		at.name = attrs.name || '';
		at.match = attrs.match || '';
		at.searchType = attrs.searchType || 'partial';
		at.searchCase = attrs.searchCase || 'insensitive';
		const az = attrs.always_zap === '1' || attrs.always_zap === 'yes';
		const jp = attrs.justplay === '1' || attrs.justplay === 'yes';
		at.timerType = az ? '2' : jp ? '1' : '0';
		at.overrideAlternatives = attrs.overrideAlternatives === '1' || attrs.overrideAlternatives === 'yes';
		at.setEndtime = attrs.setEndtime === '1' || attrs.setEndtime === 'yes';
		if (attrs.from && attrs.to) {
			at.timeSpanEnabled = true;
			at.from = attrs.from;
			at.to = attrs.to;
		}
		parseTimerDates(at, attrs);
		if (attrs.offset) {
			const parts = attrs.offset.split(',');
			at.timerOffsetEnabled = true;
			at.offsetBefore = parts[0] ?? '5';
			at.offsetAfter = parts[1] ?? parts[0] ?? '5';
		}
		if (attrs.maxduration) {
			at.maxDurationEnabled = true;
			at.maxDuration = attrs.maxduration;
		}
		at.avoidDuplicateDescription = attrs.avoidDuplicateDescription || '0';
		if (attrs.location) {
			at.locationEnabled = true;
			at.location = attrs.location;
		}
		at.counter = attrs.counter || '0';
		at.left = attrs.left || '0';
		at.counterFormat = attrs.counterFormat || '';
		at.vps = attrs.vps_enabled === 'yes' || attrs.vps_enabled === '1';
		at.vpsSafeMode = !(attrs.vps_overwrite === 'yes' || attrs.vps_overwrite === '1');
		at.seriesLabeling = attrs.series_labeling === 'yes' || attrs.series_labeling === '1';
		parseTimerChildren(at, inner);
		return at;
	});
	timers.sort((a, b) => a.name.localeCompare(b.name, locale, {sensitivity: 'base'}));
	return {timers, error: ''};
}

export function buildEditParams(at) {
	const match = String(at.match || '').trim();
	const name = String(at.name || '').trim() || match;
	if (!match) throw Error('Please enter match text.');
	const params = new URLSearchParams();
	params.set('match', match);
	params.set('name', name);
	params.set('enabled', at.enabled ? '1' : '0');
	if (at.timerType === '2') {
		params.set('justplay', '0');
		params.set('always_zap', '1');
	} else {
		params.set('justplay', at.timerType === '1' ? '1' : '0');
		params.set('always_zap', '0');
	}
	params.set('setEndtime', at.setEndtime ? '1' : '0');
	params.set('searchCase', at.searchCase === 'sensitive' ? 'sensitive' : 'insensitive');
	params.set('overrideAlternatives', at.overrideAlternatives ? '1' : '0');
	params.set('avoidDuplicateDescription', String(at.avoidDuplicateDescription || '0'));
	params.set('location', at.locationEnabled && at.location ? at.location : '');
	params.set('searchType', at.searchType || 'partial');
	params.set('maxduration', at.maxDurationEnabled && /^\d+$/.test(String(at.maxDuration)) ? String(at.maxDuration) : '');
	if (Number(at.counter) > 0) {
		params.set('counter', String(Number(at.counter)));
		params.set('counterFormat', at.counterFormat || '');
	} else {
		params.set('counter', '0');
		params.set('counterFormat', '');
	}
	if (at.timerOffsetEnabled && /^\d+$/.test(String(at.offsetBefore)) && /^\d+$/.test(String(at.offsetAfter))) {
		params.set('offset', `${Number(at.offsetBefore)},${Number(at.offsetAfter)}`);
	} else {
		params.set('offset', '');
	}
	if (at.timeSpanEnabled) {
		if (!/^\d{1,2}:\d{2}$/.test(at.from) || !/^\d{1,2}:\d{2}$/.test(at.to)) {
			throw Error('Please enter valid times (HH:MM) for the timespan.');
		}
		params.set('timespanFrom', at.from);
		params.set('timespanTo', at.to);
	} else {
		params.set('timespanFrom', '');
		params.set('timespanTo', '');
	}
	if (at.timeFrameEnabled) {
		const after = parseLocalDate(at.afterDate);
		const before = at.beforeDateEnabled ? parseLocalDate(at.beforeDate) : OPEN_END_UNIX;
		if (!after || !before) throw Error('Please choose a valid date range.');
		if (before < after) throw Error('End date cannot be earlier than start date.');
		params.set('after', String(after));
		params.set('before', String(before));
	} else {
		params.set('before', '');
		params.set('after', '');
	}
	const tags = (at.tags || []).map(t => t.trim()).filter(Boolean);
	if (tags.length) for (const t of tags) params.append('tag', t);
	else params.set('tag', '');

	params.set('services', (at.services || []).map(s => s.sRef).filter(Boolean).join(','));
	params.set('bouquets', (at.bouquets || []).map(b => b.sRef).filter(Boolean).join(','));

	const grouped = new Map(FILTER_KEYS.map(k => [k, []]));
	for (const f of at.filters || []) {
		const val = String(f.value || '').trim();
		if (!val) continue;
		const key = (f.type === 'exclude' ? '!' : '') + f.where;
		if (grouped.has(key)) grouped.get(key).push(val);
	}
	for (const [key, values] of grouped) {
		if (values.length) for (const val of values) params.append(key, val);
		else params.append(key, '');
	}

	params.set('vps_enabled', at.vps ? '1' : '0');
	params.set('vps_overwrite', at.vps && !at.vpsSafeMode ? '1' : '0');
	params.set('series_labeling', at.seriesLabeling ? '1' : '0');

	const aeMap = {'': 'default', none: 'nothing', shutdown: 'deepstandby', standby: 'standby', auto: 'auto'};
	const ae = aeMap[at.afterevent || ''] || 'default';
	params.set('afterevent', ae);
	if (ae !== 'default' && at.aftereventTimeSpan && at.aftereventFrom && at.aftereventTo) {
		params.set('aftereventFrom', at.aftereventFrom);
		params.set('aftereventTo', at.aftereventTo);
	} else {
		params.set('aftereventFrom', '');
		params.set('aftereventTo', '');
	}
	if (!at.isNew && at.id !== '') params.set('id', String(at.id));
	return params;
}

export function parsePreviewXml(xmlText) {
	const clean = stripNoise(xmlText);
	const rows = [...findElements(clean, 'e2simulatedtimer'), ...findElements(clean, 'e2testtimer')];
	if (!rows.length && textOf(clean, 'e2state').toLowerCase() === 'false') {
		throw Error(textOf(clean, 'e2statetext') || 'Failed to load preview.');
	}
	return rows.map(({inner}) => ({
		state: textOf(inner, 'e2state'),
		message: textOf(inner, 'e2message'),
		autotimerName: textOf(inner, 'e2autotimername'),
		title: textOf(inner, 'e2name'),
		serviceName: textOf(inner, 'e2servicename'),
		begin: Number(textOf(inner, 'e2timebegin')) || 0,
		end: Number(textOf(inner, 'e2timeend')) || 0
	}));
}

export function parseSettingsXml(xmlText) {
	const clean = stripNoise(xmlText);
	const settings = findElements(clean, 'e2setting');
	if (!settings.length && textOf(clean, 'e2state').toLowerCase() === 'false') {
		throw Error(textOf(clean, 'e2statetext') || 'Failed to load settings.');
	}
	const out = {};
	for (const {inner} of settings) {
		const name = textOf(inner, 'e2settingname');
		const value = textOf(inner, 'e2settingvalue');
		if (!name.startsWith('config.plugins.autotimer.')) continue;
		const key = name.slice('config.plugins.autotimer.'.length);
		out[key] = value === 'True' ? true : value === 'False' ? false : value;
	}
	return out;
}

export function buildSettingsParams(settings) {
	const boolKeys = [
		'autopoll', 'try_guessing', 'disabled_on_conflict', 'addsimilar_on_conflict',
		'show_in_extensionsmenu', 'fastscan', 'notifconflict', 'notifsimilar',
		'add_autotimer_to_tags', 'add_name_to_tags'
	];
	const params = new URLSearchParams();
	for (const k of boolKeys) params.set(k, settings[k] ? 'true' : '');
	params.set('interval', String(settings.interval ?? '3'));
	params.set('maxdaysinfuture', String(settings.maxdaysinfuture ?? '0'));
	params.set('refresh', String(settings.refresh ?? 'none'));
	params.set('editor', String(settings.editor ?? 'plain'));
	return params;
}

export function summarizeAutoTimer(at, t = {}) {
	const parts = [];
	const targets = [...(at.services || []), ...(at.bouquets || [])].map(s => s.name);
	if (targets.length === 1) parts.push(targets[0]);
	else if (targets.length === 2) parts.push(targets.join(', '));
	else if (targets.length > 2) parts.push(`${targets[0]} +${targets.length - 1}`);
	else parts.push(t.at_all_channels || 'All channels');
	if (at.timeSpanEnabled && at.from && at.to) parts.push(`${at.from}-${at.to}`);
	if ((at.filters || []).length) parts.push(`${t.at_filters || 'Filters'}: ${at.filters.length}`);
	if (at.timerType === '1') parts.push(t.at_zap || 'zap');
	else if (at.timerType === '2') parts.push(t.at_record_and_zap || 'Record and zap');
	return parts.join(' · ');
}

export function summarizeRecording(at, t = {}) {
	const aeLabel = afterEventOptions(t).find(([v]) => v === (at.afterevent || ''))?.[1] || (t.at_after_event_standard || 'standard');
	const dupLabel = dupModeOptions(t).find(([v]) => v === String(at.avoidDuplicateDescription || '0'))?.[1] || (t.at_avoid_dup_no || 'No');
	const parts = [aeLabel];
	if (at.avoidDuplicateDescription && at.avoidDuplicateDescription !== '0') parts.push(dupLabel);
	if (at.locationEnabled && at.location) parts.push(t.at_custom_folder || 'Custom folder');
	if ((at.tags || []).length) parts.push(`${t.at_tags || 'Tags'}: ${at.tags.length}`);
	return parts.join(' · ');
}

export function summarizeAdvanced(at, t = {}) {
	const parts = [];
	if (at.timerOffsetEnabled) parts.push(`${at.offsetBefore}/${at.offsetAfter}m`);
	if (at.maxDurationEnabled) parts.push(`≤${at.maxDuration}m`);
	if (at.timeFrameEnabled) parts.push(t.at_datespan || 'Date range');
	if (Number(at.counter) > 0) parts.push(`${at.counter}×`);
	if ((at.filters || []).length) parts.push(`${t.at_filters || 'Filters'}: ${at.filters.length}`);
	if (at.vps) parts.push('VPS');
	if (at.seriesLabeling) parts.push(t.at_label_series || 'Label series');
	return parts.length ? parts.join(' · ') : (t.at_all_defaults || 'All defaults');
}
