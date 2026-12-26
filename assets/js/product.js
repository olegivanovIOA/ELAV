(function(){
const {D, C, byId, catById, $, esc, fmt, AV, card, pic, priceHtml, cart, toast, layout, defaultQty} = window.ELAV;
const id = new URLSearchParams(location.search).get("id");
const p = byId.get(id);
layout(p ? p.cat : "catalog");
const root = $("#pp-root");
if (!p) {
  root.innerHTML = `<div class="empty" style="margin:48px 0"><h1 style="font-size:28px;margin-bottom:10px">Товар не знайдено</h1><p>Можливо, його вже немає в каталозі.</p><a class="btn btn-y" href="catalog.html">До каталогу</a></div>`;
  return;
}
const c = catById.get(p.cat), a = p.attrs, isCable = p.unit === "м";
document.title = `${p.name} — ${p.price != null ? fmt(p.price) + " ₴" : "ціну уточнюйте"} · ELAV`;
const md = document.createElement("meta"); md.name = "description";
md.content = `${p.name}${p.code ? ", код " + p.code : ""}. ${AV[p.avail]}. Купити в ELAV, склад у місті ${C.city}.`; document.head.appendChild(md);

const specs = [["Категорія", c ? c.name : ""], ["Код товару", p.code], ["Одиниця", p.unit],
  ["Марка", a.mark], ["Кількість жил", a.cores], ["Переріз жили", a.section != null ? String(a.section).replace(".", ",") + " мм²" : ""],
  ["Матеріал жил", a.material], ["Полюси", a.poles], ["Номінальний струм", a.current ? a.current + " А" : ""],
  ["Характеристика", a.curve ? "тип " + a.curve : ""], ["Потужність", a.power_w ? fmt(a.power_w) + " Вт" : ""],
  ["Ступінь захисту", a.ip], ["Бренд", a.brand]]
  .concat(Object.entries(p.specs || {})).filter(([, v]) => v !== undefined && v !== null && v !== "");

const canBuy = p.avail !== "out" && p.price != null;
const q0 = defaultQty(p);
root.innerHTML = `
  <nav class="crumbs" aria-label="Навігація"><a href="index.html">Головна</a> / <a href="catalog.html?cat=${p.cat}">${esc(c ? c.name : "Каталог")}</a> / <span>${esc(p.name)}</span></nav>
  <div class="pp">
    <div class="pp-pic">${p.image ? pic(p) : `<div style="width:56%;height:56%">${window.ELAV.IC[c ? c.icon : "tool"]}</div>`}</div>
    <div>
      <span class="av ${p.avail}">${AV[p.avail]}</span>
      <h1>${esc(p.name)}</h1>
      <div class="meta">${p.code ? `<span class="mono">Код: ${esc(p.code)}</span>` : ""}${a.brand ? `<span>Бренд: <a href="catalog.html?brand=${encodeURIComponent(a.brand)}">${esc(a.brand)}</a></span>` : ""}</div>
      <div class="buybox">
        ${priceHtml(p)}
        ${canBuy ? `
        <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center">
          <div class="qty"><button type="button" data-d="-1" aria-label="Менше">−</button><input id="qty" inputmode="decimal" value="${q0}" aria-label="Кількість, ${esc(p.unit)}"><button type="button" data-d="1" aria-label="Більше">+</button></div>
          <span style="color:var(--muted)">${esc(p.unit)}</span>
          ${isCable ? `<div class="quick">${[10,25,50,100].map(n => `<button class="chip" data-q="${n}">${n} м</button>`).join("")}</div>` : ""}
        </div>
        <div class="total"><span>Разом</span><b id="sum"></b></div>
        <div style="display:flex;flex-wrap:wrap;gap:10px"><button class="btn btn-y btn-lg" id="buy" style="flex:1">Додати в кошик</button><a class="btn btn-ghost btn-lg" href="cart.html">Кошик</a></div>
        ${isCable && C.minCableOrder ? `<div class="hint">Мінімальне замовлення кабелю — ${fmt(C.minCableOrder)} ₴. Відріжемо потрібну довжину.</div>` : ""}`
        : `<div class="hint">${p.price == null ? "Ціну та терміни постачання уточнює менеджер." : "Зараз немає на складі."} Залиште заявку — повідомимо, коли з’явиться.</div>
           <a class="btn btn-dark btn-lg" href="cart.html?ask=${p.id}">Запитати ціну й наявність</a>`}
      </div>
      <div class="perks"><div><b>Склад у місті ${esc(C.city)}</b>Самовивіз або доставка</div><div><b>Роздріб і опт</b>Ціни для бізнесу за запитом</div><div><b>Підбір</b>Допоможемо з перерізом і автоматом</div></div>
      <h2 style="font-size:22px;margin:32px 0 6px">Характеристики</h2>
      <table class="specs"><tbody>${specs.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</tbody></table>
      ${p.desc ? `<h2 style="font-size:22px;margin:28px 0 8px">Опис</h2><p style="color:var(--muted)">${esc(p.desc)}</p>` : ""}
      ${isCable ? `<p style="margin-top:20px"><a href="index.html#calc">Не впевнені в перерізі? Калькулятор кабелю →</a></p>` : ""}
    </div>
  </div>
  <section style="padding-bottom:64px"><div class="sec-head"><h2 style="font-size:26px">Схожі товари</h2><a class="btn btn-ghost" href="catalog.html?cat=${p.cat}">Уся категорія →</a></div><div class="grid-p" id="similar"></div></section>`;

if (canBuy) {
  const qi = $("#qty"), sum = $("#sum");
  const step = isCable ? 1 : 1;
  const upd = () => { let v = parseFloat(String(qi.value).replace(",", ".")) || 0; sum.textContent = `${fmt(v * p.price)} ₴`; };
  root.addEventListener("click", e => {
    const d = e.target.closest("[data-d]"), q = e.target.closest("[data-q]");
    if (d) { qi.value = Math.max(step, (parseFloat(String(qi.value).replace(",", ".")) || 0) + d.dataset.d * step); upd(); }
    if (q) { qi.value = q.dataset.q; upd(); }
  });
  qi.addEventListener("input", upd); upd();
  $("#buy").onclick = () => { const v = parseFloat(String(qi.value).replace(",", ".")); if (v > 0) window.ELAV.addToCart(p.id, v); };
}

const sim = D.products.filter(x => x.cat === p.cat && x.id !== p.id).map(x => {
  let s = 0; const b = x.attrs;
  if (a.mark && b.mark === a.mark) s += 5; if (a.brand && b.brand === a.brand) s += 3; if (a.poles && b.poles === a.poles) s += 3;
  if (a.section && b.section === a.section) s += 4; if (a.current && b.current === a.current) s += 2; if (x.avail === "in") s += 1;
  return {x, s};
}).sort((m, n) => n.s - m.s).slice(0, 4).map(o => o.x);
$("#similar").innerHTML = sim.map(card).join("");

const ld = {"@context":"https://schema.org","@type":"Product",name:p.name,sku:p.code || p.id,category:c ? c.name : undefined,
  brand:a.brand ? {"@type":"Brand",name:a.brand} : undefined, image:p.image || undefined,
  offers:p.price != null ? {"@type":"Offer",priceCurrency:"UAH",price:p.price,availability:"https://schema.org/" + ({in:"InStock",order:"PreOrder",out:"OutOfStock"}[p.avail])} : undefined};
const s = document.createElement("script"); s.type = "application/ld+json"; s.textContent = JSON.stringify(ld); document.head.appendChild(s);
})();
