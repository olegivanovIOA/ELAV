/* ELAV · адмінка: товари, категорії, фото, замовлення. Працює з /api/admin/* із _worker.js */
(function(){
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = n => n == null || n === "" ? "" : (Math.round(n * 100) / 100).toLocaleString("uk-UA", {maximumFractionDigits: 2});
const AV = {in: "В наявності", order: "Під замовлення", out: "Немає"};
const UNITS = ["шт", "м", "компл", "уп", "кг", "бухта"];
const ICONS = ["cable", "breaker", "battery", "bulb", "flash", "clamp", "socket", "jumper", "tool"];
const OST = {new: "Нове", confirmed: "Підтверджено", paid: "Оплачено", shipped: "Відправлено", done: "Виконано", cancelled: "Скасовано"};
const PST = {none: "—", pending: "Очікує оплату", paid: "Оплачено", failed: "Не пройшла", refunded: "Повернено"};
const PM = {card: "Карткою онлайн", cod: "Накладений платіж", invoice: "Рахунок", onsite: "При отриманні"};
const DL = {pickup: "Самовивіз", np: "Нова Пошта", city: "По місту"};
const ATTRS = [["brand", "Бренд"], ["mark", "Марка (кабель)"], ["material", "Матеріал жил"], ["cores", "Кількість жил"], ["section", "Переріз, мм²"], ["current", "Струм, А"], ["poles", "Полюси"], ["curve", "Характеристика (B/C/D)"], ["power_w", "Потужність, Вт"], ["ip", "Ступінь захисту IP"]];
const img = p => !p ? "" : /^(https?:)?\//.test(p) ? p : "/" + p;

let S = {tab: (location.hash.slice(1) || "products"), status: null, products: [], cats: [], orders: [], dirty: new Map(), q: "", cat: "", av: "", shown: 120, ost: ""};

async function api(path, opt = {}){
  const o = {credentials: "same-origin", headers: {"x-elav": "1"}, ...opt};
  if (opt.json !== undefined) { o.method = o.method || "POST"; o.headers["content-type"] = "application/json"; o.body = JSON.stringify(opt.json); delete o.json; }
  const r = await fetch("/api/admin/" + path, o);
  let j = {}; try { j = await r.json(); } catch (_) {}
  if (r.status === 401 && path !== "login") { S.status = null; viewLogin(j.error); throw new Error("auth"); }
  if (!r.ok) throw Object.assign(new Error(j.error || "HTTP " + r.status), {data: j, status: r.status});
  return j;
}
function toast(t){ const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("show"), 2600); }
const errText = e => ({no_db: "База даних не підключена", not_empty: "Спершу перенесіть товари з цієї категорії", validation: "Перевірте обов’язкові поля", name: "Вкажіть назву", cat: "Оберіть категорію", price: "Ціна має бути числом", image: "Неприпустимий шлях до фото", too_large: "Файл завеликий", type: "Потрібне зображення JPG, PNG або WebP", locked: "Забагато спроб. Зачекайте 15 хвилин", wrong: "Невірний пароль", access: "Немає доступу (Cloudflare Access)"}[e.message] || e.message);

/* ---------- вхід ---------- */
function viewLogin(reason){
  $("#app").innerHTML = `<div class="center"><form class="login" id="lf">
    <h1>ELAV · адмінка</h1><p class="muted" style="margin:0 0 18px">Керування товарами й замовленнями</p>
    ${reason === "no_password" ? `<div class="notice">Пароль адмінки ще не задано. Додайте секрет <b>ADMIN_PASSWORD</b> у налаштуваннях проєкту Cloudflare Pages і зробіть повторне розгортання (інструкція в SETUP.md).</div>` : ""}
    <div class="field"><label for="pw">Пароль</label><input id="pw" type="password" autocomplete="current-password" required autofocus></div>
    <button class="btn dark" style="width:100%;justify-content:center">Увійти</button><div class="err" id="le"></div>
    <p class="muted" style="font-size:12px;margin:16px 0 0"><a href="/">← На сайт</a></p></form></div>`;
  $("#lf").onsubmit = async e => {
    e.preventDefault(); $("#le").textContent = "";
    try { await api("login", {json: {password: $("#pw").value}}); boot(); }
    catch (er) { $("#le").textContent = er.status === 404 || er.status === 405 ? "Бекенд не запущено: сайт розгорнуто як статичний" : errText(er); }
  };
}

/* ---------- каркас ---------- */
async function boot(){
  try { S.status = await api("status"); } catch (e) { if (e.message !== "auth") $("#app").innerHTML = `<div class="center"><div><h2>Бекенд недоступний</h2><p class="muted">Адмінка працює лише на Cloudflare Pages із файлом _worker.js. ${esc(errText(e))}</p></div></div>`; return; }
  if (S.status.db && S.status.products) await Promise.all([loadProducts(), loadCats()]);
  shell(); show();
}
function shell(){
  const st = S.status;
  $("#app").innerHTML = `<header class="top"><div class="in">
    <span class="logo">EL<b>AV</b> · адмінка</span>
    <nav class="tabs">${[["products", "Товари"], ["orders", `Замовлення${st.newOrders ? `<span class="pill">${st.newOrders}</span>` : ""}`], ["cats", "Категорії"], ["settings", "Налаштування"]].map(([k, t]) => `<a href="#${k}" data-tab="${k}" class="${S.tab === k ? "on" : ""}">${t}</a>`).join("")}</nav>
    <a class="btn sm" href="/" target="_blank" rel="noopener">Відкрити сайт</a><button class="btn sm" id="out">Вийти</button></div></header><main id="main"></main>`;
  $("#out").onclick = async () => { await api("logout", {method: "POST"}).catch(() => {}); viewLogin(); };
  $$("[data-tab]").forEach(a => a.onclick = e => { e.preventDefault(); S.tab = a.dataset.tab; history.replaceState(null, "", "#" + S.tab); $$("[data-tab]").forEach(x => x.classList.toggle("on", x === a)); show(); });
}
function show(){
  const m = $("#main"), st = S.status;
  if (!st.db) { m.innerHTML = `<div class="notice bad"><b>База даних не підключена.</b> Створіть базу D1 і прив’яжіть її до проєкту зі змінною <b>DB</b> (крок 1 у SETUP.md). Без бази адмінка не може зберігати зміни.</div>${settingsHtml()}`; return; }
  if (!st.products && S.tab !== "settings") { m.innerHTML = `<div class="card"><h2>Перший запуск</h2><p>База підключена, але порожня. Перенесіть у неї поточний каталог сайту (категорії, товари, ціни, фото). Це займе кілька секунд.</p><button class="btn y" id="imp">Перенести каталог у базу</button></div>`; $("#imp").onclick = setup; return; }
  ({products: viewProducts, cats: viewCats, orders: viewOrders, settings: viewSettings})[S.tab]();
}
async function setup(force){
  const b = $("#imp"); if (b) { b.disabled = true; b.textContent = "Переносимо…"; }
  try { const r = await api("setup", {json: {force: !!force}}); toast(`Перенесено: ${r.products} товарів, ${r.categories} категорій`); boot(); }
  catch (e) { toast(errText(e)); if (b) b.disabled = false; }
}
async function loadProducts(){ S.products = (await api("products")).products; }
async function loadCats(){ S.cats = (await api("categories")).categories; }
const catName = id => (S.cats.find(c => c.id === id) || {}).name || id;

/* ---------- товари ---------- */
function filtered(){
  const q = S.q.trim().toLowerCase();
  return S.products.filter(p => (!S.cat || p.cat === S.cat) && (!S.av || (S.av === "hidden" ? p.hidden : p.avail === S.av)) && (!q || (p.name + " " + p.code + " " + p.id).toLowerCase().includes(q)));
}
function viewProducts(){
  const m = $("#main");
  m.innerHTML = `<div class="bar">
    <input type="search" id="q" placeholder="Пошук за назвою, кодом або ID" value="${esc(S.q)}">
    <select id="fc"><option value="">Усі категорії</option>${S.cats.map(c => `<option value="${c.id}" ${S.cat === c.id ? "selected" : ""}>${esc(c.name)} (${c.n})</option>`).join("")}</select>
    <select id="fa"><option value="">Будь-яка наявність</option>${Object.entries(AV).map(([k, v]) => `<option value="${k}" ${S.av === k ? "selected" : ""}>${v}</option>`).join("")}<option value="hidden" ${S.av === "hidden" ? "selected" : ""}>Приховані</option></select>
    <button class="btn y" id="add">+ Новий товар</button>
    <button class="btn" id="exp" title="Ціни й наявність у файл для Excel">Експорт CSV</button>
    <label class="btn" title="Оновити ціни й наявність із CSV">Імпорт CSV<input type="file" id="imp" accept=".csv,text/csv" hidden></label>
  </div><div id="cnt" class="muted" style="margin:-4px 0 8px"></div>
  <table class="t"><thead><tr><th style="width:56px"></th><th>Товар</th><th class="hide-m">Категорія</th><th>Ціна, ₴</th><th class="hide-m">Од.</th><th>Наявність</th><th class="hide-m">На сайті</th><th></th></tr></thead><tbody id="rows"></tbody></table>
  <div style="text-align:center;margin:12px" id="more"></div><div class="savebar" id="sb"></div>`;
  let t; $("#q").oninput = e => { clearTimeout(t); t = setTimeout(() => { S.q = e.target.value; S.shown = 120; rows(); }, 150); };
  $("#fc").onchange = e => { S.cat = e.target.value; S.shown = 120; rows(); };
  $("#fa").onchange = e => { S.av = e.target.value; S.shown = 120; rows(); };
  $("#add").onclick = () => editProduct(null);
  $("#exp").onclick = exportCsv;
  $("#imp").onchange = e => e.target.files[0] && importCsv(e.target.files[0]);
  rows(); saveBar();
}
function rows(){
  const list = filtered(), part = list.slice(0, S.shown);
  $("#cnt").textContent = `Показано ${part.length} з ${list.length}`;
  $("#rows").innerHTML = part.map(p => { const d = S.dirty.get(p.id) || {}, v = k => k in d ? d[k] : p[k];
    return `<tr data-id="${esc(p.id)}" class="${S.dirty.has(p.id) ? "dirty" : ""} ${v("hidden") ? "hid" : ""}">
      <td>${p.image ? `<img class="thumb" src="${esc(img(p.image))}" alt="" loading="lazy">` : `<div class="thumb"></div>`}</td>
      <td><div class="nm" data-edit>${esc(p.name)}</div><div class="code">${esc(p.code || "")}${p.code ? " · " : ""}ID ${esc(p.id)}</div></td>
      <td class="hide-m">${esc(catName(p.cat))}</td>
      <td><input class="cell price" data-f="price" inputmode="decimal" value="${esc(v("price") ?? "")}" placeholder="—" aria-label="Ціна"></td>
      <td class="hide-m">${esc(p.unit)}</td>
      <td><select class="cell av-${v("avail")}" data-f="avail" aria-label="Наявність">${Object.entries(AV).map(([k, t]) => `<option value="${k}" ${v("avail") === k ? "selected" : ""}>${t}</option>`).join("")}</select></td>
      <td class="hide-m"><input type="checkbox" data-f="hidden" ${v("hidden") ? "" : "checked"} aria-label="Показувати на сайті"></td>
      <td><button class="btn sm" data-edit>Змінити</button></td></tr>`; }).join("") || `<tr><td colspan="8" class="muted" style="padding:24px;text-align:center">Нічого не знайдено</td></tr>`;
  $("#more").innerHTML = list.length > S.shown ? `<button class="btn" id="mr">Показати ще ${Math.min(120, list.length - S.shown)}</button>` : "";
  if ($("#mr")) $("#mr").onclick = () => { S.shown += 120; rows(); };
  $$("#rows tr[data-id]").forEach(tr => {
    const id = tr.dataset.id, p = S.products.find(x => x.id === id);
    tr.addEventListener("click", e => { if (e.target.closest("[data-edit]")) editProduct(p); });
    $$("[data-f]", tr).forEach(inp => inp.addEventListener("change", () => {
      const f = inp.dataset.f, d = S.dirty.get(id) || {};
      let val = f === "hidden" ? !inp.checked : inp.value;
      if (f === "price") { val = val.trim().replace(",", ".").replace(/\s/g, ""); if (val !== "" && !(+val >= 0)) { inp.value = p.price ?? ""; return toast("Ціна має бути числом"); } val = val === "" ? null : +val; }
      if (f === "avail") inp.className = "cell av-" + val;
      if ((p[f] ?? null) === (val ?? null)) delete d[f]; else d[f] = val;
      if (Object.keys(d).length) S.dirty.set(id, d); else S.dirty.delete(id);
      tr.classList.toggle("dirty", S.dirty.has(id)); tr.classList.toggle("hid", f === "hidden" ? val : tr.classList.contains("hid")); saveBar();
    }));
  });
}
function saveBar(){
  const n = S.dirty.size, sb = $("#sb"); if (!sb) return;
  sb.innerHTML = n ? `<div class="in">Змінено товарів: <b>${n}</b><button class="btn y sm" id="sv">Зберегти</button><button class="btn sm" id="cn" style="color:#fff">Скасувати</button></div>` : "";
  if (!n) return;
  $("#sv").onclick = async () => {
    const changes = [...S.dirty].map(([id, d]) => ({id, ...d}));
    try { const r = await api("products/bulk", {json: {changes}}); S.dirty.clear(); await loadProducts(); rows(); saveBar(); toast(`Збережено: ${r.updated}`); } catch (e) { toast(errText(e)); }
  };
  $("#cn").onclick = () => { S.dirty.clear(); rows(); saveBar(); };
}

/* ---------- картка товару ---------- */
function editProduct(p){
  const isNew = !p; p = p ? JSON.parse(JSON.stringify(p)) : {name: "", cat: S.cat || (S.cats[0] || {}).id, code: "", price: null, unit: "шт", avail: "in", image: "", attrs: {}, specs: {}, desc: "", hidden: false};
  const specs = Object.entries(p.specs || {});
  modal(`<div class="drawer"><h2>${isNew ? "Новий товар" : "Редагування товару"}</h2>
    <form id="pf" autocomplete="off">
      <div class="photo" id="ph"><div class="pv">${p.image ? `<img src="${esc(img(p.image))}" alt="">` : "Перетягніть фото сюди"}</div>
        <div><label class="btn">Завантажити фото<input type="file" accept="image/*" id="pfile" hidden></label>
        ${p.image ? `<button type="button" class="btn danger" id="prm" style="margin-left:6px">Прибрати</button>` : ""}
        <p class="muted" style="font-size:12px;margin:8px 0 0">JPG, PNG або WebP. Фото автоматично стиснеться до 1000 px.</p></div></div>
      <div class="field"><label for="p-name">Назва *</label><input id="p-name" name="name" value="${esc(p.name)}" required maxlength="300"></div>
      <div class="grid3">
        <div class="field"><label for="p-cat">Категорія *</label><select id="p-cat" name="cat">${S.cats.map(c => `<option value="${c.id}" ${p.cat === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
        <div class="field"><label for="p-code">Код / артикул</label><input id="p-code" name="code" value="${esc(p.code)}"></div>
        <div class="field"><label for="p-unit">Одиниця</label><input id="p-unit" name="unit" list="units" value="${esc(p.unit)}"><datalist id="units">${UNITS.map(u => `<option value="${u}">`).join("")}</datalist></div>
      </div>
      <div class="grid3">
        <div class="field"><label for="p-price">Ціна, ₴</label><input id="p-price" name="price" inputmode="decimal" value="${esc(p.price ?? "")}" placeholder="порожньо = за запитом"></div>
        <div class="field"><label for="p-av">Наявність</label><select id="p-av" name="avail">${Object.entries(AV).map(([k, t]) => `<option value="${k}" ${p.avail === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
        <div class="field"><label for="p-sort">Порядок</label><input id="p-sort" name="sort" inputmode="numeric" value="${esc(p.sort ?? "")}" placeholder="авто"></div>
      </div>
      <label class="chk"><input type="checkbox" name="show" ${p.hidden ? "" : "checked"}> Показувати на сайті</label>
      <div class="field"><label for="p-desc">Опис</label><textarea id="p-desc" name="desc">${esc(p.desc || "")}</textarea></div>
      <details ${Object.keys(p.attrs || {}).length ? "open" : ""}><summary>Основні характеристики (для фільтрів і пошуку)</summary><div class="grid2">
        ${ATTRS.map(([k, t]) => `<div class="field"><label>${t}</label><input data-attr="${k}" value="${esc((p.attrs || {})[k] ?? "")}"></div>`).join("")}</div></details>
      <details ${specs.length ? "open" : ""}><summary>Додаткові характеристики</summary><div id="kv">${specs.map(kvRow).join("")}</div><button type="button" class="btn sm" id="kva">+ Рядок</button></details>
      <div class="err" id="pe"></div>
      <div class="foot"><button class="btn y">Зберегти</button>${isNew ? "" : `<button type="button" class="btn" id="dup">Дублювати</button><a class="btn" href="/product.html?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener">На сайті</a><button type="button" class="btn danger" id="del" style="margin-left:auto">Видалити</button>`}<button type="button" class="btn" data-close>Закрити</button></div>
    </form></div>`);
  const ph = $("#ph");
  const setImg = async file => {
    if (!file || !file.type.startsWith("image/")) return toast("Потрібне зображення");
    $(".pv", ph).innerHTML = "Стискаємо…";
    try { const blob = await shrink(file); const r = await fetch("/api/admin/media", {method: "POST", headers: {"content-type": blob.type, "x-elav": "1"}, body: blob, credentials: "same-origin"});
      const j = await r.json(); if (!r.ok) throw new Error(j.error); p.image = j.url; $(".pv", ph).innerHTML = `<img src="${esc(img(p.image))}" alt="">`; toast("Фото завантажено");
    } catch (e) { $(".pv", ph).textContent = "Помилка: " + errText(e); }
  };
  $("#pfile").onchange = e => setImg(e.target.files[0]);
  ph.ondragover = e => { e.preventDefault(); ph.classList.add("drag"); }; ph.ondragleave = () => ph.classList.remove("drag");
  ph.ondrop = e => { e.preventDefault(); ph.classList.remove("drag"); setImg(e.dataTransfer.files[0]); };
  if ($("#prm")) $("#prm").onclick = () => { p.image = ""; $(".pv", ph).textContent = "Фото прибрано"; };
  $("#kva").onclick = () => $("#kv").insertAdjacentHTML("beforeend", kvRow(["", ""]));
  $("#kv").onclick = e => { if (e.target.closest("[data-kvrm]")) e.target.closest(".kv").remove(); };
  const collect = () => {
    const f = Object.fromEntries(new FormData($("#pf")));
    const attrs = {}; $$("[data-attr]").forEach(i => { if (i.value.trim()) attrs[i.dataset.attr] = i.value.trim().replace(/^(\d+),(\d+)$/, "$1.$2"); });
    const sp = {}; $$("#kv .kv").forEach(r => { const [k, v] = $$("input", r).map(i => i.value.trim()); if (k && v) sp[k] = v; });
    return {id: isNew ? undefined : p.id, name: f.name.trim(), cat: f.cat, code: f.code.trim(), unit: f.unit.trim() || "шт", price: f.price.trim() === "" ? null : +f.price.trim().replace(",", ".").replace(/\s/g, ""), avail: f.avail, sort: f.sort.trim() === "" ? undefined : +f.sort, hidden: !f.show, desc: f.desc.trim(), image: p.image || "", attrs, specs: sp};
  };
  $("#pf").onsubmit = async e => {
    e.preventDefault(); const x = collect();
    if (x.price != null && !(x.price >= 0)) return $("#pe").textContent = "Ціна має бути числом";
    try { const r = await api("products", {json: x}); await Promise.all([loadProducts(), loadCats()]); closeModal(); rows(); toast(isNew ? "Товар додано" : "Збережено"); if (isNew) S.q = "", viewProducts(); }
    catch (er) { $("#pe").textContent = errText(er); }
  };
  if (!isNew) {
    $("#dup").onclick = () => { const x = collect(); delete x.id; x.name += " (копія)"; closeModal(); editProduct(null); fillForm(x); };
    $("#del").onclick = async () => { if (!confirm(`Видалити «${p.name}»? Це не можна скасувати. Щоб тимчасово прибрати товар із сайту, краще зніміть галочку «Показувати на сайті».`)) return;
      try { await api("products?id=" + encodeURIComponent(p.id), {method: "DELETE"}); await Promise.all([loadProducts(), loadCats()]); closeModal(); rows(); toast("Видалено"); } catch (er) { toast(errText(er)); } };
  }
}
function fillForm(x){
  const f = $("#pf"); ["name", "code", "unit", "desc"].forEach(k => f.elements[k].value = x[k] || ""); f.elements.cat.value = x.cat; f.elements.avail.value = x.avail; f.elements.price.value = x.price ?? "";
  $$("[data-attr]").forEach(i => i.value = x.attrs[i.dataset.attr] ?? ""); $("#kv").innerHTML = Object.entries(x.specs).map(kvRow).join("");
}
const kvRow = ([k, v]) => `<div class="kv"><input placeholder="Назва, напр. Колір" value="${esc(k)}"><input placeholder="Значення" value="${esc(v)}"><button type="button" class="btn sm danger" data-kvrm aria-label="Прибрати">×</button></div>`;
async function shrink(file){
  const bmp = await createImageBitmap(file), k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  let b = await new Promise(r => c.toBlob(r, "image/webp", .85));
  if (!b || b.type !== "image/webp") b = await new Promise(r => c.toBlob(r, "image/jpeg", .85));
  return b;
}

/* ---------- CSV ---------- */
function exportCsv(){
  const q = v => /[;"\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? "");
  const lines = [["id", "code", "name", "category", "price", "unit", "avail", "show"].join(";"), ...filtered().map(p => [p.id, p.code, p.name, catName(p.cat), p.price == null ? "" : String(p.price).replace(".", ","), p.unit, p.avail, p.hidden ? 0 : 1].map(q).join(";"))];
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], {type: "text/csv;charset=utf-8"}));
  a.download = `elav-prices-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function parseCsv(t){
  t = t.replace(/^﻿/, ""); const sep = (t.split("\n")[0].match(/;/g) || []).length >= (t.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
  const out = []; let row = [], cur = "", qd = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (qd) { if (ch === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') qd = false; else cur += ch; }
    else if (ch === '"') qd = true; else if (ch === sep) { row.push(cur); cur = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; } else cur += ch; }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.filter(r => r.some(x => x.trim()));
}
async function importCsv(file){
  const rowsC = parseCsv(await file.text()), head = rowsC.shift().map(h => h.trim().toLowerCase());
  const ix = n => head.indexOf(n), iId = ix("id"), iCode = ix("code"), iPrice = ix("price"), iAv = ix("avail"), iShow = ix("show");
  if (iId < 0 && iCode < 0) return toast("У файлі потрібна колонка id або code");
  const byId = new Map(S.products.map(p => [p.id, p])), byCode = new Map(S.products.filter(p => p.code).map(p => [p.code, p]));
  let miss = 0; const changes = [];
  for (const r of rowsC) {
    const p = (iId >= 0 && byId.get(r[iId].trim())) || (iCode >= 0 && byCode.get(r[iCode].trim())); if (!p) { miss++; continue; }
    const ch = {};
    if (iPrice >= 0) { const v = r[iPrice].trim().replace(",", ".").replace(/\s/g, ""); const n = v === "" ? null : +v; if (v === "" || n >= 0) if (n !== p.price) ch.price = n; }
    if (iAv >= 0 && AV[r[iAv].trim()] && r[iAv].trim() !== p.avail) ch.avail = r[iAv].trim();
    if (iShow >= 0 && r[iShow].trim() !== "" && (r[iShow].trim() === "0") !== !!p.hidden) ch.hidden = r[iShow].trim() === "0";
    if (Object.keys(ch).length) changes.push({id: p.id, ...ch});
  }
  if (!changes.length) return toast(`Змін немає${miss ? `, не знайдено рядків: ${miss}` : ""}`);
  if (!confirm(`Оновити ${changes.length} товарів?${miss ? ` Рядків без збігу: ${miss}.` : ""}`)) return;
  try { const r = await api("products/bulk", {json: {changes}}); await loadProducts(); rows(); toast(`Оновлено: ${r.updated}`); } catch (e) { toast(errText(e)); }
}

/* ---------- категорії ---------- */
function viewCats(){
  $("#main").innerHTML = `<div class="bar"><button class="btn y" id="ca">+ Нова категорія</button><span class="muted">Порядок визначає, як категорії йдуть у меню сайту.</span></div>
  <table class="t"><thead><tr><th>ID (для посилань)</th><th>Назва</th><th>Іконка</th><th>Порядок</th><th>Товарів</th><th></th></tr></thead><tbody>
  ${S.cats.map(c => catRow(c, false)).join("")}</tbody></table>`;
  $("#ca").onclick = () => { $("tbody").insertAdjacentHTML("afterbegin", catRow({id: "", name: "", icon: "tool", sort: 0, n: 0}, true)); bindCats(); };
  bindCats();
}
const catRow = (c, isNew) => `<tr data-id="${esc(c.id)}"><td>${isNew ? `<input class="cell" data-k="id" placeholder="напр. sockets" pattern="[a-z0-9-]{2,30}">` : `<span class="code">${esc(c.id)}</span>`}</td>
  <td><input class="cell" data-k="name" value="${esc(c.name)}"></td><td><select class="cell" data-k="icon">${ICONS.map(i => `<option ${c.icon === i ? "selected" : ""}>${i}</option>`).join("")}</select></td>
  <td><input class="cell" data-k="sort" style="width:80px" value="${esc(c.sort)}"></td><td>${c.n}</td>
  <td style="white-space:nowrap"><button class="btn sm" data-s>Зберегти</button> ${isNew ? "" : `<button class="btn sm danger" data-d ${c.n ? `disabled title="Спершу перенесіть товари"` : ""}>Видалити</button>`}</td></tr>`;
function bindCats(){
  $$("tbody tr").forEach(tr => {
    const g = k => ($(`[data-k="${k}"]`, tr) || {}).value;
    $("[data-s]", tr).onclick = async () => { const id = tr.dataset.id || (g("id") || "").trim().toLowerCase();
      try { await api("categories", {json: {id, name: g("name"), icon: g("icon"), sort: +g("sort") || 0}}); await loadCats(); viewCats(); toast("Збережено"); } catch (e) { toast(errText(e) + (e.message === "validation" ? ": ID — латиниця, цифри, дефіс" : "")); } };
    const d = $("[data-d]", tr); if (d) d.onclick = async () => { if (!confirm("Видалити категорію?")) return; try { await api("categories?id=" + encodeURIComponent(tr.dataset.id), {method: "DELETE"}); await loadCats(); viewCats(); } catch (e) { toast(errText(e)); } };
  });
}

/* ---------- замовлення ---------- */
async function viewOrders(){
  const m = $("#main");
  m.innerHTML = `<div class="bar"><select id="os"><option value="">Усі статуси</option>${Object.entries(OST).map(([k, v]) => `<option value="${k}" ${S.ost === k ? "selected" : ""}>${v}</option>`).join("")}</select><button class="btn" id="or">Оновити</button></div><div id="ol" class="muted">Завантаження…</div>`;
  $("#os").onchange = e => { S.ost = e.target.value; viewOrders(); }; $("#or").onclick = viewOrders;
  try { S.orders = (await api("orders" + (S.ost ? "?status=" + S.ost : ""))).orders; } catch (e) { $("#ol").textContent = errText(e); return; }
  $("#ol").outerHTML = S.orders.length ? `<table class="t"><thead><tr><th>Дата</th><th>Замовлення</th><th>Клієнт</th><th>Сума</th><th class="hide-m">Доставка</th><th>Оплата</th><th>Статус</th></tr></thead><tbody>
    ${S.orders.map(o => `<tr data-id="${esc(o.id)}" style="cursor:pointer"><td>${new Date(o.created_at).toLocaleString("uk-UA", {dateStyle: "short", timeStyle: "short"})}</td><td class="code">${esc(o.id)}</td>
      <td>${esc(o.customer.name)}<div class="code">${esc(o.customer.phone)}</div></td><td><b>${fmt(o.total)} ₴</b></td><td class="hide-m">${DL[o.delivery.type] || ""}${o.delivery.city ? ", " + esc(o.delivery.city) : ""}</td>
      <td>${PM[o.pay_method] || ""}<div><span class="badge ${o.pay_status}">${PST[o.pay_status]}</span></div></td><td><span class="badge ${o.status}">${OST[o.status]}</span></td></tr>`).join("")}</tbody></table>`
    : `<div class="card muted">Замовлень поки немає. Нові з’являтимуться тут, а якщо підключено Telegram — ще й у чаті.</div>`;
  $$("tr[data-id]", m).forEach(tr => tr.onclick = () => openOrder(S.orders.find(o => o.id === tr.dataset.id)));
}
function openOrder(o){
  const c = o.customer, d = o.delivery;
  modal(`<div class="drawer"><h2>Замовлення ${esc(o.id)}</h2>
    <div class="stat" style="margin-bottom:14px"><div><span class="muted">Створено</span><b>${new Date(o.created_at).toLocaleString("uk-UA")}</b></div><div><span class="muted">Сума</span><b>${fmt(o.total)} ₴</b></div><div><span class="muted">Оплата</span><b>${PM[o.pay_method] || ""} · ${PST[o.pay_status]}</b></div></div>
    <div class="card"><h2>Клієнт</h2><p style="margin:0">${esc(c.name)} · <a href="tel:${esc(c.phone.replace(/[^\d+]/g, ""))}">${esc(c.phone)}</a>${c.email ? ` · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ""}</p>${c.company ? `<p style="margin:6px 0 0">Компанія: ${esc(c.company)}</p>` : ""}${c.comment ? `<p style="margin:6px 0 0">Коментар: ${esc(c.comment)}</p>` : ""}
      <p style="margin:6px 0 0">Доставка: ${DL[d.type] || ""}${[d.city, d.wh, d.address].filter(Boolean).map(x => ", " + esc(x)).join("")}</p></div>
    <div class="card"><h2>Товари</h2><table class="oi" style="width:100%">${o.items.map(i => `<tr><td>${esc(i.name)}<div class="code">${esc(i.code || "")}</div></td><td style="white-space:nowrap">${fmt(i.qty)} ${esc(i.unit)}</td><td style="white-space:nowrap;text-align:right">${i.price != null ? fmt(i.price * i.qty) + " ₴" : "ціну уточнити"}</td></tr>`).join("") || `<tr><td class="muted">Заявка списком у коментарі</td></tr>`}</table></div>
    <form id="of"><div class="grid2"><div class="field"><label>Статус</label><select name="status">${Object.entries(OST).map(([k, v]) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
      <div class="field"><label>Оплата</label><select name="pay_status">${Object.entries(PST).map(([k, v]) => `<option value="${k}" ${o.pay_status === k ? "selected" : ""}>${v === "—" ? "Не оплачено" : v}</option>`).join("")}</select></div></div>
      <div class="field"><label>ТТН Нової Пошти</label><input name="ttn" value="${esc(o.ttn || "")}" placeholder="20450000000000"></div>
      <div class="field"><label>Нотатка менеджера</label><textarea name="note">${esc(o.note || "")}</textarea></div>
      <div class="foot"><button class="btn y">Зберегти</button><button type="button" class="btn" data-close>Закрити</button></div></form></div>`);
  $("#of").onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { await api("orders", {json: {id: o.id, ...f}}); closeModal(); S.status = await api("status"); shell(); S.tab = "orders"; viewOrders(); toast("Збережено"); } catch (er) { toast(errText(er)); } };
}

/* ---------- налаштування ---------- */
function settingsHtml(){
  const s = S.status, row = (ok, t, how) => `<div><b>${ok ? "✅" : "⬜"} ${t}</b><span class="muted" style="font-size:13px">${how}</span></div>`;
  return `<div class="card"><h2>Підключення</h2><div class="stat">
    ${row(s.db, "База даних D1", s.db ? `${s.products} товарів, ${s.orders} замовлень` : "змінна DB, крок 1")}
    ${row(true, "Пароль адмінки", "секрет ADMIN_PASSWORD")}
    ${row(s.telegram, "Telegram-сповіщення", "TG_BOT_TOKEN і TG_CHAT_ID")}
    ${row(s.liqpay, "Оплата LiqPay" + (s.liqpaySandbox ? " (тестовий режим)" : ""), "LIQPAY_PUBLIC_KEY і LIQPAY_PRIVATE_KEY")}
    ${row(s.mono, "Оплата monobank", "MONO_TOKEN")}
    ${row(s.np, "Нова Пошта: міста й відділення", "NP_API_KEY")}
    ${row(s.access, "Cloudflare Access для адмінки", "ACCESS_TEAM_DOMAIN і ACCESS_AUD (необов’язково)")}
    ${row(s.indexing, "Сайт відкритий для пошуковиків", "ALLOW_INDEX=1 після запуску")}
  </div><p class="muted" style="margin:12px 0 0">Ключі додаються в Cloudflare: Workers & Pages → elav → Settings → Variables and Secrets, потім потрібне повторне розгортання. Покроково — у файлі SETUP.md.</p></div>`;
}
function viewSettings(){
  $("#main").innerHTML = settingsHtml() + (S.status.db ? `<div class="card"><h2>Резервна копія</h2><p>Повний каталог (категорії й товари) одним JSON-файлом. Корисно перед масовими змінами.</p><a class="btn" href="/api/admin/export">Завантажити копію каталогу</a></div>
    <div class="card"><h2>Скинути каталог</h2><p class="muted">Замінює всі товари в базі на каталог із файлу сайту data/products.json. Зміни, зроблені в адмінці, буде втрачено. Замовлення не зачіпаються.</p><button class="btn danger" id="rs">Скинути до файлу сайту</button></div>` : "");
  if ($("#rs")) $("#rs").onclick = () => { if (confirm("Замінити всі товари каталогом із файлу? Зміни з адмінки буде втрачено.")) setup(true); };
}

/* ---------- модальне вікно ---------- */
function modal(html){ const m = $("#modal"); m.innerHTML = html; m.hidden = false; document.body.style.overflow = "hidden";
  m.onclick = e => { if (e.target === m || e.target.closest("[data-close]")) closeModal(); }; }
function closeModal(){ const m = $("#modal"); m.hidden = true; m.innerHTML = ""; document.body.style.overflow = ""; }
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#modal").hidden) closeModal(); });
window.addEventListener("beforeunload", e => { if (S.dirty.size) { e.preventDefault(); e.returnValue = ""; } });

boot();
})();
