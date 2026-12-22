// Rendu 3D de qualité film : chaque image est la moyenne de plusieurs sous-images (flou de
// mouvement, lissage des bords, légère profondeur de champ), sur fond transparent.
import * as THREE from 'three';

export function creerRendu(canvas, L, H) {
  const rendu = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  rendu.setPixelRatio(1);
  rendu.setSize(L, H, false);
  rendu.setClearColor(0x000000, 0);
  rendu.toneMapping = THREE.NeutralToneMapping;
  rendu.toneMappingExposure = 1;
  rendu.outputColorSpace = THREE.SRGBColorSpace;

  const opts = {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  };
  const passe = new THREE.WebGLRenderTarget(L, H, { ...opts, samples: 4, depthBuffer: true });
  passe.texture.colorSpace = THREE.LinearSRGBColorSpace;
  // Applique le rendu des couleurs (tone mapping) matériau par matériau : l'écran garde ses vraies teintes.
  passe.isXRRenderTarget = true;
  const somme = new THREE.WebGLRenderTarget(L, H, {
    ...opts,
    type: THREE.FloatType,
    depthBuffer: false,
  });

  const plein = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const cam2 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const vs = 'varying vec2 u; void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const ajout = new THREE.ShaderMaterial({
    vertexShader: vs,
    fragmentShader:
      'varying vec2 u; uniform sampler2D t; uniform float k; void main(){gl_FragColor=clamp(texture2D(t,u),0.,4.)*k;}',
    uniforms: { t: { value: passe.texture }, k: { value: 1 } },
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const sortie = new THREE.ShaderMaterial({
    vertexShader: vs,
    fragmentShader: `varying vec2 u; uniform sampler2D t;
      vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));}
      void main(){vec4 c=texture2D(t,u); float a=clamp(c.a,0.,1.); vec3 v=a>0.0005?c.rgb/a:vec3(0.); gl_FragColor=vec4(srgb(clamp(v,0.,1.))*a,a);}`,
    uniforms: { t: { value: somme.texture } },
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const scene2 = new THREE.Scene();
  scene2.add(plein);

  // Suite de Halton : décalages réguliers pour les sous-images.
  const halton = (i, b) => {
    let f = 1,
      r = 0;
    while (i > 0) {
      f /= b;
      r += f * (i % b);
      i = Math.floor(i / b);
    }
    return r;
  };

  /** Dessine l'image de l'instant t. `poser(t)` place caméra et objets ; `obturateur` en secondes. */
  function image(
    scene,
    camera,
    t,
    poser,
    { n = 8, obturateur = 1 / 60, ouverture = 0, cible = null } = {},
  ) {
    rendu.setRenderTarget(somme);
    rendu.clear();
    ajout.uniforms.k.value = 1 / n;
    for (let i = 0; i < n; i++) {
      poser(t + ((i + 0.5) / n - 0.5) * obturateur);
      const jx = halton(i + 1, 2) - 0.5;
      const jy = halton(i + 1, 3) - 0.5;
      camera.setViewOffset(L, H, jx, jy, L, H);
      if (ouverture > 0 && cible) {
        const a = Math.PI * 2 * halton(i + 1, 5);
        const r = ouverture * Math.sqrt(halton(i + 1, 7));
        camera.updateMatrixWorld();
        const d = new THREE.Vector3()
          .setFromMatrixColumn(camera.matrixWorld, 0)
          .multiplyScalar(Math.cos(a) * r);
        const v = new THREE.Vector3()
          .setFromMatrixColumn(camera.matrixWorld, 1)
          .multiplyScalar(Math.sin(a) * r);
        camera.position.add(d).add(v);
        camera.lookAt(cible);
      }
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      rendu.setRenderTarget(passe);
      rendu.clear();
      rendu.render(scene, camera);
      plein.material = ajout;
      rendu.setRenderTarget(somme);
      rendu.autoClear = false;
      rendu.render(scene2, cam2);
      rendu.autoClear = true;
    }
    camera.clearViewOffset();
    rendu.setRenderTarget(null);
    plein.material = sortie;
    rendu.render(scene2, cam2);
  }
  function vider() {
    rendu.setRenderTarget(null);
    rendu.clear();
  }
  return { rendu, image, vider };
}
