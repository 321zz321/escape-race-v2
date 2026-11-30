import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Real scanned / artist-made glTF models (see assets/CREDITS.md). They are loaded once and
// cloned into every world: geometry and materials are shared, so four views cost little memory.
export const WORLD_SCALE = 1.4; // engine units per metre (a desk is 1.05 units ≈ 75 cm)
const PROP_MODELS = {
  chair_sheen: 'sheenchair', chair_damask: 'chairdamaskpurplegold', camera: 'antiquecamera', lantern: 'lantern',
  skull: 'scatteringskull', candle_glass: 'glasshurricanecandleholder', coals: 'potofcoals', chess: 'abeautifulgame',
  sofa_velvet: 'glamvelvetsofa', sofa_leather: 'sheenwoodleathersofa', flowers: 'glassvaseflowers', barn_lamp: 'anisotropybarnlamp'
};
const gltf = new GLTFLoader();
const scenes = new Map();
let environment = null;

function load(url) {
  return new Promise((resolve, reject) => gltf.load(url, resolve, undefined, reject));
}

export async function loadAssets(renderer, progress = () => {}) {
  const jobs = Object.entries(PROP_MODELS).map(([key, file]) => load(`/assets/models/${file}.glb`)
    .then(result => { prepare(result.scene); scenes.set(key, result.scene); })
    .catch(error => console.warn(`Model ${file} unavailable`, error)));
  const hdr = new Promise(resolve => new HDRLoader().load('/assets/hdri/interior.hdr', texture => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    environment = pmrem.fromEquirectangular(texture).texture;
    texture.dispose(); pmrem.dispose(); resolve();
  }, undefined, () => resolve()));
  let done = 0;
  const all = [...jobs, hdr];
  all.forEach(job => job.then(() => progress(++done / all.length)));
  await Promise.all(all);
  return { environment };
}
export function interiorEnvironment() { return environment; }

function prepare(root) {
  root.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true;
      for (const m of [].concat(o.material)) { if (m) { m.envMapIntensity = 1; if (m.map) m.map.anisotropy = 8; } }
    }
  });
}

// A normalised clone: centred on X/Z, resting on y=0, scaled to a height (or width) in world units.
export function model(key, { height, width, depth, rotate = 0 } = {}) {
  const source = scenes.get(key);
  if (!source) return null;
  const holder = new THREE.Group();
  const inner = source.clone(true);
  inner.rotation.y = rotate;
  holder.add(inner);
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  let s = 1;
  if (height) s = height / size.y; else if (width) s = width / size.x; else if (depth) s = depth / size.z; else s = WORLD_SCALE;
  inner.scale.setScalar(s);
  const center = box.getCenter(new THREE.Vector3());
  inner.position.set(-center.x * s, -box.min.y * s, -center.z * s);
  holder.userData.modelKey = key;
  return holder;
}
export function hasModel(key) { return scenes.has(key); }

// ---------------------------------------------------------------------------------------------
// Avatars: an agent arrives with its own rigged GLB (AVATAR_SPEC.md) or picks a built-in body.
const AVATAR_FILES = { man: 'readyplayer_me', woman: 'michelle', soldier: 'soldier', mannequin: 'xbot', robot: 'robotexpressive' };
const avatarCache = new Map();
export function loadAvatarSource(url) {
  if (!avatarCache.has(url)) avatarCache.set(url, load(url));
  return avatarCache.get(url);
}
export const avatarUrl = spec => spec.model ? (spec.model.startsWith('https://') ? spec.model : `/${spec.model}`) : `/assets/models/${AVATAR_FILES[spec.base] || AVATAR_FILES.man}.glb`;
export const libraryUrl = () => `/assets/models/${AVATAR_FILES.mannequin}.glb`;
export function cloneSkinned(scene) { return SkeletonUtils.clone(scene); }
