'use strict';
// Один и тот же интерфейс работает в двух режимах:
//  local  — приложение на компьютере (данные с трекера, можно всё менять);
//  public — сайт для друзей (только просмотр, данные из data.json).
const LOCAL = window.MODE === 'local';
const $ = s => document.querySelector(s);

let S = null;            // состояние
let live = null, liveAt = 0;
let filter = 'all';
let modal = null;        // {type:'game', gid} | {type:'settings'}
let lb = null;           // {gid, idx}

// ───────── утилиты ─────────
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function plural(n, a, b, c) { n = Math.abs(n) % 100; const d = n % 10; if (n > 10 && n < 20) return c; if (d > 1 && d < 5) return b; if (d === 1) return a; return c; }
function fmtDur(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
  if (h) return `${h} ч ${String(m).padStart(2, '0')} мин`;
  if (m) return `${m} мин`;
  return sec ? `${sec} с` : '0 мин';
}
function fmtHours(sec) { const h = (sec || 0) / 3600; return (h >= 10 ? Math.round(h) : Math.round(h * 10) / 10).toLocaleString('ru-RU') + ' ч'; }
function fmtClock(sec) { sec = Math.max(0, Math.floor(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }
function fmtDate(ts, withTime) { const d = new Date(ts); return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }) + (withTime ? ', ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : ''); }
function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'только что';
  if (s < 3600) { const m = Math.floor(s / 60); return `${m} ${plural(m, 'минуту', 'минуты', 'минут')} назад`; }
  if (s < 86400) { const h = Math.floor(s / 3600); return `${h} ${plural(h, 'час', 'часа', 'часов')} назад`; }
  return fmtDate(ts, true);
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3500); }

const PALETTE = ['#f2b84b', '#66b3ff', '#4fd18b', '#ff7eb6', '#b18cff', '#ff9b5b', '#5ee0d6', '#e6e36a', '#ff6b6b', '#9fb4d6', '#c9a27e', '#7fe07a'];
let colors = {};
function assignColors() {
  colors = {};
  const byId = S.games.slice().sort((a, b) => a.id.localeCompare(b.id));
  for (const g of byId) if (!(g.giver in colors)) colors[g.giver] = PALETTE[Object.keys(colors).length % PALETTE.length];
}
function giverChip(name) {
  const c = colors[name] || '#999';
  return `<span class="giver" style="background:${c}22;color:${c}"><i style="background:${c}">${esc(name[0] || '?')}</i>${esc(name)}</span>`;
}
const byId = id => S.games.find(g => g.id === id);

// ───────── «сейчас в игре» и время ─────────
function liveNow() {
  if (LOCAL) {
    if (!live || !live.now) return null;
    return { gid: live.now.gid, since: live.now.since, seconds: live.now.seconds + (Date.now() - liveAt) / 1000 };
  }
  const n = S.now_playing; if (!n) return null;
  const g = byId(n.gid); if (!g) return null;
  if (Date.now() - S.updated_at > 20 * 60 * 1000) return null; // данные устарели — не придумываем
  return { gid: n.gid, since: n.since, seconds: g.seconds + (Date.now() - S.updated_at) / 1000 };
}
function secondsOf(g) { const n = liveNow(); return n && n.gid === g.id ? n.seconds : g.seconds; }
function pctOf(g) { return g.hltb ? secondsOf(g) / (g.hltb * 3600) * 100 : 0; }
function currentGame() {
  const n = liveNow();
  if (n) return byId(n.gid);
  return S.games.find(g => g.status === 'playing') || S.games.find(g => g.status === 'queued') || null;
}
function badRows() {
  const bad = new Set();
  for (let i = 1; i < S.games.length; i++) {
    const a = S.games[i - 1], b = S.games[i];
    if (a.giver === b.giver && !(a.series && a.series === b.series)) bad.add(b.id);
  }
  return bad;
}
const shotUrl = (g, s, thumb) => `shots/${g.id}/${thumb ? 'thumbs/' : ''}${encodeURIComponent(s.f)}`;
const coverImg = (g, cls = 'cover') => g.cover
  ? `<img class="${cls}" src="${esc(g.cover)}" alt="" loading="lazy">`
  : `<div class="${cls} cover-ph">${esc(g.title)}</div>`;
