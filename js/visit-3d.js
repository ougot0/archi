/* AM Interiors — Visite 3D à hauteur d'œil.
   Regarder : glisser (souris ou doigt). Se déplacer : ZQSD / WASD / flèches,
   boutons à l'écran, ou toucher le sol pour s'y rendre. Murs et mobilier bloquent le passage. */
import * as THREE from "./vendor/three.module.min.js";
import { MODELS, getModel, createRenderer, buildScene } from "./models-3d.js?v=20261210";

const root = document.querySelector("[data-visit]");
if (root) start(root);

function start(root) {
  const list = root.querySelector("[data-visit-list]");
  const viewer = root.querySelector("[data-visit-viewer]");

  // Liste des créations visitables
  list.innerHTML = MODELS.map((m) => `
    <article class="visit-card">
      <img src="${m.cover}" alt="" loading="lazy" />
      <div class="visit-card-body">
        <p class="project-tag">${m.place}</p>
        <h3 class="project-title">${m.title}</h3>
        <p class="project-meta">${m.text}</p>
        <p class="visit-card-actions">
          <a class="btn btn-primary" href="?m=${m.id}#visite" data-open="${m.id}">Entrer dans la visite</a>
          <a class="btn btn-ghost" href="${m.project}">Voir le projet</a>
        </p>
      </div>
    </article>`).join("") + `
    <article class="visit-card visit-card--soon">
      <div class="visit-card-body">
        <p class="project-tag">Bientôt</p>
        <h3 class="project-title">D'autres créations à visiter</h3>
        <p class="project-meta">Les prochains projets d'Alon seront ajoutés ici, à parcourir pièce par pièce.</p>
      </div>
    </article>`;

  let session = null;
  const open = (id) => {
    if (session) session.dispose();
    viewer.hidden = false;
    viewer.scrollIntoView({ behavior: "smooth", block: "start" });
    session = openViewer(viewer, getModel(id));
  };
  list.addEventListener("click", (e) => {
    const a = e.target.closest("[data-open]");
    if (!a) return;
    e.preventDefault();
    history.replaceState(null, "", `?m=${a.dataset.open}#visite`);
    open(a.dataset.open);
  });
  viewer.querySelector("[data-visit-close]").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen();
    if (session) session.dispose();
    session = null;
    viewer.hidden = true;
    history.replaceState(null, "", location.pathname);
    list.scrollIntoView({ behavior: "smooth" });
  });
  const id = new URLSearchParams(location.search).get("m");
  if (id) open(id);
}

