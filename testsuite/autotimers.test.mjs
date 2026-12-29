import test from 'node:test';
import assert from 'node:assert/strict';

import {
	buildEditParams, buildSettingsParams, canonicalServiceRef, defaultAutoTimer,
	parseAutoTimersXml, parsePreviewXml, parseSettingsXml, parseSimpleXmlResult,
	searchTypeOptions, summarizeAdvanced, summarizeAutoTimer, summarizeRecording
} from '../plugin/public/static/autotimers/autotimers-model.js';

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<autotimer version="7">
  <timer name="Das 1% Quiz" match="Das 1% Quiz" enabled="yes" id="12"
         from="19:14" to="23:16" searchType="partial" searchCase="insensitive"
         overrideAlternatives="1" avoidDuplicateDescription="2"
         offset="5,10" maxduration="95" counter="3" left="2" counterFormat="%m"
         location="/media/hdd/movie/" vps_enabled="yes" vps_overwrite="no" series_labeling="yes">
    <e2service>
      <e2servicereference>1:0:19:EF10:421:1:C00000:0:0:0:</e2servicereference>
      <e2servicename>RTL HD</e2servicename>
    </e2service>
    <e2service>
      <e2servicereference>1:7:1:0:0:0:0:0:0:0:FROM BOUQUET "userbouquet.favourites.tv" ORDER BY bouquet</e2servicereference>
      <e2servicename>Favourites</e2servicename>
    </e2service>
    <e2tag>Quiz</e2tag>
    <e2tag>HD</e2tag>
    <afterevent from="22:00" to="06:00">deepstandby</afterevent>
    <exclude where="title">Wiederholung</exclude>
    <include where="dayofweek">weekend</include>
  </timer>
  <timer name="Tagesschau &amp; Co" match="Tagesschau" enabled="no" id="5" justplay="1"/>