function seriesTag(g) {
  if (!g.series) return '';
  const all = S.games.filter(x => x.series === g.series).sort((a, b) => a.series_index - b.series_index);
  return `<span class="series-tag">${esc((S.series_names || {})[g.series] || 'Серия')} · ${all.indexOf(g) + 1}/${all.length}</span>`;
}
function yearText(g) { return g.year ? g.year + (g.orig_year && g.orig_year !== g.year ? ` <span class="dim">(ориг. ${g.orig_year})</span>` : '') : ''; }
function statusPill(g) {
  const n = liveNow();
  if (n && n.gid === g.id) return '<span class="status-pill live">В игре</span>';
  return { queued: '<span class="status-pill queued">В очереди</span>', playing: '<span class="status-pill playing">Проходится</span>', done: '<span class="status-pill done">Пройдено</span>', dropped: '<span class="status-pill dropped">Брошено</span>' }[g.status];
}

// ───────── отрисовка ─────────
function renderAll() {
  if (!S) return;
  assignColors();
  document.title = S.title;
  $('#title').textContent = S.title;
  renderSummary();
  renderHero();
  renderFilters();
  renderQueue();
  renderGivers();
  renderFooter();
  renderModal();
  renderTimers();
}

function renderSummary() {
  const total = S.games.length;
  const done = S.games.filter(g => g.status === 'done').length;
  const played = S.games.reduce((a, g) => a + secondsOf(g), 0);
  const left = S.games.filter(g => g.status === 'queued' || g.status === 'playing').reduce((a, g) => a + Math.max(0, g.hltb * 3600 - secondsOf(g)), 0);
  const shots = S.games.reduce((a, g) => a + g.shots.length, 0);
  $('#summary').innerHTML = `
    <div class="stat"><b>${done} / ${total}</b><span>пройдено</span></div>
    <div class="stat"><b data-total>${fmtHours(played)}</b><span>наиграно</span></div>
    <div class="stat"><b>~${fmtHours(left)}</b><span>осталось</span></div>
    <div class="stat"><b>${shots}</b><span>${plural(shots, 'скриншот', 'скриншота', 'скриншотов')}</span></div>`;
  const acts = [];
  if (LOCAL && S.local.site_url) acts.push(`<a class="btn" href="${esc(S.local.site_url)}" target="_blank">Сайт для друзей ↗</a>`);
  if (LOCAL) acts.push(`<button class="btn" data-act="settings">⚙ Настройки</button>`);
  $('#topActions').innerHTML = acts.join('');
}