function openViewer(viewer, model) {
  const stage = viewer.querySelector("[data-visit-stage]");
  const title = viewer.querySelector("[data-visit-title]");
  const loading = viewer.querySelector("[data-visit-loading]");
  const help = viewer.querySelector("[data-visit-help]");
  title.textContent = model.title;
  loading.hidden = false;
  loading.textContent = "Chargement du modèle…";

  const canvas = document.createElement("canvas");
  canvas.className = "visit-canvas";
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", `Visite 3D : ${model.title}. Glissez pour regarder, flèches ou ZQSD pour avancer.`);
  stage.prepend(canvas);

  let renderer;
  try { renderer = createRenderer(canvas); }
  catch (err) { loading.textContent = "Votre navigateur ne permet pas l'affichage 3D (WebGL)."; return { dispose() { canvas.remove(); } }; }

  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 80);
  const pos = new THREE.Vector3(...model.spawn);
  const eyeH = model.spawn[1] - (model.floorY || 0); // hauteur des yeux au-dessus du sol
  let floorLevel = model.floorY || 0;                  // hauteur du sol sous les pieds (change dans les escaliers)
  let viewFloor = floorLevel;                          // version lissée pour la caméra
  const look = new THREE.Vector3(...model.lookAt).sub(pos);
  let yaw = Math.atan2(-look.x, -look.z);
  let pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
  const keys = new Set();
  const pad = { f: 0, s: 0 };
  let walkTo = null, world = null, raf = 0, alive = true, bob = 0, last = performance.now();
  const ray = new THREE.Raycaster();
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.22, 40), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.8, depthWrite: false }));
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;

  buildScene(renderer, model, { background: "#cfd4d9" }).then((w) => {
    if (!alive) return;
    world = w;
    world.scene.add(marker);
    world.floor = [];
    world.root.traverse((o) => { if (o.isMesh && /floor|sol/i.test(o.name)) world.floor.push(o); });
    if (!world.colliders) {
      // Modèle complet : collisions et sol calculés sur la géométrie réelle (index spatial BVH).
      world.solids = [];
      // Le verre bloque aussi le passage ; les portes, elles, se traversent.
      world.root.traverse((o) => { if (o.isMesh && !isDoor(o, model.stairs ? null : floorLevel)) world.solids.push(o); });
      import("./vendor/three-mesh-bvh.module.js").then(({ computeBoundsTree, acceleratedRaycast }) => {
        // Objets répétés (InstancedMesh : marches, chaises…) : la détection accélérée ne voit que
        // le premier exemplaire, on leur laisse la détection classique.
        world.solids.forEach((m) => { if (m.isInstancedMesh) return; m.geometry.computeBoundsTree = computeBoundsTree; m.geometry.computeBoundsTree(); m.raycast = acceleratedRaycast; });
        world.bvh = true;
      });
    }
    loading.hidden = true;
    help.hidden = false;
    canvas.focus({ preventScroll: true });
    resize();
    loop();
  }).catch(() => { loading.textContent = "Impossible de charger ce modèle pour le moment."; });

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 1 ? 80 : 70;
    camera.updateProjectionMatrix();
  }

  /* ---- Regarder : glisser ---- */
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    help.hidden = true;
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const k = e.pointerType === "touch" ? 0.005 : 0.0038;
    yaw += (e.clientX - drag.x) * k;
    pitch = Math.max(-1.1, Math.min(1.1, pitch + (e.clientY - drag.y) * k));
    drag.x = e.clientX; drag.y = e.clientY;
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const moved = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy);
    drag = null;
    if (moved < 6 && world) tapToWalk(e);
  });

  function tapToWalk(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    let hit;
    if (world.colliders) hit = ray.intersectObjects(world.floor, false)[0];
    else {
      // Premier obstacle visé : on n'y va que si c'est un sol (surface horizontale, au niveau du plancher).
      hit = ray.intersectObjects(world.solids, false).find((h) => !isSeeThrough(h.object)); // on vise à travers les vitres
      if (hit && (!hit.face || Math.abs(hit.face.normal.clone().transformDirection(hit.object.matrixWorld).y) < 0.7 || Math.abs(hit.point.y - floorLevel) > 0.6)) hit = null;
    }
    if (!hit || hit.distance > 14) return;
    walkTo = hit.point.clone();
    marker.position.set(hit.point.x, hit.point.y + 0.01, hit.point.z);
    marker.visible = true;
  }

  /* ---- Se déplacer : clavier (position physique : ZQSD en AZERTY = WASD en QWERTY) ---- */
  const onKey = (down) => (e) => {
    if (!viewer.contains(document.activeElement) && document.activeElement !== document.body) return;
    const map = { KeyW: "f", ArrowUp: "f", KeyS: "b", ArrowDown: "b", KeyA: "l", ArrowLeft: "l", KeyD: "r", ArrowRight: "r", ShiftLeft: "run", ShiftRight: "run" };
    const k = map[e.code];
    if (!k) return;
    e.preventDefault();
    down ? keys.add(k) : keys.delete(k);
    if (down) { walkTo = null; marker.visible = false; help.hidden = true; }
  };
  const kd = onKey(true), ku = onKey(false);
  window.addEventListener("keydown", kd);
  window.addEventListener("keyup", ku);

  /* ---- Boutons tactiles ---- */
  viewer.querySelectorAll("[data-move]").forEach((b) => {
    const [axis, val] = b.dataset.move.split(":");
    const set = (v) => (e) => { e.preventDefault(); pad[axis] = v ? Number(val) : 0; walkTo = null; marker.visible = false; help.hidden = true; };
    b.onpointerdown = set(true);
    b.onpointerup = b.onpointerleave = b.onpointercancel = set(false);
  });
  viewer.querySelector("[data-visit-reset]").onclick = () => {
    pos.set(...model.spawn);
    floorLevel = viewFloor = model.floorY || 0;
    const l = new THREE.Vector3(...model.lookAt).sub(pos);
    yaw = Math.atan2(-l.x, -l.z); pitch = Math.atan2(l.y, Math.hypot(l.x, l.z));
    walkTo = null; marker.visible = false;
  };
  const fsBtn = viewer.querySelector("[data-visit-fullscreen]");
  fsBtn.onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else viewer.requestFullscreen?.().catch(() => {});
  };
  const ro = new ResizeObserver(resize);
  ro.observe(stage);

  /* ---- Collisions ---- */
  const R = 0.3;
  const probe = new THREE.Raycaster();
  const dir = new THREE.Vector3(), from = new THREE.Vector3();
  function blocked(x, z) {
    const b = world.bounds;
    if (x < b.min.x + R || x > b.max.x - R || z < b.min.z + R || z > b.max.z - 0.2) return true;
    if (world.colliders) return world.colliders.some((c) => x > c.min.x - R && x < c.max.x + R && z > c.min.z - R && z < c.max.z + R);
    if (!world.bvh) return false;
    let base = floorLevel;
    if (model.stairs) {
      // Plusieurs niveaux : il faut un sol à l'arrivée, ni trop haut (marche > 30 cm),
      // ni trop bas (on ne saute pas d'une mezzanine).
      const g = groundAt(x, z);
      if (g === null || g > floorLevel + 0.3 || g < floorLevel - 0.8) return true; // marche ≤ 30 cm : pas sur les chaises
      base = Math.max(floorLevel, g); // escalier raide : les rayons partent du niveau de la marche d'arrivée
    }
    // Rayons horizontaux vers la nouvelle position, à hauteur de genou et de poitrine.
    dir.set(x - pos.x, 0, z - pos.z);
    const len = dir.length();
    if (!len) return false;
    dir.divideScalar(len);
    const floorY = base;
    for (const hgt of model.stairs ? [0.45, 1.1] : [0.35, 1.1]) {
      from.set(pos.x, floorY + hgt, pos.z);
      probe.set(from, dir);
      probe.far = len + (model.stairs ? 0.2 : R); // escalier raide : on ne regarde pas trop loin devant
      if (probe.intersectObjects(world.solids, false).length) return true;
    }
    return false;
  }

  // Hauteur du sol (premier plan horizontal) sous un point, en partant juste au-dessus des pieds.
  const down = new THREE.Vector3(0, -1, 0), _n = new THREE.Vector3();
  function groundAt(x, z) {
    from.set(x, floorLevel + 0.6, z);
    probe.set(from, down);
    probe.far = 2.2;
    // Première surface sous les pieds (les exports ont parfois des normales fausses sur les marches :
    // on ne s'y fie pas). Les obstacles hauts (sièges, tables) sont écartés par la limite de marche.
    const h = probe.intersectObjects(world.solids, false)[0];
    return h ? h.point.y : null;
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;

    let f = (keys.has("f") ? 1 : 0) - (keys.has("b") ? 1 : 0) + pad.f;
    let s = (keys.has("r") ? 1 : 0) - (keys.has("l") ? 1 : 0) + pad.s;
    if (pad.s && !keys.size) { yaw -= pad.s * dt * 1.4; s = 0; } // boutons ◀ ▶ : tourner sur place
    const speed = keys.has("run") ? 3.2 : 1.7;
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const move = new THREE.Vector3();

    if (walkTo) {
      const d = new THREE.Vector3(walkTo.x - pos.x, 0, walkTo.z - pos.z);
      if (d.length() < 0.08) { walkTo = null; marker.visible = false; }
      else {
        move.copy(d.normalize()).multiplyScalar(speed * dt);
        const targetYaw = Math.atan2(-d.x, -d.z);
        let dy = targetYaw - yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        yaw += dy * Math.min(1, dt * 3);
      }
    } else if (f || s) {
      move.addScaledVector(fwd, f).addScaledVector(right, s);
      if (move.lengthSq() > 1) move.normalize();
      move.multiplyScalar(speed * dt);
    }
    if (move.lengthSq()) {
      const nx = pos.x + move.x, nz = pos.z + move.z;
      let moved = false;
      if (!blocked(nx, pos.z)) { pos.x = nx; moved = true; }
      if (!blocked(pos.x, nz)) { pos.z = nz; moved = true; }
      if (!moved && walkTo) { walkTo = null; marker.visible = false; }
      if (moved && model.stairs && world.bvh) { const g = groundAt(pos.x, pos.z); if (g !== null) floorLevel = g; }
      bob += dt * 9;
    }
    marker.material.opacity = 0.55 + Math.sin(now * 0.008) * 0.25;

    viewFloor += (floorLevel - viewFloor) * Math.min(1, dt * 10);
    camera.position.set(pos.x, viewFloor + eyeH + Math.sin(bob) * 0.012, pos.z);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    renderer.render(world.scene, camera);
  }

  return {
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      renderer.dispose();
      canvas.remove();
      help.hidden = true;
    },
  };
}

