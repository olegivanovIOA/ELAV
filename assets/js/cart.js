(function(){
const {C, byId, catById, $, esc, fmt, IC, cart, layout, defaultQty} = window.ELAV;
layout("cart");
const qs = new URLSearchParams(location.search), root = $("#cart-root");
const ask = qs.get("ask");
if (ask && byId.has(ask) && !cart.get()[ask]) cart.add(ask, defaultQty(byId.get(ask)));
const b2b = location.hash === "#b2b", listMode = b2b || qs.has("list");

function lineHtml({p, q}){
  const c = catById.get(p.cat);
  return `<div class="ci" data-id="${p.id}">
    <div class="th">${p.image ? `<img src="${esc(p.image)}" alt="">` : `<div style="width:70%;height:70%">${IC[c ? c.icon : "tool"]}</div>`}</div>
    <div><a href="product.html?id=${p.id}">${esc(p.name)}</a>
      <div style="font-size:13px;color:var(--muted);margin-top:4px">${p.price != null ? `${fmt(p.price)} ₴/${esc(p.unit)}` : "ціну уточнить менеджер"}${p.avail !== "in" ? ` · <span class="av ${p.avail}" style="vertical-align:1px">${p.avail === "order" ? "під замовлення" : "немає в наявності"}</span>` : ""}</div>
      <div class="qty" style="margin-top:8px"><button data-d="-1" aria-label="Менше">−</button><input value="${q}" inputmode="decimal" aria-label="Кількість, ${esc(p.unit)}"><button data-d="1" aria-label="Більше">+</button></div>
    </div>
    <div class="r"><b class="price" style="font-size:18px">${p.price != null ? fmt(p.price * q) + " ₴" : "—"}</b><button class="rm" data-rm>Прибрати</button></div>
  </div>`;
}
function render(){
  const lines = cart.lines();
  if (!lines.length && !listMode) {
    root.innerHTML = `<div class="empty"><h2 style="font-size:24px;margin-bottom:8px">Кошик порожній</h2><p>Додайте товари з каталогу або надішліть заявку списком — менеджер підбере все сам.</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><a class="btn btn-y" href="catalog.html">До каталогу</a><a class="btn btn-ghost" href="cart.html?list=1">Заявка списком</a></div></div>`;
    return;
  }
  const total = cart.total(), cableSum = lines.filter(l => l.p.unit === "м").reduce((s, l) => s + (l.p.price || 0) * l.q, 0);
  const noPrice = lines.some(l => l.p.price == null);
  const cableWarn = C.minCableOrder && cableSum > 0 && cableSum < C.minCableOrder;
  root.innerHTML = `<div class="cart">
    <div>
      ${lines.map(lineHtml).join("") || `<div class="empty" style="padding:28px">Позицій ще немає. Опишіть потрібне у коментарі до заявки.</div>`}
      ${lines.length ? `<button class="btn btn-ghost" id="clear" style="margin-top:6px">Очистити кошик</button>` : ""}
    </div>
    <aside class="summary">
      <h2 style="font-size:20px;margin-bottom:10px">Ваша заявка</h2>
      <div class="line"><span>Позицій</span><span>${lines.length}</span></div>
      <div class="line t"><span>Разом</span><b>${fmt(total)} ₴</b></div>
      ${noPrice ? `<div class="hint" style="margin-top:8px">Є позиції без ціни: менеджер уточнить їх у відповідь на заявку.</div>` : ""}
      ${cableWarn ? `<div class="hint" style="margin-top:8px;background:var(--warnbg);color:var(--warn)">Мінімальне замовлення кабелю — ${fmt(C.minCableOrder)} ₴. Зараз кабелю на ${fmt(cableSum)} ₴.</div>` : ""}
      <form id="order" novalidate style="margin-top:16px">
        <div class="field"><label for="f-name">Ім’я *</label><input id="f-name" name="name" autocomplete="name" required></div>
        <div class="field"><label for="f-phone">Телефон *</label><input id="f-phone" name="phone" type="tel" autocomplete="tel" placeholder="+380" required></div>
        <div class="field"><label for="f-email">Email</label><input id="f-email" name="email" type="email" autocomplete="email" placeholder="для чека й рахунку (необов’язково)"></div>
        <div class="field"><label for="f-del">Отримання</label><select id="f-del" name="dtype"><option value="pickup">Самовивіз зі складу</option><option value="np">Нова Пошта, відділення або поштомат</option><option value="city">Доставка по місту</option></select></div>
        <div id="np" hidden>
          <div class="field ac"><label for="f-city">Місто</label><input id="f-city" name="city" autocomplete="off" placeholder="${cfg.np ? "Почніть вводити назву" : "Напр.: Київ"}"><input type="hidden" name="cityRef"><div class="suggest" hidden></div></div>
          <div class="field">${cfg.np ? `<label for="f-wh">Відділення</label><select id="f-wh" name="whRef" disabled><option value="">Спершу оберіть місто</option></select>` : `<label for="f-wh">Відділення або поштомат</label><input id="f-wh" name="wh" placeholder="Напр.: відділення 12">`}</div>
        </div>
        <div class="field" id="addr" hidden><label for="f-addr">Адреса доставки</label><input id="f-addr" name="address" autocomplete="street-address"></div>
        <label class="chk" style="margin-bottom:12px"><input type="checkbox" id="f-b2b" name="b2b" ${b2b ? "checked" : ""}> Купую для компанії (потрібен рахунок)</label>
        <div class="field" id="co" ${b2b ? "" : "hidden"}><label for="f-co">Компанія / ЄДРПОУ</label><input id="f-co" name="company"></div>
        <div class="field"><label for="f-com">Коментар</label><textarea id="f-com" name="comment" placeholder="${listMode ? "Список позицій, обсяги, терміни…" : "Побажання до замовлення"}"></textarea></div>
        <input type="text" name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
        <fieldset class="field paybox"><legend>Оплата</legend><div id="pays"></div></fieldset>
        <button class="btn btn-y btn-lg" style="width:100%" id="send">Оформити замовлення</button>
        <p style="font-size:12px;color:var(--muted);margin:10px 0 0" id="paynote"></p>
      </form>
    </aside></div>`;
  bind();
}
function bind(){
  root.querySelectorAll(".ci").forEach(row => {
    const id = row.dataset.id, inp = row.querySelector("input");
    row.addEventListener("click", e => {
      if (e.target.closest("[data-rm]")) { cart.qty(id, 0); render(); }
      const d = e.target.closest("[data-d]");
      if (d) { const v = Math.max(0, (parseFloat(inp.value.replace(",", ".")) || 0) + +d.dataset.d); cart.qty(id, v); render(); }
    });
    inp.addEventListener("change", () => { cart.qty(id, parseFloat(inp.value.replace(",", ".")) || 0); render(); });
  });
  const clr = $("#clear"); if (clr) clr.onclick = () => { if (confirm("Очистити кошик?")) { cart.clear(); render(); } };
  $("#f-del").onchange = () => { $("#np").hidden = $("#f-del").value !== "np"; $("#addr").hidden = $("#f-del").value !== "city"; renderPays(); };
  $("#f-b2b").onchange = e => { $("#co").hidden = !e.target.checked; renderPays(); };
  if (cfg.np) mountNP();
  renderPays();
  $("#order").onsubmit = submit;
}
async function submit(e){
  e.preventDefault();
  const f = e.target, fd = Object.fromEntries(new FormData(f));
  f.querySelectorAll(".err").forEach(x => x.remove());
  let bad = false;
  const err = (el, t) => { el.insertAdjacentHTML("afterend", `<div class="err">${t}</div>`); bad = true; };
  if (!fd.name.trim()) err($("#f-name"), "Вкажіть ім’я");
  if ((fd.phone.match(/\d/g) || []).length < 10) err($("#f-phone"), "Вкажіть телефон, щонайменше 10 цифр");
  if (!cart.lines().length && !fd.comment.trim()) err($("#f-com"), "Додайте товари або опишіть потрібне");
  if (bad) return;
  const dtype = fd.dtype, whSel = $("#f-wh");
  if (dtype === "np" && !fd.city.trim()) err($("#f-city"), "Вкажіть місто");
  if (dtype === "np" && !(fd.whRef || fd.wh || "").trim()) err(whSel, "Оберіть відділення");
  if (dtype === "city" && !fd.address.trim()) err($("#f-addr"), "Вкажіть адресу");
  if (bad) return;
  const delivery = {type: dtype, city: fd.city || "", cityRef: fd.cityRef || "", whRef: fd.whRef || "", wh: fd.whRef ? whSel.options[whSel.selectedIndex].text : (fd.wh || ""), address: fd.address || ""};
  const d = new Date(), num = `ELAV-${String(d.getFullYear()).slice(2)}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
  const dl = {pickup: "Самовивіз", np: "Нова Пошта", city: "Доставка по місту"}[dtype] + [delivery.city, delivery.wh, delivery.address].filter(Boolean).map(x => ": " + x).join("");
  const order = {id: num, created: d.toISOString(), customer: {...fd, delivery: dl, np: [delivery.city, delivery.wh].filter(Boolean).join(", ")}, delivery, pay: fd.pay, total: cart.total(),
    items: cart.lines().map(l => ({id: l.p.id, code: l.p.code, name: l.p.name, qty: l.q, unit: l.p.unit, price: l.p.price}))};
  const btn = $("#send"); btn.disabled = true; btn.textContent = "Надсилаємо…";
  let sent = false, res = null;
  if (C.orderEndpoint && location.protocol.startsWith("http")) {
    try {
      const r = await fetch(C.orderEndpoint, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(order)});
      sent = r.ok; if (r.ok) res = await r.json();
    } catch (_) {}
  }
  if (res && res.id) order.id = res.id;
  if (res && res.pay) { cart.clear(); return goPay(res.pay, order.id); }
  const payFailed = res && res.payError;
  try { const h = JSON.parse(localStorage.getItem("elav_orders") || "[]"); h.unshift(order); localStorage.setItem("elav_orders", JSON.stringify(h.slice(0, 20))); } catch (_) {}
  const txt = [`Замовлення ${order.id}`, ...order.items.map(i => `• ${i.name} — ${fmt(i.qty)} ${i.unit}${i.price != null ? ` × ${fmt(i.price)} ₴` : ""}`), `Разом: ${fmt(res && res.total != null ? res.total : order.total)} ₴`, `${fd.name}, ${fd.phone}`, dl, payLabel(fd.pay), fd.company ? `Компанія: ${fd.company}` : "", fd.comment ? `Коментар: ${fd.comment}` : ""].filter(Boolean).join("\n");
  cart.clear();
  root.innerHTML = `<div class="ok-box"><h2>Дякуємо! Замовлення ${esc(order.id)} прийнято</h2>
    <p>${sent ? (payFailed ? "Замовлення збережено, але онлайн-оплата зараз недоступна. Менеджер зв’яжеться з вами й підкаже, як оплатити." : "Менеджер зв’яжеться з вами найближчим часом, щоб підтвердити наявність і доставку.") : "Це демо-режим прототипу: заявка збережена лише у вашому браузері й нікуди не надіслана. Підключення описане в SETUP.md."}</p>
    <pre style="white-space:pre-wrap;background:#fff;border-radius:12px;padding:14px;font:500 13px var(--f-mono);max-height:320px;overflow:auto">${esc(txt)}</pre>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-dark" id="copy">Скопіювати текст заявки</button><a class="btn btn-ghost" href="catalog.html">Повернутися до каталогу</a></div></div>`;
  $("#copy").onclick = async () => { try { await navigator.clipboard.writeText(txt); $("#copy").textContent = "Скопійовано"; } catch (_) {} };
  window.scrollTo({top: 0, behavior: "smooth"});
}
function payOptions(){
  const dtype = $("#f-del") ? $("#f-del").value : "pickup", b2bOn = $("#f-b2b") && $("#f-b2b").checked;
  const o = [];
  if (cfg.pay.length) o.push(["card", "Карткою онлайн", "Visa, Mastercard, Apple Pay, Google Pay — одразу після оформлення"]);
  if (dtype === "np") o.push(["cod", "Накладений платіж", "Оплата у відділенні; комісію Нової Пошти сплачує покупець"]);
  if (dtype !== "np") o.push(["onsite", "При отриманні", dtype === "pickup" ? "Готівкою або карткою на складі" : "Готівкою або карткою кур’єру"]);
  o.push(["invoice", "Рахунок для компанії", "Безготівково, менеджер надішле рахунок"]);
  if (b2bOn) o.sort((a, b) => (b[0] === "invoice") - (a[0] === "invoice"));
  return o;
}
function payLabel(v){ return "Оплата: " + ({card: "карткою онлайн", cod: "накладений платіж", onsite: "при отриманні", invoice: "рахунок для компанії"}[v] || "—"); }
function renderPays(){
  const box = $("#pays"); if (!box) return;
  const cur = (box.querySelector("input:checked") || {}).value, opts = payOptions();
  const sel = opts.some(o => o[0] === cur) ? cur : opts[0][0];
  box.innerHTML = opts.map(([v, t, h]) => `<label class="payopt"><input type="radio" name="pay" value="${v}" ${v === sel ? "checked" : ""}><span><b>${t}</b><small>${h}</small></span></label>`).join("");
  const note = () => { const v = box.querySelector("input:checked").value, noPrice = cart.lines().some(l => l.p.price == null || l.p.avail !== "in");
    $("#paynote").textContent = v === "card" ? (noPrice ? "У кошику є позиції без ціни або не в наявності: менеджер спершу підтвердить замовлення й надішле посилання на оплату." : "Після натискання відкриється захищена сторінка оплати банку.") : "Менеджер підтвердить наявність, ціну й доставку."; };
  box.onchange = note; note();
}
function mountNP(){
  const ci = $("#f-city"), ref = $('[name="cityRef"]'), box = ci.parentElement.querySelector(".suggest"), wh = $("#f-wh");
  let t, items = [];
  ci.addEventListener("input", () => { ref.value = ""; wh.disabled = true; wh.innerHTML = `<option value="">Спершу оберіть місто</option>`; clearTimeout(t);
    const q = ci.value.trim(); if (q.length < 2) { box.hidden = true; return; }
    t = setTimeout(async () => { try { items = (await (await fetch(`/api/np?op=cities&q=${encodeURIComponent(q)}`)).json()).items || []; } catch (_) { items = []; }
      box.innerHTML = items.length ? items.map((c, i) => `<a href="#" data-i="${i}"><span>${esc(c.name)}</span></a>`).join("") : `<a class="all">Не знайдено. Перевірте назву</a>`; box.hidden = false; }, 250); });
  box.addEventListener("click", async e => { const a = e.target.closest("[data-i]"); e.preventDefault(); if (!a) return;
    const c = items[+a.dataset.i]; ci.value = c.name; ref.value = c.ref; box.hidden = true;
    wh.innerHTML = `<option value="">Завантажуємо відділення…</option>`;
    try { const w = (await (await fetch(`/api/np?op=wh&city=${encodeURIComponent(c.ref)}`)).json()).items || [];
      wh.innerHTML = `<option value="">Оберіть відділення (${w.length})</option>` + w.map(x => `<option value="${esc(x.ref)}">${esc(x.name)}</option>`).join(""); wh.disabled = false;
    } catch (_) { wh.innerHTML = `<option value="">Не вдалося завантажити, вкажіть у коментарі</option>`; } });
  document.addEventListener("click", e => { if (!ci.parentElement.contains(e.target)) box.hidden = true; });
}
function goPay(pay, id){
  root.innerHTML = `<div class="ok-box"><h2>Замовлення ${esc(id)} створено</h2><p>Переходимо на сторінку оплати…</p></div>`;
  if (pay.type === "redirect") { location.href = pay.url; return; }
  const f = document.createElement("form"); f.method = "POST"; f.action = pay.action; f.acceptCharset = "utf-8";
  Object.entries(pay.fields).forEach(([k, v]) => { const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = v; f.appendChild(i); });
  document.body.appendChild(f); f.submit();
}
async function showReturn(id){
  root.innerHTML = `<div class="ok-box"><h2>Замовлення ${esc(id)}</h2><p id="pst">Перевіряємо оплату…</p><div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn btn-ghost" href="catalog.html">До каталогу</a></div></div>`;
  const msg = {paid: "Оплату отримано. Дякуємо! Менеджер зв’яжеться з вами щодо відправки.", failed: "Оплата не пройшла. Ви можете спробувати ще раз через менеджера або обрати інший спосіб оплати.", refunded: "Платіж повернено.", pending: "Оплата ще обробляється банком. Сторінка оновиться сама.", none: "Замовлення прийнято. Менеджер зв’яжеться з вами."};
  for (let i = 0; i < 12; i++) {
    try { const r = await fetch(`/api/order-status?id=${encodeURIComponent(id)}`); if (r.ok) { const s = await r.json(); $("#pst").textContent = msg[s.pay_status] || msg.none; if (s.pay_status !== "pending") return; } else { $("#pst").textContent = msg.none; return; } } catch (_) {}
    await new Promise(r => setTimeout(r, 5000));
  }
}

const cfg = {orders: false, np: false, pay: []};
(async () => {
  if (location.protocol.startsWith("http")) {
    try { const ac = new AbortController(); setTimeout(() => ac.abort(), 3000); const r = await fetch("/api/config", {signal: ac.signal}); if (r.ok) Object.assign(cfg, await r.json()); } catch (_) {}
  }
  if (qs.get("order")) showReturn(qs.get("order")); else render();
})();
})();
window.addEventListener("hashchange", () => location.reload());