function heroBlock(g, inModal) {
  const n = liveNow(), isLive = n && n.gid === g.id;
  const pos = S.games.indexOf(g) + 1;
  let badge;
  if (isLive) badge = `<span class="badge live">Сейчас в игре · <span data-clock>0:00:00</span></span>`;
  else if (g.status === 'playing') badge = `<span class="badge">Проходится сейчас</span>`;
  else if (g.status === 'done') badge = `<span class="badge" style="background:rgba(79,209,139,.14);color:var(--green)">Пройдено${g.finished_at ? ' · ' + fmtDate(g.finished_at) : ''}</span>`;
  else if (g.status === 'dropped') badge = `<span class="badge" style="background:rgba(255,107,107,.14);color:var(--red)">Брошено</span>`;
  else badge = `<span class="badge">${g === currentGame() ? 'Следующая игра' : '№' + pos + ' в очереди'}</span>`;
  const pct = pctOf(g);
  const recent = g.shots.slice(-12).reverse();
  return `
    ${g.hero || g.cover ? `<div class="hero-bg" style="background-image:url('${esc(g.hero || g.cover)}')"></div>` : ''}
    <div class="hero-inner">
      <div>${coverImg(g)}</div>
      <div>
        ${badge}
        <h2>${esc(g.title)}</h2>
        <div class="meta">
          ${g.year ? `<span>${yearText(g)}</span>` : ''}
          ${g.genres ? `<span>${esc(g.genres)}</span>` : ''}
          ${seriesTag(g)}
        </div>
        <div class="meta" style="margin-top:8px"><span>Подарок:</span>${giverChip(g.giver)}</div>
        <div class="tiles">
          <div class="tile"><b data-sec="${g.id}">${fmtDur(secondsOf(g))}</b><span>наиграно</span></div>
          <div class="tile"><b>~${g.hltb} ч</b><span>примерно пройти</span></div>
          <div class="tile"><b data-pct="${g.id}">${Math.round(pct)}%</b><span>от примерного времени</span></div>
          <div class="tile"><b>${g.shots.length}</b><span>${plural(g.shots.length, 'скриншот', 'скриншота', 'скриншотов')}</span></div>
        </div>
        <div class="bar ${g.status === 'done' ? 'done' : pct > 100 ? 'over' : ''}"><div data-bar="${g.id}" style="width:${Math.min(100, pct)}%"></div></div>
        <div class="bar-label">
          <span>${g.started_at ? 'Начата ' + fmtDate(g.started_at) : 'Ещё не начата'}</span>
          <span>${g.session_count ? g.session_count + ' ' + plural(g.session_count, 'сессия', 'сессии', 'сессий') : ''}</span>
        </div>
        ${!inModal && recent.length ? `<div class="strip">${recent.map(s => `<img src="${shotUrl(g, s, true)}" data-shot="${g.id}|${esc(s.f)}" onerror="this.onerror=null;this.src='${shotUrl(g, s)}'" alt="">`).join('')}</div>` : ''}
        ${!inModal ? `<div class="hero-actions">
          <button class="btn" data-open="${g.id}">Подробнее${g.shots.length ? ' и все скриншоты' : ''}</button>
          ${LOCAL && g.status !== 'done' ? `<button class="btn green" data-status="${g.id}|done">✓ Пройдено</button>` : ''}
          ${steamTimeBtn(g)}
        </div>` : ''}
      </div>
    </div>`;
}

// игра запускалась ещё до трекера — предлагаем взять время из Steam
function steamTimeBtn(g) {
  if (!LOCAL || !g.steam_minutes || g.steam_minutes * 60 <= g.seconds + 300) return '';
  return `<button class="btn" data-steamtime="${g.id}" title="В Steam у этой игры уже есть наигранное время">⏱ Учесть время из Steam (${fmtDur(g.steam_minutes * 60)})</button>`;
}

function renderHero() {
  const g = currentGame();
  const el = $('#hero');
  if (!g) {
    const done = S.games.filter(x => x.status === 'done').length;
    el.innerHTML = `<div class="empty-hero"><h2>🎉 Все подарки пройдены!</h2><p>${done} ${plural(done, 'игра', 'игры', 'игр')} позади.</p></div>`;
    return;
  }
  el.innerHTML = heroBlock(g, false);
}

function renderFilters() {
  const f = [['all', 'Все'], ['queued', 'В очереди'], ['playing', 'Проходятся'], ['done', 'Пройдено'], ['dropped', 'Брошено']];
  const cnt = k => k === 'all' ? S.games.length : S.games.filter(g => g.status === k).length;
  $('#filters').innerHTML = f.filter(([k]) => k === 'all' || cnt(k)).map(([k, t]) => `<button class="chip ${filter === k ? 'on' : ''}" data-filter="${k}">${t} · ${cnt(k)}</button>`).join('')
    + (LOCAL ? `<button class="chip" data-act="shuffle" title="Заново составить порядок оставшихся игр">🎲 Перемешать очередь</button>` : '');
}

