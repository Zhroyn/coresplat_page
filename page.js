const get = id => document.getElementById(id);
const assetVersion = new URL(import.meta.url).search;
const asset = path => path + assetVersion;

const video = get("gallery-video");
const poster = get("gallery-poster");
const explore = get("explore");
const back = get("back-to-preview");
const playback = get("toggle-playback");
const pathToggle = get("toggle-path");
const viewer = get("viewer");
const status = get("gallery-status");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
let activeScene;
let frame;
let galleryVisible = false;
let userPaused = reduceMotion.matches;
let videoFailed = false;
let useOrbit = false;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function image(source, alt = "") {
  const node = element("img");
  node.alt = alt;
  node.src = asset(source);
  node.decoding = "async";
  return node;
}

function showStatus(message = "") {
  status.hidden = !message;
  status.textContent = message;
}

function syncPlayback() {
  if (!activeScene || frame || !galleryVisible || document.hidden || userPaused || videoFailed) {
    video.pause();
    return;
  }
  video.play().catch(() => {
    if (frame || !galleryVisible || document.hidden || videoFailed) return;
    playback.textContent = "Play preview";
  });
}

function closeViewer() {
  frame?.remove();
  frame = undefined;
  viewer.hidden = true;
  viewer.classList.remove("loading");
  get("viewer-help").hidden = true;
  back.hidden = true;
  explore.hidden = !activeScene?.ply;
  pathToggle.hidden = !activeScene?.orbit;
  playback.hidden = videoFailed;
  showStatus();
}

function chooseScene(scene) {
  video.pause();
  playback.textContent = "Play preview";
  video.classList.remove("playing");
  activeScene = scene;
  videoFailed = false;
  useOrbit = false;
  pathToggle.textContent = "Camera path 1 of 2";
  closeViewer();
  get("gallery-title").textContent = scene.title;
  get("gallery-protocol").textContent = "DL3DV-Benchmark · " + scene.inputs.length + " input views · GT cameras";
  const images = scene.inputs.map(({src, frame}) => {
    const link = element("a");
    link.href = src;
    link.target = "_blank";
    link.rel = "noopener";
    link.append(image(src, "Input frame " + frame));
    return link;
  });
  get("input-images").replaceChildren(...images);
  for (const button of get("scene-picker").children) {
    button.setAttribute("aria-pressed", String(button.dataset.scene === scene.id));
  }
  poster.src = asset(scene.poster);
  poster.alt = "CoReSplat reconstruction · " + scene.title;
  video.src = asset(scene.video);
  video.load();
  syncPlayback();
}

function setupGallery(scenes) {
  for (const scene of scenes) {
    const button = element("button", "scene-option");
    button.dataset.scene = scene.id;
    button.type = "button";
    button.append(image(scene.poster), element("span", "", scene.title));
    button.addEventListener("click", () => {
      if (activeScene !== scene) chooseScene(scene);
    });
    get("scene-picker").append(button);
  }

  new IntersectionObserver(([entry]) => {
    galleryVisible = entry.isIntersecting;
    syncPlayback();
  }, {threshold: 0.01}).observe(get("gallery-stage"));
  document.addEventListener("visibilitychange", syncPlayback);
  reduceMotion.addEventListener("change", event => {
    userPaused = event.matches;
    syncPlayback();
  });
  video.addEventListener("loadeddata", () => video.classList.add("playing"));
  video.addEventListener("play", () => { playback.textContent = "Pause"; });
  video.addEventListener("pause", () => { playback.textContent = "Play preview"; });
  video.addEventListener("error", () => {
    videoFailed = true;
    video.classList.remove("playing");
    playback.hidden = true;
    if (!frame) showStatus("Video unavailable. Explore the scene in 3D.");
  });
  playback.addEventListener("click", () => {
    userPaused = !video.paused;
    syncPlayback();
  });
  pathToggle.addEventListener("click", () => {
    if (!activeScene?.orbit) return;
    useOrbit = !useOrbit;
    videoFailed = false;
    playback.hidden = false;
    video.classList.remove("playing");
    showStatus();
    pathToggle.textContent = useOrbit ? "Camera path 2 of 2" : "Camera path 1 of 2";
    video.src = asset(useOrbit ? activeScene.orbit : activeScene.video);
    video.load();
    syncPlayback();
  });

  explore.addEventListener("click", () => {
    video.pause();
    explore.hidden = true;
    pathToggle.hidden = true;
    playback.hidden = true;
    back.hidden = false;
    back.focus({preventScroll: true});
    showStatus("Downloading Gaussian scene…");
    frame = document.createElement("iframe");
    frame.title = "Gaussian viewer · " + activeScene.title;
    const viewerUrl = new URL(asset("viewer.html"), location.href);
    viewerUrl.searchParams.set("scene", activeScene.id);
    frame.src = viewerUrl;
    viewer.classList.add("loading");
    viewer.hidden = false;
    viewer.replaceChildren(frame);
  });
  back.addEventListener("click", () => {
    closeViewer();
    explore.focus({preventScroll: true});
    syncPlayback();
  });

  window.addEventListener("message", event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== location.origin) return;
    const {type, progress} = event.data ?? {};
    if (type === "download") {
      showStatus("Downloading Gaussian scene · " + progress + "%");
    } else if (type === "decode") {
      showStatus("Preparing interactive 3D scene…");
    } else if (type === "ready") {
      viewer.classList.remove("loading");
      get("viewer-help").hidden = false;
      showStatus();
    } else if (type === "error") {
      closeViewer();
      showStatus("3D viewer unavailable. The video preview is still available.");
      syncPlayback();
    }
  });
  chooseScene(scenes[0]);
}

