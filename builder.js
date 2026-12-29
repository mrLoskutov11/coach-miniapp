// Конструктор статистики (ADR-0052). Лист рисует сервер (exporters/composer) — та же отрисовка уходит файлом в чат.
// Здесь только раскладка: пока палец двигает блок, показываются слои блоков, затем снова готовый лист.
"use strict";
(() => {
const FMT = { story:1920, feed:1440, square:1080 }, ZONE = { story:[262,1580], feed:[62,1384], square:[54,1030] };
const NAMES = {
  metric: { distance:"Дистанция", time:"Время", elevation:"Набор", speed:"Скорость", power:"Мощность", np:"NP", wkg:"Вт/кг", hr:"Пульс",
    cadence:"Каденс", intervals:"Интервалы", rides:"Поездки", laps:"Круги", hr_max:"Макс. пульс", power_max:"Макс. мощность",
    speed_max:"Макс. скорость", work_kj:"Работа", date:"Дата",
    vs_everest:"Эверест", vs_kosygina:"Подъём на Косыгина", vs_ostankino:"Останкинская башня", vs_sadovoe:"Садовое кольцо", vs_mkad:"Круг по МКАД", vs_match:"Футбольный матч", vs_titanic:"Фильм «Титаник»" },
  chart: { power:"График мощности", heart:"График пульса", speed:"График скорости", altitude:"График высоты" },
  sticker: { ...CARD.stickers, ...CARD.overlays } };
const FIELDS = { distance:"Дистанция, км", time:"Время, ч:мм", elevation:"Набор, м", power:"Средняя мощность, Вт", np:"NP, Вт", weight:"Вес, кг (для Вт/кг)",
  hr:"Средний пульс", hr_max:"Макс. пульс", cadence:"Каденс", intervals:"Интервалы", rides:"Число поездок" };
const M = 64, W = 1080;
const blank = () => ({ fmt:"story", font:"wide", ink:"#FFFFFF", accent:"#FC4C02", bg:null, photo:null, dim:0.35, scale:2, blocks:[] });
const clean = (s) => ({ ...blank(), ...s, photo:null, blocks:s.blocks.filter(b => b.text !== "© OpenStreetMap") });  // первая версия ставила эту надпись сама
let source = null, spec = blank(), data = null, sel = null, past = [], grid = false, fitFile = null, photoData = null, label = "";
let auto = false;  // раскладку собрал сам конструктор: для другого источника соберём заново
let version = 0, timer, running = false, again = false, valid = false, sending = false, presets = null;

try {  // черновик раскладки на этом телефоне: без фото и данных поездки
  const d = JSON.parse(localStorage.getItem("coach-builder") || "null");
  if (d && Array.isArray(d.spec?.blocks)) { source = d.source; label = d.label || ""; auto = !!d.auto; spec = clean(d.spec); }
} catch (e) {}
const keep = () => { try { localStorage.setItem("coach-builder", JSON.stringify({ source, label, auto, spec:{ ...spec, photo:null } })); } catch (e) {} };

// ---------- раскладки: стартовые варианты строятся из того, что есть в источнике
const has = (k) => data && k in data.facts;
const first = (n, keys) => keys.filter(has).slice(0, n);
const metric = (key, x, y, size, more) => ({ kind:"metric", key, x, y, size, align:"left", label:true, unit:true, ...more });
const HERO = ["distance", "time", "rides", "power", "elevation"], REST = ["time", "elevation", "speed", "power", "np", "hr", "cadence", "rides", "wkg"];
const row = (keys, y, most) => { const size = Math.round(most * Math.min(1, 21 / keys.map(k => data.facts[k]).join("").length)); return keys.map((k, i) => metric(k, [M, 540, W - M][keys.length === 2 && i ? 2 : i], y, size, { align:["left", "center", "right"][keys.length === 2 && i ? 2 : i] })); };
const TEMPLATES = {
  route: ["Маршрут и итог", () => { const h = first(1, HERO), c = data.charts[0];
    return [data.route ? { kind:"route", x:90, y:280, w:900, h:700 } : c ? { kind:"chart", key:c, x:M, y:420, w:952, h:480, axis:true, label:true } : null,
      ...h.map(k => metric(k, M, 1030, 230)), ...row(first(3, REST.filter(k => !h.includes(k))), 1360, 74)]; }],
  column: ["Столбец цифр", () => { const keys = first(5, ["distance", ...REST]); const step = Math.min(300, 1300 / Math.max(1, keys.length));
    return keys.map((k, i) => metric(k, M, 290 + i * step, 150, i ? {} : { color:"accent" })); }],
  sensors: ["Датчики", () => { const c = data.charts, h = Math.min(300, 960 / Math.max(1, c.length));
    return [...c.map((k, i) => ({ kind:"chart", key:k, x:M, y:290 + i * (h + 24), w:952, h:h - (i < c.length - 1 ? 20 : 0), label:true, axis:i === c.length - 1 })),
      ...row(first(3, ["distance", "time", "power", "hr"]), 330 + c.length * (h + 24), 74)]; }],
  center: ["По центру", () => { const h = first(1, HERO);
    return [...h.map(k => metric(k, 540, 760, 240, { align:"center" })), ...first(2, REST.filter(k => !h.includes(k))).map((k, i) => metric(k, 540, 1080 + i * 190, 96, { align:"center" }))]; }],
  corner: ["Уголок", () => { const keys = first(3, ["distance", ...REST]);
    return [data.route ? { kind:"route", x:M, y:1010, w:300, h:260, thick:0.7 } : null, ...keys.map((k, i) => metric(k, M, 1300 + i * 96, 72, { label:false }))]; }],
  empty: ["Пустой лист", () => []] };
const LABELS = { left:"Влево", hmid:"По центру листа", right:"Вправо", top:"Вверх", vmid:"По середине", bottom:"Вниз" };
const ICONS = { left:"M3 3h2v18H3zM8 6h12v4H8zM8 14h7v4H8z", hmid:"M11 3h2v3h5v4h-5v4h3v4h-3v3h-2v-3H8v-4h3v-4H6V6h5z", right:"M19 3h2v18h-2zM4 6h12v4H4zM9 14h7v4H9z",
  top:"M3 3h18v2H3zM6 8h4v12H6zM14 8h4v7h-4z", vmid:"M3 11h3V6h4v5h4V8h4v3h3v2h-3v3h-4v-3h-4v5H6v-5H3z", bottom:"M3 19h18v2H3zM6 4h4v12H6zM14 9h4v7h-4z" };

const H = () => FMT[spec.fmt];
const block = () => spec.blocks[sel];
const isFree = (b) => b.kind === "text" || b.kind === "metric";
const zoomOf = (b) => b.zoom || 1;
// Масштаб на листе: текст, который не помещается по ширине, сервер уменьшает сам (cap), и жест продолжается от видимого размера.
const real = (i, b) => Math.min(zoomOf(b), data?.layers?.[i]?.cap ?? Infinity);
// Где блок b стоит сейчас. Слой нарисован сервером при l.at; сдвиг и общий масштаб от точки (x, y) считаются точно, без нового запроса.
function at(i, b = spec.blocks[i], part = "box") {
  const l = data?.layers?.[i];
  if (!l || !b || l.at.kind !== b.kind) return;
  if (b.kind === "chart" && part === "box") return [b.x, b.y, b.x + b.w * zoomOf(b), b.y + b.h * zoomOf(b)];
  const k = real(i, b) / real(i, l.at);
  return l[part].map((v, n) => n % 2 ? b.y + (v - l.at.y) * k : b.x + (v - l.at.x) * k);
}
const box = (i) => at(i);
const small = (i, b = spec.blocks[i]) => { const l = data?.layers?.[i]; return l?.small ? l.small * real(i, b) / real(i, l.at) : null; };
const SMALL = 14, READABLE = 20;  // мельче SMALL надпись не уменьшаем; мельче READABLE — предупреждаем
const least = (b) => { const words = b.label !== false || b.axis; return [words ? 180 : 60, 60 + (b.label !== false ? 48 : 0) + (b.axis ? 52 : 0)]; };  // график: место для подписей
const effective = (i, b) => (isFree(b) ? b.size : b.w) * real(i, b);
// Пределы коэффициента: мелкая надпись, размеры, которые принимает сервер, и край листа. Блок, уже выходящий за край, этот край не держит.
function limits(i, b, [ax, ay]) {
  const z = real(i, b), q = at(i, b);
  let lo = isFree(b) ? 14 / effective(i, b) : 60 / (b.kind === "sticker" ? effective(i, b) : Math.min(b.w, b.h) * z);
  let hi = isFree(b) ? 700 / effective(i, b) : Math.min(1400 / effective(i, b), b.kind === "sticker" ? Infinity : 2000 / (b.h * z));
  if (q) {
    const ink = at(i, b, "ink"), r = b.kind === "chart" ? q : [Math.min(q[0], ink[0] + 2), Math.min(q[1], ink[1] + 2), Math.max(q[2], ink[2] - 2), Math.max(q[3], ink[3] - 2)];
    if (small(i, b)) lo = Math.max(lo, SMALL / small(i, b));
    if (isFree(b)) hi = Math.min(hi, W / (q[2] - q[0]));
    for (const [e, a, end] of [[r[0], ax, 0], [r[1], ay, 0], [r[2], ax, W], [r[3], ay, H()]])
      if (end ? e > a + 1 && e <= end : e < a - 1 && e >= 0) hi = Math.min(hi, (end - a) / (e - a));
  }
  return [Math.min(1, lo), Math.max(1, hi)];
}
function scaled(i, b, k, [ax, ay]) {  // единственное место, где меняется общий масштаб: w, h и size остаются прежними
  const zoom = Math.round(real(i, b) * k * 1e5) / 1e5, r = zoom / real(i, b);
  return { ...b, zoom, x:Math.round(ax + (b.x - ax) * r), y:Math.round(ay + (b.y - ay) * r) };
}
const nameOf = (b) => b.kind === "text" ? `«${(b.text || "Текст").split("\n")[0].slice(0, 16)}»` : b.kind === "route" ? "Маршрут" : NAMES[b.kind][b.key];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const light = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.3 * (n >> 16) + 0.59 * (n >> 8 & 255) + 0.11 * (n & 255)) > 140; };
const alive = () => !!$("#builder");

