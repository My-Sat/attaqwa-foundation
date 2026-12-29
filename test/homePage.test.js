const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pug = require('pug');
const { JSDOM } = require('jsdom');
const axios = require('axios');
const indexController = require('../controllers/index');
const Video = require('../models/addVideo');
const VideoCategory = require('../models/videoCategory');
const mongoose = require('mongoose');
const donationDetails = require('../utils/donationDetails');
const homeFeed = require('../utils/homeFeed');
const { buildFallbackVideos, toFallbackVideo } = require('../utils/homeFallbackVideos');
const FALLBACK_ROTATION_INTERVAL_MS = 10 * 60 * 1000;

const savedFallbacks = buildFallbackVideos([
  { title: 'First recording', youtubeUrl: 'https://www.youtube.com/embed/AbCdEf12345' },
  { title: 'Second recording', youtubeUrl: 'https://youtu.be/ZyXwVu98765' },
]);

function renderHome(overrides = {}) {
  return pug.renderFile('views/index.pug', {
    isLoggedIn: false, admin: null, user: null, unreadMessages: 0, navMessages: [],
    donationDetails, liveVideoUrl: '', isLiveVideo: false, liveStatusUnavailable: false,
    fallbackVideos: savedFallbacks, liveStreamSchedule: null,
    homePageSize: 5, questions: [], hasMoreQuestions: false,
    videoCategories: [], hasMoreVideos: false, articles: [], hasMoreArticles: false,
    visitorCount: 12, postPageSize: 5, posts: [], hasMorePosts: false,
    liveClassNotice: '',
    ...overrides,
  });
}

