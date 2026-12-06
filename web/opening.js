// Mark a cold native window before its first paint. A browser visit starts at the requested page.
(() => {
  // A direct atlas launch can fetch its first scene while WebKit loads the UI modules.
  if(new URLSearchParams(location.hash.slice(1)).get('view')==='graph'){
    const key='folder=&focus=&depth=1&isolated=0';
    const promise=fetch('/api/graph?'+key+'&wire=compact',{cache:'no-store'})
      .then(response=>response.ok ? response.json() : null).catch(()=>null);
    window.cosmosInitialGraph={key,promise};
  }
  const root = document.documentElement;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const launch = window.cosmosOpeningId;
  const seenKey = 'cosmos-visible-launch';
  let pending = Boolean(launch && sessionStorage.getItem(seenKey) !== launch);
  if (pending && !motion.matches && !document.hidden) root.classList.add('cosmos-arriving');
  const guard = setTimeout(() => root.classList.remove('cosmos-arriving'), 1600);

  function drawStars(canvas) {
    const {width, height} = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    let seed = 43121;
    const next = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
    const count = Math.min(340, Math.ceil(width * height / 4300));
    for (let i = 0; i < count; i++) {
      const x = next() * width, y = next() * height, depth = next();
      ctx.globalAlpha = .23 + depth * .59;
      ctx.fillStyle = i % 8 === 0 ? '#eec7b4' : '#dce8ff';
      ctx.beginPath(); ctx.arc(x, y, .35 + depth * .85, 0, 2 * Math.PI); ctx.fill();
      if (depth > .94) {
        ctx.globalAlpha = .24;
        ctx.fillRect(x - 3.1, y - .4, 6.2, .8);
        ctx.fillRect(x - .4, y - 2.8, .8, 5.6);
      }
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const dialog = document.getElementById('cosmos-opening');
    const skip = document.getElementById('opening-skip');
    const replay = document.getElementById('opening-replay');
    const stars = dialog.querySelector('canvas');
    let timer;
    function finish() {
      clearTimeout(timer);
      if (dialog.open) dialog.close();
    }
    function play(automatic=false) {
      if (dialog.open || document.hidden) return;
      dialog.dataset.automatic=String(automatic);
      if(automatic) dialog.show(); else dialog.showModal();
      drawStars(stars);
      if(!automatic) skip.focus({preventScroll: true});
      // Also release focus if the compositor drops the animation-end event.
      timer = setTimeout(finish, automatic ? 450 : motion.matches ? 550 : 2750);
    }
    function enter() {
      if (!pending || document.hidden) return;
      pending = false;
      sessionStorage.setItem(seenKey, launch);
      if (!motion.matches) play(true);
      root.classList.remove('cosmos-arriving');
    }
    skip.addEventListener('click', finish);
    replay.addEventListener('click', () => play());
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(); });
    dialog.addEventListener('animationend', event => {
      if (event.target === dialog && event.animationName === 'opening-reveal') finish();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) finish();
      else enter();
    });
    motion.addEventListener('change', () => { if (motion.matches) finish(); });
    clearTimeout(guard);
    enter();
    root.classList.remove('cosmos-arriving');
  }, {once: true});
})();
