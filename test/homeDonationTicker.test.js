const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pug = require('pug');
const { JSDOM } = require('jsdom');
const donationDetails = require('../utils/donationDetails');
const { buildFallbackVideos } = require('../utils/homeFallbackVideos');

const layoutLocals = {
  isLoggedIn: false, admin: null, user: null, unreadMessages: 0, navMessages: [],
  donationDetails,
};

function renderHome() {
  return pug.renderFile('views/index.pug', {
    ...layoutLocals,
    liveVideoUrl: '', isLiveVideo: false, liveStatusUnavailable: false,
    fallbackVideos: buildFallbackVideos([]), liveStreamSchedule: null, homePageSize: 5, questions: [],
    hasMoreQuestions: false, videoCategories: [], hasMoreVideos: false,
    articles: [], hasMoreArticles: false, visitorCount: 0, postPageSize: 5,
    posts: [], hasMorePosts: false, liveClassNotice: '',
  });
}

function browser(t, reduceMotion = false) {
  const dom = new JSDOM(renderHome(), { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  let motionListener;
  const preference = {
    matches: reduceMotion,
    addEventListener(type, listener) { if (type === 'change') motionListener = listener; },
  };
  window.matchMedia = () => preference;
  window.eval(fs.readFileSync('public/javascripts/homeDonationTicker.js', 'utf8'));
  return {
    window,
    ticker: window.document.getElementById('donationTicker'),
    setReducedMotion(value) { preference.matches = value; motionListener(); },
  };
}

test('home donation ticker has one accessible copy, no controls or verse, and a hero Donate link', t => {
  const dom = new JSDOM(renderHome());
  t.after(() => dom.window.close());
  const { document } = dom.window;
  const ticker = document.getElementById('donationTicker');
  const copies = ticker.querySelectorAll('.donation-ticker-copy');
  assert.equal(copies.length, 2);
  assert.equal(copies[0].getAttribute('aria-hidden'), null);
  assert.equal(copies[1].getAttribute('aria-hidden'), 'true');
  assert.equal(copies[0].textContent, copies[1].textContent);
  assert.equal(ticker.querySelector('.donation-verse, .verse-arabic, .verse-english, a, button'), null);
  assert.ok(document.querySelector('.home-hero a[href="/donate"]'));
  assert.equal(ticker.classList.contains('is-scrolling'), false);
});

test('ticker, donate page, and registration guide share payment details', () => {
  const home = renderHome();
  const donate = pug.renderFile('views/donatePage.pug', layoutLocals);
  const registration = pug.renderFile('views/session_registration.pug', {
    ...layoutLocals, title: 'Register', classSessions: [], formData: {}, success: [], error: [], liveClassNotice: '',
  });
  for (const value of [donationDetails.appeal, donationDetails.mobileMoney.number,
    donationDetails.mobileMoney.name, donationDetails.bank.name, donationDetails.bank.branch,
    donationDetails.bank.accountName, donationDetails.bank.accountNumber]) {
    for (const page of [home, donate, registration]) {
      if (page === registration && value === donationDetails.appeal) continue;
      assert.ok(page.includes(value), `Missing ${value}`);
    }
  }
});

test('ticker scrolls by default and can be stopped by pointer or keyboard focus', t => {
  const { ticker, window } = browser(t);
  assert.equal(ticker.classList.contains('is-scrolling'), true);
  ticker.dispatchEvent(new window.Event('pointerdown'));
  assert.equal(ticker.classList.contains('is-scrolling'), false);
  ticker.dispatchEvent(new window.Event('click'));
  assert.equal(ticker.classList.contains('is-scrolling'), false);
});

test('keyboard focus stops a fresh ticker', t => {
  const { ticker } = browser(t);
  ticker.focus();
  assert.equal(ticker.classList.contains('is-scrolling'), false);
});

test('reduced motion keeps text static, including after preference changes', t => {
  const { ticker, setReducedMotion } = browser(t, true);
  assert.equal(ticker.classList.contains('is-scrolling'), false);
  setReducedMotion(false);
  assert.equal(ticker.classList.contains('is-scrolling'), true);
  setReducedMotion(true);
  assert.equal(ticker.classList.contains('is-scrolling'), false);
});