test('live status API distinguishes no broadcast from an unavailable status check', async t => {
  const response = { json(payload) { this.body = payload; } };
  const next = (error) => { throw error; };
  const request = {};
  const lookup = t.mock.method(axios, 'get', async () => ({ data: { items: [] } }));

  await indexController.getCurrentLiveStream(request, response, next);
  assert.deepEqual(response.body, { liveVideoUrl: '', isLive: false, statusAvailable: true });

  lookup.mock.mockImplementation(async () => ({ data: { items: [{ id: { videoId: 'abc123' } }] } }));
  await indexController.getCurrentLiveStream(request, response, next);
  assert.deepEqual(response.body, {
    liveVideoUrl: 'https://www.youtube.com/embed/abc123', isLive: true, statusAvailable: true,
  });

  lookup.mock.mockImplementation(async () => { throw new Error('status unavailable'); });
  const originalError = console.error;
  console.error = () => {};
  try {
    await indexController.getCurrentLiveStream(request, response, next);
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(response.body, { liveVideoUrl: '', isLive: false, statusAvailable: false });
});

test('lazy video feed returns category counts for the same preview shown on first load', async t => {
  const category = { _id: new mongoose.Types.ObjectId(), title: 'Learning videos' };
  t.mock.method(VideoCategory, 'find', () => ({
    sort() { return this; },
    skip() { return this; },
    limit() { return Promise.resolve([category]); },
  }));
  t.mock.method(VideoCategory, 'countDocuments', async () => 1);
  const aggregate = t.mock.method(Video, 'aggregate', async () => [{ _id: category._id, count: 2 }]);
  const response = { json(payload) { this.body = payload; } };

  await indexController.getHomeFeed(
    { params: { type: 'videos' }, query: { skip: '0', limit: '5' } },
    response,
    (error) => { throw error; },
  );

  assert.equal(response.body.hasMore, false);
  assert.deepEqual(response.body.items, [homeFeed.videoItem(category, 2)]);
  assert.deepEqual(aggregate.mock.calls[0].arguments[0][0].$match.category.$in, [category._id]);
});

test('home fallback API samples saved videos and excludes invalid or duplicate links', async t => {
  const aggregate = t.mock.method(Video, 'aggregate', async () => [
    { title: 'First', youtubeUrl: 'https://www.youtube.com/embed/AbCdEf12345' },
    { title: 'Duplicate', youtubeUrl: 'https://youtu.be/AbCdEf12345' },
    { title: 'Unsafe', youtubeUrl: 'https://example.com/embed/AbCdEf12345' },
    { title: 'Second', youtubeUrl: 'https://www.youtube.com/watch?v=ZyXwVu98765' },
  ]);
  const response = { json(payload) { this.body = payload; } };
  await indexController.getHomeFallbackVideos({}, response, (error) => { throw error; });

  assert.equal(response.body.videos.length, 2);
  assert.equal(response.body.videos[0].title, 'First');
  assert.equal(response.body.videos[1].id, 'ZyXwVu98765');
  assert.equal(aggregate.mock.calls[0].arguments[0][0].$sample.size, 12);
});

test('fallback links are normalized and a last-resort video remains when the library is empty', () => {
  assert.equal(toFallbackVideo({ youtubeUrl: 'https://youtube.com.evil.test/embed/AbCdEf12345' }), null);
  assert.equal(toFallbackVideo({ youtubeUrl: 'javascript:alert(1)' }), null);
  assert.equal(buildFallbackVideos([]).length, 1);
  assert.match(buildFallbackVideos([])[0].embedUrl, /^https:\/\/www\.youtube\.com\/embed\//);
});

test('article excerpts retain paragraph boundaries and use accurate date labels', () => {
  const article = homeFeed.articleItem({
    _id: 'a2', title: 'Guide', content: '<p>First paragraph.</p><p>Second paragraph.</p>',
    createdAt: new Date('2026-12-29T09:00:00Z'),
  });
  assert.equal(article.excerpt, 'First paragraph. Second paragraph.');
  assert.match(article.meta, /^Added /);
  assert.equal(homeFeed.questionItem({ _id: 'q2', question: 'Why?', answer: 'Because.' }).meta, 'Answered question');
});

test('home page shows a recorded video when not live, mobile shortcuts, and footer visitor count', t => {
  const dom = new JSDOM(renderHome());
  t.after(() => dom.window.close());
  const { document } = dom.window;

  assert.equal(document.querySelector('#fallbackVideoPoster').classList.contains('d-none'), false);
  assert.equal(document.querySelector('#fallbackVideoTitle').textContent, 'First recording');
  assert.equal(document.querySelector('#liveVideoMode').textContent, 'Recorded video');
  assert.equal(document.querySelector('#liveStreamFrame').hasAttribute('src'), false);
  assert.equal(document.querySelector('#fallbackVideoPlay').textContent.trim(), 'Play recording');
  assert.equal(document.querySelector('#fallbackVideoPosition'), null);
  assert.equal(document.querySelector('#fallbackVideoNext'), null);
  assert.ok(document.querySelector('.home-quick-actions a[href="/live_class"]'));
  assert.ok(document.querySelector('.home-quick-actions a[href="/ask_sheesu"]'));
  assert.ok(document.querySelector('.home-quick-actions a[href="#homeArticles"]'));
  assert.equal(document.querySelector('.site-main .site-visitor-count'), null);
  assert.equal(document.querySelector('.site-footer .site-visitor-count strong').textContent, '12');
});

test('home page renders live broadcast and matching resource previews', t => {
  const now = new Date('2026-12-29T09:00:00Z');
  const question = homeFeed.questionItem({ _id: 'q1', question: 'How?', answer: 'With care.', answeredAt: now });
  const category = homeFeed.videoItem({ _id: 'v1', title: 'Lessons' }, 3);
  const article = homeFeed.articleItem({ _id: 'a1', title: 'Learning', content: '<p>Read &amp; learn.</p>', publishedAt: now });
  const dom = new JSDOM(renderHome({
    isLiveVideo: true,
    liveVideoUrl: 'https://www.youtube.com/embed/example',
    questions: [question], videoCategories: [category], articles: [article],
  }));
  t.after(() => dom.window.close());
  const { document } = dom.window;

  assert.equal(document.querySelector('#liveStreamPlayer').classList.contains('d-none'), false);
  assert.equal(document.querySelector('#fallbackVideoPoster').classList.contains('d-none'), true);
  assert.equal(document.querySelector('#liveVideoMode').textContent, 'Live now');
  assert.equal(document.querySelector('#liveStreamFrame').getAttribute('src'), 'https://www.youtube.com/embed/example');
  assert.equal(document.querySelector('.question-list .home-feed-excerpt').textContent, 'With care.');
  assert.equal(document.querySelector('.video-list .home-feed-meta').textContent, '3 videos');
  assert.equal(document.querySelector('.article-list .home-feed-excerpt').textContent, 'Read & learn.');
});

test('scheduled live video appears on poll and clears when broadcast ends', async t => {
  const dom = new JSDOM(renderHome({
    liveStreamSchedule: { startsAt: new Date(Date.now() - 1000), note: 'Today lesson' },
  }), { runScripts: 'outside-only', url: 'http://localhost:3001/' });
  t.after(() => dom.window.close());
  const { window } = dom;
  let live = true;
  let unavailable = false;
  const intervals = new Map();
  window.setInterval = (callback, delay) => { intervals.set(delay, callback); return delay; };
  window.clearInterval = (delay) => intervals.delete(delay);
  window.fetch = async () => ({
    ok: true,
    json: async () => ({
      isLive: live,
      statusAvailable: !unavailable,
      liveVideoUrl: live ? 'https://www.youtube.com/embed/live123' : '',
    }),
  });
  window.eval(fs.readFileSync('public/javascripts/homeCountdown.js', 'utf8'));
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  await new Promise(setImmediate);

  const player = window.document.querySelector('#liveStreamPlayer');
  const poster = window.document.querySelector('#fallbackVideoPoster');
  const frame = window.document.querySelector('#liveStreamFrame');
  assert.equal(player.classList.contains('d-none'), false);
  assert.equal(poster.classList.contains('d-none'), true);
  assert.match(frame.src, /autoplay=1/);
  assert.match(frame.src, /mute=1/);

  unavailable = true;
  intervals.get(10000)();
  await new Promise(setImmediate);
  assert.equal(player.classList.contains('d-none'), false);
  assert.match(frame.src, /live123/);

  unavailable = false;
  live = false;
  intervals.get(10000)();
  await new Promise(setImmediate);
  assert.equal(poster.classList.contains('d-none'), false);
  assert.equal(frame.classList.contains('d-none'), true);
  assert.equal(frame.hasAttribute('src'), false);
  assert.equal(window.document.querySelector('#liveVideoMode').textContent, 'Recorded video');
  assert.match(window.document.querySelector('#liveStreamCountdown').textContent, /has not started yet/);
});

test('an unavailable initial live check retries while showing a recorded video', async t => {
  const dom = new JSDOM(renderHome({ liveStatusUnavailable: true }), {
    runScripts: 'outside-only', url: 'http://localhost:3001/',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const intervals = new Map();
  window.setInterval = (callback, delay) => { intervals.set(delay, callback); return delay; };
  window.clearInterval = (delay) => intervals.delete(delay);
  window.fetch = async () => ({
    ok: true, json: async () => ({ isLive: false, liveVideoUrl: '', statusAvailable: true }),
  });
  window.eval(fs.readFileSync('public/javascripts/homeCountdown.js', 'utf8'));
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  await new Promise(setImmediate);

  assert.equal(window.document.querySelector('#fallbackVideoPoster').classList.contains('d-none'), false);
  assert.equal(window.document.querySelector('#liveVideoMode').textContent, 'Recorded video');
  assert.equal(intervals.has(10000), false);
});

test('recorded previews rotate until the visitor plays one, then resume on request', t => {
  const dom = new JSDOM(renderHome(), {
    runScripts: 'outside-only', url: 'http://localhost:3001/',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const intervals = new Map();
  window.setInterval = (callback, delay) => { intervals.set(delay, callback); return delay; };
  window.eval(fs.readFileSync('public/javascripts/homeCountdown.js', 'utf8'));
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));

  const title = window.document.querySelector('#fallbackVideoTitle');
  const frame = window.document.querySelector('#liveStreamFrame');
  assert.equal(title.textContent, 'First recording');
  intervals.get(FALLBACK_ROTATION_INTERVAL_MS)();
  assert.equal(title.textContent, 'Second recording');
  window.document.querySelector('#fallbackVideoPlay').click();
  assert.match(frame.src, /ZyXwVu98765/);
  assert.equal(window.document.querySelector('#fallbackVideoBack').classList.contains('d-none'), false);
  intervals.get(FALLBACK_ROTATION_INTERVAL_MS)();
  assert.equal(title.textContent, 'Second recording');

  window.document.querySelector('#fallbackVideoBack').click();
  assert.equal(frame.hasAttribute('src'), false);
  intervals.get(FALLBACK_ROTATION_INTERVAL_MS)();
  assert.equal(title.textContent, 'First recording');
});

test('a live broadcast replaces a recording already being watched', async t => {
  const dom = new JSDOM(renderHome({
    liveStreamSchedule: { startsAt: new Date(Date.now() - 1000), note: 'Live lesson' },
  }), { runScripts: 'outside-only', url: 'http://localhost:3001/' });
  t.after(() => dom.window.close());
  const { window } = dom;
  const intervals = new Map();
  let live = false;
  window.setInterval = (callback, delay) => { intervals.set(delay, callback); return delay; };
  window.fetch = async () => ({
    ok: true,
    json: async () => ({ isLive: live, statusAvailable: true, liveVideoUrl: live ? 'https://www.youtube.com/embed/live123' : '' }),
  });
  window.eval(fs.readFileSync('public/javascripts/homeCountdown.js', 'utf8'));
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  await new Promise(setImmediate);

  window.document.querySelector('#fallbackVideoPlay').click();
  const frame = window.document.querySelector('#liveStreamFrame');
  assert.match(frame.src, /AbCdEf12345/);
  assert.equal(frame.title, 'Recorded video player');

  live = true;
  intervals.get(10000)();
  await new Promise(setImmediate);
  assert.match(frame.src, /live123/);
  assert.equal(frame.title, 'Live stream player');
  assert.equal(window.document.querySelector('#fallbackVideoBack').classList.contains('d-none'), true);
  assert.equal(window.document.querySelector('#liveVideoMode').textContent, 'Live now');
});

test('recorded-video library refresh discovers new saved videos after a full rotation', async t => {
  const dom = new JSDOM(renderHome(), {
    runScripts: 'outside-only', url: 'http://localhost:3001/',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const intervals = new Map();
  let now = 1000000;
  window.Date.now = () => now;
  window.setInterval = (callback, delay) => { intervals.set(delay, callback); return delay; };
  window.fetch = async () => ({
    ok: true,
    json: async () => ({ videos: buildFallbackVideos([
      { title: 'New recording', youtubeUrl: 'https://www.youtube.com/embed/NmOpQr12345' },
    ]) }),
  });
  window.eval(fs.readFileSync('public/javascripts/homeCountdown.js', 'utf8'));
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));

  now += FALLBACK_ROTATION_INTERVAL_MS;
  intervals.get(FALLBACK_ROTATION_INTERVAL_MS)();
  now += FALLBACK_ROTATION_INTERVAL_MS;
  intervals.get(FALLBACK_ROTATION_INTERVAL_MS)();
  await new Promise(setImmediate);
  assert.equal(window.document.querySelector('#fallbackVideoTitle').textContent, 'New recording');
  assert.equal(window.document.querySelector('#fallbackVideoNext'), null);
});

test('lazy-loaded rows use preview markup and escaped text', async t => {
  const dom = new JSDOM(renderHome({ hasMoreQuestions: true }), {
    runScripts: 'outside-only', url: 'http://localhost:3001/',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.fetch = async () => ({
    ok: true,
    json: async () => ({
      items: [{ url: '/question/q2', title: 'Second question', meta: 'Answered today', excerpt: '<script>unsafe</script>' }],
      hasMore: false,
    }),
  });
  window.eval(fs.readFileSync('public/javascripts/homeLazyLists.js', 'utf8'));
  window.document.querySelector('.home-view-more-btn').click();
  await new Promise(setImmediate);

  const row = window.document.querySelector('.question-list .home-feed-item');
  assert.equal(row.querySelector('.home-feed-title').textContent, 'Second question');
  assert.equal(row.querySelector('.home-feed-meta').textContent, 'Answered today');
  assert.equal(row.querySelector('.home-feed-excerpt').textContent, '<script>unsafe</script>');
  assert.equal(row.querySelector('script'), null);
  assert.equal(window.document.querySelector('.home-view-more-row').classList.contains('d-none'), true);
});