function buildSplit(row, ours, rightImage, rightLabel) {
  const panel = element("div", "split");
  if (!ours || !rightImage) {
    panel.append(element("span", "sr-only", "Unavailable"));
    return panel;
  }

  const foreground = image(ours, "CoReSplat prediction · " + row.label);
  foreground.className = "ours-image";
  const background = image(rightImage, rightLabel + " · " + row.label);
  foreground.loading = background.loading = "lazy";
  const left = element("span", "split-tag left", "Ours");
  const right = element("span", "split-tag right", rightLabel);
  const divider = element("span", "split-divider");
  for (const decoration of [left, right, divider]) decoration.setAttribute("aria-hidden", "true");
  const range = element("input");
  range.type = "range";
  range.min = "0";
  range.max = "100";
  range.value = "50";
  range.setAttribute("aria-label", "Ours vs. " + rightLabel + " · " + row.label);
  panel.append(background, foreground, left, right, divider, range);
  return panel;
}

function linkSliders(panels) {
  const sliders = panels.flatMap(panel => [...panel.querySelectorAll("input")]);
  function apply(value) {
    for (const slider of sliders) {
      slider.value = value;
      slider.setAttribute("aria-valuetext", value + "% Ours");
      slider.parentElement.style.setProperty("--split", value + "%");
    }
  }
  for (const slider of sliders) {
    slider.addEventListener("input", () => apply(slider.value));
  }
  apply(50);
}

function buildComparison(id, group) {
  const grid = get(id);
  const oursIndex = group.methods.findIndex(method => method.ours);
  const baselines = group.methods.map((method, index) => ({method, index})).filter(({method}) => !method.ours);
  grid.className = "result-grid";
  grid.style.setProperty("--columns", baselines.length + 1);
  grid.append(element("div", "result-head ground-truth", "GT"));
  for (const {method} of baselines) {
    const heading = element("div", "result-head");
    heading.append(element("span", "", method.label), element("small", "", method.camera));
    grid.append(heading);
  }
  for (const row of group.rows) {
    const scene = element("div", "scene-label");
    const view = row.view_group === "input" ? "input" : "held-out";
    scene.append(element("strong", "", row.label), element("span", "", row.views + " input views · " + view + " frame " + row.frame));
    const ours = row.predictions[oursIndex];
    const panels = [
      buildSplit(row, ours, row.gt, "GT"),
      ...baselines.map(({method, index}) => buildSplit(row, ours, row.predictions[index], method.label)),
    ];
    linkSliders(panels);
    grid.append(scene, ...panels);
  }
}

get("copy-citation").addEventListener("click", async event => {
  const button = event.currentTarget;
  const code = get("bibtex");
  try {
    await navigator.clipboard.writeText(code.textContent);
    button.textContent = "Copied";
    get("copy-status").textContent = "BibTeX copied.";
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(code);
    get("copy-status").textContent = "BibTeX selected. Copy it with your keyboard.";
  }
});

try {
  const response = await fetch(asset("page-data.json"));
  if (!response.ok) throw new Error("Page manifest unavailable");
  const data = await response.json();
  buildComparison("query-grid", data.comparisons.query_based);
  buildComparison("pixel-grid", data.comparisons.pixel_aligned);
  setupGallery(data.gallery);
} catch (error) {
  console.error(error);
  get("data-error").hidden = false;
}
