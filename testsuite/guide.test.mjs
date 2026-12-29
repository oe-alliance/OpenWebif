import {test} from 'node:test';
import assert from 'node:assert/strict';
import {schedule, slot, span, decode, playing} from '../plugin/public/static/guide/guide-model.js';

const channel = (ref, isprotected = '0') => ({servicereference: ref, ismarker: '0', isprotected});
const event = (sref, begin_timestamp, duration_sec = 1200) => ({sref, begin_timestamp, duration_sec});

test('Preserve bouquet order, gaps and repeats without exposing protected events', () => {
	const services = [channel('b'), channel('a'), channel('c', '2'), channel('a'),
		{...channel('marker'), ismarker: '1'}, channel('1:7:folder')];
	const events = [event('c', 10), event('a', 1300), event('b', 0, 0), event('a', 100)];
	const rows = schedule(services, events);
	assert.deepEqual(rows.map(c => c.ref), ['b', 'a', 'c', 'a']);
	assert.deepEqual(rows.map(c => c.entries.length), [0, 2, 0, 2]);
	assert.equal(rows[2].locked, true);
	assert.equal(rows[1].entries[0].begin_timestamp, 100);
});

test('The next event takes over at the exact end, also across midnight', () => {
	const midnight = 86400;
	assert.equal(playing(event('a', midnight - 1200), midnight), false);
	assert.equal(playing(event('a', midnight), midnight), true);
	assert.equal(playing(event('a', midnight + 60), midnight), false);
});

test('Clip programmes to the visible window and exclude adjacent slots', () => {
	assert.deepEqual(slot(event('a', 60, span), 60), {left:0, width:100});
	assert.deepEqual(slot(event('a', 30, span / 2 + 30), 60), {left:0, width:50});
	assert.deepEqual(slot(event('a', 60 + span / 2, span), 60), {left:50, width:50});
	assert.equal(slot(event('a', 10, 50), 60), null);
	assert.equal(slot(event('a', 60 + span), 60), null);
});

test('Decode the OpenWebif escape layer exactly once', () => {
	assert.equal(decode('A &amp; B &#x27;s &lt;x&gt; &amp;lt;'), "A & B 's <x> &lt;");
});

test('Only show searchable events in the selected three hours', () => {
	const visible = event('a', 100, 1200);
	const rows = schedule([channel('a'), channel('b')],
		[event('a', 10, 90), visible, event('b', 100 + span)], 100);
	assert.deepEqual(rows[0].entries, [visible]);
	assert.deepEqual(rows[1].entries, []);
});