function remember() { auto = false; past.push(JSON.stringify(spec)); if (past.length > 40) past.shift(); }
function edit(fn, quiet) { if (!quiet) remember(); fn(); changed(); }
function changed() { version++; valid = false; keep(); clearTimeout(timer); timer = setTimeout(load, 180); buttons(); }
function reformat(fmt) {  // раскладка переносится целиком: одинаковый масштаб, по центру полезной зоны
  const boxes = spec.blocks.map((b, i) => box(i)).filter(Boolean), [t, b] = ZONE[fmt];
  spec.fmt = fmt;
  if (!boxes.length) return;
  const y0 = Math.min(...boxes.map(q => q[1])), y1 = Math.max(...boxes.map(q => q[3])), k = Math.min(1, (b - t) / (y1 - y0));
  const dy = (t + b) / 2 - (y0 + y1) / 2 * k, dx = W / 2 * (1 - k);
  for (const q of spec.blocks) {
    q.x = Math.round(q.x * k + dx); q.y = Math.round(q.y * k + dy);
    for (const p of ["w", "h", "size"]) if (q[p]) q[p] = Math.max(p === "size" ? 14 : 60, Math.round(q[p] * k));
    if (q.kind === "route") q.thick = clamp((q.thick || 1) * k, 0.3, 2.5);
  }
}
function applyTemplate(key) {
  const fmt = spec.fmt;
  spec.fmt = "story"; spec.blocks = TEMPLATES[key][1]().filter(Boolean).map(b => ({ ...b, y:Math.round(b.y), ...(b.h ? { h:Math.round(b.h) } : {}) }));
  sel = null;
  return fmt;
}
async function useTemplate(key) {  // на другой формат раскладка переносится после измерения блоков сервером
  remember();
  const fmt = applyTemplate(key);
  if (fmt !== "story" && spec.blocks.length) { version++; await load(); reformat(fmt); } else spec.fmt = fmt;
  changed(); panel();
}

// ---------- связь с сервером
async function load() {
  if (!alive() || !source) return;
  if (running) { again = true; return; }
  running = true;
  const asked = version;
  let wait = 0;
  if (!data) state("Рисуем…");
  try {
    const r = await post("build", { source, spec }, 90000);
    if (!alive()) return;
    if (r.photo_gone) { spec.photo = photoData ? (await post("card_photo", { photo:photoData }, 90000)).photo : null; again = true; }
    else if (r.fit_gone && fitFile) { const f = await post("fit", fitFile, 120000); if (f.ok) again = true; else state(f.text, true); }
    else if (!r.ok) { data = null; valid = false; state(r.text, true); }
    else if (asked === version) {
      const fresh = !data;
      data = r; valid = true;
      data.layers.forEach((l, i) => { if (l) { l.at = { ...spec.blocks[i] }; if (isFree(l.at) && l.zoom < zoomOf(l.at) - 1e-9) l.cap = l.zoom; } });
      state(r.load.roads ? "Загружаем дороги. Для длинной поездки — до пары минут" : "");
      if (r.load.roads) wait = 2500;
      if (fresh && !spec.blocks.length && !past.length) { const fmt = applyTemplate("route"); spec.fmt = fmt; auto = true; keep(); again = true; version++; }
      else stage();
      if (fresh) panel();
    }
  } catch (e) {
    if (alive()) state(e.auth ? "Открой приложение из чата заново." : "Нет ответа. Раскладка сохранена.", !e.auth);
    again = false;
  } finally { running = false; }
  if (!alive()) return;
  buttons();
  if (again) { again = false; await load(); } else if (wait) timer = setTimeout(load, wait);
}
function state(text, retry) {
  const el = $("#bState");
  if (!el) return;
  el.textContent = text || "";
  if (!text || !retry) return;
  for (const [t, f] of [["Повторить", load], ["Сменить источник", () => pickSource()]]) {
    const b = document.createElement("button"); b.textContent = t; b.onclick = f; el.append(" ", b);
  }
}
async function send(what) {
  if (sending || !valid) return;
  sending = true; buttons();
  const info = $("#bInfo"); info.textContent = "Отправляем…";
  let text;
  try {
    const r = await post("build_send", { source, spec, what }, 180000);
    text = r.ok ? "Файл в чате. На iPhone: открой документ → «Поделиться» → «Сохранить в Файлы»." : r.text;
    haptic(r.ok ? "success" : "warning");
  } catch (e) { text = "Отправка не подтверждена. Проверь чат перед повтором."; }
  sending = false;
  if (!alive()) return toast(text);
  buttons(); info.textContent = text;
}

