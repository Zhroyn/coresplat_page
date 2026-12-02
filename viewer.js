const assetVersion = new URL(import.meta.url).search;

function report(type, progress) {
  window.parent.postMessage({type, progress}, location.origin);
}

async function loadGaussianFile(source, size, signal) {
  const response = await fetch(source + assetVersion, {signal});
  if (!response.ok) throw new Error("Gaussian file request failed");
  const reader = response.body.getReader();
  const bytes = new Uint8Array(size);
  let received = 0;
  let previousProgress = -1;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    bytes.set(value, received);
    received += value.length;
    const progress = Math.floor(100 * received / size);
    if (progress !== previousProgress) report("download", progress);
    previousProgress = progress;
  }
  if (received !== size) throw new Error("Gaussian file download was incomplete");
  return bytes;
}

const download = new AbortController();
window.addEventListener("pagehide", () => download.abort(), {once: true});

try {
  const [THREE, {OrbitControls}, {SparkRenderer, SplatMesh}, response] = await Promise.all([
    import("three"), import("./vendor/OrbitControls.js"), import("./vendor/spark.module.min.js"),
    fetch("page-data.json" + assetVersion, {signal: download.signal}),
  ]);
  if (!response.ok) throw new Error("Scene manifest unavailable");
  const sceneId = new URLSearchParams(location.search).get("scene");
  const data = (await response.json()).gallery.find(item => item.id === sceneId);
  if (!data) throw new Error("Unknown scene");

  const renderer = new THREE.WebGLRenderer({antialias: false});
  renderer.setClearColor(0x808080);
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(data.camera.fov, 1.5, 0.025, 125);
  camera.position.fromArray(data.camera.eye);
  camera.up.fromArray(data.camera.up);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.fromArray(data.camera.target);
  controls.update();
  const spark = new SparkRenderer({renderer, autoUpdate: false});
  spark.defaultView.setAutoUpdate(false);
  world.add(spark);
  document.body.append(renderer.domElement);

  let mesh;
  let rendering = false;
  let renderRequested = false;
  let rendered = false;
  const renderCamera = camera.clone();

  async function draw() {
    renderRequested = true;
    if (!mesh || rendering) return;
    rendering = true;
    try {
      while (renderRequested && !download.signal.aborted) {
        renderRequested = false;
        renderCamera.copy(camera);
        await spark.defaultView.prepare({scene: world, camera: renderCamera, update: !rendered});
        if (download.signal.aborted) return;
        renderer.render(world, renderCamera);
        if (!rendered) report("ready");
        rendered = true;
      }
    } catch (error) {
      if (!download.signal.aborted) {
        console.error(error);
        report("error");
      }
    } finally {
      rendering = false;
    }
  }

  const resize = new ResizeObserver(() => {
    if (!innerWidth || !innerHeight) return;
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5, 720 / innerWidth));
    renderer.setSize(innerWidth, innerHeight, false);
    draw();
  });
  resize.observe(document.body);
  controls.addEventListener("change", draw);

  window.addEventListener("pagehide", () => {
    resize.disconnect();
    controls.dispose();
    mesh?.dispose();
    spark.dispose?.();
    renderer.dispose();
  }, {once: true});
  renderer.domElement.addEventListener("webglcontextlost", () => report("error"), {once: true});

  const bytes = await loadGaussianFile(data.ply, data.bytes, download.signal);
  report("decode");
  mesh = await new SplatMesh({fileBytes: bytes, fileName: "scene.ply"}).initialized;
  world.add(mesh);
  draw();
} catch (error) {
  if (!download.signal.aborted) {
    console.error(error);
    report("error");
  }
}
