/*!
 * JJG Systems · Intro animada v3.2
 * ------------------------------------------------------------
 * USO (una sola línea, idealmente dentro del <head>):
 *
 *   <script src="jjg-splash.js" data-app="SIGECAT"></script>
 *
 * Opciones (atributos data-):
 *   data-app="SIGECAT"     Nombre de la app. Vacío = solo "JJG Systems".
 *   data-color="#2f8cff"   Color de acento de esa app (cualquier color CSS).
 *   data-sound="true"      Sonido de entrada (por defecto apagado).
 *   data-speed="1"         Velocidad: 0.8 = más lenta, 1.25 = más rápida.
 *   data-every="12"        Horas antes de volver a mostrarla (compartido entre
 *                          pestañas). "0" = una vez por pestaña.
 *   data-once="false"      Mostrarla siempre, en cada carga.
 *   data-auto="false"      No arrancar sola; llamar JJGSplash.play() a mano.
 *   data-pre="1"           Uso interno del cargador: la página ya ocultó el
 *                          contenido con <style id="jjg-splash-pre">. Si ese
 *                          estilo ya no existe al llegar el script (llegó
 *                          tarde), la intro no se muestra.
 *
 * API:
 *   JJGSplash.play({ app, color, sound, speed, onDone })  -> reproduce la intro
 *   JJGSplash.skip()                                -> la cierra
 *   document.addEventListener('jjgsplash:done', ...) -> cuando termina
 *
 * La letra (Montserrat, licencia OFL) va embebida y recortada a mayúsculas
 * latinas, números y "by": funciona sin internet y pesa poco.
 * Se salta con clic, toque, Enter, Espacio o Esc.
 * ------------------------------------------------------------
 */