// ---------- лист
const pct = (v, of) => (v / of * 100) + "%";
function put(el, [x0, y0, x1, y1]) { el.style.left = pct(x0, W); el.style.top = pct(y0, H()); el.style.width = pct(x1 - x0, W); el.style.height = pct(y1 - y0, H()); }
function stage() {
  const sheet = $("#bSheet");
  if (hand) { late = true; return; }  // палец на листе: перерисуем, когда отпустит
  if (!sheet || !data?.layers) return;
  late = false;
  const stale = data.layers.some((l, i) => l && spec.blocks[i] && ["x", "y", "w", "h", "zoom"].some(k => l.at[k] !== spec.blocks[i][k]));
  sheet.classList.toggle("live", stale);  // сервер ещё не ответил: показываем слои на новых местах, а не прошлый лист
  sheet.classList.toggle("square", spec.fmt === "square");
  sheet.style.setProperty("--ratio", `${W}/${H()}`); sheet.style.setProperty("--h", H());
  sheet.style.backgroundColor = spec.bg && !spec.photo ? spec.bg : "";
  sheet.style.backgroundImage = spec.photo && photoData ? `linear-gradient(rgba(17,17,17,${spec.dim}),rgba(17,17,17,${spec.dim})),url(data:image/jpeg;base64,${photoData})` : "";
  $("#bStage").dataset.back = light(spec.ink) ? "dark" : "light";
  const focused = document.activeElement?.dataset?.i;
  sheet.replaceChildren();
  const flat = new Image(); flat.className = "b-flat"; flat.src = data.image; flat.alt = "Превью листа"; sheet.append(flat);
  if (grid) { const g = document.createElement("div"); g.className = "b-grid"; const [t, b] = ZONE[spec.fmt];
    g.innerHTML = `<i style="top:${pct(t, H())}"></i><i style="top:${pct(b, H())}"></i>`; sheet.append(g); }
  data.layers.forEach((l, i) => {
    if (!l || !at(i)) return;
    const art = new Image(); art.className = "b-art"; art.src = l.src; art.alt = ""; art.dataset.art = i; sheet.append(art);
  });
  data.layers.forEach((l, i) => {
    if (!l || !at(i)) return;
    const b = document.createElement("button");
    b.className = "b-item"; b.dataset.i = i; b.setAttribute("aria-label", nameOf(spec.blocks[i])); b.setAttribute("aria-pressed", String(i === sel));
    sheet.append(b); arrange(i, spec.blocks[i]);
    if (String(i) === focused) b.focus({ preventScroll:true });
  });
  if (sel !== null) grips(sel, block());
  list();
}
const gripLeft = (b) => isFree(b) && b.align === "right";
function grips(i, b) {
  const sheet = $("#bSheet"), q = at(i, b);
  if (!q) return;
  const handle = (id, side) => { let g = $("#" + id); if (!g) { g = document.createElement("div"); g.id = id; g.className = side ? "b-side" : "b-grip"; if (side) g.dataset.side = side; sheet.append(g); } return g; };
  if (b.kind === "chart") {  // ширина и высота отдельно — только у графика
    const px = sheet.getBoundingClientRect().width / W, tall = clamp((q[3] - q[1]) * px - 16, 24, 56), wide = clamp((q[2] - q[0]) * px - 44, 24, 56);
    const r = handle("bRight", "right"), d = handle("bBottom", "bottom");
    r.style.cssText = `left:${pct(q[2], W)};top:calc(${pct(q[1], H())} - 6px);height:${tall}px`;
    d.style.cssText = `left:calc(${pct((q[0] + q[2]) / 2, W)} - 11px);top:${pct(q[3], H())};width:${wide}px`;
  }
  const g = handle("bGrip");
  g.style.left = pct(gripLeft(b) ? q[0] : q[2], W); g.style.top = pct(q[3], H());
}
const SVG = "http://www.w3.org/2000/svg";
// График при другой ширине или высоте: линия строится по точкам, подписи — вырезки готового слоя, которые только сдвигаются.
function redraw(i, b) {
  const l = data.layers[i], a = l.at, z0 = zoomOf(a), z = zoomOf(b), floor = (c) => Math.max((c.label !== false ? 48 : 0) + 30, c.h - (c.axis ? 52 : 0));
  const top = b.label !== false ? 48 : 0, sx = b.w / a.w, sy = (floor(b) - top) / (floor(a) - top), drop = floor(b) - floor(a);
  const X = (x) => (b.x + x * sx * z).toFixed(1), Y = (y) => (b.y + (top + (y - top) * sy) * z).toFixed(1), path = (p) => "M" + p.map(([x, y]) => X(x) + " " + Y(y)).join("L");
  const title = l.live.marks.find(m => m[4] === "title"), value = l.live.marks.find(m => m[4] === "value");
  const tight = title && value && title[2] - title[0] + value[2] - value[0] + 30 > b.w;
  const placed = l.live.marks.filter(m => m !== value || !tight).map(([x0, y0, x1, y1, kind, tick]) => ({ x0:x0 - 2, y0:y0 - 2, x1:x1 + 2, y1:y1 + 2,
    dx:kind === "mark" ? tick * (sx - 1) : kind === "value" ? b.w - a.w : 0, dy:kind === "mark" ? drop : 0, label:kind === "mark" && x1 - x0 > 3 }));
  const labels = placed.filter(m => m.label), last = labels.at(-1);
  let edge = -Infinity;  // тесные подписи шкалы прячем сразу: сервер после жеста тоже оставит меньше делений
  for (const m of labels) if (m === last || m.x0 + m.dx > edge && m.x1 + m.dx < last.x0 + last.dx) edge = m.x1 + m.dx; else m.hide = true;
  const words = placed.filter(m => !m.hide).map(({ x0, y0, x1, y1, dx, dy }) => {
    return `<svg x="${b.x + (x0 + dx) * z}" y="${b.y + (y0 + dy) * z}" width="${(x1 - x0) * z}" height="${(y1 - y0) * z}" viewBox="${a.x + x0 * z0} ${a.y + y0 * z0} ${(x1 - x0) * z0} ${(y1 - y0) * z0}"><use href="#bInk${i}"/></svg>`;
  }).join("");
  let el = $(`[data-live="${i}"]`);
  if (!el) {
    el = document.createElementNS(SVG, "svg"); el.dataset.live = i; el.setAttribute("class", "b-live");
    el.innerHTML = `<defs><image id="bInk${i}" href="${l.src}" x="${l.ink[0]}" y="${l.ink[1]}" width="${l.ink[2] - l.ink[0]}" height="${l.ink[3] - l.ink[1]}" preserveAspectRatio="none"/></defs><g></g>`;
    $(`[data-art="${i}"]`).after(el);
  }
  el.setAttribute("viewBox", `0 0 ${W} ${H()}`);
  const [fill, line] = l.live.colors;
  el.lastElementChild.innerHTML = l.live.fill.map(p => `<path d="${path(p)}Z" fill="${fill}"/>`).join("")
    + l.live.line.map(p => `<path d="${path(p)}" fill="none" stroke="${line}" stroke-width="${l.live.thick * z}" stroke-linejoin="round" stroke-linecap="round"/>`).join("") + words;
}
function arrange(i, b) {  // слой, рамка и ручки блока на месте b
  const art = $(`[data-art="${i}"]`), frame = $(`.b-item[data-i="${i}"]`), q = at(i, b);
  if (!art || !frame || !q) return;
  const l = data.layers[i], other = b.kind === "chart" && (b.w !== l.at.w || b.h !== l.at.h);
  put(art, at(i, b, "ink")); put(frame, q);
  art.classList.toggle("b-off", other);
  if (other) redraw(i, b); else $(`[data-live="${i}"]`)?.remove();
}
function lay(i, b, lx = null, ly = null) {
  $("#bSheet").classList.add("live"); arrange(i, b);
  if (i === sel) grips(i, b);
  guides(lx === null ? [] : [lx], ly === null ? [] : [ly]);
}
function select(i) {
  if (sel === i) return;
  sel = i; stage(); panel();
}
function guides(xs, ys) {
  document.querySelectorAll(".b-guide").forEach(g => g.remove());
  for (const x of xs) { const g = document.createElement("div"); g.className = "b-guide"; g.style.cssText = `left:${pct(x, W)};top:0;bottom:0;width:1px`; $("#bSheet").append(g); }
  for (const y of ys) { const g = document.createElement("div"); g.className = "b-guide"; g.style.cssText = `top:${pct(y, H())};left:0;right:0;height:1px`; $("#bSheet").append(g); }
}
function snap(edges, lines, near) {  // ближайшая линия к любому из краёв: [сдвиг, линия]
  let best = [0, null], d = near;
  for (const e of edges) for (const l of lines) if (Math.abs(l - e) < d) { d = Math.abs(l - e); best = [l - e, l]; }
  return best;
}
function snapScale(q, [ax, ay], k, xs, ys, near, [lo, hi]) {  // одна линия задаёт общий коэффициент: оси не тянутся порознь
  let best = [k, null, null], d = near;
  for (const [edges, a, lines, n] of [[[q[0], q[2]], ax, xs, 1], [[q[1], q[3]], ay, ys, 2]])
    for (const e of edges) for (const l of lines) {
      const at = a + (e - a) * k, to = (l - a) / (e - a);
      if (Math.abs(e - a) > 1 && Math.abs(l - at) < d && to >= lo && to <= hi) { d = Math.abs(l - at); best = [to, null, null]; best[n] = l; }
    }
  return best;
}
// ---------- жесты: один палец или мышь двигает блок и ручки, два пальца меняют масштаб вокруг центра блока
const fingers = new Map();
let hand = null, late = false, pinched = -1e4;
function grab(i, mode, more) {
  const b = { ...spec.blocks[i] }, others = data.layers.map((l, j) => l && j !== i && at(j)).filter(Boolean), cells = grid ? Array.from({ length:33 }, (_, n) => n * 60) : [];
  hand = { i, mode, b, q:at(i, b), start:version, unit:W / $("#bSheet").getBoundingClientRect().width, moved:false, next:null,
    xs:[M, W / 2, W - M, ...others.flatMap(o => [o[0], (o[0] + o[2]) / 2, o[2]]), ...cells], ys:[...ZONE[spec.fmt], H() / 2, ...others.flatMap(o => [o[1], (o[1] + o[3]) / 2, o[3]]), ...cells], ...more };
}
function down(ev) {
  if (ev.isPrimary) { fingers.clear(); if (hand) { hand = null; stage(); } }  // прошлый жест оборвался без события
  if (ev.button || !data?.layers) return;
  const item = ev.target.closest(".b-item"), on = item && +item.dataset.i;
  if (fingers.size > 1) return;
  fingers.set(ev.pointerId, { x:ev.clientX, y:ev.clientY, on });
  if (fingers.size === 2) return pinch();
  const mode = ev.target.id === "bGrip" ? "corner" : ev.target.dataset.side || (item ? "move" : null), i = mode === "move" ? on : sel;
  if (!mode || !at(i)) return;
  ev.preventDefault();
  grab(i, mode, { ids:[ev.pointerId], x0:ev.clientX, y0:ev.clientY });
}
function pinch() {
  const [a, c] = [...fingers.values()], rect = $("#bSheet").getBoundingClientRect(), unit = W / rect.width;
  const mx = ((a.x + c.x) / 2 - rect.left) * unit, my = ((a.y + c.y) / 2 - rect.top) * unit, q = sel === null ? null : at(sel), pad = 24 * unit;
  const touched = [a.on, c.on].filter(i => i !== null && i !== undefined);
  // выбранный блок может быть меньше двух пальцев: он главный, если палец на нём, он между пальцами или пальцы на пустом месте
  const i = q && (!touched.length || touched.includes(sel) || mx > q[0] - pad && mx < q[2] + pad && my > q[1] - pad && my < q[3] + pad) ? sel : touched[0];
  if (hand?.moved) { arrange(hand.i, hand.b); guides([], []); }  // начатый первым пальцем сдвиг отменяется; сам лист не пересоздаём — пропали бы события пальцев
  hand = null;
  if (i === undefined || !at(i)) return;
  const r = at(i);
  grab(i, "pinch", { ids:[...fingers.keys()], far:Math.hypot(a.x - c.x, a.y - c.y), center:[(r[0] + r[2]) / 2, (r[1] + r[3]) / 2] });
}
function drag(e) {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  f.x = e.clientX; f.y = e.clientY;
  if (!hand || !hand.ids.includes(e.pointerId) || version !== hand.start || !alive()) return;
  const { i, mode, b, q, unit, xs, ys } = hand, near = 6 * unit, z = zoomOf(b);
  let t, lx = null, ly = null;
  if (mode === "pinch") {
    const [a, c] = hand.ids.map(id => fingers.get(id)), far = Math.max(1, Math.hypot(a.x - c.x, a.y - c.y));
    if (!hand.moved) { if (Math.abs(far - hand.far) < 4) return; hand.moved = true; hand.far = Math.max(1, far); }
    const range = limits(i, b, hand.center);
    let k = clamp(far / hand.far, ...range);
    if (k !== 1) [k, lx, ly] = snapScale(q, hand.center, k, xs, ys, near, range);
    t = scaled(i, b, k, hand.center);
  } else {
    let dx = (e.clientX - hand.x0) * unit, dy = (e.clientY - hand.y0) * unit;
    if (!hand.moved && Math.hypot(dx, dy) < 5 * unit) return;
    if (!hand.moved) { hand.moved = true; if (mode === "move") document.querySelectorAll(".b-grip,.b-side").forEach(g => g.remove()); }
    if (mode === "move") {
      const [sx, x] = snap([q[0], (q[0] + q[2]) / 2, q[2]].map(v => v + dx), xs, near), [sy, y] = snap([q[1], (q[1] + q[3]) / 2, q[3]].map(v => v + dy), ys, near);
      lx = x; ly = y;
      t = { ...b, x:b.x + Math.round(clamp(dx + sx, 40 - q[2], W - 40 - q[0])), y:b.y + Math.round(clamp(dy + sy, 40 - q[3], H() - 40 - q[1])) };
    } else if (mode === "corner") {  // проекция на диагональ блока: ручка идёт за пальцем
      const from = [b.x, b.y], vx = (gripLeft(b) ? q[0] : q[2]) - b.x, vy = q[3] - b.y, range = limits(i, b, from);
      let k;
      [k, lx, ly] = snapScale(q, from, clamp(1 + (dx * vx + dy * vy) / (vx * vx + vy * vy), ...range), xs, ys, near, range);
      t = scaled(i, b, k, from);
    } else {
      const wide = mode === "right", p = wide ? "w" : "h", edge = wide ? q[2] : q[3], end = wide ? W : H(), start = wide ? b.x : b.y, now = edge - start;
      const [s, l] = snap([edge + (wide ? dx : dy)], wide ? xs : ys, near), most = edge <= end ? end - start : Math.max(now, wide ? 1400 : 2000);
      const size = clamp(now + (wide ? dx : dy) + s, Math.min(now, least(b)[wide ? 0 : 1] * z), most);
      t = { ...b, [p]:Math.round(size / z) };
      if (l !== null && Math.abs(start + size - l) < 1) wide ? lx = l : ly = l;
    }
  }
  hand.next = t;
  lay(i, t, lx, ly);
}
function drop(e) {
  if (!fingers.delete(e.pointerId) || !hand?.ids.includes(e.pointerId)) return;
  const { i, mode, moved, next, start } = hand;
  hand = null;
  if (mode === "pinch") pinched = performance.now();
  if (!alive()) return;
  guides([], []);
  if (moved && next && e.type === "pointerup" && version === start) { sel = i; edit(() => Object.assign(spec.blocks[i], next)); stage(); panel(); }
  else { if (moved || late || mode === "pinch") stage(); if (!moved && mode !== "pinch") select(i); }
}
window.addEventListener("pointermove", drag); window.addEventListener("pointerup", drop); window.addEventListener("pointercancel", drop);
function keys(e) {
  const i = e.target.dataset?.i;
  if (i === undefined) return;
  const step = e.shiftKey ? 50 : 5, d = { ArrowLeft:[-step, 0], ArrowRight:[step, 0], ArrowUp:[0, -step], ArrowDown:[0, step] }[e.key];
  if (d) { e.preventDefault(); sel = +i; edit(() => { block().x += d[0]; block().y += d[1]; }); }
  else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); sel = +i; removeBlock(); }
}
function removeBlock(i = sel) { edit(() => spec.blocks.splice(i, 1)); data?.layers?.splice(i, 1); sel = null; stage(); panel(); }
function align(how) {
  const b = block(), q = box(sel), [t, z] = ZONE[spec.fmt];
  if (!q) return;
  const free = b.kind === "text" || b.kind === "metric";
  edit(() => {
    if (how === "top") b.y += Math.round(t - q[1]);
    else if (how === "bottom") b.y += Math.round(z - q[3]);
    else if (how === "vmid") b.y += Math.round((H() - q[1] - q[3]) / 2);
    else if (free) { b.align = { left:"left", hmid:"center", right:"right" }[how]; b.x = { left:M, hmid:W / 2, right:W - M }[how]; }
    else b.x += Math.round({ left:M - q[0], hmid:(W - q[0] - q[2]) / 2, right:W - M - q[2] }[how]);
  });
}

