export const span = 3 * 3600;
export const end = event => event.begin_timestamp + event.duration_sec;
export const playing = (event, now) => event.begin_timestamp <= now && end(event) > now;

export function decode(value) {
	// OpenWebif escapes EPG strings even in JSON. Decode once, never interpret markup.
	const entities = {amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'"};
	return (value || '').replace(/&(amp|lt|gt|quot|#x27);/g, (_, key) => entities[key]);
}

export function schedule(services, events, start) {
	const grouped = new Map();
	for (const event of events) {
		if (!(event.begin_timestamp > 0 && event.duration_sec > 0)) continue;
		if (start != null && !slot(event, start)) continue;
		if (!grouped.has(event.sref)) grouped.set(event.sref, []);
		grouped.get(event.sref).push(event);
	}
	return services.filter(s => s.ismarker === '0' && !s.servicereference.startsWith('1:7:')).map(service => {
		const ref = service.servicereference;
		const locked = service.isprotected !== '0';
		const entries = locked ? [] : grouped.get(ref) || [];
		entries.sort((a, b) => a.begin_timestamp - b.begin_timestamp);
		return {ref, name: decode(service.servicename), logo: service.picon, locked, entries};
	});
}

export function slot(event, start) {
	const from = Math.max(start, event.begin_timestamp);
	const to = Math.min(start + span, end(event));
	if (to <= from) return null;
	return {left: (from - start) * 100 / span, width: (to - from) * 100 / span};
}
