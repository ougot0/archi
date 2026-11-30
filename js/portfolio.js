/* AM Interiors — Portfolio : filtre par projet et visionneuse plein écran
   (flèches du clavier, glisser du doigt sur téléphone, Échap pour fermer). */
(function () {
  "use strict";
  var grid = document.querySelector("[data-pf-grid]") || document.querySelector(".pf-section");
  var viewer = document.querySelector("[data-pf-viewer]");
  if (!grid || !viewer) return;

  var items = [].slice.call(grid.querySelectorAll(".pf-item"));
  var buttons = [].slice.call(document.querySelectorAll("[data-pf-filter]"));
  var img = viewer.querySelector("[data-pf-img]");
  var nameEl = viewer.querySelector("[data-pf-name]");
  var capEl = viewer.querySelector("[data-pf-cap]");
  var countEl = viewer.querySelector("[data-pf-count]");
  var pageEl = viewer.querySelector("[data-pf-page]");
  var list = items, index = 0, opener = null;

  /* ---- Filtre ---- */
  buttons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var key = btn.getAttribute("data-pf-filter");
      buttons.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", String(on));
      });
      items.forEach(function (it) {
        it.hidden = !(key === "all" || it.getAttribute("data-project") === key);
      });
    });
  });

  /* ---- Visionneuse ---- */
  function visible() { return items.filter(function (it) { return !it.hidden; }); }
  function show(i) {
    index = (i + list.length) % list.length;
    var link = list[index].querySelector(".pf-link");
    var cap = list[index].querySelector("figcaption");
    img.src = link.getAttribute("href");
    img.alt = list[index].querySelector("img").alt;
    nameEl.textContent = link.getAttribute("data-name");
    capEl.textContent = cap.lastChild.textContent;
    countEl.textContent = (index + 1) + " / " + list.length;
    pageEl.href = link.getAttribute("data-page");
  }
  function open(item) {
    list = visible();
    opener = item.querySelector(".pf-link");
    show(list.indexOf(item));
    viewer.hidden = false;
    document.body.style.overflow = "hidden";
    viewer.querySelector("[data-pf-close]").focus();
  }
  function close() {
    viewer.hidden = true;
    document.body.style.overflow = "";
    if (opener) opener.focus();
  }

  items.forEach(function (it) {
    it.querySelector(".pf-link").addEventListener("click", function (e) {
      e.preventDefault();
      open(it);
    });
  });
  viewer.querySelector("[data-pf-close]").addEventListener("click", close);
  viewer.querySelector("[data-pf-prev]").addEventListener("click", function () { show(index - 1); });
  viewer.querySelector("[data-pf-next]").addEventListener("click", function () { show(index + 1); });
  viewer.addEventListener("click", function (e) { if (e.target === viewer) close(); });
  document.addEventListener("keydown", function (e) {
    if (viewer.hidden) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(index - 1);
    else if (e.key === "ArrowRight") show(index + 1);
  });

  // Glisser à gauche / à droite sur téléphone.
  var x0 = null;
  viewer.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
  viewer.addEventListener("touchend", function (e) {
    if (x0 === null) return;
    var dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 45) show(index + (dx < 0 ? 1 : -1));
    x0 = null;
  }, { passive: true });
})();
