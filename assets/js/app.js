/* ELAV · спільна логіка: дані, кошик, пошук, шапка, підвал, картки */
(function(){
const D = window.ELAV_DATA, C = window.ELAV_CONFIG, IC = window.ELAV_ICONS;
const byId = new Map(D.products.map(p => [p.id, p]));
const catById = new Map(D.categories.map(c => [c.id, c]));
const $ = (s, r=document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const fmt = n => n == null ? "" : (Math.round(n*100)/100).toLocaleString("uk-UA", {minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2});
const AV = {in: "В наявності", order: "Під замовлення", out: "Немає в наявності"};

/* ---------- пошук: UA/RU, латиниця↔кирилиця, синоніми ---------- */
const LAT = {a:"а",b:"в",c:"с",e:"е",h:"н",k:"к",m:"м",o:"о",p:"р",t:"т",x:"х",y:"у",i:"і"};
const SYN = {
  "автомат":["вимикач","автоматичн"], "выключатель":["вимикач"], "провод":["провід"], "кабел":["кабель","провід"],
  "светильник":["світильник"], "свет":["світ","освітл"], "фонар":["ліхтар"], "фонарик":["ліхтар"], "лампочк":["лампа"],
  "стабилизатор":["стабілізатор"], "инвертор":["інвертор"], "аккумулятор":["акумулятор"], "акб":["акумулятор","батарея"],
  "перемычк":["перемичк"], "пускатель":["пускач"], "предохранитель":["запобіжник"], "счетчик":["лічильник"], "счётчик":["лічильник"],
  "зажим":["затискач"], "кронштейн":["кронштейн"], "удлинитель":["подовжувач"], "розетк":["розетк"], "реле":["реле"],
  "генератор":["könner"], "блекаут":["інвертор","акумулятор","комплект","ліхтар","повербанк"], "павербанк":["повербанк"], "powerbank":["повербанк"],
  "сип":["сіп"], "пвс":["пвс"], "ввг":["ввгнг"], "диф":["диференц"], "узо":["пзв"], "щит":["бокс","коробк"]
};
function norm(s){
  s = String(s).toLowerCase().replace(/ё/g,"е").replace(/[ыи]/g,"и").replace(/[ії]/g,"і").replace(/є/g,"е").replace(/ґ/g,"г").replace(/’|'/g,"");
  s = s.replace(/(\d)\s*[x×*хX]\s*(\d)/g, "$1х$2").replace(/(\d),(\d)/g, "$1.$2");
  return s;
}
function latToCyr(t){ return /^[a-z]+$/.test(t) && t.length <= 4 ? t.split("").map(ch => LAT[ch] || ch).join("") : t; }
const idx = D.products.map(p => ({p, h: norm([p.name, p.code, catById.get(p.cat)?.name, p.attrs.brand, p.attrs.mark].join(" ")).replace(/и/g,"і")}));
function search(q){
  const toks = norm(q).replace(/и/g,"і").split(/[\s,;/]+/).filter(Boolean);
  if (!toks.length) return [];
  const res = [];
  for (const {p, h} of idx) {
    let score = 0, ok = true;
    for (const t0 of toks) {
      const alts = [t0, latToCyr(t0)];
      for (const k in SYN) if (t0.startsWith(norm(k).replace(/и/g,"і"))) alts.push(...SYN[k].map(x => norm(x).replace(/и/g,"і")));
      const hit = alts.find(a => h.includes(a));
      if (!hit) { ok = false; break; }
      score += h.startsWith(hit) ? 3 : (new RegExp("(^|\\s)" + hit.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).test(h) ? 2 : 1);
    }
    if (ok) res.push({p, score: score - (p.avail === "out" ? 2 : 0)});
  }
  return res.sort((a,b) => b.score - a.score).map(r => r.p);
}

/* ---------- кошик (localStorage) ---------- */
const KEY = "elav_cart_v1";
const cart = {
  get(){ try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch(e){ return {}; } },
  set(c){ localStorage.setItem(KEY, JSON.stringify(c)); updateBadge(); },
  add(id, q=1){ const c = cart.get(); c[id] = Math.round(((c[id] || 0) + q) * 100) / 100; cart.set(c); },
  qty(id, q){ const c = cart.get(); if (q > 0) c[id] = q; else delete c[id]; cart.set(c); },
  clear(){ cart.set({}); },
  lines(){ return Object.entries(cart.get()).map(([id, q]) => ({p: byId.get(id), q})).filter(l => l.p); },
  count(){ return cart.lines().length; },
  total(){ return cart.lines().reduce((s, l) => s + (l.p.price || 0) * l.q, 0); }
};
function updateBadge(){ document.querySelectorAll("[data-cart-count]").forEach(b => { const n = cart.count(); b.textContent = n || ""; b.dataset.n = n; }); }

function toast(html){
  let t = $(".toast"); if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role","status"); document.body.appendChild(t); }
  t.innerHTML = html; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 3200);
}
function defaultQty(p){ return p.unit === "м" ? 10 : 1; }
function addToCart(id, q, btn){
  const p = byId.get(id); if (!p) return;
  q = q || defaultQty(p);
  cart.add(id, q);
  if (btn) { btn.classList.add("done"); btn.innerHTML = IC.check; setTimeout(() => { btn.classList.remove("done"); btn.innerHTML = IC.plus; }, 1400); }
  toast(`Додано: ${esc(p.name.slice(0, 48))}${p.name.length > 48 ? "…" : ""} · ${fmt(q)} ${esc(p.unit)} <a href="cart.html">Кошик →</a>`);
}

/* ---------- рендер ---------- */
function pic(p, cls=""){
  if (p.image) return `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" class="${cls}">`;
  const c = catById.get(p.cat); return `<div style="width:62%;height:62%">${IC[c ? c.icon : "tool"]}</div>`;
}
function tagOf(p){
  const a = p.attrs;
  if (a.cores && a.section) return `${a.cores}×${String(a.section).replace(".", ",")}`;
  if (a.current && a.poles) return `${a.poles} ${a.current}А`;
  if (a.current) return `${a.current} А`;
  if (a.power_w) return `${fmt(a.power_w)} Вт`;
  return "";
}
function priceHtml(p){
  if (p.price == null) return `<span class="price ask">Ціну уточнюйте</span>`;
  return `<span class="price">${fmt(p.price)} ₴<small>/${esc(p.unit)}</small></span>`;
}
function card(p){
  const t = tagOf(p), dis = p.avail === "out" || p.price == null;
  return `<article class="pc lift">
    <a class="pic" href="product.html?id=${p.id}" tabindex="-1" aria-hidden="true">${pic(p)}${t ? `<span class="tag">${esc(t)}</span>` : ""}</a>
    <div class="body">
      <span class="av ${p.avail}">${AV[p.avail]}</span>
      <a class="name" href="product.html?id=${p.id}">${esc(p.name)}</a>
      ${p.code ? `<span class="code">Код: ${esc(p.code)}</span>` : ""}
      <div class="row">${priceHtml(p)}
        <button class="addbtn" data-add="${p.id}" ${dis ? "disabled" : ""} aria-label="${dis ? "Недоступно для замовлення онлайн" : "Додати в кошик"}">${IC.plus}</button>
      </div>
    </div></article>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-add]"); if (b && !b.disabled) { e.preventDefault(); addToCart(b.dataset.add, 0, b); }
});

/* ---------- шапка / підвал ---------- */
function header(active){
  const tel = C.phoneHref ? `<a href="${esc(C.phoneHref)}" style="color:#fff">${esc(C.phone)}</a>` : `<b class="mono">${esc(C.phone)}</b>`;
  return `${C.prototypeBanner ? `<div class="proto">Прототип нового сайту ELAV · ціни й наявність підтверджує менеджер</div>` : ""}
  <div class="topbar"><div class="wrap">
    <span><span class="dot"></span>Склад у місті ${esc(C.city)} · ${esc(C.hours)}</span>
    <span style="display:flex;gap:18px;align-items:center"><a href="catalog.html?avail=in">Що є в наявності</a><a href="delivery.html">Доставка і оплата</a><a href="contacts.html">Контакти</a>${tel}</span>
  </div></div>
  <header class="hdr"><div class="wrap">
    <a class="logo" href="index.html" aria-label="ELAV — на головну">${IC.logo}<span>ELAV</span></a>
    <a class="btn btn-dark" href="catalog.html"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>Каталог</a>
    <form class="search" role="search" action="catalog.html" autocomplete="off">
      <label class="sr" for="q">Пошук товарів</label>
      <input id="q" name="q" placeholder="ВВГ 3х2,5, автомат 16 А, інвертор або код…" value="${esc(new URLSearchParams(location.search).get("q") || "")}">
      <button aria-label="Шукати">${IC.search}</button>
      <div class="suggest" hidden></div>
    </form>
    <nav class="hnav" aria-label="Кошик"><a href="cart.html" ${active === "cart" ? 'aria-current="page"' : ""}>${IC.cart}<span class="t">Кошик</span><span class="badge" data-cart-count></span></a></nav>
  </div></header>
  <nav class="catnav" aria-label="Категорії"><div class="wrap">
    ${D.categories.map(c => `<a href="catalog.html?cat=${c.id}" class="${active === c.id ? "on" : ""}">${esc(c.name)}</a>`).join("")}
  </div></nav>`;
}
function footer(){
  return `<footer><div class="wrap">
    <div><a class="logo" href="index.html" style="color:#fff">${IC.logo}<span style="color:#fff">ELAV</span></a>
      <p style="margin:14px 0 0;max-width:320px">Кабельно-провідникова, світлотехнічна та електроустановча продукція. Роздріб і опт.</p></div>
    <div><h4>Каталог</h4>${D.categories.slice(0,5).map(c => `<a href="catalog.html?cat=${c.id}">${esc(c.name)}</a>`).join("")}</div>
    <div><h4>Покупцям</h4><a href="index.html#calc">Калькулятор перерізу</a><a href="index.html#blackout">Комплекти для блекауту</a><a href="cart.html">Кошик і заявка</a><a href="delivery.html">Доставка і оплата</a><a href="contacts.html">Контакти</a><a href="index.html#b2b">Опт для бізнесу</a></div>
    <div><h4>Контакти</h4>${(C.phones || [{n: C.phone, href: C.phoneHref}]).map(t => `<a href="${esc(t.href || "")}" style="display:block">${esc(t.n)}${t.who ? ` · ${esc(t.who)}` : ""}</a>`).join("")}<a href="mailto:${esc(C.email)}" style="display:block">${esc(C.email)}</a><a href="contacts.html" style="display:block">${esc(C.city)}, ${esc(C.address)}</a><span style="display:block;margin-top:6px">${esc(C.hours)}</span><span style="display:flex;gap:14px;margin-top:8px">${[C.telegram && `<a href="${esc(C.telegram)}" rel="noopener">Telegram</a>`, C.viber && `<a href="${esc(C.viber)}">Viber</a>`, C.whatsapp && `<a href="${esc(C.whatsapp)}" rel="noopener">WhatsApp</a>`].filter(Boolean).join("")}</span></div>
  </div><div class="legal"><span>© ${new Date().getFullYear()} ELAV</span><span>Ціни та наявність перенесені з поточного каталогу; актуальність уточнюйте у менеджера</span></div></footer>`;
}
function mountSearch(){
  const f = $(".search"), inp = $("#q", f), box = $(".suggest", f); let sel = -1;
  const render = () => {
    const q = inp.value.trim(); if (q.length < 2) { box.hidden = true; return; }
    const r = search(q).slice(0, 6); sel = -1;
    box.innerHTML = r.map(p => `<a href="product.html?id=${p.id}"><span>${esc(p.name)}</span><b>${p.price != null ? fmt(p.price) + " ₴" : "—"}</b></a>`).join("")
      + `<a class="all" href="catalog.html?q=${encodeURIComponent(q)}">${r.length ? "Усі результати" : "Нічого не знайдено — шукати в каталозі"} →</a>`;
    box.hidden = false;
  };
  inp.addEventListener("input", render);
  inp.addEventListener("keydown", e => {
    const items = [...box.querySelectorAll("a")]; if (box.hidden || !items.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length; items.forEach((a,i) => a.classList.toggle("on", i === sel)); }
    if (e.key === "Enter" && sel >= 0) { e.preventDefault(); location.href = items[sel].href; }
    if (e.key === "Escape") box.hidden = true;
  });
  document.addEventListener("click", e => { if (!f.contains(e.target)) box.hidden = true; });
}
function layout(active){
  const h = document.getElementById("site-header"), ft = document.getElementById("site-footer");
  if (h) h.outerHTML = header(active);
  if (ft) ft.outerHTML = footer();
  mountSearch(); updateBadge();
}
window.addEventListener("storage", e => { if (e.key === KEY) updateBadge(); });

window.ELAV = {D, C, IC, byId, catById, $, esc, fmt, AV, search, cart, card, pic, priceHtml, tagOf, addToCart, toast, layout, defaultQty};
})();