</autotimer>`;

test('parseAutoTimersXml decodes attributes, services, bouquets, tags, afterevent and filters', () => {
	const {timers, error} = parseAutoTimersXml(SAMPLE_XML, 'en');
	assert.equal(error, '');
	assert.equal(timers.length, 2);
	const quiz = timers.find(t => t.id === '12');
	assert.equal(quiz.name, 'Das 1% Quiz');
	assert.equal(quiz.enabled, true);
	assert.equal(quiz.timeSpanEnabled, true);
	assert.equal(quiz.from, '19:14');
	assert.equal(quiz.to, '23:16');
	assert.equal(quiz.offsetBefore, '5');
	assert.equal(quiz.offsetAfter, '10');
	assert.equal(quiz.maxDuration, '95');
	assert.equal(quiz.avoidDuplicateDescription, '2');
	assert.equal(quiz.location, '/media/hdd/movie/');
	assert.equal(quiz.afterevent, 'shutdown');
	assert.equal(quiz.aftereventTimeSpan, true);
	assert.deepEqual(quiz.tags, ['Quiz', 'HD']);
	assert.equal(quiz.services.length, 1);
	assert.equal(quiz.bouquets.length, 1);
	assert.equal(quiz.filters.length, 2);
	assert.equal(quiz.vps, true);
	assert.equal(quiz.vpsSafeMode, true);
	assert.equal(quiz.seriesLabeling, true);

	const news = timers.find(t => t.id === '5');
	assert.equal(news.name, 'Tagesschau & Co');
	assert.equal(news.enabled, false);
	assert.equal(news.timerType, '1');
});

test('parseAutoTimersXml reports AutoTimer error XML cleanly', () => {
	const res = parseAutoTimersXml('<e2simplexmlresult><e2state>false</e2state><e2statetext>AutoTimer Plugin not found</e2statetext></e2simplexmlresult>');
	assert.deepEqual(res, {timers: [], error: 'AutoTimer Plugin not found'});
});

test('buildEditParams serializes existing and new AutoTimers including empty filter keys for deletion', () => {
	const {timers} = parseAutoTimersXml(SAMPLE_XML, 'en');
	const quiz = timers.find(t => t.id === '12');
	const params = buildEditParams(quiz);
	assert.equal(params.get('id'), '12');
	assert.equal(params.get('enabled'), '1');
	assert.equal(params.get('timespanFrom'), '19:14');
	assert.equal(params.get('timespanTo'), '23:16');
	assert.equal(params.get('offset'), '5,10');
	assert.equal(params.get('afterevent'), 'deepstandby');
	assert.equal(params.get('aftereventFrom'), '22:00');
	assert.equal(params.get('counter'), '3');
	assert.equal(params.get('left'), null);
	assert.deepEqual(params.getAll('tag'), ['Quiz', 'HD']);
	assert.deepEqual(params.getAll('!title'), ['Wiederholung']);
	assert.deepEqual(params.getAll('dayofweek'), ['weekend']);
	assert.equal(params.get('description'), '');

	const fresh = defaultAutoTimer();
	fresh.match = 'Tatort';
	const freshParams = buildEditParams(fresh);
	assert.equal(freshParams.get('id'), null);
	assert.equal(freshParams.get('name'), 'Tatort');
	assert.equal(freshParams.get('!title'), '');
});

test('buildEditParams validates required match and time span', () => {
	const empty = defaultAutoTimer();
	assert.throws(() => buildEditParams(empty), /match text/i);
	empty.match = 'News';
	empty.timeSpanEnabled = true;
	empty.from = 'invalid';
	assert.throws(() => buildEditParams(empty), /HH:MM/);
});

test('parsePreviewXml, parseSettingsXml, settings round-trip and localized summaries work', () => {
	const rows = parsePreviewXml(`<e2simulatedtimers><e2simulatedtimer>
		<e2state>new</e2state><e2autotimername>Das 1% Quiz</e2autotimername>
		<e2name>Das 1% Quiz - Folge 42</e2name><e2servicename>RTL HD</e2servicename>
		<e2timebegin>1798570800</e2timebegin><e2timeend>1798578000</e2timeend>
	</e2simulatedtimer></e2simulatedtimers>`);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].title, 'Das 1% Quiz - Folge 42');
	assert.equal(rows[0].begin, 1798570800);

	assert.deepEqual(parseSimpleXmlResult('<e2simplexmlresult><e2state>True</e2state><e2statetext>OK</e2statetext></e2simplexmlresult>'), {ok: true, message: 'OK'});

	const cfg = parseSettingsXml(`<e2settings>
		<e2setting><e2settingname>config.plugins.autotimer.autopoll</e2settingname><e2settingvalue>True</e2settingvalue></e2setting>
		<e2setting><e2settingname>config.plugins.autotimer.interval</e2settingname><e2settingvalue>6</e2settingvalue></e2setting>
	</e2settings>`);
	assert.equal(cfg.autopoll, true);
	assert.equal(cfg.interval, '6');
	const setParams = buildSettingsParams(cfg);
	assert.equal(setParams.get('autopoll'), 'true');
	assert.equal(setParams.get('fastscan'), '');
	assert.equal(setParams.get('interval'), '6');

	const {timers} = parseAutoTimersXml(SAMPLE_XML, 'en');
	const quiz = timers.find(t => t.id === '12');
	assert.match(summarizeAutoTimer(quiz), /RTL HD.*19:14-23:16.*Filters: 2/);
	assert.match(summarizeRecording(quiz), /deep standby.*Custom folder.*Tags: 2/);
	assert.match(summarizeAdvanced(quiz), /5\/10m.*Filters: 2.*VPS/);
	assert.match(summarizeAutoTimer(defaultAutoTimer(), {at_all_channels: 'Alle Sender'}), /Alle Sender/);
});

test('Regression: canonicalServiceRef, e2tags fallback, quoted > and /, self-closing timers and past before date', () => {
	assert.equal(canonicalServiceRef('1:0:19:EF10:421:1:C00000:0:0:0::RTL HD Custom'), '1:0:19:EF10:421:1:C00000:0:0:0:');
	assert.equal(canonicalServiceRef('1:7:1:0:0:0:0:0:0:0:FROM BOUQUET "userbouquet.fav.tv" ORDER BY bouquet'), '1:7:1:0:0:0:0:0:0:0:FROM BOUQUET "userbouquet.fav.tv" ORDER BY bouquet');

	const xml = `<autotimer>
		<timer name="A/B > C" match="A/B" enabled="yes" id="1"/>
		<timer name="D/E" match="D/E" enabled="no" id="2" />
		<timer name="Multi Tag" match="Multi" enabled="yes" id="3" before="1577836800">
			<e2service><e2servicereference>1:0:19:1:1:1:1:0:0:0:</e2servicereference><e2servicename>Channel 3</e2servicename></e2service>
			<e2tag>Prime Time</e2tag>
			<e2tags>Prime Time</e2tags>
		</timer>
		<timer name="Legacy Tags" match="Legacy" enabled="yes" id="4" after="1798502400">
			<e2tags>Drama News</e2tags>
		</timer>
	</autotimer>`;
	const {timers} = parseAutoTimersXml(xml, 'en');
	assert.equal(timers.length, 4);
	const byId = Object.fromEntries(timers.map(t => [t.id, t]));
	assert.equal(byId['1'].name, 'A/B > C');
	assert.deepEqual(byId['1'].tags, []);
	assert.deepEqual(byId['1'].services, []);
	assert.equal(byId['2'].name, 'D/E');
	assert.deepEqual(byId['3'].tags, ['Prime Time']);
	assert.equal(byId['3'].services[0].name, 'Channel 3');
	assert.ok(buildEditParams(byId['3']).get('before'));
	assert.deepEqual(byId['4'].tags, ['Drama', 'News']);
	assert.equal(byId['4'].timeFrameEnabled, true);
	assert.equal(byId['4'].beforeDateEnabled, false);

	assert.throws(() => parsePreviewXml('<e2simplexmlresult><e2state>false</e2state><e2statetext>No test</e2statetext></e2simplexmlresult>'), /No test/);
	assert.throws(() => parseSettingsXml('<e2simplexmlresult><e2state>false</e2state><e2statetext>No plugin</e2statetext></e2simplexmlresult>'), /No plugin/);
});

test('searchTypeOptions filters by receiver-supported search types when provided', () => {
	assert.equal(searchTypeOptions().length, 10);
	const restricted = searchTypeOptions({at_partial_match: 'Teil', at_regex_match: 'Regex'}, ['partial', 'regex', 'custom']);
	assert.deepEqual(restricted, [['partial', 'Teil'], ['regex', 'Regex'], ['custom', 'custom']]);
});