// ---------- панели
const chips = (key, items, now) => `<div class="chips">${Object.entries(items).map(([k, v]) => `<button data-k="${key}" data-v="${esc(k)}" aria-pressed="${String(now) === k}">${v}</button>`).join("")}</div>`;
const field = (title, body) => `<fieldset class="studio-group"><legend>${title}</legend>${body}</fieldset>`;
const range = (key, title, min, max, step, v) => `<label class="studio-line"><span>${title}</span><input type="range" data-r="${key}" min="${min}" max="${max}" step="${step}" value="${v}"></label>`;
const dot = (c) => `<span class="swatch" style="background:${c}"></span>`;
const colour = (key, items, now, value) => `<div class="chips">${Object.entries(items).map(([k, v]) => `<button data-k="${key}" data-v="${k}" aria-pressed="${String(now).toLowerCase() === k.toLowerCase()}">${v}</button>`).join("")}
  <label class="file" style="margin:0">Свой <input type="color" data-c="${key}" value="${value}"></label></div>`;
function sizes(b) {
  const now = effective(sel, b), z = zoomOf(b), [lo, hi] = limits(sel, b, [b.x, b.y]), [mw, mh] = b.kind === "chart" ? least(b).map(v => v * z) : [];
  return range("zoom", "Размер", Math.floor(now * lo), Math.ceil(now * hi), 1, Math.round(now))
    + (b.kind === "chart" ? range("w", "Только ширина", Math.min(mw, b.w * z), Math.max(b.w * z, Math.min(1080, W - b.x)), 1, b.w * z) + range("h", "Только высота", Math.min(mh, b.h * z), Math.max(b.h * z, Math.min(1500, H() - b.y)), 1, b.h * z) : "")
    + '<p class="muted" id="bHint"></p>';
}
function hint() {
  const el = $("#bHint"), v = sel === null ? null : small(sel);
  if (el) el.textContent = v && v < READABLE - 0.05 ? "Мелкие подписи на телефоне могут плохо читаться. Увеличь блок или убери подписи." : "";
}
function panel() {
  const el = $("#bPanel");
  if (!el) return;
  const b = sel === null ? null : block();
  if (!b) {
    el.innerHTML = `<h2>Лист</h2>
      ${field("Формат", chips("fmt", CARD.formats, spec.fmt))}
      ${field("Фон", `${colour("bg", { "null":"Прозрачный", "#EFEBE3":dot("#EFEBE3") + "Бумага", "#222222":dot("#222222") + "Уголь" }, spec.photo ? "" : spec.bg, spec.bg || "#1d3b36")}
        <div class="chips" style="margin-top:6px"><label class="file" style="margin:0">Своё фото<input type="file" accept="image/*" id="bPhoto"></label>${spec.photo ? '<button id="bNoPhoto">Убрать фото</button>' : ""}</div>
        ${spec.photo ? range("dim", "Затемнение", 0, 0.8, 0.05, spec.dim) : ""}`)}
      ${field("Основной цвет", colour("ink", { "#FFFFFF":dot("#fff") + "Белый", "#111111":dot("#111") + "Чёрный" }, spec.ink, spec.ink))}
      ${field("Акцент", colour("accent", { "#FC4C02":dot("#fc4c02") + "Оранжевый", "#FFFFFF":dot("#fff") + "Белый", "#111111":dot("#111") + "Чёрный" }, spec.accent, spec.accent))}
      ${field("Шрифт", chips("font", CARD.fonts, spec.font))}
      ${field("Размер файла", chips("scale", { 1:`${W} × ${H()}`, 2:`${W * 2} × ${H() * 2}` }, spec.scale))}
      <button class="btn ghost wide" id="bReset">Сбросить лист</button>`;
  } else {
    const free = b.kind === "text" || b.kind === "metric";
    el.innerHTML = `<div class="between"><h2>${esc(nameOf(b))}</h2><button class="btn ghost" id="bDone">Готово</button></div>
      ${data && !box(sel) && !(b.kind === "text" && !b.text) ? '<p class="muted">В этом источнике нет данных для блока. На листе он не рисуется.</p>' : ""}
      ${b.kind === "text" ? field("Текст", `<textarea id="bText" rows="2" maxlength="200" aria-label="Текст блока">${esc(b.text)}</textarea>`) : ""}
      ${field("Положение", `<div class="b-icons">${Object.entries(ICONS).map(([k, d]) => `<button data-al="${k}" aria-label="${LABELS[k]}" title="${LABELS[k]}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></button>`).join("")}</div>`)}
      ${field("Размер", sizes(b))}
      ${field("Цвет", colour("color", { ink:dot(spec.ink) + "Основной", accent:dot(spec.accent) + "Акцент" }, b.color || (free ? "ink" : "accent"), /^#/.test(b.color || "") ? b.color : spec.accent))}
      ${b.kind === "chart" || b.kind === "route" ? "" : field("Шрифт", chips("font", { "null":"Как у листа", ...CARD.fonts }, b.font ?? null))}
      ${b.kind === "metric" ? field("Подписи", `<div class="chips"><button data-t="label" aria-pressed="${b.label !== false}">Название</button><button data-t="unit" aria-pressed="${b.unit !== false}">Единица</button></div>`) : ""}
      ${b.kind === "chart" ? field("Оформление", `<div class="chips"><button data-t="label" aria-pressed="${b.label !== false}">Заголовок</button><button data-t="axis" aria-pressed="${!!b.axis}">Шкала</button></div>${range("fill", "Заливка", 0, 1, 0.02, b.fill ?? 0.28)}`) : ""}
      ${b.kind === "route" || b.key in CARD.overlays ? field("Линия", chips("line", CARD.lines, b.line || "solid") + (b.kind === "route" ? range("thick", "Толщина", 0.3, 2.5, 0.1, b.thick ?? 1) : ""))
        + field("Дороги вокруг", range("roads_alpha", "Видимость", 0, 1, 0.02, b.roads_alpha ?? 0) + range("roads_reach", "Дальность", 0, 1, 0.05, b.roads_reach ?? 0.25)
          + '<p class="muted">0 — без дорог. Для дорог на сервер OpenStreetMap уходит только прямоугольник района, без трека.</p>') : ""}
      ${field("Слой", '<div class="chips"><button data-o="1">Выше</button><button data-o="-1">Ниже</button><button data-o="copy">Дублировать</button><button data-o="del">Удалить</button></div>')}`;
  }
  list(); hint();
}
function list() {
  const el = $("#bList");
  if (!el) return;
  el.innerHTML = `<button data-n="" aria-pressed="${sel === null}">Лист</button>` + spec.blocks.map((b, i) => `<button data-n="${i}" aria-pressed="${i === sel}" class="${valid && !box(i) && !(b.kind === "text" && !b.text) ? "none" : ""}">${esc(nameOf(b))}</button>`).join("");
}
function buttons() {
  if (!alive()) return;
  $("#bUndo").disabled = !past.length;
  $("#bGridBtn").setAttribute("aria-pressed", String(grid));
  hint();
  const none = !valid || sending || !data?.layers?.some(Boolean);
  $("#bPng").disabled = $("#bParts").disabled = none; $("#bPdf").disabled = none || !!spec.photo;
  if (valid && !sending) $("#bInfo").textContent = `PNG ${W * spec.scale} × ${H() * spec.scale}${spec.bg || spec.photo ? "" : ", прозрачный фон"}.${spec.photo ? " PDF с фотографией не бывает." : ""} ${data?.note || ""}`;
}
function setSheet(k, v) {
  if (k === "fmt") return reformat(v);
  if (k === "scale") { spec.scale = +v; return; }
  if (k === "bg") {
    spec.bg = v; spec.photo = null;
    if (v && ["#FFFFFF", "#111111"].includes(spec.ink.toUpperCase()) && light(v) === light(spec.ink)) spec.ink = light(v) ? "#111111" : "#FFFFFF";  // иначе надписи пропадут
    return;
  }
  spec[k] = v;
}
function add(b) {
  const low = Math.max(ZONE[spec.fmt][0], ...(data?.layers || []).filter(Boolean).map(l => l.box[3] + 40));
  const tall = b.h || (b.kind === "sticker" ? 600 : (b.size || 120) * 1.3);
  b.y = Math.round(low + tall <= ZONE[spec.fmt][1] ? low : (H() - tall) / 2);
  edit(() => spec.blocks.push(b)); sel = spec.blocks.length - 1;
}
function openAdd() {
  if (!data) return;
  const on = (kind, key) => spec.blocks.findIndex(b => b.kind === kind && (b.key || "") === (key || ""));
  const group = (title, kind, keys, extra = {}) => keys.length ? field(title, `<div class="chips">${keys.map(k => `<button data-add="${kind}" data-key="${k}" aria-pressed="${on(kind, k) >= 0}">${esc(kind === "route" ? "Маршрут" : NAMES[kind][k])}${extra[k] ? ` <span class="meta">${esc(extra[k])}</span>` : ""}</button>`).join("")}</div>`) : "";
  const missing = [...Object.keys(NAMES.chart).filter(k => !data.charts.includes(k)).map(k => NAMES.chart[k].toLowerCase()), ...(data.route ? [] : ["маршрут"])];
  openSheet(`<h2 id="sheetTitle">Элементы листа</h2><p class="muted">Нажми, чтобы добавить. Нажми ещё раз, чтобы убрать.</p>
    ${group("Цифры", "metric", Object.keys(NAMES.metric).filter(k => has(k) && !k.startsWith("vs_")), data.facts)}
    ${group("Сравнения · сколько раз", "metric", Object.keys(NAMES.metric).filter(k => has(k) && k.startsWith("vs_")), data.facts)}
    ${group("Графики и маршрут", "chart", data.charts)}${data.route ? `<div style="margin-top:6px">${group("", "route", [""]).replace("<legend></legend>", "")}</div>` : ""}
    ${field("Надпись", '<div class="chips"><button data-add="text">Добавить текст</button></div>')}
    ${group("Готовые накладки", "sticker", data.stickers)}
    ${missing.length ? `<p class="muted">Нет в этом источнике: ${missing.join(", ")}.</p>` : ""}
    <button class="btn primary wide" data-close>Готово</button>`);
  const body = $("#sheetBody");
  body.onclick = (e) => {
    const t = e.target.closest("[data-add]");
    if (!t) return;
    const kind = t.dataset.add, key = t.dataset.key, i = kind === "text" ? -1 : on(kind, key);
    if (i >= 0) { removeBlock(i); t.setAttribute("aria-pressed", "false"); return; }
    if (spec.blocks.length >= 24) { toast("На листе может быть до 24 элементов"); return; }
    add(kind === "metric" ? metric(key, M, 0, 120) : kind === "text" ? { kind, text:"Текст", x:M, size:64, align:"left" }
      : kind === "chart" ? { kind, key, x:M, w:952, h:220, label:true, axis:false } : kind === "route" ? { kind, x:140, w:800, h:620 } : { kind, key, x:140, w:800 });
    panel(); t.setAttribute("aria-pressed", "true");
    if (kind === "text") { closeSheet(); $("#bText")?.focus(); $("#bText")?.select(); }
  };
}
async function openTemplates() {
  if (!data) return;
  const draw = () => {
    openSheet(`<h2 id="sheetTitle">Шаблоны</h2><p class="muted">Стартовая раскладка: всё можно подвинуть и убрать. Текущая вернётся кнопкой «Отменить».</p>
      <div class="chips">${Object.entries(TEMPLATES).map(([k, [n]]) => `<button data-tpl="${k}">${n}</button>`).join("")}</div>
      <h3 style="margin-top:18px">Мои</h3>
      <div id="bMine">${presets === null ? '<p class="muted">Загружаем…</p>' : presets.length ? presets.map((p, i) => `<div class="b-mine"><button class="btn ghost" data-my="${i}">${esc(p.name)}</button><button class="btn ghost" data-rm="${i}" aria-label="Удалить «${esc(p.name)}»">Удалить</button></div>`).join("") : '<p class="muted">Пока пусто. Сохрани текущую раскладку, чтобы применять её к другим поездкам.</p>'}</div>
      <label>Название<input class="search" id="bName" maxlength="40" placeholder="Например, Воскресная длинная"></label>
      <button class="btn primary wide" id="bSave" ${spec.blocks.length ? "" : "disabled"}>Сохранить раскладку</button>
      <p class="muted">Сохраняются блоки, шрифты и цвета. Данные поездки и фото не сохраняются.</p>`);
    $("#sheetBody").onclick = async (e) => {
      const t = e.target.closest("[data-tpl],[data-my],[data-rm]");
      if (!t) return;
      if (t.dataset.tpl) { closeSheet(); return useTemplate(t.dataset.tpl); }
      if (t.dataset.my) { const p = presets[+t.dataset.my]; closeSheet(); sel = null; edit(() => { spec = clean(JSON.parse(JSON.stringify(p.spec))); }); panel(); return; }
      if (t.dataset.sure !== "1") { t.dataset.sure = "1"; t.textContent = "Точно удалить?"; return; }
      await mine("preset_delete", { id:presets[+t.dataset.rm].id });
    };
    $("#bSave").onclick = () => { const name = $("#bName").value.trim(); if (!name) { $("#bName").focus(); toast("Дай раскладке название"); return; } mine("preset_save", { name, spec:{ ...spec, photo:null } }, "Раскладка сохранена"); };
  };
  const mine = async (action, body, done) => {
    const typed = $("#bName")?.value;
    try { const r = await post(action, body); if (r.ok) { presets = r.items; if ($("#bMine")) { draw(); if (!done && typed) $("#bName").value = typed; } if (done) toast(done); } else toast(r.text); }
    catch (e) { toast("Не получилось. Проверь связь и повтори."); if (presets === null && $("#bMine")) $("#bMine").innerHTML = '<p class="muted">Список не загрузился.</p>'; }
  };
  draw();
  if (presets === null) mine("presets", {});
}

