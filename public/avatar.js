import * as THREE from 'three';
import { loadAvatarSource, avatarUrl, libraryUrl, cloneSkinned, WORLD_SCALE } from './assets.js';

// Builds a realistic, animated character from an avatar spec (public/avatar-spec.js).
// Bodies are rigged glTF humans; animations come from the model itself or are retargeted from
// a shared Mixamo-compatible library, so any agent-supplied humanoid walks, idles and reacts.

const SKIN = { light: '#f1c9a8', medium: '#d9a27a', tan: '#b57d55', brown: '#8a5636', dark: '#5a3624' };
const boneKey = name => name.replace(/^.*mixamorig[:_]?/i, '').replace(/^Armature[|_]/, '').replace(/^(?:CC_Base_|Bip0?1_?)/, '').toLowerCase();
const CLIP_ALIASES = {
  idle: ['idle', 'Idle', 'standing'], walk: ['walk', 'Walk', 'Walking', 'walking'], run: ['run', 'Run', 'Running'],
  yes: ['agree', 'Yes', 'yes', 'ThumbsUp'], no: ['headShake', 'No', 'no'], fall: ['Death', 'death', 'fall'],
  cheer: ['Dance', 'dance', 'Wave', 'wave', 'ThumbsUp', 'agree'], jump: ['Jump', 'jump']
};

function findBone(root, ...names) {
  const wanted = names.map(n => n.toLowerCase());
  let found = null;
  root.traverse(o => { if (!found && o.isBone && wanted.includes(boneKey(o.name))) found = o; });
  return found;
}