function renderQueue() {
  const bad = badRows();
  const n = liveNow();
  const rows = S.games.map((g, i) => {
    if (filter !== 'all' && g.status !== filter) return '';
    const pct = pctOf(g);
    const cls = [g.status, n && n.gid === g.id ? 'live' : '', bad.has(g.id) ? 'bad' : ''].join(' ');
    return `<div class="row ${cls}" data-open="${g.id}" ${bad.has(g.id) ? 'title="Две игры подряд от одного человека"' : ''}>
      <div class="num">${i + 1}</div>
      ${g.cover ? `<img src="${esc(g.cover)}" loading="lazy" alt="">` : '<div class="mini-ph"></div>'}
      <div style="min-width:0"><div class="t">${esc(g.title)}${seriesTag(g)}</div><div class="s">${g.year || ''}${g.genres ? ' · ' + esc(g.genres) : ''}</div></div>
      <div class="giver-col">${giverChip(g.giver)}</div>
      <div class="prog"><div class="bar ${g.status === 'done' ? 'done' : pct > 100 ? 'over' : ''}"><div data-bar="${g.id}" style="width:${Math.min(100, pct)}%"></div></div><span data-sec="${g.id}">${fmtDur(secondsOf(g))}</span> из ~${g.hltb} ч</div>
      <div class="st"><span class="st-text">${statusPill(g)}</span>${LOCAL ? `<span class="moves">
        <button class="icon-btn" data-move="${g.id}|-1" title="Выше">▲</button>
        <button class="icon-btn" data-move="${g.id}|1" title="Ниже">▼</button>
        ${g.status === 'queued' ? `<button class="icon-btn" data-next="${g.id}" title="Играть следующей">⤴</button>` : ''}
      </span>` : ''}</div>
    </div>`;
  }).join('');
  $('#queue').innerHTML = rows || '<p class="muted">Здесь пока пусто.</p>';
}

function renderGivers() {
  const map = {};
  for (const g of S.games) (map[g.giver] = map[g.giver] || []).push(g);
  const list = Object.entries(map).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  $('#givers').innerHTML = list.map(([name, gs]) => {
    const done = gs.filter(g => g.status === 'done').length;
    const sec = gs.reduce((a, g) => a + secondsOf(g), 0);
    return `<div class="gcard">
      <div class="gtop">${giverChip(name)}<span class="muted">${gs.length} ${plural(gs.length, 'игра', 'игры', 'игр')}</span></div>
      <div class="bar done"><div style="width:${done / gs.length * 100}%"></div></div>
      <div class="gnums"><span>пройдено <b>${done}</b> из ${gs.length}</span><span>наиграно <b>${fmtHours(sec)}</b></span></div>
      <div class="covers-mini">${gs.map(g => g.cover ? `<img src="${esc(g.cover)}" class="${g.status === 'done' ? 'd' : ''}" title="${esc(g.title)}" data-open="${g.id}" loading="lazy">` : '').join('')}</div>
    </div>`;
  }).join('');
}

function renderFooter() {
  if (LOCAL) {
    $('#footer').innerHTML = `Трекер работает · ${S.local.helper ? 'F12 и определение игр активны' : '<span style="color:var(--red)">помощник не запущен — F12 и определение игр не работают</span>'} · Steam: ${esc(S.local.steam)}`;
  } else {
    const n = S.now_playing && byId(S.now_playing.gid);
    $('#footer').innerHTML = `Данные обновлены ${ago(S.updated_at)}` + (n && !liveNow() ? ` · последней запускалась «${esc(n.title)}»` : '');
  }
}

function renderTimers() {
  if (!S) return;
  const n = liveNow();
  document.querySelectorAll('[data-sec]').forEach(el => { const g = byId(el.dataset.sec); if (g) el.textContent = fmtDur(secondsOf(g)); });
  document.querySelectorAll('[data-pct]').forEach(el => { const g = byId(el.dataset.pct); if (g) el.textContent = Math.round(pctOf(g)) + '%'; });
  document.querySelectorAll('[data-bar]').forEach(el => { const g = byId(el.dataset.bar); if (g) el.style.width = Math.min(100, pctOf(g)) + '%'; });
  document.querySelectorAll('[data-clock]').forEach(el => { if (n) el.textContent = fmtClock((Date.now() - n.since) / 1000); });
  const t = document.querySelector('[data-total]');
  if (t) t.textContent = fmtHours(S.games.reduce((a, g) => a + secondsOf(g), 0));
}

