import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../plugin/public/webtv/webtv.js', import.meta.url), 'utf8');

function createPlayer(Hls, confirm = () => false) {
	const requests = [], releases = [];
	const video = {pause() {}, load() {}, removeAttribute() {}, play() {}, canPlayType: () => 'maybe'};
	const $ = () => ({is: () => false, length: 0});
	$.Deferred = () => ({resolve: () => ({promise: () => Promise.resolve()})});
	$.ajax = options => { requests.push(options); };
	const context = {
		window:{location:{protocol:'http:', hostname:'receiver'}}, document:{getElementById: () => video},
		navigator:{userAgent:''}, confirm, $, Hls, fetch:(url, options) => {
			releases.push([url, options.method, options.keepalive]);
			return Promise.resolve();
		}
	};
	context.URL = URL;
	context.window.fetch = context.fetch;
	runInNewContext(source, context);
	const player = new context.PlayerObj();
	player.attach('', 8001, 'http://receiver:8090/stream.m3u8');
	return {player, video, requests, releases};
}

test('A standalone player does not tune or play until a station is chosen', () => {
	const {player, video, requests} = createPlayer();
	assert.equal(requests.length, 0);
	player.startLiveChannel('demo', 'TV', ++player.switchRequest, 'current');
	assert.equal(requests[0].url, '/api/serviceplayable');
	assert.equal(requests[0].data.sRefPlaying, 'current');
	++player.switchRequest;
	requests[0].success({service:{isplayable:true}});
	assert.equal(video.src, undefined);
});

test('Leave Web TV with a keepalive DELETE for the active HLS session only', async () => {
	const {player, video, releases} = createPlayer();
	player.setUrl('1:0:1:test', 'Example', true);
	assert.equal(new URL(video.src).searchParams.get('ref'), '1:0:1:test');
	assert.ok(new URL(video.src).searchParams.get('webtv_session'));
	await player.stop(true);
	assert.deepEqual(releases, [[video.src, 'DELETE', true]]);
	assert.equal(player.activeLive555Url, '');
});

test('Only fatal errors from the active hls.js instance end playback', () => {
	const handlers = [];
	class Hls {
		static isSupported() { return true; }
		static Events = {ERROR:'error'};
		static ErrorTypes = {NETWORK_ERROR:'networkError'};
		on(type, callback) { if (type === 'error') handlers.push(callback); }
		attachMedia() {}
		startLoad() {}
		destroy() {}
	}
	const {player} = createPlayer(Hls);
	let failures = 0;
	player.onFailure = () => failures++;
	player.loadUrl('/first.m3u8', true);
	player.loadUrl('/second.m3u8', true);
	const fatal = {fatal:true, type:'networkError'};
	handlers[0]('error', fatal);
	handlers[1]('error', {...fatal, fatal:false});
	assert.equal(failures, 0);
	handlers[1]('error', fatal);
	assert.equal(failures, 1);
});

test('Ignore superseded tuner checks and reject unsuccessful zap responses', () => {
	const {player, video, requests} = createPlayer();
	let failed = 0;
	player.onFailure = () => failed++;
	player.startLiveChannel('old', 'Old', ++player.switchRequest);
	player.zapAndPlay('new', 'New', ++player.switchRequest);
	requests[0].error();
	assert.equal(failed, 0);
	requests[1].success({result:false});
	assert.equal(failed, 1);
	++player.switchRequest;
	requests[1].success({result:true});
	assert.equal(video.src, undefined);
});

test('Do not send a Live555 session or release request to an IPTV playlist', async () => {
	const {player, video, requests, releases} = createPlayer();
	const external = 'http://receiver:8090/stream.m3u8?ref=external';
	player.loadUrl(external, true);
	assert.equal(video.src, external);
	await player.stop(true);
	assert.equal(player.activeLive555Url, '');
	assert.deepEqual(requests, []);
	assert.deepEqual(releases, []);
});

test('A direct stream uses the configured port and needs no HLS cleanup', () => {
	const {player, video} = createPlayer();
	player.attach('', 9001, '');
	player.setUrl('1:0:1:test', 'Example', true);
	assert.equal(video.src, 'http://receiver:9001/1:0:1:test');
	assert.equal(player.activeLive555Url, '');
});

test('A fatal hls.js media error tries recovery once before ending playback', () => {
	const handlers = [];
	let recoveries = 0;
	class Hls {
		static isSupported() { return true; }
		static Events = {ERROR:'error'};
		static ErrorTypes = {NETWORK_ERROR:'networkError', MEDIA_ERROR:'mediaError'};
		on(type, callback) { if (type === 'error') handlers.push(callback); }
		attachMedia() {}
		recoverMediaError() { recoveries++; }
		destroy() {}
	}
	const {player} = createPlayer(Hls);
	let failures = 0;
	player.onFailure = () => failures++;
	player.loadUrl('/live.m3u8', true);
	const fatalMedia = {fatal:true, type:'mediaError'};
	handlers[0]('error', fatalMedia);
	assert.equal(recoveries, 1);
	assert.equal(failures, 0);
	handlers[0]('error', fatalMedia);
	assert.equal(recoveries, 1);
	assert.equal(failures, 1);
});

test('Declining to zap when no tuner is free cancels without a playback error', () => {
	const {player, video, requests} = createPlayer(undefined, () => false);
	const reasons = [];
	player.onFailure = reason => reasons.push(reason);
	player.startLiveChannel('busy', 'Busy TV', ++player.switchRequest, 'current');
	requests[0].success({service:{isplayable:false}});
	assert.deepEqual(reasons, ['cancelled']);
	assert.equal(requests.length, 1);
	assert.equal(video.src, undefined);
});
