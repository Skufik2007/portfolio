// Phone version: menu, bottom bar and small helpers. The page markup stays the same.
(() => {
  const cfg = {form: "#trial"};
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, cls, html = "") => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });
  const root = document.documentElement, header = $("header"), cta = $("header .btn");
  const tel = ($("footer").textContent.match(/\+7[\s(\d)-]{10,16}\d/) || document.body.textContent.match(/\+7[\s(\d)-]{10,16}\d/) || [])[0];
  const call = (cls, html) => Object.assign(el("a", cls, html), { href: "tel:" + tel.replace(/[^\d+]/g, "") });

  // menu
  const burger = el("button", "burger", "<span></span><span></span><span></span>");
  const menu = el("div", "m-menu"), links = el("div", "m-links"), foot = el("div", "m-foot");
  burger.type = "button";
  burger.setAttribute("aria-controls", menu.id = "m-menu");
  $$("header nav a").forEach(a => links.append(a.cloneNode(true)));
  if (cfg.note) foot.append(el("p", "m-note", cfg.note));
  if (tel) foot.append(call("m-tel", tel));
  foot.append(cta.cloneNode(true));
  menu.append(links, foot);
  $("header .wrap").append(burger);
  document.body.append(menu);
  const toggle = open => {
    root.classList.toggle("m-open", open);
    burger.setAttribute("aria-expanded", open);
    burger.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");
    menu.inert = !open;
  };
  toggle(false);
  burger.onclick = () => toggle(!root.classList.contains("m-open"));
  menu.onclick = e => e.target.closest("a") && toggle(false);
  addEventListener("keydown", e => e.key === "Escape" && toggle(false));
  matchMedia("(min-width:1101px)").addEventListener("change", () => toggle(false));

  // bottom bar: appears after the first screen, hides next to the form
  const bar = el("div", "m-bar", cfg.bar || ""), form = $(cfg.form);
  if (cfg.call && tel) bar.append(call("btn " + cfg.call, "Позвонить"));
  bar.append(cta.cloneNode(true));
  document.body.append(bar);
  const onScroll = () => {
    const r = form && form.getBoundingClientRect();
    header.classList.toggle("stuck", scrollY > 8);
    bar.classList.toggle("on", scrollY > innerHeight * .6 && !(r && r.top < innerHeight - 80 && r.bottom > 80));
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // dots under photo galleries
  if (cfg.dots) $$(cfg.dots).forEach(box => {
    const dots = el("div", "m-dots", "<i></i>".repeat(box.children.length));
    const mark = () => {
      const n = Math.round(box.scrollLeft / (box.clientWidth || 1));
      $$("i", dots).forEach((d, i) => d.classList.toggle("on", i === n));
    };
    box.after(dots);
    box.addEventListener("scroll", mark, { passive: true });
    mark();
  });

  // table cells keep the name of their column, on a phone it becomes a caption
  $$("table").forEach(t => {
    const names = $$("th", t).map(h => h.textContent.trim());
    $$("tr", t).forEach(r => $$("td", r).forEach((d, i) => { d.dataset.l = names[i] || ""; }));
  });

  // timetable: every class remembers its hall
  $$(".sched").forEach(s => {
    const halls = $$(".hd", s).map(h => h.textContent.trim());
    [...s.children].forEach((d, i) => { const c = $(".cl", d); if (c) c.dataset.l = halls[i % halls.length]; });
  });
})();