// Rest-pose aware retargeting: copy each bone's world-space rotation change from the library
// skeleton to the target skeleton:  q_t = Pt⁻¹ · Ps · q_s · Ws⁻¹ · Wt  (P = parent rest, W = bone rest).
function restRotations(root) {
  const map = new Map();
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isBone) return;
    const w = o.getWorldQuaternion(new THREE.Quaternion());
    const p = o.parent ? o.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    map.set(boneKey(o.name), { name: o.name, w, p });
  });
  return map;
}
function retarget(clip, targetRest, sourceRest) {
  const tracks = [];
  const qs = new THREE.Quaternion(), out = new THREE.Quaternion();
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    const bone = track.name.slice(0, dot), prop = track.name.slice(dot + 1);
    if (prop !== 'quaternion') continue;
    const key = boneKey(bone), t = targetRest.get(key), src = sourceRest.get(key);
    if (!t || !src) continue;
    const left = t.p.clone().invert().multiply(src.p);
    const right = src.w.clone().invert().multiply(t.w);
    const values = new Float32Array(track.values.length);
    for (let i = 0; i < values.length; i += 4) {
      qs.fromArray(track.values, i);
      out.copy(left).multiply(qs).multiply(right).normalize().toArray(values, i);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${t.name}.quaternion`, track.times, values));
  }
  return tracks.length > 8 ? new THREE.AnimationClip(clip.name, clip.duration, tracks) : null;
}

function tint(material, color, keepMap = true, amount = 1) {
  const m = material.clone();
  const c = new THREE.Color(color);
  if (m.map && keepMap) {
    // Textured cloth keeps its weave; a bright multiplier carries the chosen colour.
    m.color.copy(new THREE.Color('#ffffff').lerp(c, amount)).multiplyScalar(1.15);
  } else { m.map = null; m.color.copy(c); }
  m.envMapIntensity = 1;
  return m;
}

function accessories(rig, spec) {
  const { root, height } = rig;
  const s = height / 2.45;
  root.updateMatrixWorld(true);
  const world = b => b ? b.getWorldPosition(new THREE.Vector3()) : null;
  const local = p => root.worldToLocal(p.clone());
  const head = findBone(root, 'head');
  const top = findBone(root, 'headtop_end') ;
  const neck = findBone(root, 'neck');
  const chest = findBone(root, 'spine2', 'spine1', 'torso', 'chest');
  const headPos = head ? local(world(head)) : new THREE.Vector3(0, height * .87, 0);
  const topY = top ? local(world(top)).y : Math.max(headPos.y + .3 * s, height * .985);
  const crown = new THREE.Vector3(headPos.x, topY, headPos.z);
  const center = new THREE.Vector3(headPos.x, (headPos.y + topY) / 2, headPos.z);
  const chestPos = chest ? local(world(chest)) : new THREE.Vector3(0, height * .7, 0);
  const neckPos = neck ? local(world(neck)) : new THREE.Vector3(0, height * .82, 0);
  const accent = new THREE.MeshStandardMaterial({ color: spec.accent, roughness: .45, metalness: .3 });
  const felt = new THREE.MeshStandardMaterial({ color: '#2a2420', roughness: .95 });
  const add = (geo, mat, pos, rot = [0, 0, 0], scl = [1, 1, 1], parentBone = head) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
    m.position.copy(pos); m.rotation.set(...rot); m.scale.set(...scl);
    root.add(m);
    if (parentBone) parentBone.attach(m); // follows the animated bone, keeping today's world pose
    return m;
  };
  const r = .135 * s; // head radius
  const cy = crown.clone().add(new THREE.Vector3(0, -.03 * s, 0));
  switch (spec.hat) {
    case 'fedora': case 'detective': {
      const hatMat = spec.hat === 'detective' ? new THREE.MeshStandardMaterial({ color: '#7a6248', roughness: .9 }) : felt;
      add(new THREE.CylinderGeometry(r * 1.9, r * 1.95, .02 * s, 32), hatMat, cy.clone().add(new THREE.Vector3(0, -.05 * s, 0)));
      add(new THREE.CylinderGeometry(r * 1.05, r * 1.2, .16 * s, 32), hatMat, cy.clone().add(new THREE.Vector3(0, .03 * s, 0)));
      add(new THREE.CylinderGeometry(r * 1.21, r * 1.21, .035 * s, 32), accent, cy.clone().add(new THREE.Vector3(0, -.025 * s, 0)));
      break;
    }
    case 'top_hat':
      add(new THREE.CylinderGeometry(r * 1.75, r * 1.8, .02 * s, 32), felt, cy.clone().add(new THREE.Vector3(0, -.05 * s, 0)));
      add(new THREE.CylinderGeometry(r * 1.1, r * 1.05, .34 * s, 32), felt, cy.clone().add(new THREE.Vector3(0, .12 * s, 0)));
      add(new THREE.CylinderGeometry(r * 1.06, r * 1.06, .05 * s, 32), accent, cy.clone().add(new THREE.Vector3(0, -.02 * s, 0)));
      break;
    case 'cap':
      add(new THREE.SphereGeometry(r * 1.12, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), accent, cy.clone().add(new THREE.Vector3(0, -.09 * s, 0)));
      add(new THREE.BoxGeometry(r * 1.6, .015 * s, r * 1.2), accent, cy.clone().add(new THREE.Vector3(0, -.085 * s, r * 1.2)), [-.15, 0, 0]);
      break;
    case 'beanie':
      add(new THREE.SphereGeometry(r * 1.14, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), accent, cy.clone().add(new THREE.Vector3(0, -.1 * s, 0)), [0, 0, 0], [1, 1.25, 1]);
      add(new THREE.TorusGeometry(r * 1.1, .025 * s, 8, 32), accent, cy.clone().add(new THREE.Vector3(0, -.1 * s, 0)), [Math.PI / 2, 0, 0]);
      break;
    case 'crown': {
      const gold = new THREE.MeshStandardMaterial({ color: '#d4a84a', metalness: 1, roughness: .25 });
      add(new THREE.CylinderGeometry(r * 1.05, r * 1.05, .07 * s, 24, 1, true), gold, cy.clone().add(new THREE.Vector3(0, -.01 * s, 0)));
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; add(new THREE.ConeGeometry(.025 * s, .08 * s, 6), gold, cy.clone().add(new THREE.Vector3(Math.sin(a) * r, .065 * s, Math.cos(a) * r))); }
      break;
    }
    case 'helmet':
      add(new THREE.SphereGeometry(r * 1.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#e2b23a', roughness: .35 }), cy.clone().add(new THREE.Vector3(0, -.1 * s, 0)));
      add(new THREE.CylinderGeometry(.04 * s, .04 * s, .03 * s, 16), new THREE.MeshStandardMaterial({ color: '#fff6d0', emissive: '#fff1b8', emissiveIntensity: 3 }), cy.clone().add(new THREE.Vector3(0, -.02 * s, r * 1.15)), [Math.PI / 2, 0, 0]);
      break;
  }
  const eyes = center.clone().add(new THREE.Vector3(0, -.01 * s, r * .92));
  const frameMat = new THREE.MeshStandardMaterial({ color: spec.eyewear === 'monocle' ? '#d4a84a' : '#1b1b1b', metalness: .6, roughness: .3 });
  const lens = c => new THREE.MeshPhysicalMaterial({ color: c, transparent: true, opacity: c === '#111111' ? .85 : .25, roughness: .05, metalness: 0 });
  if (spec.eyewear === 'glasses' || spec.eyewear === 'sunglasses') {
    for (const x of [-1, 1]) {
      add(new THREE.TorusGeometry(.03 * s, .005 * s, 8, 20), frameMat, eyes.clone().add(new THREE.Vector3(x * .045 * s, 0, 0)));
      add(new THREE.CircleGeometry(.03 * s, 20), lens(spec.eyewear === 'sunglasses' ? '#111111' : '#cfe8ff'), eyes.clone().add(new THREE.Vector3(x * .045 * s, 0, .002 * s)));
    }
    add(new THREE.BoxGeometry(.03 * s, .006 * s, .006 * s), frameMat, eyes);
  } else if (spec.eyewear === 'monocle') {
    add(new THREE.TorusGeometry(.033 * s, .006 * s, 8, 20), frameMat, eyes.clone().add(new THREE.Vector3(-.045 * s, 0, 0)));
  } else if (spec.eyewear === 'goggles') {
    add(new THREE.TorusGeometry(r * 1.02, .018 * s, 8, 32), new THREE.MeshStandardMaterial({ color: '#3b2a1e', roughness: .8 }), center.clone().add(new THREE.Vector3(0, .01 * s, 0)), [Math.PI / 2, 0, 0]);
    for (const x of [-1, 1]) add(new THREE.CylinderGeometry(.038 * s, .04 * s, .04 * s, 20), new THREE.MeshStandardMaterial({ color: '#b98a3c', metalness: .8, roughness: .3 }), eyes.clone().add(new THREE.Vector3(x * .045 * s, .01 * s, .01 * s)), [Math.PI / 2, 0, 0]);
  }
  for (const extra of spec.extras) {
    if (extra === 'cape') {
      const g = new THREE.CylinderGeometry(.2 * s, .36 * s, height * .52, 24, 1, true, Math.PI * .6, Math.PI * .8);
      add(g, new THREE.MeshStandardMaterial({ color: spec.accent, roughness: .7, side: THREE.DoubleSide }), new THREE.Vector3(chestPos.x, neckPos.y - height * .27, chestPos.z - .04 * s), [0, 0, 0], [1, 1, .7], chest);
    } else if (extra === 'backpack') {
      add(new THREE.BoxGeometry(.3 * s, .38 * s, .16 * s), new THREE.MeshStandardMaterial({ color: spec.accent, roughness: .85 }), chestPos.clone().add(new THREE.Vector3(0, -.05 * s, -.2 * s)), [0, 0, 0], [1, 1, 1], chest);
    } else if (extra === 'scarf') {
      add(new THREE.TorusGeometry(.085 * s, .035 * s, 10, 24), new THREE.MeshStandardMaterial({ color: spec.accent, roughness: .95 }), neckPos.clone().add(new THREE.Vector3(0, .01 * s, .01 * s)), [Math.PI / 2, 0, 0], [1, 1, 1], neck || chest);
      add(new THREE.BoxGeometry(.07 * s, .3 * s, .02 * s), new THREE.MeshStandardMaterial({ color: spec.accent, roughness: .95 }), neckPos.clone().add(new THREE.Vector3(.05 * s, -.15 * s, .1 * s)), [0, 0, .1], [1, 1, 1], chest);
    } else if (extra === 'headlamp') {
      add(new THREE.TorusGeometry(r * 1.02, .012 * s, 6, 32), felt, center.clone().add(new THREE.Vector3(0, .05 * s, 0)), [Math.PI / 2, 0, 0]);
      add(new THREE.CylinderGeometry(.03 * s, .035 * s, .03 * s, 16), new THREE.MeshStandardMaterial({ color: '#fffbe0', emissive: '#fff4c4', emissiveIntensity: 4 }), center.clone().add(new THREE.Vector3(0, .05 * s, r * 1.02)), [Math.PI / 2, 0, 0]);
    } else if (extra === 'bowtie') {
      for (const x of [-1, 1]) add(new THREE.ConeGeometry(.03 * s, .06 * s, 4), accent, neckPos.clone().add(new THREE.Vector3(x * .03 * s, -.02 * s, .09 * s)), [0, 0, x * Math.PI / 2], [1, 1, .5], chest);
    } else if (extra === 'satchel') {
      const leather = new THREE.MeshStandardMaterial({ color: '#5b3a22', roughness: .6 });
      add(new THREE.BoxGeometry(.26 * s, .2 * s, .08 * s), leather, new THREE.Vector3(.2 * s, height * .45, .06 * s), [0, 0, 0], [1, 1, 1], findBone(root, 'hips') || chest);
      add(new THREE.BoxGeometry(.035 * s, .62 * s, .012 * s), leather, chestPos.clone().add(new THREE.Vector3(0, -.08 * s, .12 * s)), [0, 0, .62], [1, 1, 1], chest);
    }
  }
}

export async function buildAvatar(spec) {
  const url = avatarUrl(spec);
  let source;
  try { source = await loadAvatarSource(url); }
  catch (error) {
    console.warn('Avatar model failed, using the built-in body', error);
    source = await loadAvatarSource(avatarUrl({ ...spec, model: null }));
  }
  const root = cloneSkinned(source.scene);
  const robot = !spec.model && spec.base === 'robot';
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    if (spec.model) return; // agent-supplied models keep their own look
    const name = (o.material?.name || '') + ' ' + o.name;
    const m = o.material;
    if (spec.base === 'man') {
      if (/Outfit_Top/.test(name)) o.material = tint(m, spec.top, true, .85);
      else if (/Outfit_Bottom/.test(name)) o.material = tint(m, spec.bottom, true, .85);
      else if (/Footwear/.test(name)) o.material = tint(m, spec.shoes, true, .8);
      else if (/Headwear/.test(name)) o.visible = spec.hat === 'none';
      else if (/Wolf3D_(Skin|Body)/.test(name)) o.material = tint(m, SKIN[spec.skin], true, .45);
    } else if (spec.base === 'mannequin') {
      o.material = new THREE.MeshPhysicalMaterial({ color: /Joints/.test(name) ? spec.accent : spec.top, roughness: .32, metalness: .1, clearcoat: .8, clearcoatRoughness: .2 });
    } else if (spec.base === 'robot') {
      if (/Main/.test(name)) o.material = new THREE.MeshPhysicalMaterial({ color: spec.top, roughness: .3, metalness: .4, clearcoat: 1 });
      else if (/Grey/.test(name)) o.material = new THREE.MeshStandardMaterial({ color: spec.bottom, roughness: .5, metalness: .6 });
    }
  });
  // Normalise: feet on the floor, about 1.75 m tall in world units, facing +Z.
  const holder = new THREE.Group();
  holder.add(root);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  // Skinned bounds use the posed skeleton (bind-pose geometry can be in another unit, e.g. centimetres).
  root.traverse(o => {
    if (!o.isMesh || !o.visible) return;
    let b;
    if (o.isSkinnedMesh) { o.skeleton.update(); o.computeBoundingBox(); b = o.boundingBox.clone(); }
    else { o.geometry.computeBoundingBox(); b = o.geometry.boundingBox.clone(); }
    box.union(b.applyMatrix4(o.matrixWorld));
  });
  const size = box.getSize(new THREE.Vector3());
  const height = (robot ? 1.55 : 1.75) * WORLD_SCALE * spec.height;
  const s = size.y > 0.01 ? height / size.y : 1;
  root.scale.multiplyScalar(s);
  root.position.y -= box.min.y * s;
  const rig = { root: holder, height, mixer: new THREE.AnimationMixer(root), actions: {}, current: null };
  holder.updateMatrixWorld(true);
  rig.hand = findBone(root, 'righthand', 'palm2.r', 'lowerarm.r', 'hand_r', 'right_hand');
  rig.head = findBone(root, 'head');
  // Animations: the model's own clips first, then the shared library retargeted by bone name.
  let clips = source.animations || [];
  const usable = clips.some(c => /idle|walk/i.test(c.name));
  if (!usable) {
    try {
      const library = await loadAvatarSource(libraryUrl());
      const targetRest = restRotations(source.scene), sourceRest = restRotations(library.scene);
      clips = library.animations.filter(c => !/pose/i.test(c.name)).map(c => retarget(c, targetRest, sourceRest)).filter(Boolean);
    } catch (_) { clips = []; }
  }
  for (const [state, names] of Object.entries(CLIP_ALIASES)) {
    const clip = names.map(n => clips.find(c => c.name === n)).find(Boolean);
    if (clip) rig.actions[state] = rig.mixer.clipAction(clip);
  }
  for (const once of ['yes', 'no', 'fall', 'jump']) {
    const a = rig.actions[once];
    if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = once === 'fall'; }
  }
  rig.play = (state, fade = .25) => {
    const next = rig.actions[state] || (state === 'run' ? rig.actions.walk : null) || rig.actions.idle;
    if (!next || next === rig.current) return;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (rig.current) rig.current.fadeOut(fade);
    rig.current = next;
  };
  rig.gesture = state => {
    const a = rig.actions[state];
    if (!a) return false;
    rig.play(state, .2);
    rig.lockUntil = performance.now() / 1000 + Math.min(2.4, a.getClip().duration);
    return true;
  };
  rig.play('idle', 0);
  accessories({ root: holder, height }, spec);
  return rig;
}
