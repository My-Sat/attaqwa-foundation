(function () {
  const ticker = document.getElementById('donationTicker');
  if (!ticker) return;

  const motionPreference = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let stopped = false;

  function sync() {
    ticker.classList.toggle('is-scrolling', !stopped && !(motionPreference && motionPreference.matches));
  }

  function stop() {
    stopped = true;
    sync();
  }

  ticker.addEventListener('pointerdown', stop);
  ticker.addEventListener('click', stop);
  ticker.addEventListener('focusin', stop);
  if (motionPreference) {
    if (motionPreference.addEventListener) motionPreference.addEventListener('change', sync);
    else if (motionPreference.addListener) motionPreference.addListener(sync);
  }
  sync();
})();