/* Verre, miroirs et voilages : on voit à travers, ils ne servent pas de sol pour « toucher pour aller ». */
function isSeeThrough(mesh) {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return mats.every((m) => m.transparent && (m.opacity ?? 1) < 0.6);
}

/* Portes : reconnues à leur nom (ou celui d'un groupe parent), ou à leur forme de battant
   (panneau fin, 0,55 à 1,3 m de large, 1,7 à 2,6 m de haut, posé au sol). On les traverse. */
const DOOR_NAME = /porte|door|puerta|porta|t[üu]r|charni|hinge|poign|handle|deur/i;
const _b = new THREE.Box3(), _s = new THREE.Vector3();
function isDoor(mesh, floorY) {
  for (let o = mesh; o; o = o.parent) {
    let n = o.name || "";
    try { n = decodeURIComponent(n.replace(/=_UTF-8_Q_|_=$/g, "").replace(/=([0-9A-F]{2})/g, "%$1")); } catch (e) {}
    if (DOOR_NAME.test(n)) return true;
  }
  _b.setFromObject(mesh).getSize(_s);
  const thin = Math.min(_s.x, _s.z), wide = Math.max(_s.x, _s.z);
  return thin < 0.12 && wide > 0.55 && wide < 1.3 && _s.y > 1.7 && _s.y < 2.6 && (floorY === null || _b.min.y - floorY < 0.3);
}