// ---------- источник
function setSource(next, text) {
  source = next; label = text; data = null; valid = false; sel = null;
  if (auto) spec.blocks = [];
  closeSheet(); keep(); version++;
  if (current !== "builder" || !$("#bSheet")) show("builder"); else { $("#bSrc").textContent = text; load(); }
}
function pickSource(tab) {
  const kinds = { ride:"Поездка", period:"Период", manual:"Свои цифры", fit:"FIT-файл" };
  tab = tab || source?.kind || "ride";
  openSheet(`<h2 id="sheetTitle">Откуда взять данные</h2><div class="chips" style="margin:12px 0">${Object.entries(kinds).map(([k, v]) => `<button data-src="${k}" aria-pressed="${k === tab}">${v}</button>`).join("")}</div><div id="bPick"></div>`);
  const el = $("#bPick");
  $("#sheetBody").onclick = (e) => { const t = e.target.closest("[data-src]"); if (t) pickSource(t.dataset.src); };
  ({ ride:pickRide, period:pickPeriod, manual:pickManual, fit:pickFit })[tab](el);
}
async function pickRide(el) {
  el.innerHTML = '<p class="muted">Загружаем поездки…</p>';
  try {
    const r = await api("/api/history"), rides = r.items.filter(x => x.minutes);
    if (!el.isConnected) return;
    el.innerHTML = rides.length ? rides.map((x, i) => `<button class="b-pick" data-p="${i}"><b>${esc(x.name)}</b><span class="meta">${longDate(x.date)}, ${x.minutes} мин${x.avg_power ? `, ${Math.round(x.avg_power)} Вт` : ""}</span></button>`).join("") : '<p class="muted">За полгода поездок нет. Попробуй период, свои цифры или FIT-файл.</p>';
    el.onclick = (e) => { const t = e.target.closest("[data-p]"); if (t) { const x = rides[+t.dataset.p]; setSource({ kind:"ride", id:x.id }, `${x.name}, ${ddmm(x.date)}`); } };
  } catch (e) { if (el.isConnected) el.innerHTML = '<p class="muted">Поездки не загрузились. Закрой окно и открой ещё раз.</p>'; }
}
function pickPeriod(el) {
  const now = new Intl.DateTimeFormat("en-CA", { timeZone:athleteTimezone }).format(new Date()), y = +now.slice(0, 4);
  const ago = (n) => { const d = D(now); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const list = { "7 дней":[ago(6), now], "30 дней":[ago(29), now], "Этот месяц":[now.slice(0, 8) + "01", now], [`Сезон ${y}`]:[`${y}-01-01`, now], [`Сезон ${y - 1}`]:[`${y - 1}-01-01`, `${y - 1}-12-31`] };
  const was = source?.kind === "period" ? source : { from:ago(29), to:now };
  el.innerHTML = `<div class="chips">${Object.keys(list).map(k => `<button data-q="${k}">${k}</button>`).join("")}</div>
    <div class="b-form"><label>С<input type="date" id="bFrom" max="${now}" value="${was.from}"></label><label>По<input type="date" id="bTo" max="${now}" value="${was.to}"></label></div>
    <button class="btn primary wide" id="bPeriod">Показать период</button><p class="muted">Сумма всех велопоездок из Intervals, до двух лет.</p>`;
  const go = (a, b, name) => setSource({ kind:"period", from:a, to:b }, name || `${ddmm(a)}.${a.slice(0, 4)} – ${ddmm(b)}.${b.slice(0, 4)}`);
  el.onclick = (e) => {
    const q = e.target.closest("[data-q]")?.dataset.q;
    if (q) go(...list[q], q);
    else if (e.target.id === "bPeriod") { const a = $("#bFrom").value, b = $("#bTo").value; if (!a || !b || a > b) toast("Начало периода должно быть раньше конца"); else if (D(b) - D(a) > 731 * 864e5) toast("Период может быть до двух лет"); else go(a, b); }
  };
}
function pickManual(el) {
  const was = source?.kind === "manual" ? source.values : {}, hm = (m) => m ? `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, "0")}` : "";
  const now = new Intl.DateTimeFormat("en-CA", { timeZone:athleteTimezone }).format(new Date());
  el.innerHTML = `<form class="b-form"><label>Дата<input type="date" name="date" value="${source?.date || now}"></label>${Object.entries(FIELDS).map(([k, t]) => `<label>${t}<input name="${k}" ${k === "time" ? 'placeholder="2:35"' : 'inputmode="decimal"'} autocomplete="off" value="${esc(k === "time" ? hm(was[k]) : was[k] ?? "")}"></label>`).join("")}
    <button class="btn primary" style="grid-column:1/-1;margin-top:12px">Показать цифры</button></form><p class="muted">Заполни только нужное. Скорость и Вт/кг посчитаются сами. В тренировки ничего не попадёт.</p>`;
  $("form", el).onsubmit = async (e) => {
    e.preventDefault();
    const values = {};
    for (const k of Object.keys(FIELDS)) {
      const raw = e.target.elements[k].value.trim().replace(",", ".");
      if (!raw) continue;
      const t = raw.match(/^(\d+):([0-5]\d)$/), v = k === "time" ? (t ? +t[1] * 60 + +t[2] : NaN) : Number(raw);
      if (!Number.isFinite(v) || v <= 0) { e.target.elements[k].focus(); toast(k === "time" ? "Время — в виде 2:35" : `Проверь поле «${FIELDS[k]}»`); return; }
      values[k] = v;
    }
    if (!Object.keys(values).length) { toast("Заполни хотя бы одно поле"); return; }
    const next = { kind:"manual", date:e.target.elements.date.value || now, values };
    try { await post("build", { source:next, spec:blank() }); } catch (err) { toast(err.message === "400" ? "Одно из чисел вне разумных пределов" : "Нет ответа. Повтори."); return; }
    setSource(next, "Свои цифры");
  };
}
function chooseFit(r) {
  const use = (i) => setSource({ kind:"fit", id:r.id, part:i }, r.name);
  if (r.parts.length === 1) return use(0);
  openSheet(`<h2 id="sheetTitle">Какая часть файла</h2><p class="muted">В файле несколько занятий. Их цифры не складываются.</p>${r.parts.map((p, i) => `<button class="b-pick" data-p="${i}"><b>Часть ${i + 1}${i === r.main ? ", основная" : ""}</b><span class="meta">${esc(p)}</span></button>`).join("")}`);
  $("#sheetBody").onclick = (e) => { const t = e.target.closest("[data-p]"); if (t) use(+t.dataset.p); };
}
function pickFit(el) {
  el.innerHTML = `<p>Файл с велокомпьютера или часов, до 15 МБ. Он нужен только для графики: в тренировки, Strava и Intervals не попадёт и через два часа удалится.</p>
    <label class="btn primary wide" style="margin-top:12px;cursor:pointer;justify-content:center">Выбрать FIT-файл<input type="file" id="bFit" style="position:absolute;width:1px;height:1px;opacity:0"></label><p id="bFitState" role="status"></p>`;
  $("#bFit").onchange = async (e) => {
    const f = e.target.files[0], out = $("#bFitState"); e.target.value = "";
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) { out.textContent = "Файл больше 15 МБ. Выбери другой."; return; }
    out.textContent = "Читаем файл…";
    try {
      const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
      const body = { name:f.name, data:url.split(",")[1] || "" }, r = await post("fit", body, 180000);
      if (!r.ok) { if (out.isConnected) out.textContent = r.text; return; }
      fitFile = body; if (r.note) toast(r.note);
      if (out.isConnected) chooseFit(r);
    } catch (err) { if (out.isConnected) out.textContent = err.auth ? "Открой приложение из чата заново." : "Файл не загрузился. Проверь связь и повтори."; }
  };
}

