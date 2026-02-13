import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
import { OrbitControls } from 'https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js';

const countries = await fetch('./countries.json').then((r) => r.json());
const byName = new Map(countries.map((c) => [c.name.toLowerCase(), c]));
const byCode = new Map(countries.map((c) => [c.code, c]));

const countryPicker = document.getElementById('country-picker');
const guessPicker = document.getElementById('guess-picker');
const datalist = document.getElementById('countries');
const createLinkBtn = document.getElementById('create-link');
const challengeLink = document.getElementById('challenge-link');
const game = document.getElementById('game');
const setup = document.getElementById('setup');
const submitGuess = document.getElementById('submit-guess');
const tbody = document.querySelector('#guess-table tbody');
const guessTable = document.getElementById('guess-table');
const status = document.getElementById('status');

const globe = createGlobe(document.getElementById('globe'));

for (const c of countries) {
  const option = document.createElement('option');
  option.value = c.name;
  datalist.append(option);
}

let answer = null;
let attempts = 0;

createLinkBtn.addEventListener('click', () => {
  const chosen = byName.get(countryPicker.value.trim().toLowerCase());
  if (!chosen) {
    challengeLink.classList.remove('hidden');
    challengeLink.textContent = 'Please choose a valid country from the list.';
    return;
  }

  const params = new URLSearchParams(location.search);
  params.set('c', chosen.code);
  const url = `${location.origin}${location.pathname}?${params.toString()}`;
  challengeLink.innerHTML = `Challenge link: <a href="${url}">${url}</a>`;
  challengeLink.classList.remove('hidden');
  navigator.clipboard?.writeText(url).catch(() => {});

  globe.focusOn(chosen.lat, chosen.lng);
});

const code = new URLSearchParams(location.search).get('c');
if (code && byCode.has(code)) {
  answer = byCode.get(code);
  game.classList.remove('hidden');
  setup.classList.add('hidden');
  status.textContent = 'Try to guess the country in as few tries as possible.';
}

submitGuess.addEventListener('click', () => {
  if (!answer) return;
  const guess = byName.get(guessPicker.value.trim().toLowerCase());
  if (!guess) {
    status.textContent = 'Pick a valid country from the list.';
    return;
  }

  attempts += 1;
  guessTable.classList.remove('hidden');

  const dist = haversine(guess.lat, guess.lng, answer.lat, answer.lng);
  const dir = direction(guess.lat, guess.lng, answer.lat, answer.lng);
  const close = Math.max(0, Math.round((1 - Math.min(dist, 20000) / 20000) * 100));

  const row = document.createElement('tr');
  row.innerHTML = `
    <td>${attempts}</td>
    <td>${guess.flag ? `<img src="${guess.flag}" alt="" width="18" /> ` : ''}${guess.name}</td>
    <td>${Math.round(dist).toLocaleString()} km</td>
    <td>${dir}</td>
    <td>
      <div class="heat"><span style="width:${close}%;background:${heatColor(close)}">${close}%</span></div>
    </td>`;
  tbody.prepend(row);

  globe.addGuess(guess.lat, guess.lng, close / 100);
  globe.focusOn(guess.lat, guess.lng);

  if (guess.code === answer.code) {
    status.textContent = `🎉 Correct! You found ${answer.name} in ${attempts} guess(es).`;
    submitGuess.disabled = true;
    globe.revealAnswer(answer.lat, answer.lng);
  } else {
    status.textContent = `${guess.name} is ${Math.round(dist)} km away (${dir}) from the secret country.`;
  }

  guessPicker.value = '';
});

function createGlobe(container) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 0.5, 3.1);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minDistance = 1.8;
  controls.maxDistance = 5;

  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const sun = new THREE.DirectionalLight(0xaad8ff, 1.3);
  sun.position.set(3, 2, 2);
  scene.add(sun);

  const globeGroup = new THREE.Group();
  scene.add(globeGroup);

  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(1, 64, 64),
    new THREE.MeshStandardMaterial({
      color: '#245c9c',
      roughness: 0.7,
      metalness: 0.05,
      emissive: '#09192c',
      emissiveIntensity: 0.35,
    })
  );
  globeGroup.add(earth);

  const grid = new THREE.Mesh(
    new THREE.SphereGeometry(1.004, 64, 64),
    new THREE.MeshBasicMaterial({ color: '#87c8ff', wireframe: true, transparent: true, opacity: 0.18 })
  );
  globeGroup.add(grid);

  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(1.08, 64, 64),
    new THREE.MeshBasicMaterial({ color: '#58b5ff', transparent: true, opacity: 0.12 })
  );
  globeGroup.add(atmosphere);

  const markers = new THREE.Group();
  globeGroup.add(markers);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.45, 0.006, 12, 80),
    new THREE.MeshBasicMaterial({ color: '#1b4a73', transparent: true, opacity: 0.7 })
  );
  ring.rotation.x = Math.PI / 2;
  scene.add(ring);

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  function markerAt(lat, lng, color = '#f97316', size = 0.017) {
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(size, 16, 16),
      new THREE.MeshBasicMaterial({ color })
    );
    marker.position.copy(latLngToVector3(lat, lng, 1.02));
    markers.add(marker);
    return marker;
  }

  function animate() {
    earth.rotation.y += 0.0012;
    grid.rotation.y += 0.0014;
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }

  window.addEventListener('resize', resize);
  resize();
  animate();

  return {
    addGuess(lat, lng, closeness) {
      const hue = Math.round(closeness * 120);
      markerAt(lat, lng, `hsl(${hue}, 100%, 50%)`, 0.016 + closeness * 0.012);
    },
    revealAnswer(lat, lng) {
      markerAt(lat, lng, '#22c55e', 0.036);
    },
    focusOn(lat, lng) {
      const position = latLngToVector3(lat, lng, 2.8);
      camera.position.lerp(position, 0.6);
      controls.target.set(0, 0, 0);
    },
  };
}

function latLngToVector3(lat, lng, radius) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -(radius * Math.sin(phi) * Math.cos(theta)),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function direction(lat1, lon1, lat2, lon2) {
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((deg + 360) % 360) / 45)) % 8];
}

function heatColor(percent) {
  const hue = Math.round((percent / 100) * 120);
  return `hsl(${hue} 80% 50%)`;
}

function toRad(v) {
  return (v * Math.PI) / 180;
}
