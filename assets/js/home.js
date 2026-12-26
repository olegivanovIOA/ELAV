(function(){
const {D, IC, byId, $, esc, fmt, card, cart, toast, layout} = window.ELAV;
layout("home");

/* статистика — з реальних даних */
$("#st-items").textContent = D.products.length;
$("#st-in").textContent = D.products.filter(p => p.avail === "in").length;

/* блекаут-перемикач */
const hero = $("#hero"), sw = $("#blackout-switch");
sw.addEventListener("click", () => {
  const off = hero.classList.toggle("off");
  sw.setAttribute("aria-pressed", off); sw.querySelector("span").textContent = off ? "Блекаут" : "Світло є";
  if (off) toast(`Світло зникло? <a href="#blackout">Комплекти для блекауту →</a>`);
});

/* категорії */
$("#cat-grid").innerHTML = D.categories.map((c, i) => `
  <a class="cat lift ${i === 0 ? "big" : ""}" href="catalog.html?cat=${c.id}">
    <span class="ic"><span style="width:52px;height:52px;display:block">${IC[c.icon]}</span></span>
    <h3>${esc(c.name)}</h3><span>${c.count} ${c.count % 10 === 1 && c.count % 100 !== 11 ? "товар" : (c.count % 10 >= 2 && c.count % 10 <= 4 && (c.count % 100 < 10 || c.count % 100 >= 20) ? "товари" : "товарів")} →</span>
  </a>`).join("");

/* популярне */
const POP = ["1127744942","1116504994","2939418009","2948996728","3269875732","2899629549","2372477816","1174404738"];
$("#popular").innerHTML = POP.map(id => byId.get(id)).filter(Boolean).map(card).join("");

/* бренди */
const brands = {};
D.products.forEach(p => { const b = p.attrs.brand; if (b && b !== "ELAV") brands[b] = (brands[b] || 0) + 1; });
$("#brands").innerHTML = Object.entries(brands).sort((a,b) => b[1] - a[1]).slice(0, 12)
  .map(([b]) => `<a href="catalog.html?brand=${encodeURIComponent(b)}">${esc(b)}</a>`).join("");

/* комплекти для блекауту — з реальних товарів */
const KITS = [
  {t: "Світло без мережі", d: "Для квартири: світло на кілька вечорів і заряд для телефонів.", items: [["3304599018",1],["3255929446",2],["3272402410",1]]},
  {t: "Резерв для котла і холодильника", d: "Інвертор, LiFePO4-акумулятор, зарядний пристрій і перемички.", items: [["2899629549",1],["3269875732",1],["2288425647",1],["2281065032",1]]},
  {t: "Захист техніки від перепадів", d: "Стабілізатор і реле напруги для дому.", items: [["3308573091",1],["3304524202",1]]},
];
$("#kits").innerHTML = KITS.map((k, i) => {
  const lines = k.items.map(([id, q]) => ({p: byId.get(id), q})).filter(l => l.p);
  const sum = lines.reduce((s, l) => s + l.p.price * l.q, 0);
  return `<div class="kitc lift"><h3 style="font-size:19px">${esc(k.t)}</h3><p style="margin:0;color:var(--muted)">${esc(k.d)}</p>
    <ul>${lines.map(l => `<li><a href="product.html?id=${l.p.id}">${esc(l.p.name)}</a>${l.q > 1 ? ` × ${l.q}` : ""}</li>`).join("")}</ul>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;gap:10px"><span class="price">${fmt(sum)} ₴</span><button class="btn btn-y" data-kit="${i}">Комплект у кошик</button></div></div>`;
}).join("") + `<div class="kitc lift" style="background:var(--ink);color:#fff;border-color:var(--ink)"><h3 style="font-size:19px">Готові комплекти ELAV</h3><p style="margin:0;color:#A8B3C7">Зібрані та перевірені комплекти аварійного живлення.</p>
  <ul style="color:#C9D2E3">${["2921594952","2930810615"].map(id => byId.get(id)).filter(Boolean).map(p => `<li><a style="color:#FFC72C" href="product.html?id=${p.id}">${esc(p.name)}</a> · ${fmt(p.price)} ₴</li>`).join("")}</ul>
  <a class="btn btn-y" style="margin-top:auto" href="catalog.html?cat=energy">Дивитись усі</a></div>`;
document.addEventListener("click", e => {
  const b = e.target.closest("[data-kit]"); if (!b) return;
  KITS[+b.dataset.kit].items.forEach(([id, q]) => byId.get(id) && cart.add(id, q));
  toast(`Комплект «${esc(KITS[+b.dataset.kit].t)}» у кошику · <a href="cart.html">Оформити →</a>`);
});

/* калькулятор перерізу (мідь, прихована прокладка, орієнтовно) */
const TABLE = [[1.5,16],[2.5,25],[4,32],[6,40],[10,63],[16,80],[25,100],[35,125],[50,160],[70,200],[95,250]];
const BRK = [6,10,16,20,25,32,40,50,63,80,100,125,160,200,250];
let phase = 1, use = "socket";
const kw = $("#c-kw"), len = $("#c-len");
const seg = (sel, cb) => $(sel).addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; $(sel).querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); cb(b.dataset.v); calc(); });
seg("#c-phase", v => phase = +v); seg("#c-use", v => use = v);
[kw, len].forEach(el => el.addEventListener("input", calc));
function calc(){
  const P = +kw.value * 1000, L = +len.value, cos = 0.95;
  const I = phase === 1 ? P / (230 * cos) : P / (Math.sqrt(3) * 400 * cos);
  const brk = BRK.find(b => b >= I) || 250;
  let row = TABLE.find(([, a]) => a >= brk) || TABLE[TABLE.length - 1];
  const limit = use === "light" ? 3 : 5, rho = 0.0175;
  const du = s => phase === 1 ? (2 * L * I * rho / s) / 230 * 100 : (Math.sqrt(3) * L * I * rho / s) / 400 * 100;
  let i = TABLE.indexOf(row);
  while (du(TABLE[i][0]) > limit && i < TABLE.length - 1) i++;
  const s = TABLE[i][0], sTxt = String(s).replace(".", ",");
  const cores = phase === 1 ? 3 : 5;
  $("#c-kw-v").textContent = String(kw.value).replace(".", ",");
  $("#c-len-v").textContent = len.value;
  $("#c-sec").textContent = `${sTxt} мм²`;
  $("#c-brk").textContent = `C ${brk} А`;
  $("#c-cur").textContent = `${fmt(Math.round(I * 10) / 10)} А`;
  $("#c-cab").textContent = `ВВГнг ${cores}×${sTxt}`;
  $("#c-du").textContent = `${fmt(Math.round(du(s) * 10) / 10)} %`;
  $("#c-go-cab").href = `catalog.html?cat=cable&section=${s}&cores=${cores}`;
  $("#c-go-brk").href = `catalog.html?cat=lowvolt&current=${brk}&poles=${phase === 1 ? "1P" : "3P"}`;
}
calc();
})();