// ---------- экран
VIEWS.builder = async (el) => {
  if (!source) {
    el.innerHTML = `<section class="b-start"><h2>Собери карточку из своих цифр</h2><p class="muted">Выбери, откуда взять данные. Дальше блоки двигаются пальцем.</p>
      <button data-s="ride"><b>Прошедшая поездка</b><span class="muted">маршрут, графики и показатели</span></button><button data-s="period"><b>Период или сезон</b><span class="muted">сумма поездок за любые даты</span></button>
      <button data-s="fit"><b>FIT-файл</b><span class="muted">запись с велокомпьютера, без импорта</span></button><button data-s="manual"><b>Свои цифры</b><span class="muted">введи вручную</span></button></section>`;
    el.onclick = (e) => { const t = e.target.closest("[data-s]"); if (t) pickSource(t.dataset.s); };
    return;
  }
  el.innerHTML = `<div id="builder"><button class="b-src" id="bSource"><span><span class="meta">Источник</span><b id="bSrc">${esc(label)}</b></span><span>Сменить</span></button>
    <div class="b-work"><div class="b-stage" id="bStage"><div class="b-sheet" id="bSheet"></div><div class="b-state" id="bState" role="status"></div></div>
      <div class="b-bar"><button class="btn primary" id="bAdd">Добавить</button><button class="btn" id="bTpl">Шаблоны</button><button class="btn" id="bUndo">Отменить</button><button class="btn" id="bGridBtn" aria-pressed="false">Сетка</button></div></div>
    <div class="b-list" id="bList" role="group" aria-label="Элементы листа"></div>
    <section class="b-panel" id="bPanel"></section>
    <section class="b-out"><button class="btn primary wide act" id="bPng" style="margin-top:0">Отправить PNG в чат</button>
      <div class="row" style="margin-top:8px"><button class="btn act" id="bParts">Элементы отдельно</button><button class="btn act" id="bPdf">PDF</button></div><p class="muted" id="bInfo" role="status"></p></section></div>`;
  $("#bSource").onclick = () => pickSource();
  $("#bAdd").onclick = openAdd; $("#bTpl").onclick = openTemplates;
  $("#bUndo").onclick = () => { if (!past.length) return; const photo = spec.photo; spec = JSON.parse(past.pop()); if (spec.photo) spec.photo = photo || spec.photo; sel = null; changed(); panel(); };
  $("#bGridBtn").onclick = () => { grid = !grid; stage(); buttons(); };
  $("#bPng").onclick = () => send("png"); $("#bPdf").onclick = () => send("pdf"); $("#bParts").onclick = () => send("parts");
  const st = $("#bStage"), p = $("#bPanel");
  st.addEventListener("pointerdown", down); st.addEventListener("keydown", keys);
  for (const name of ["touchstart", "touchmove"]) st.addEventListener(name, (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive:false });  // два пальца на листе — масштаб блока, а не страницы
  st.addEventListener("click", (e) => { if (performance.now() - pinched < 500) return; if (e.target.closest(".b-item")) { if (!e.detail) select(+e.target.closest(".b-item").dataset.i); } else if ((e.target === st || e.target.id === "bSheet") && sel !== null) select(null); });
  $("#bList").onclick = (e) => { const t = e.target.closest("[data-n]"); if (t) select(t.dataset.n === "" ? null : +t.dataset.n); };
  p.onclick = (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    const b = sel === null ? null : block(), { k, v, al, o } = t.dataset;
    if (t.id === "bDone") return select(null);
    if (t.id === "bReset") { remember(); const photo = spec.photo; spec = { ...blank(), fmt:spec.fmt }; if (photo) photoData = null; return useTemplate("route"); }
    if (t.id === "bNoPhoto") { edit(() => { spec.photo = null; }); return panel(); }
    if (al) return align(al);
    if (t.dataset.t) { const key = t.dataset.t; edit(() => { b[key] = key === "axis" ? !b.axis : b[key] === false; if (b.kind === "chart" && b[key]) { const [w, h] = least(b); b.w = Math.max(b.w, w); b.h = Math.max(b.h, h); } }); return panel(); }
    if (o === "del") return removeBlock();
    if (o === "copy") { if (spec.blocks.length >= 24) return toast("На листе может быть до 24 элементов"); edit(() => { spec.blocks.push({ ...b, x:b.x + 40, y:b.y + 40 }); sel = spec.blocks.length - 1; }); return panel(); }
    if (o) { const to = sel + +o; if (to < 0 || to >= spec.blocks.length) return; edit(() => { spec.blocks.splice(to, 0, spec.blocks.splice(sel, 1)[0]); data?.layers?.splice(to, 0, data.layers.splice(sel, 1)[0]); sel = to; }); return panel(); }
    if (k) { const value = v === "null" ? null : v; edit(() => b ? b[k] = value : setSheet(k, value)); panel(); $(`[data-k="${k}"][data-v="${v}"]`, p)?.focus({ preventScroll:true }); }
  };
  let held = null, was = null;  // одно движение ползунка — одна отмена
  p.addEventListener("input", (e) => {
    const t = e.target, on = sel === null ? spec : block(), key = t.dataset.r || t.dataset.c || (t.id === "bText" ? "text" : "");
    if (!key) return;
    if (held !== t) { remember(); held = t; was = { ...on }; }
    edit(() => {
      if (key === "zoom") { const from = [was.x, was.y]; Object.assign(on, scaled(sel, was, clamp(+t.value / effective(sel, was), ...limits(sel, was, from)), from)); }
      else if (key === "w" || key === "h") on[key] = Math.round(+t.value / zoomOf(on));
      else if (sel === null && t.dataset.c) setSheet(key, t.value); else on[key] = t.dataset.r ? +t.value : t.value;
    }, true);
    if (["zoom", "w", "h"].includes(key) && box(sel)) lay(sel, on);
  });
  p.addEventListener("change", async (e) => {
    held = null;
    if (e.target.dataset.c) return panel();
    if (e.target.id !== "bPhoto") return;
    const file = e.target.files[0];
    if (!file) return;
    state("Загружаем фото…");
    try { const jpeg = await readPhoto(file), r = await post("card_photo", { photo:jpeg }, 90000); photoData = jpeg; edit(() => { spec.photo = r.photo; if (!light(spec.ink)) spec.ink = "#FFFFFF"; }); if (alive()) panel(); }
    catch (err) { state("Фото не загрузилось. Попробуй другое."); }
  });
  data = null; valid = false;
  panel(); buttons();
  load();
};
TABS.builder = ["Конструктор", "карточка из твоих цифр"];

const query = new URLSearchParams(location.search);
if (query.get("open") === "builder") {  // кнопка бота; у файла из чата — сразу с ним
  const id = query.get("fit");
  show("builder").then(async () => {
    if (!id || !/^[0-9a-f]{16}$/.test(id)) return;
    try { const r = await post("fit_info", { id }, 30000); if (r.ok) chooseFit(r); else toast(r.text); } catch (e) { toast("Файл из чата не открылся. Загрузи его здесь."); }
  });
}
})();