(function () {
  'use strict';

  if (window.JJGSplash) return; // ya cargado

  var script = document.currentScript;
  var ds = (script && script.dataset) || {};
  var FONT_N = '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';
  var FONT_I = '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';

  var hours = parseFloat(ds.every);
  var speed = parseFloat(ds.speed);
  var DEFAULTS = {
    app: ds.app || '',
    color: ds.color || '#2f8cff',
    sound: ds.sound === 'true',
    speed: isFinite(speed) && speed > 0 ? speed : 1,
    once: ds.once !== 'false',
    every: isFinite(hours) && hours >= 0 ? hours : 12,
    auto: ds.auto !== 'false'
  };
  var KEY = 'jjgSplashSeen';
  var PRE_ID = 'jjg-splash-pre';
  var BG = '#05070d';
  // ritmo base de la intro (1,5 = 50 % más pausada que la v3.0); data-speed lo ajusta
  var PACE = 1.5;
  var html = document.documentElement;

  function reduced() {
    return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ---------------- Colores (sin depender de color-mix) ---------------- */
  var probe;
  function toRGB(c) {
    c = String(c || '').trim();
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
    if (!m) {
      // cualquier otro color CSS: que el navegador lo normalice
      try {
        probe = probe || document.createElement('canvas').getContext('2d');
        if (probe) {
          probe.fillStyle = '#010203';
          probe.fillStyle = c;
          var v = probe.fillStyle;
          if (v !== '#010203') {
            m = /^#([0-9a-f]{6})$/i.exec(v);
            if (!m) {
              var p = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(v);
              if (p) return [+p[1], +p[2], +p[3]];
            }
          }
        }
      } catch (e) {}
    }
    if (!m) return null;
    var h = m[1];
    if (h.length === 3) h = h.replace(/./g, '$&$&');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function mix(a, b, p) { // p = proporción de a
    return 'rgb(' + [0, 1, 2].map(function (i) { return Math.round(a[i] * p + b[i] * (1 - p)); }).join(',') + ')';
  }
  function alpha(a, x) { return 'rgba(' + a.join(',') + ',' + x + ')'; }
  function palette(color) {
    var a = toRGB(color) || toRGB(DEFAULTS.color) || [47, 140, 255];
    return {
      '--a': 'rgb(' + a.join(',') + ')',
      '--a2': mix(a, [255, 255, 255], .5),
      '--glow': alpha(a, .55),
      '--a20': alpha(a, .2),
      '--a35': alpha(a, .35),
      '--word': mix(a, [238, 242, 248], .14)
    };
  }

  /* ---------------- Estilos ---------------- */
  var CSS = `
@font-face{font-family:"JJG Montserrat";font-style:normal;font-weight:300 800;font-display:block;
  src:url(data:font/woff2;base64,${FONT_N}) format("woff2");}
@font-face{font-family:"JJG Montserrat";font-style:italic;font-weight:200;font-display:block;
  src:url(data:font/woff2;base64,${FONT_I}) format("woff2");}

#jjg-splash, #jjg-splash *{box-sizing:border-box;margin:0;padding:0;}
#jjg-splash{
  --a:#2f8cff;--a2:#97c6ff;--glow:rgba(47,140,255,.55);--a20:rgba(47,140,255,.2);
  --a35:rgba(47,140,255,.35);--word:#d9e5f7;
  --t:1; /* multiplicador de duración (lo fija JS según data-speed) */
  --ease:cubic-bezier(.16,1,.3,1);
  --ease-io:cubic-bezier(.65,0,.35,1);
  position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483000;
  background:${BG};overflow:hidden;cursor:pointer;outline:none;
  font-family:"JJG Montserrat","Segoe UI",system-ui,sans-serif;
  -webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none;
  -webkit-tap-highlight-color:transparent;
  transition:opacity calc(.8s*var(--t)) var(--ease-io),transform calc(.8s*var(--t)) var(--ease-io),filter calc(.8s*var(--t)) var(--ease-io);
}
#jjg-splash.out{opacity:0;transform:scale(1.06);filter:blur(6px);pointer-events:none;}

/* resplandor y cuadrícula de fondo */
#jjg-splash .glow{position:absolute;left:50%;top:50%;width:120vmax;height:120vmax;
  transform:translate(-50%,-50%) scale(.6);opacity:0;
  background:radial-gradient(circle,var(--a20),transparent 45%);
  transition:opacity calc(1.6s*var(--t)) ease,transform calc(3s*var(--t)) var(--ease);}
#jjg-splash.in .glow{opacity:1;transform:translate(-50%,-50%) scale(1);}
#jjg-splash .grid{position:absolute;top:-60px;right:-60px;bottom:-60px;left:-60px;opacity:0;
  background-image:linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),
                   linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);
  background-size:56px 56px;
  -webkit-mask-image:radial-gradient(ellipse at 50% 50%,#000 0,transparent 62%);
          mask-image:radial-gradient(ellipse at 50% 50%,#000 0,transparent 62%);
  transition:opacity calc(2s*var(--t)) ease;animation:jjg-drift calc(6s*var(--t)) linear infinite;}
#jjg-splash.in .grid{opacity:1;}
@keyframes jjg-drift{to{transform:translateY(56px);}}

/* marca */
/* width:max-content: con left:50% la caja solo tendría media pantalla y el
   texto se saldría por la derecha en pantallas angostas */
#jjg-splash .brand,#jjg-splash .app{width:-webkit-max-content;width:max-content;}
#jjg-splash .brand{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
  display:flex;align-items:center;transition:transform calc(1.1s*var(--t)) var(--ease-io);}
#jjg-splash .logo{display:flex;flex-direction:column;align-items:center;}
#jjg-splash .mark{font-weight:800;line-height:.9;letter-spacing:.03em;
  font-size:clamp(64px,16vw,150px);white-space:nowrap;}
#jjg-splash .mark span{display:inline-block;opacity:0;color:transparent;
  background-image:
    linear-gradient(105deg,transparent 42%,rgba(255,255,255,.95) 50%,transparent 58%),
    linear-gradient(180deg,#f4f8ff 25%,var(--a2) 135%);
  background-size:300% 100%,100% 100%;background-repeat:no-repeat;
  background-position:160% 0,0 0;
  -webkit-background-clip:text;background-clip:text;
  filter:drop-shadow(0 0 22px var(--glow));}
/* navegadores sin texto recortado: letras sólidas en vez de invisibles */
@supports not ((-webkit-background-clip:text) or (background-clip:text)){
  #jjg-splash .mark span{color:#f4f8ff;background:none;}
}
#jjg-splash.in .mark span{
  animation:jjg-rise calc(1.1s*var(--t)) var(--ease) forwards, jjg-shine calc(1.3s*var(--t)) var(--ease-io) calc(.95s*var(--t)) forwards;}
#jjg-splash.in .mark span:nth-child(2){animation-delay:calc(.1s*var(--t)),calc(1.03s*var(--t));}
#jjg-splash.in .mark span:nth-child(3){animation-delay:calc(.2s*var(--t)),calc(1.11s*var(--t));}
@keyframes jjg-rise{
  from{opacity:0;transform:translateY(.35em) scale(1.15);filter:blur(14px) drop-shadow(0 0 22px var(--glow));}
  to  {opacity:1;transform:none;filter:blur(0) drop-shadow(0 0 22px var(--glow));}}
@keyframes jjg-shine{to{background-position:-60% 0,0 0;}}

#jjg-splash .line{width:100%;height:2px;margin:.5em 0 .55em;font-size:clamp(14px,2.8vw,26px);
  background:linear-gradient(90deg,transparent,var(--a),transparent);
  transform:scaleX(0);opacity:0;transition:transform calc(1s*var(--t)) var(--ease),opacity calc(.6s*var(--t)) ease;}
#jjg-splash.line-on .line{transform:scaleX(1);opacity:1;}

#jjg-splash .word{font-weight:300;color:var(--word);font-size:clamp(14px,2.8vw,26px);
  letter-spacing:.62em;margin-right:-.62em;white-space:nowrap;}
#jjg-splash .word span,#jjg-splash .app span{display:inline-block;opacity:0;
  transform:translateY(.6em);filter:blur(6px);
  transition:opacity calc(.8s*var(--t)) var(--ease),transform calc(.9s*var(--t)) var(--ease),filter calc(.8s*var(--t)) var(--ease);}
#jjg-splash.word-on .word span{opacity:1;transform:none;filter:blur(0);}

#jjg-splash .by{color:#9aa3b4;font-weight:200;font-style:italic;font-size:clamp(30px,7vw,64px);
  max-width:0;opacity:0;overflow:hidden;white-space:nowrap;
  transition:max-width calc(1.1s*var(--t)) var(--ease-io),opacity calc(.7s*var(--t)) ease calc(.35s*var(--t)),margin calc(1.1s*var(--t)) var(--ease-io);}

/* nombre de la app */
#jjg-splash .app{position:absolute;left:50%;top:50%;transform:translate(-50%,-55%) scale(.96);
  color:#fff;font-weight:800;white-space:nowrap;letter-spacing:.05em;
  font-size:clamp(46px,12vw,120px);
  text-shadow:0 0 40px var(--a35);
  transition:transform calc(1.3s*var(--t)) var(--ease) calc(.2s*var(--t));}
#jjg-splash .app span{transform:translateY(.25em);filter:blur(10px);}

/* fase final: "APP by JJG Systems" */
#jjg-splash.endorse .brand{transform:translate(-50%,48%) scale(.36);}
#jjg-splash.endorse .by{max-width:2.2em;opacity:1;margin-right:.45em;}
#jjg-splash.endorse .app{transform:translate(-50%,-82%) scale(1);}
#jjg-splash.endorse .app span{opacity:1;transform:none;filter:blur(0);}

@media (prefers-reduced-motion:reduce){
  #jjg-splash,#jjg-splash *{animation-duration:.01s!important;animation-delay:0s!important;
    transition-duration:.3s!important;transition-delay:0s!important;}
}`;

  /* ---------------- Sonido (sintetizado, sin archivos) ---------------- */
  var ctx;
  function sfx(kind) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = ctx || new AC();
      if (ctx.state === 'suspended') ctx.resume();
      var t = ctx.currentTime, out = ctx.createGain();
      out.gain.value = .9; out.connect(ctx.destination);
      if (kind === 'hit') {               // golpe grave al aparecer JJG
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(120, t);
        o.frequency.exponentialRampToValueAtTime(40, t + .7);
        g.gain.setValueAtTime(.0001, t);
        g.gain.exponentialRampToValueAtTime(.55, t + .03);
        g.gain.exponentialRampToValueAtTime(.0001, t + 1.4);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.5);
      } else {                            // acorde brillante al entrar la app
        [523.25, 783.99, 1046.5, 1567.98].forEach(function (f, i) {
          var o = ctx.createOscillator(), g = ctx.createGain(), s = t + i * .07;
          o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = f;
          g.gain.setValueAtTime(.0001, s);
          g.gain.exponentialRampToValueAtTime(.09, s + .04);
          g.gain.exponentialRampToValueAtTime(.0001, s + 1.8);
          o.connect(g); g.connect(out); o.start(s); o.stop(s + 1.9);
        });
      }
    } catch (e) {}
  }

  /* ---------------- Utilidades ---------------- */
  // Vista = marca en esta pestaña (sessionStorage) y hora compartida entre
  // pestañas (localStorage), para no repetirla cada vez que se abre una pestaña.
  function seen() {
    try { if (sessionStorage.getItem(KEY)) return true; } catch (e) {}
    if (DEFAULTS.every > 0) {
      try {
        var t = +localStorage.getItem(KEY);
        if (t && Date.now() - t >= 0 && Date.now() - t < DEFAULTS.every * 36e5) return true;
      } catch (e) {}
    }
    return false;
  }
  function markSeen() {
    try { sessionStorage.setItem(KEY, '1'); } catch (e) {}
    if (DEFAULTS.every > 0) { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {} }
  }
  function ready(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }
  function detach(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }
  function injectCSS() {
    if (document.getElementById('jjg-splash-css')) return;
    var st = document.createElement('style');
    st.id = 'jjg-splash-css'; st.textContent = CSS;
    (document.head || html).appendChild(st);
  }
  function letters(el, text, step) {
    el.textContent = '';
    (Array.from ? Array.from(text) : text.split('')).forEach(function (ch, i) {
      var sp = document.createElement('span');
      sp.textContent = ch === ' ' ? ' ' : ch;
      sp.style.transitionDelay = (i * step) + 's';
      el.appendChild(sp);
    });
  }

  /* ---------------- Reproductor ---------------- */
  var timers = [], root = null, current = null, savedOverflow = null;

  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  // Bloquea el scroll guardando el valor original una sola vez, aunque play()
  // se llame varias veces seguidas; se restaura cuando ya no queda intro activa.
  function lockScroll() {
    if (savedOverflow === null) { savedOverflow = html.style.overflow; html.style.overflow = 'hidden'; }
  }
  function unlockScroll() {
    if (savedOverflow !== null) { html.style.overflow = savedOverflow; savedOverflow = null; }
  }

  function finish() {
    clearTimers();
    if (!root) return;
    var el = root, opts = current;
    root = null; current = null;
    el.classList.add('out');
    document.removeEventListener('keydown', onKey, true);
    if (document.activeElement === el) el.blur();
    setTimeout(function () {
      detach(el);
      if (!root) unlockScroll();           // si arrancó otra intro, sigue bloqueado
      document.dispatchEvent(new CustomEvent('jjgsplash:done'));
      if (opts && typeof opts.onDone === 'function') opts.onDone();
    }, reduced() ? 300 : 800 * ((opts && opts._k) || PACE));
  }
  function onKey(e) {
    if (['Enter', ' ', 'Escape'].indexOf(e.key) > -1) { e.preventDefault(); finish(); }
    else if (e.key === 'Tab') e.preventDefault(); // no navegar por la app tapada
  }

  function play(opts) {
    if (!document.body) { ready(function () { play(opts); }); return; }
    opts = Object.assign({}, DEFAULTS, opts || {});
    injectCSS();
    // una intro previa (en curso o desvaneciéndose) se quita de inmediato
    clearTimers();
    detach(root);
    Array.prototype.forEach.call(document.querySelectorAll('#jjg-splash'), detach);
    current = opts;
    opts._k = PACE / (+opts.speed > 0 ? +opts.speed : 1); // multiplicador de duración

    var app = String(opts.app || '').trim();
    var reduce = reduced();
    var k = opts._k;
    var r = root = document.createElement('div');
    r.id = 'jjg-splash';
    r.setAttribute('role', 'img');
    r.setAttribute('aria-label', (app ? app + ' by ' : '') + 'JJG Systems');
    r.tabIndex = -1;
    var pal = palette(opts.color);
    pal['--t'] = String(+k.toFixed(3));
    Object.keys(pal).forEach(function (k) { r.style.setProperty(k, pal[k]); });
    r.innerHTML =
      '<div aria-hidden="true">' +
      '<div class="glow"></div><div class="grid"></div>' +
      '<div class="app"></div>' +
      '<div class="brand"><span class="by">by</span><div class="logo">' +
      '<div class="mark"><span>J</span><span>J</span><span>G</span></div>' +
      '<div class="line"></div><div class="word"></div></div></div></div>';
    letters(r.querySelector('.word'), 'SYSTEMS', .06 * k);

    var appEl = r.querySelector('.app');
    letters(appEl, app.toUpperCase(), .05 * k);
    if (app.length > 8) appEl.style.fontSize = 'min(120px,' + (96 / app.length).toFixed(2) + 'vw)';

    r.addEventListener('click', finish);
    document.addEventListener('keydown', onKey, true);
    lockScroll();
    document.body.appendChild(r);
    // recibe el foco solo si nadie lo tiene (no roba el autofocus del login)
    var ae = document.activeElement;
    if (!ae || ae === document.body || ae === html) {
      try { r.focus({ preventScroll: true }); } catch (e) {}
    }
    void r.offsetWidth;

    function at(ms, fn) { timers.push(setTimeout(fn, reduce ? Math.min(ms, 200) : ms * k)); }

    at(60,  function () { r.classList.add('in'); });
    if (opts.sound && !reduce) at(140, function () { sfx('hit'); });
    at(650, function () { r.classList.add('line-on'); });
    at(850, function () { r.classList.add('word-on'); });

    var end = 2600;
    if (app) {
      at(2150, function () { r.classList.add('endorse'); if (opts.sound && !reduce) sfx('chime'); });
      end = 4100;
    }
    timers.push(setTimeout(finish, reduce ? 1400 : end * k));
  }

  /* ---------------- Arranque automático ---------------- */
  function boot() {
    var pre = document.getElementById(PRE_ID);
    var fromLoader = ds.pre === '1';
    var skip = !DEFAULTS.auto || (DEFAULTS.once && seen()) ||
               (fromLoader && !pre);            // el cargador ya se rindió: llegó tarde
    if (skip) { detach(pre); return; }

    // tapa la página mientras se monta, para que no se vea un parpadeo
    if (!pre) {
      pre = document.createElement('style');
      pre.id = PRE_ID;
      pre.textContent = 'html{background:' + BG + '!important}body{opacity:0!important}';
      (document.head || html).appendChild(pre);
    }
    var started = false;
    function go() {
      if (started) return;
      started = true;
      try {
        if (pre.parentNode) { markSeen(); play(); }   // si alguien quitó el velo, ya es tarde
      } finally {
        detach(pre);                                  // pase lo que pase, la app queda visible
      }
    }
    function whenVisible(fn) {
      // en una pestaña abierta en segundo plano, esperar a que la vean
      if (!document.hidden) return fn();
      document.addEventListener('visibilitychange', function h() {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', h);
        fn();
      });
    }
    try {
      injectCSS();
      ready(function () {
        whenVisible(function () {
          if (document.fonts && document.fonts.load) {
            Promise.all([
              document.fonts.load('800 1em "JJG Montserrat"'),
              document.fonts.load('300 1em "JJG Montserrat"'),
              document.fonts.load('italic 200 1em "JJG Montserrat"')
            ]).then(go, go);
          }
          setTimeout(go, 500);
        });
      });
    } catch (e) {
      detach(pre);
    }
  }

  window.JJGSplash = { play: play, skip: finish, version: '3.2' };
  boot();
})();
