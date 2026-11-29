import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

// Cinematic finishing: ambient occlusion in corners and under furniture, a soft highlight bloom,
// then a filmic grade (warm highlights, cool shadows), vignette and fine grain, like a camera feed.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, vignette: { value: .38 }, grain: { value: .035 }, warmth: { value: .06 } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float time,vignette,grain,warmth;varying vec2 vUv;
    float rand(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}
    void main(){
      vec4 c=texture2D(tDiffuse,vUv);
      float l=dot(c.rgb,vec3(.2126,.7152,.0722));
      c.rgb=mix(c.rgb,vec3(l),-.08);                                   // a touch more saturation
      c.rgb+=vec3(warmth,warmth*.45,-warmth*.55)*smoothstep(.35,1.,l); // warm highlights
      c.rgb+=vec3(-.012,.0,.02)*(1.-smoothstep(0.,.35,l));               // cool shadows
      c.rgb=(c.rgb-.5)*1.06+.5;                                        // gentle contrast
      vec2 d=vUv-.5;c.rgb*=1.-vignette*smoothstep(.25,.85,length(d*vec2(1.15,1.)));
      c.rgb+=(rand(vUv*vec2(1733.,977.)+time)-.5)*grain;
      gl_FragColor=vec4(clamp(c.rgb,0.,1.),c.a);
    }`
};

export function quality() {
  const q = new URLSearchParams(location.search).get('quality');
  return ['low', 'medium', 'high'].includes(q) ? q : 'high';
}

export function makeComposer(renderer, scene, camera) {
  const level = quality();
  const composer = new EffectComposer(renderer);
  composer.renderToScreen = false;
  composer.addPass(new RenderPass(scene, camera));
  let ao = null;
  if (level !== 'low') {
    ao = new GTAOPass(scene, camera, 400, 300);
    ao.updateGtaoMaterial({ radius: .55, distanceExponent: 1.4, thickness: 1.2, scale: 1.25, samples: level === 'high' ? 12 : 8 });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    ao.blendIntensity = .9;
    composer.addPass(ao);
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(400, 300), .16, .45, .95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  const smaa = new SMAAPass(400, 300);
  composer.addPass(smaa);
  return { composer, ao, bloom, grade, smaa };
}
