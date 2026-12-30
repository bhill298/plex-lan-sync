(() => {
  'use strict';
  const installed = Symbol.for('plex-lan-sync');
  if (location.hostname !== 'plex.example.com' || window[installed]) return;
  window[installed] = true;
  const dismissClaimNotice = true;
  const defaultQuality = 9; // Plex Web 4.162: 12 Mbps, 1080p. Set to null to opt out.
  const qualityKey = 'plex-lan-sync:quality';
  const browserResume = false; // Enable with the optional nginx timeline rule.

  // Run before the bundled app reads the anonymous browser profile. Leave
  // signed-in profiles and explicit, non-maximum quality selections alone.
  function setQualityDefaults() {
    if (localStorage.getItem(qualityKey) === 'plex') return;
    const raw = localStorage.getItem('users');
    const data = raw === null ? {users:[{id:0}]} : JSON.parse(raw);
    if (!Array.isArray(data?.users)) return;
    const guest = data.users.find(user => user?.id === 0);
    if (!guest) return;
    const preferences = guest.experienceSettings ??= {};
    // The UI shows Maximum for both the saved default (11) and -1.
    const automatic = value => value == null || value === -1 || value === 11;
    if (preferences.useHomeStreamingRecommendedSettings !== false || automatic(preferences.localQuality)) {
      preferences.useHomeStreamingRecommendedSettings = false;
      preferences.localQuality = defaultQuality;
    }
    if (automatic(preferences.remoteQuality)) preferences.remoteQuality = defaultQuality;
    preferences.autoAdjustQuality = false;
    const updated = JSON.stringify(data);
    if (updated !== raw) localStorage.setItem('users', updated);
  }
  if (defaultQuality !== null) {
    try { setQualityDefaults(); } catch {
      // Blocked or unreadable browser storage must not prevent playback.
    }
  }

  // Use Plex's own dismissal to keep its current page and saved choice in sync.
  async function watchClaimNotice() {
    const response = await fetch('/identity', {credentials:'omit', redirect:'error', cache:'no-store'});
    if (!response.ok) return;
    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    const server = xml.querySelector('MediaContainer[claimed="0"]')?.getAttribute('machineIdentifier');
    if (!server) return;
    const settings = JSON.parse(localStorage.getItem('deviceSettings'));
    if (settings?.dismissedUnclaimedServers?.[server]) return;

    function dismiss() {
      const [prefix, section, id] = location.hash.split('/');
      if (prefix !== '#!' || !['server', 'media'].includes(section) || id !== server) return;
      const title = document.querySelector('[class*="EmptyPage-title-"]');
      if (!title || !/\bserver is unclaimed and not secure\.?$/i.test(title.textContent.trim())) return;
      const page = title.closest('[class*="EmptyPage-content-"]');
      const button = page?.querySelector('button[type="button"]');
      if (!button || button.disabled || !/^Don['’]t show this again$/i.test(button.textContent.trim())) return;
      observer.disconnect();
      // Plex Web 4.162 requires both events to save the dismissal.
      for (const type of ['mousedown', 'mouseup']) {
        button.dispatchEvent(new MouseEvent(type, {bubbles:true, cancelable:true, view:window, button:0}));
      }
    }
    const observer = new MutationObserver(dismiss);
    observer.observe(document.documentElement, {childList:true, subtree:true});
    dismiss();
  }
  function startNoticeWatcher() {
    if (dismissClaimNotice) watchClaimNotice().catch(() => {
      // Leave the prompt alone if identity or browser storage is unavailable.
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startNoticeWatcher, {once:true});
  } else {
    startNoticeWatcher();
  }

  const box = document.createElement('div');
  box.id = 'plex-lan-sync';
  const root = box.attachShadow({mode:'open'});
  root.innerHTML = `
    <style>
      :host{all:initial;position:relative;display:inline-flex;align-items:center;align-self:center;
        flex:none;margin-inline:4px;pointer-events:inherit;visibility:inherit;
        font:14px/1.45 system-ui,sans-serif;color:#f5f5f5;cursor:default}
      :host([hidden]),[hidden]{display:none!important}
      *{box-sizing:border-box}button,#pin{font:inherit;color:inherit;border:0;border-radius:8px;padding:9px 12px}
      button{cursor:pointer;background:#393a40;font-weight:600}button:hover{filter:brightness(1.16)}
      :focus-visible{outline:2px solid #ffbd49;outline-offset:3px}
      #toggle{display:flex;align-items:center;gap:7px;background:transparent;height:34px;
        white-space:nowrap;padding:0 9px;font-size:13px;color:#ededed}
      #toggle:hover,#toggle[aria-expanded=true]{background:#ffffff1c;color:white}
      @media(max-width:720px){#label{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}}
      svg{color:#ffb63b}
      #panel{position:absolute;top:calc(100% + 8px);right:0;z-index:1;max-width:calc(100vw - 24px);
        max-height:calc(100dvh - 72px);overflow:auto;overscroll-behavior:contain;width:316px;
        padding:20px;background:#1c1d21;border:1px solid #ffffff25;border-radius:16px;box-shadow:0 12px 48px #0009}
      h2{font-size:18px;line-height:1.3;margin:0 0 8px}p{color:#c1c3cc;margin:0 0 15px}
      #create{background:#ffb635;color:#181513;width:100%}
      form,#quality{margin-top:16px;padding-top:15px;border-top:1px solid #ffffff25;display:flex;gap:8px}
      #pin{background:#0f1013;border:1px solid #555861;min-width:0;flex:1;font-variant-numeric:tabular-nums}
      #quality{cursor:pointer;align-items:flex-start;font-weight:600}
      #usePlex{margin:2px 0 0;width:16px;height:16px;flex:none;accent-color:#ffb635}
      #qualityHint{display:block;margin-top:4px;font-size:13px;font-weight:400;color:#c1c3cc}
      #code{display:block;font:bold 32px/1.6 ui-monospace,monospace;letter-spacing:5px;color:#ffc060}
      #msg{margin:12px 0 0;color:#ffcb85}button:disabled{opacity:.65;cursor:wait}
    </style>
    <button id="toggle" title="LAN sync" aria-expanded="false" aria-controls="panel">
      <svg width="20" height="16" viewBox="0 0 22 16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
        <rect x="1" y="1" width="14" height="10" rx="2"/><path d="M7 13v1a1 1 0 0 0 1 1h11a2 2 0 0 0 2-2V6a1 1 0 0 0-1-1h-2"/>
      </svg><span id="label">LAN sync</span>
    </button>
    <section id="panel" hidden aria-label="LAN sync">
      <div id="choose">
        <h2>Watch together</h2>
        <p>Open the same movie on each screen. Create a room or enter the code from another viewer.</p>
        <button id="create">Create room</button>
        <form><input id="pin" aria-label="Room code" placeholder="6-digit code" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]{6}" required>
          <button type="submit" id="join">Join</button></form>
      </div>
      <div id="active" hidden>
        <h2 id="state" aria-live="polite"></h2>
        <output id="code"></output>
        <p id="hint"></p>
        <button id="leave">Leave room</button>
      </div>
      <p role="alert" id="msg" hidden></p>
      <label id="quality">
        <input id="usePlex" type="checkbox" aria-labelledby="qualityLabel" aria-describedby="qualityHint">
        <span><span id="qualityLabel">Use Plex quality settings</span>
          <span id="qualityHint">Let this browser keep Maximum and automatic quality after a reload.</span>
        </span>
      </label>
    </section>`;
  const el = id => root.getElementById(id);
  const clock = () => performance.now();
  let video, pair, busy = false, lastDuration = 0, bar;

  // Read the item ID from Plex Web's existing playback reports. Never keep the
  // request URL (it can include credentials) or change Plex's network calls.
  function rememberPosition() {
    let current;
    function save(event) {
      const v = current?.video;
      if (!v || (event && event.target !== v) || !v.readyState || v.seeking ||
          !Number.isFinite(v.duration) || Math.abs(v.duration-current.duration) > 2) return;
      const pos = Math.floor(v.currentTime);
      if (event?.type === 'timeupdate' && Math.abs(current.last-pos) < 5) return;
      current.last = pos;
      try {
        if (v.ended || pos >= v.duration-5 || (pos < 5 && event?.type === 'seeked')) {
          localStorage.removeItem(current.key);
        } else if (pos >= 5) {
          localStorage.setItem(current.key, JSON.stringify({duration:current.duration, pos}));
        }
      } catch { /* Playback still works when storage is unavailable. */ }
    }
    function identify(entry) {
      if (!entry.name.includes('/:/timeline?') || (entry.responseStatus && entry.responseStatus !== 204)) return;
      const url = new URL(entry.name);
      if (url.origin !== location.origin || url.pathname !== '/:/timeline') return;
      const q = url.searchParams;
      const id = q.get('ratingKey');
      if (!/^\d+$/.test(id) || q.get('key') !== '/library/metadata/'+id) return;
      const key = 'plex-lan-sync:resume:'+id;
      const queueItem = q.get('playQueueItemID');
      const same = current?.key === key && current.queueItem === queueItem;
      if (q.get('state') === 'stopped') {
        if (same) current = null;
        return;
      }
      if (q.get('state') !== 'playing' || (same && current.video === video)) return;
      scan();
      const v = video;
      const duration = Number(q.get('duration'))/1000;
      if (!v || !(duration > 0) || Math.abs(v.duration-duration) > 2 ||
          Math.abs(v.currentTime-Number(q.get('time'))/1000) > 5) return;
      current = {video:v, key, queueItem, duration, last:0};
      // Only seek once, on a fresh start. Respect room sync and manual seeks.
      if (pair || busy || v.currentTime >= 5 || v.seeking) return;
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved?.duration === duration && Number.isFinite(saved.pos) &&
          saved.pos >= 5 && saved.pos < v.duration-5) v.currentTime = saved.pos;
    }
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        try { identify(entry); } catch { /* Ignore malformed data or blocked storage. */ }
      }
    }).observe({entryTypes:['resource']});
    for (const type of ['timeupdate','pause','seeked','ended']) document.addEventListener(type,save,true);
    window.addEventListener('pagehide',()=>save());
  }
  const say = text => {el('msg').hidden = !text; el('msg').textContent = text;};
  const usePlex = el('usePlex');
  el('quality').hidden = defaultQuality === null;
  function showQualityChoice() {
    try { usePlex.checked = localStorage.getItem(qualityKey) === 'plex'; }
    catch { el('quality').hidden = true; }
  }
  usePlex.onchange = () => {
    try {
      if (usePlex.checked) localStorage.setItem(qualityKey, 'plex');
      else localStorage.removeItem(qualityKey);
    } catch {
      usePlex.checked = !usePlex.checked;
      say('This browser couldn’t save the quality setting.');
    }
  };
  function fitPanel() {
    if (el('panel').hidden || !box.isConnected) return;
    const minRight=Math.min(innerWidth-24,316)+12;
    el('panel').style.right=Math.min(0,box.getBoundingClientRect().right-minRight)+'px';
  }
  function open(show) {
    if (show && (!box.isConnected || box.inert)) return;
    el('panel').hidden = !show;
    el('toggle').setAttribute('aria-expanded', String(show));
    if (show) {
      showQualityChoice();
      fitPanel();
    } else root.activeElement?.blur();
  }
  function display(count) {
    el('active').hidden = !pair;
    el('choose').hidden = !!pair;
    el('label').textContent = pair ? 'LAN sync \u00b7 ' + (count > 1 ? count : 'Waiting') : 'LAN sync';
    if (!pair) { el('code').textContent = ''; return; }
    el('code').textContent = pair.room;
    el('state').textContent = count + ' of ' + pair.capacity + ' seats in use';
    el('hint').textContent = count > 1 ? 'Anyone in the room can play, pause or seek.' :
      'On each other screen, open LAN sync and enter this code.';
  }
  async function send(body) {
    const ac = new AbortController();
    const timeout = setTimeout(() => ac.abort(), 4500);
    try {
      const r = await fetch('/lan-sync/room', {
        method:'POST', credentials:'omit', redirect:'error', cache:'no-store',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
        signal:ac.signal, keepalive:body.op === 'leave'
      });
      const result = await r.json();
      if (!r.ok) throw Object.assign(new Error(result.error), {roomError:true});
      return result;
    } finally { clearTimeout(timeout); }
  }
  function leave(notify=true) {
    const p=pair;
    pair=null;
    if (p) {
      clearTimeout(p.timer);
      if (notify) send({room:p.room,peer:p.peer,op:'leave'}).catch(()=>{});
    }
    display(0); say(''); open(false);
  }
  // Distinguish media events caused by the other viewer from local controls.
  function apply(p, r, lag) {
    const v=video;
    const changed=r.seq !== p.seq;
    p.seq=r.seq;
    const target=Math.min(v.duration, r.pos + (r.playing ? lag : 0));
    if (v.seeking || !v.readyState || !Number.isFinite(v.duration)) { p.seq=-1; return; }
    if (Math.abs(v.currentTime-target) > (changed || !r.playing ? 0.32 : 1.35)) {
      p.seekTarget=target;
      p.seekUntil=clock()+6000;
      v.currentTime=target;
    }
    if (r.playing === v.paused && !p.blocked) {
      p.transition = r.playing ? 'play' : 'pause';
      p.until=clock()+2000;
      if (r.playing) v.play().catch(error=>{
        if (pair!==p || error.name==='AbortError') return;
        p.blocked=true; p.transition=null;
        say('Press play in Plex to let this browser join playback.'); open(true);
      });
      else v.pause();
    }
  }
  async function tick(p) {
    if (p!==pair || p.running) return;
    clearTimeout(p.timer);
    p.running=true;
    const intent=p.pending;
    p.pending=null;
    const started=clock();
    let delay=480;
    try {
      const r=await send({op:intent?'set':'poll',room:p.room,peer:p.peer,
        ...(intent?{pos:video.currentTime,playing:!video.paused}:{})});
      if (pair!==p) return;
      if (p.offline) { p.offline=false; say(''); }
      const capacity = r.capacity ?? 2;
      if (r.count!==p.count || capacity!==p.capacity) {
        p.count=r.count; p.capacity=capacity; display(r.count);
      }
      if (!p.pending) apply(p,r,Math.min((clock()-started)/2000,0.35));
    } catch(e) {
      if (pair!==p) return;
      if (e.roomError) { leave(false); open(true); say(e.message); return; }
      p.offline=true; delay=1800;
      el('label').textContent='Reconnecting';
      p.count=0;
      if (intent) p.pending=true;
      say('Trying to reconnect to the Pi. Playback may drift.');
    } finally {
      p.running=false;
      if (pair===p) p.timer=setTimeout(()=>tick(p),p.pending&&!p.offline?0:delay);
    }
  }
  function command(e) {
    const p=pair;
    if (!p || e.target!==video || !video.readyState || !Number.isFinite(video.duration)) return;
    if (e.type==='seeked') {
      if (clock()<p.seekUntil && Math.abs(video.currentTime-p.seekTarget)<1.25) {
        p.seekUntil=0; return;
      }
    } else if (e.type===p.transition && clock()<p.until) {
      p.transition=null; return;
    }
    if (p.blocked) {p.blocked=false; say('');}
    p.pending=true;
    tick(p);
  }
  async function connect(op) {
    const v=video;
    if (!v || pair || busy) return;
    busy=true;
    el('create').disabled=el('join').disabled=true;
    say('');
    try {
      v.pause();
      const r=await send({op, room:el('pin').value, pos:v.currentTime,duration:v.duration});
      if (v!==video) {
        send({op:'leave',room:r.room,peer:r.peer}).catch(()=>{});
        return;
      }
      pair={room:r.room,peer:r.peer,count:r.count,capacity:r.capacity ?? 2,seq:-1};
      el('pin').value='';
      lastDuration=v.duration;
      display(r.count);
      apply(pair,r,0);
      tick(pair);
    } catch(e) {
      say(e.roomError ? e.message : 'The Pi could not be reached. Check the room service and try again.');
    } finally {
      busy=false;
      el('create').disabled=el('join').disabled=false;
    }
  }
  el('toggle').onclick=()=>open(el('panel').hidden);
  el('create').onclick=()=>connect('create');
  root.querySelector('form').onsubmit=e=>{e.preventDefault();connect('join');};
  el('leave').onclick=()=>leave();
  root.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')open(false);});
  for (const type of ['click','dblclick','keyup']) root.addEventListener(type,e=>e.stopPropagation());
  document.addEventListener('pointerdown',e=>{
    if (!e.composedPath().includes(box) && !el('panel').hidden) open(false);
  },true);
  // A suspended tab may wake up long after its last scheduled poll.
  function resumePolling() {
    if (pair && !document.hidden) tick(pair);
  }
  document.addEventListener('visibilitychange',resumePolling);
  window.addEventListener('online',resumePolling);
  window.addEventListener('pageshow',resumePolling);
  window.addEventListener('pagehide',e=>{if (!e.persisted) leave();});
  // Plex slides its top bar offscreen. The button travels with it. Close the
  // taller panel too, so its bottom cannot hang below the hidden controls.
  function barChanged() {
    if (!bar) return;
    box.inert = bar.className.includes('topBarHidden') || bar.hidden ||
      bar.getAttribute('aria-hidden')==='true' || getComputedStyle(bar).pointerEvents==='none';
    if (box.inert) open(false);
  }
  const barState = new MutationObserver(barChanged);
  function mount() {
    const player = video?.closest('[class*="Player-fullPlayerContainer-"]');
    const next = player
      ? player.querySelector('[class*="AudioVideoFullPlayer-topBar-"]')
      : document.querySelector('[class*="NavBar-container-"]');
    const anchor = player
      ? next?.querySelector('[data-testid="fullscreenButton"],[data-testid="exitFullscreenButton"]')
      : next?.querySelector('[data-testid="navbarAccountMenuTrigger"]');
    const group = anchor?.parentElement || (player && next?.querySelector('[class*="FullPlayerTopControls-topControls-"]'));
    if (next===bar && box.isConnected && box.parentElement===group) return;
    open(false);
    barState.disconnect();
    bar = null;
    if (!next || !group) {
      box.remove();
      return;
    }
    bar = next;
    group.insertBefore(box,anchor || null);
    barState.observe(bar,{attributes:true,attributeFilter:['class','hidden','aria-hidden','style']});
    barChanged();
  }
  function scan() {
    const v=[...document.querySelectorAll('video')].filter(x=>x.readyState>0 &&
      x.duration>0 && Number.isFinite(x.duration) && (x===video || x.clientWidth>100))
      .sort((a,b)=>b.clientWidth-a.clientWidth)[0];
    // Plex can temporarily clear the media buffer when resuming a paused tab.
    if (!v && pair && video?.isConnected) return;
    if (v!==video) {
      if (video) {
        leave();
        for (const type of ['play','pause','seeked']) video.removeEventListener(type,command);
      }
      video=v;
      if (v) {
        for (const type of ['play','pause','seeked']) v.addEventListener(type,command);
      }
    }
    if (pair && v && Math.abs(lastDuration-v.duration)>2) leave();
    if (!v) {
      barState.disconnect();
      bar=null;
      box.remove();
      return;
    }
    mount();
  }
  let queued = false;
  function scheduleScan() {
    if (queued) return;
    queued=true;
    requestAnimationFrame(()=>{queued=false;scan();});
  }
  // Reattach after a Plex render or a change between full and minimized video.
  new MutationObserver(()=>{
    if (video || document.querySelector('video')) scheduleScan();
  }).observe(document.documentElement,{childList:true,subtree:true});
  for (const type of ['loadedmetadata','durationchange','playing','emptied','fullscreenchange']) {
    document.addEventListener(type,scheduleScan,true);
  }
  window.addEventListener('resize',()=>{scheduleScan(); fitPanel();});
  scan();
  if (browserResume && window.PerformanceObserver) rememberPosition();
})();
