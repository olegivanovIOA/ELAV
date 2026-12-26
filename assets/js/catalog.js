(function(){
const {D, catById, $, esc, fmt, AV, search, card, layout} = window.ELAV;
const qs = new URLSearchParams(location.search);
const MULTI = ["avail","brand","mark","cores","section","poles","current"];
const st = {cat: qs.get("cat") || "", q: qs.get("q") || "", sort: qs.get("sort") || "", min: qs.get("min") || "", max: qs.get("max") || "", page: 1};
MULTI.forEach(k => st[k] = new Set((qs.get(k) || "").split(",").filter(Boolean)));
if (st.cat && !catById.has(st.cat)) st.cat = "";
layout(st.cat || "catalog");

const LABEL = {avail:"Наявність", brand:"Бренд", mark:"Марка кабелю", cores:"Кількість жил", section:"Переріз, мм²", poles:"Полюси", current:"Номінал, А"};
const FACETS = {cable: ["mark","cores","section"], lowvolt: ["poles","current"], energy: [], light: [], flash: []};
const val = (p, k) => k === "avail" ? p.avail : (p.attrs[k] != null ? String(p.attrs[k]) : null);
const showVal = (k, v) => k === "avail" ? AV[v] : (k === "section" ? v.replace(".", ",") : v);
const PER = 36;

function base(){
  let list = st.q ? search(st.q) : D.products.slice();
  if (st.cat) list = list.filter(p => p.cat === st.cat);
  return list;
}
function apply(list, skip){
  return list.filter(p => {
    for (const k of MULTI) if (k !== skip && st[k].size && !st[k].has(val(p, k))) return false;
    if (st.min && (p.price == null || p.price < +st.min)) return false;
    if (st.max && (p.price == null || p.price > +st.max)) return false;
    return true;
  });
}
function facetCounts(list, k){
  const m = new Map();
  apply(list, k).forEach(p => { const v = val(p, k); if (v != null) m.set(v, (m.get(v) || 0) + 1); });
  const keys = [...m.keys()];
  const numeric = ["cores","section","current"].includes(k);
  keys.sort((a, b) => numeric ? a - b : (k === "avail" ? ["in","order","out"].indexOf(a) - ["in","order","out"].indexOf(b) : (m.get(b) - m.get(a)) || a.localeCompare(b)));
  return keys.map(v => [v, m.get(v)]);
}

function renderFilters(list){
  const keys = ["avail", ...(FACETS[st.cat] || []), "brand"];
  let h = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><h3 style="margin:0">Фільтри</h3><button class="btn btn-ghost ffab" style="height:36px;padding:0 12px" data-close>Готово</button></div>`;
  h += `<div class="fgroup"><h3>Категорія</h3>
    <label class="chk"><input type="radio" name="cat" value="" ${!st.cat ? "checked" : ""}> Усі категорії</label>
    ${D.categories.map(c => `<label class="chk"><input type="radio" name="cat" value="${c.id}" ${st.cat === c.id ? "checked" : ""}> ${esc(c.name)}<em>${c.count}</em></label>`).join("")}</div>`;
  for (const k of keys) {
    const items = facetCounts(list, k);
    if (!items.length || (k === "brand" && items.length < 2 && !st.brand.size)) continue;
    const chipLike = ["cores","section","current","poles"].includes(k);
    h += `<div class="fgroup"><h3>${LABEL[k]}</h3>` + (chipLike
      ? `<div class="chips">${items.map(([v, n]) => `<button class="chip ${st[k].has(v) ? "on" : ""}" data-k="${k}" data-v="${esc(v)}" title="${n} шт" aria-pressed="${st[k].has(v)}">${esc(showVal(k, v))}</button>`).join("")}</div>`
      : items.map(([v, n]) => `<label class="chk"><input type="checkbox" data-k="${k}" value="${esc(v)}" ${st[k].has(v) ? "checked" : ""}> ${esc(showVal(k, v))}<em>${n}</em></label>`).join("")) + `</div>`;
  }
  h += `<div class="fgroup"><h3>Ціна, ₴</h3><div class="prange"><input type="number" inputmode="numeric" placeholder="від" id="pmin" value="${esc(st.min)}" aria-label="Ціна від"><input type="number" inputmode="numeric" placeholder="до" id="pmax" value="${esc(st.max)}" aria-label="Ціна до"></div></div>`;
  $("#filters").innerHTML = h;
}
function renderActive(){
  const tags = [];
  if (st.q) tags.push([`«${st.q}»`, () => st.q = ""]);
  MULTI.forEach(k => st[k].forEach(v => tags.push([`${LABEL[k]}: ${showVal(k, v)}`, () => st[k].delete(v)])));
  if (st.min || st.max) tags.push([`Ціна ${st.min || 0}–${st.max || "∞"} ₴`, () => { st.min = st.max = ""; }]);
  $("#active").innerHTML = tags.map((t, i) => `<button data-rm="${i}">${esc(t[0])} ✕</button>`).join("") + (tags.length > 1 ? `<button class="clear" data-rm="all">Скинути все</button>` : "");
  $("#active").onclick = e => {
    const b = e.target.closest("[data-rm]"); if (!b) return;
    if (b.dataset.rm === "all") { st.q = ""; st.min = st.max = ""; MULTI.forEach(k => st[k].clear()); } else tags[+b.dataset.rm][1]();
    if (!st.q) { const inp = $("#q"); if (inp) inp.value = ""; }
    st.page = 1; render();
  };
}
function sortList(list){
  const s = st.sort, o = {in:0, order:1, out:2};
  if (s === "pa") return list.sort((a, b) => (a.price ?? 1e12) - (b.price ?? 1e12));
  if (s === "pd") return list.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
  if (s === "n") return list.sort((a, b) => a.name.localeCompare(b.name, "uk"));
  return st.q ? list : list.sort((a, b) => o[a.avail] - o[b.avail]);
}
function syncUrl(){
  const p = new URLSearchParams();
  ["cat","q","sort","min","max"].forEach(k => st[k] && p.set(k, st[k]));
  MULTI.forEach(k => st[k].size && p.set(k, [...st[k]].join(",")));
  history.replaceState(null, "", "catalog.html" + (p.toString() ? "?" + p : ""));
}
function render(){
  const b = base(), list = sortList(apply(b));
  const c = catById.get(st.cat);
  $("#title").textContent = st.q ? `Пошук: ${st.q}` : (c ? c.name : "Каталог");
  $("#crumb").textContent = c ? c.name : (st.q ? "Пошук" : "Каталог");
  document.title = `${c ? c.name : "Каталог"} — ELAV`;
  $("#cnt").textContent = `${list.length} ${list.length === 1 ? "товар" : "товарів"}`;
  $("#sort").value = st.sort;
  renderFilters(b); renderActive();
  const shown = list.slice(0, st.page * PER);
  $("#grid").innerHTML = shown.length ? shown.map(card).join("")
    : `<div class="empty" style="grid-column:1/-1"><h3 style="margin-bottom:8px">Нічого не знайшли</h3><p>Спробуйте інше написання (наприклад, «ВВГ 3х2,5» або код товару) чи приберіть частину фільтрів.</p></div>`;
  $("#more").hidden = list.length <= shown.length;
  $("#more").textContent = `Показати ще ${Math.min(PER, list.length - shown.length)}`;
  document.querySelectorAll(".catnav a").forEach(a => a.classList.toggle("on", a.getAttribute("href") === `catalog.html?cat=${st.cat}`));
  syncUrl();
}

const F = $("#filters");
F.addEventListener("change", e => {
  const t = e.target;
  if (t.name === "cat") { st.cat = t.value; ["mark","cores","section","poles","current","brand"].forEach(k => st[k].clear()); }
  else if (t.dataset.k) t.checked ? st[t.dataset.k].add(t.value) : st[t.dataset.k].delete(t.value);
  else if (t.id === "pmin") st.min = t.value; else if (t.id === "pmax") st.max = t.value;
  st.page = 1; render();
});
F.addEventListener("click", e => {
  const ch = e.target.closest(".chip");
  if (ch) { const s = st[ch.dataset.k]; s.has(ch.dataset.v) ? s.delete(ch.dataset.v) : s.add(ch.dataset.v); st.page = 1; render(); }
  if (e.target.closest("[data-close]")) F.classList.remove("open");
});
$("#ffab").onclick = () => F.classList.add("open");
$("#sort").onchange = e => { st.sort = e.target.value; render(); };
$("#more").onclick = () => { st.page++; render(); };
$(".search").addEventListener("submit", e => { e.preventDefault(); st.q = $("#q").value.trim(); st.page = 1; $(".suggest").hidden = true; render(); });
render();
})();