// ───────── окно игры ─────────
function renderModal() {
  const el = $('#modal');
  if (!modal) { el.hidden = true; el.innerHTML = ''; return; }
  // не перерисовываем, пока человек что-то печатает
  if (!el.hidden && el.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const scroll = el.scrollTop;
  el.innerHTML = modal.type === 'settings' ? settingsHTML() : gameHTML(byId(modal.gid));
  el.hidden = false;
  el.scrollTop = scroll;
}
function gameHTML(g) {
  if (!g) { modal = null; return ''; }
  const shots = g.shots.slice().reverse();
  const sessions = (g.sessions || []).slice().reverse();
  let body = '';
  if (LOCAL) {
    const b = (st, text, cls = '') => g.status === st ? '' : `<button class="btn ${cls}" data-status="${g.id}|${st}">${text}</button>`;
    body += `<div class="hero-actions" style="margin-top:20px">
      ${b('playing', '▶ Начать проходить')}${b('done', '✓ Пройдено', 'green')}${b('dropped', '✕ Бросить', 'red')}${b('queued', '↺ Вернуть в очередь')}
      ${g.status === 'queued' ? `<button class="btn" data-next="${g.id}">⤴ Играть следующей</button>` : ''}
      ${steamTimeBtn(g)}
    </div>
    <div class="section-title">Данные игры</div>
    <div class="form" id="gameForm">
      <div class="field"><label>Примерное время прохождения, ч</label><input name="hltb" type="number" min="0" step="0.5" value="${g.hltb}"></div>
      <div class="field"><label>Кто подарил</label><input name="giver" value="${esc(g.giver)}"></div>
      <div class="field"><label>Steam AppID</label><input name="appid" type="number" value="${g.appid || ''}"></div>
      <div class="field"><label>Моя оценка</label><select name="rating"><option value="">—</option>${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(r => `<option ${g.rating === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <div class="field" style="grid-column:1/-1"><label>Впечатления (видят друзья на сайте)</label><textarea name="review">${esc(g.review || '')}</textarea></div>
    </div>
    <div class="hero-actions"><button class="btn primary" data-save="${g.id}">Сохранить</button></div>`;
  } else if (g.rating || g.review) {
    body += `<div class="section-title">Впечатления</div><div class="review">${g.rating ? `<span class="stars">${g.rating}/10</span>${g.review ? '\n' : ''}` : ''}${esc(g.review || '')}</div>`;
  }
  body += `<div class="section-title">Скриншоты · ${shots.length}</div>`;
  body += shots.length
    ? `<div class="gallery">${shots.map(s => `<figure><img src="${shotUrl(g, s, true)}" data-shot="${g.id}|${esc(s.f)}" loading="lazy" onerror="this.onerror=null;this.src='${shotUrl(g, s)}'" alt=""><figcaption>${fmtDate(s.ts, true)}</figcaption></figure>`).join('')}</div>`
    : `<p class="muted">Пока нет. ${LOCAL ? 'Нажми F12 во время игры — скриншот появится здесь.' : ''}</p>`;
  if (sessions.length) {
    body += `<div class="section-title">Игровые сессии · ${g.session_count}</div><div class="sessions">${sessions.map(s =>
      `<div><span>${fmtDate(s[0], true)}</span><b>${fmtDur((s[1] - s[0]) / 1000)}</b></div>`).join('')}</div>`;
  }
  if (g.steam_minutes) body += `<p class="dim" style="margin-top:16px;font-size:13px">По данным Steam в игре всего: ${fmtDur(g.steam_minutes * 60)}</p>`;
  return `<div class="sheet"><button class="close" data-close>×</button>
    <div class="sheet-hero">${heroBlock(g, true)}</div>
    <div class="sheet-body">${body}</div></div>`;
}

// ───────── настройки (только в приложении) ─────────
function settingsHTML() {
  const st = S.local.settings, p = S.local.publish;
  let pub = '';
  if (p.busy) pub = '<div class="pub-status">Публикую…</div>';
  else if (p.last_error) pub = `<div class="pub-status err">Ошибка публикации: ${esc(p.last_error)}</div>`;
  else if (p.last_ok) pub = `<div class="pub-status ok">Опубликовано ${ago(p.last_ok)}${S.local.site_url ? ` — <a href="${esc(S.local.site_url)}" target="_blank">${esc(S.local.site_url)}</a> (GitHub обновляет сайт 1–2 минуты)` : ''}</div>`;
  return `<div class="sheet"><button class="close" data-close>×</button><div class="sheet-body" style="padding-top:26px">
  <h2 style="margin-bottom:18px">Настройки</h2>
  <div class="settings-grid">
    <div class="setting">
      <h3>Название</h3>
      <div class="inline"><input id="setTitle" value="${esc(st.title)}" style="max-width:380px"><button class="btn" data-act="saveTitle">Сохранить</button></div>
    </div>
    <div class="setting">
      <h3>Скриншоты по F12</h3>
      <select id="setCapture" style="max-width:520px">
        <option value="auto" ${st.capture === 'auto' ? 'selected' : ''}>Автоматически: берём скриншот Steam, а если его нет — снимаем сами</option>
        <option value="always" ${st.capture === 'always' ? 'selected' : ''}>Всегда снимать самому (будет дубль, если Steam тоже снимает)</option>
        <option value="off" ${st.capture === 'off' ? 'selected' : ''}>Только скриншоты Steam</option>
      </select>
      <p>Скриншоты Steam (F12 в оверлее) подхватываются сразу после того, как Steam их сохранит. Если оверлей в игре не работает, приложение само снимет активное окно.</p>
    </div>
    <div class="setting">
      <h3>Сайт для друзей</h3>
      <p>Сайт — копия этой страницы только для просмотра. Он бесплатно размещается на GitHub Pages и обновляется сам: когда запускаешь и закрываешь игру, делаешь скриншот и раз в 10 минут во время игры.</p>
      <ol>
        <li>Зарегистрируйся на <a href="https://github.com/signup" target="_blank">github.com</a> (если ещё нет аккаунта).</li>
        <li>Создай <b>пустой публичный</b> репозиторий: <a href="https://github.com/new" target="_blank">github.com/new</a>, например с именем <code>gifts</code>. Галочки README и прочие не ставь.</li>
        <li>Вставь его адрес ниже (вида <code>https://github.com/ник/gifts.git</code>) и нажми «Опубликовать сейчас». При первой отправке Git попросит войти в GitHub — войди в появившемся окне.</li>
        <li>В репозитории на GitHub открой Settings → Pages, в «Branch» выбери <code>main</code> и <code>/ (root)</code>, нажми Save.</li>
        <li>Через минуту сайт будет по адресу <code>https://ник.github.io/gifts/</code> — эту ссылку и отправляй друзьям.</li>
      </ol>
      <p>Репозиторий должен быть только для этого сайта: приложение каждый раз полностью перезаписывает его содержимое.</p>
      <div class="inline" style="margin-top:10px"><input id="setRepo" placeholder="https://github.com/ник/gifts.git" value="${esc(st.publish.repo)}" style="max-width:420px"></div>
      <div class="inline" style="margin-top:10px">
        <label class="inline"><input type="checkbox" id="setPublish" ${st.publish.enabled ? 'checked' : ''}> обновлять сайт автоматически</label>
        <button class="btn" data-act="saveRepo">Сохранить</button>
        <button class="btn primary" data-act="publishNow" ${p.busy ? 'disabled' : ''}>Опубликовать сейчас</button>
      </div>
      ${pub}
    </div>
    <div class="setting">
      <h3>Добавить подарок</h3>
      <p>Игра найдётся в Steam по названию (обложка, год, жанр) и встанет в очередь так, чтобы не было двух игр подряд от одного человека.</p>
      <div class="inline">
        <input id="addTitle" placeholder="Название игры" style="max-width:300px">
        <input id="addGiver" placeholder="Кто подарил" list="giversList" style="max-width:180px">
        <input id="addHltb" type="number" placeholder="~часов" style="max-width:100px">
        <datalist id="giversList">${S.local.givers.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        <button class="btn primary" data-act="addGame">Добавить</button>
      </div>
    </div>
    <div class="setting">
      <h3>Запуск</h3>
      <label class="inline"><input type="checkbox" id="setAutostart" ${st.autostart ? 'checked' : ''}> запускать трекер вместе с Windows (без окна, в фоне)</label>
      <p>Время считается, только пока трекер запущен. Окно приложения можно закрывать — трекер продолжит работать в фоне.</p>
      <div class="hero-actions"><button class="btn red" data-act="quit">Выключить трекер</button></div>
    </div>
  </div></div></div>`;
}

// ───────── просмотр скриншотов ─────────
function renderLightbox() {
  const el = $('#lightbox');
  if (!lb) { el.hidden = true; el.innerHTML = ''; return; }
  const g = byId(lb.gid); const shots = g ? g.shots.slice().reverse() : [];
  if (!shots.length) { lb = null; return renderLightbox(); }
  lb.idx = (lb.idx + shots.length) % shots.length;
  const s = shots[lb.idx];
  el.innerHTML = `<img src="${shotUrl(g, s)}" alt="">
    ${shots.length > 1 ? '<button class="lb-nav lb-prev" data-lb="-1">‹</button><button class="lb-nav lb-next" data-lb="1">›</button>' : ''}
    <div class="lb-bar"><span>${esc(g.title)} · ${fmtDate(s.ts, true)} · ${lb.idx + 1} / ${shots.length}</span>
      ${LOCAL ? `<button class="btn small red" data-delshot="${g.id}|${esc(s.f)}">Удалить</button>` : ''}
      <button class="btn small" data-lbclose>Закрыть (Esc)</button></div>`;
  el.hidden = false;
}

// ───────── действия ─────────
async function api(type, data = {}) {
  const r = await fetch('api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, ...data }) });
  const j = await r.json();
  if (!j.ok) { toast('Ошибка: ' + j.error); throw new Error(j.error); }
  await loadState();
  return j.result;
}

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-steamtime],[data-open],[data-status],[data-move],[data-next],[data-filter],[data-shot],[data-close],[data-save],[data-lb],[data-lbclose],[data-delshot]');
  if (!t) {
    if (e.target.id === 'modal') { modal = null; renderModal(); }
    else if (e.target.id === 'lightbox') { lb = null; renderLightbox(); }
    return;
  }
  const d = t.dataset;
  if (d.steamtime) { await api('useSteamTime', { gid: d.steamtime }); return toast('Время из Steam учтено'); }
  if (d.move) { e.stopPropagation(); const [gid, dir] = d.move.split('|'); return api('move', { gid, dir: +dir }); }
  if (d.next) {
    e.stopPropagation();
    const r = await api('playNext', { gid: d.next });
    return toast(r && r.reshuffled ? 'Поставил первой в очереди, остальные игры переставлены, чтобы не было двух подарков подряд от одного человека' : 'Поставил первой в очереди');
  }
  if (d.shot) { e.stopPropagation(); const [gid, f] = d.shot.split('|'); const g = byId(gid); lb = { gid, idx: g.shots.slice().reverse().findIndex(s => s.f === f) }; return renderLightbox(); }
  if (d.lb) { lb.idx += +d.lb; return renderLightbox(); }
  if (d.lbclose !== undefined) { lb = null; return renderLightbox(); }
  if (d.delshot) {
    const [gid, f] = d.delshot.split('|');
    if (!confirm('Убрать этот скриншот из приложения и с сайта?')) return;
    await api('deleteShot', { gid, f }); return renderLightbox();
  }
  if (d.open) { modal = { type: 'game', gid: d.open }; $('#modal').hidden = true; return renderModal(); }
  if (d.close !== undefined) { modal = null; return renderModal(); }
  if (d.filter) { filter = d.filter; renderFilters(); return renderQueue(); }
  if (d.status) {
    const [gid, status] = d.status.split('|');
    await api('setStatus', { gid, status });
    if (status === 'done') toast('Пройдено! 🎉 Следующая игра уже ждёт.');
    return;
  }
  if (d.save) {
    const f = $('#gameForm'); const v = n => f.querySelector(`[name=${n}]`).value;
    document.activeElement.blur();
    await api('updateGame', { gid: d.save, hltb: v('hltb'), giver: v('giver'), appid: v('appid'), rating: v('rating'), review: v('review') });
    return toast('Сохранено');
  }
  switch (d.act) {
    case 'settings': modal = { type: 'settings' }; $('#modal').hidden = true; return renderModal();
    case 'shuffle':
      if (!confirm('Заново составить порядок игр, которые ещё не начаты?')) return;
      await api('shuffle'); return toast('Очередь перемешана');
    case 'saveTitle': document.activeElement.blur(); await api('settings', { title: $('#setTitle').value }); return toast('Сохранено');
    case 'saveRepo': document.activeElement.blur(); await api('settings', { repo: $('#setRepo').value, publish: $('#setPublish').checked }); return toast('Сохранено');
    case 'publishNow': document.activeElement.blur(); await api('settings', { repo: $('#setRepo').value, publish: $('#setPublish').checked }); await api('publishNow'); return toast('Публикую сайт…');
    case 'addGame': {
      const title = $('#addTitle').value.trim(), giver = $('#addGiver').value.trim();
      if (!title || !giver) return toast('Впиши название и кто подарил');
      t.disabled = true; document.activeElement.blur();
      try {
        const r = await api('addGame', { title, giver, hltb: $('#addHltb').value });
        toast(r.found ? 'Игра найдена в Steam и добавлена' : 'Добавлено (в Steam не нашлась — AppID можно указать в карточке игры)');
      } finally { t.disabled = false; }
      return;
    }
    case 'quit':
      if (!confirm('Выключить трекер? Время игры перестанет считаться до следующего запуска.')) return;
      await fetch('api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"type":"quit"}' });
      document.body.innerHTML = '<div class="empty-hero"><h2>Трекер выключен</h2><p>Запусти «Подарки Steam», чтобы включить снова.</p></div>';
      S = null; return;
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'setCapture') api('settings', { capture: e.target.value }).then(() => toast('Сохранено'));
  if (e.target.id === 'setAutostart') api('settings', { autostart: e.target.checked }).then(() => toast(e.target.checked ? 'Трекер будет запускаться с Windows' : 'Автозапуск выключен'));
});
document.addEventListener('keydown', e => {
  if (lb) {
    if (e.key === 'Escape') { lb = null; renderLightbox(); }
    else if (e.key === 'ArrowLeft') { lb.idx--; renderLightbox(); }
    else if (e.key === 'ArrowRight') { lb.idx++; renderLightbox(); }
    return;
  }
  if (e.key === 'Escape' && modal) { modal = null; renderModal(); }
});

// ───────── загрузка и обновление ─────────
async function loadState() {
  const r = await fetch(LOCAL ? 'api/state' : 'data.json?t=' + Date.now(), { cache: 'no-store' });
  S = await r.json();
  if (LOCAL) { live = { rev: S.rev, now: S.now_playing ? { ...S.now_playing, seconds: (byId(S.now_playing.gid) || {}).seconds || 0 } : null }; liveAt = Date.now(); }
  renderAll();
  if (lb) renderLightbox();
}
async function poll() {
  try {
    if (LOCAL) {
      const l = await fetch('api/live', { cache: 'no-store' }).then(r => r.json());
      live = l; liveAt = Date.now();
      if (!S || l.rev !== S.rev) await loadState();
    } else {
      const r = await fetch('data.json?t=' + Date.now(), { cache: 'no-store' });
      const n = await r.json();
      if (!S || n.updated_at !== S.updated_at) { S = n; renderAll(); if (lb) renderLightbox(); }
    }
  } catch { /* трекер выключен или нет сети — попробуем позже */ }
}

loadState().catch(() => {
  $('#hero').innerHTML = `<div class="empty-hero"><h2>Не удалось загрузить данные</h2><p>${LOCAL ? 'Трекер не отвечает.' : 'Попробуй обновить страницу чуть позже.'}</p></div>`;
});
setInterval(poll, LOCAL ? 1500 : 60000);
setInterval(renderTimers, 1000);
if (!LOCAL) setInterval(() => S && renderFooter(), 30000);
