import { MeshDepthMaterial, Vector2, Vector3 } from 'three';

const { round } = Math;
/** What a material is made of: `extras.made` from the file or, without it, the name. Same rule as `kind_of`, in `blood-pet/rika/model.blood`. */
const FEITOS = ['cloth', 'skin', 'face', 'hair', 'eye', 'lash', 'metal'], NOMES = [[/^Body$/, 'skin'], [/^Face$/, 'face'], [/^Hair(?!Pin)|^Plait$/, 'hair'], [/^(Iris|EyeHighlight|FaceParts)$/, 'eye'], [/^LashAndBrow$/, 'lash']];
const feitoDe = ({ name, userData: { made } }) => (FEITOS.includes(made) ? made : NOMES.find(([nome]) => nome.test(name))?.[1] ?? 'cloth');
/** Where the light comes from, as seen by someone looking straight at her; half side and depth of the box the shadow map covers, in metres, and points per side. */
const VEM = new Vector3(0.95, 2.1, 2.3).normalize(), LADO = 1, FUNDO = 1.7, PONTOS = 2048;
/** On the shadow map the face sits this far back, in metres: it casts a shadow on the neck, and the nose does not dirty the cheek. */
const RECUA = 0.048;

const DECLARA = `${FEITOS.map((nome, i) => `#define ${nome.toUpperCase()} ${i}`).join('\n')}\nuniform float ponto; varying vec3 vMundo;\n`;
/** The outline is its reverse side, a bit larger and never thinner than half a screen point; the face outline only shows on the outside. Eyelashes and eyebrows come in front of the fringe, and in front of nothing thicker. */
const LINHA = `vec3 rumo = normalize(mvPosition.xyz); float vem = 0.;
  #ifdef OUTLINE
    mvPosition.xyz += normalize(normalMatrix * objectNormal) * max(outlineWidthFactor, 1.1 * ponto * gl_Position.w / projectionMatrix[1].y);
    gl_Position = projectionMatrix * mvPosition; vem = FEITO == FACE ? .012 : ATRAS;
  #elif defined(ATRAVES)
    vem = -.035;
  #else
    vem = ATRAS;
  #endif
  if (vem != 0.) { vec4 la = projectionMatrix * vec4(mvPosition.xyz + rumo * vem, 1.); gl_Position.z = la.z / la.w * gl_Position.w; }
`;
const SOMBRA = `
uniform vec3 luzVem, luzCor; uniform mat4 luzMapa; uniform vec2 humor;
/** Quanto da luz chega a um ponto: 0 atrás de algo dela, 1 no aberto. */
float chega(vec3 onde) {
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    vec3 p = (luzMapa * vec4(onde, 1.)).xyz; if (any(greaterThan(abs(p - .5), vec3(.5)))) return 1.;
    float soma = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) soma += textureLod(directionalShadowMap[0], vec3(p.xy + vec2(x, y) * (1.333 / ${PONTOS}.), p.z), 0.);
    return smoothstep(.36, .64, soma / 9.);
  #else
    return 1.;
  #endif
}
`;
/** The same calculation as `shade` and `fs_line`, in `blood-pet/rika/win/her.hlsl`. */
const TINTA = `
  vec3 clara = diffuseColor.rgb, col = clara, figura = vec3(0.);
  #ifdef USE_EMISSIVEMAP
    // As gotas de luz no cabelo ficam debaixo da lâmpada: escorregam pela cabeça quando ela olha para baixo ou para cima.
    float lampada = FEITO == HAIR ? clamp((normalize((vec4(normal, 0.) * viewMatrix).xyz).y - .55) * .055, -.022, .022) : 0.;
    figura = texture2D(emissiveMap, (emissiveMapUvTransform * vec3(uv.x, uv.y + lampada, 1)).xy).rgb;
  #endif
  #if defined(OUTLINE)
    col = mix(outlineColorFactor, clara * shadeColorFactor * .3, .35);
  #elif FEITO != EYE && FEITO != LASH
    vec3 n = normalize((vec4(normal, 0.) * viewMatrix).xyz), olho = normalize(cameraPosition - vMundo);
    float frente = saturate(dot(n, olho)), ndl = dot(n, luzVem), pena = max(.012, .16 * (1. - shadingToonyFactor)), luz = smoothstep(-pena, pena, ndl + shadingShiftFactor);
    // O rosto é de um tom só, para onde ela virar, como se desenha: qualquer borda de sombra ali parece osso. A sombra começa no pescoço.
    if (FEITO == FACE) luz = 1.;
    else if (luz > 0.) luz = min(luz, chega(vMundo + n * (FEITO == HAIR && LIVRE > 0. ? .014 : .004) + luzVem * .002));
    #if FEITO == FACE
      // O retrato do que ela sente: vermelho onde cora, verde onde cai a sombra da testa, azul os traços da bochecha.
      clara = mix(clara, clara * vec3(1., .52, .5), figura.r * min(humor.x, 1.)); clara = mix(clara, vec3(.62, .1, .13), figura.b * smoothstep(.35, .9, humor.x) * step(humor.x, 1.) * .75);
      luz = min(luz, 1. - .75 * smoothstep(0., 1., figura.g * min(humor.y, 1.) * 1.25));
      // A strong feeling is a flat shade with an edge: violet for a fright, red where she also burns.
      float forte = clamp(humor.y - 1., 0., 1.) * smoothstep(.02, mix(.75, .05, clamp(humor.x - 1., 0., 1.)), figura.g);
      clara = mix(clara, clara * mix(vec3(.56, .58, .92), vec3(.93, .5, .48), clamp(humor.x - 1., 0., 1.)), forte); luz = mix(luz, 1., forte);
    #endif
    vec3 escura = clara * shadeColorFactor;
    // Na beira da sombra, o sangue aparece sob a pele.
    if (FEITO == SKIN || FEITO == FACE) escura = mix(escura, clara * vec3(1., .62, .52), .55 * smoothstep(.02, .3, luz) * (1. - smoothstep(.55, 1., luz)));
    // Um segundo tom, mais fundo, longe da luz.
    escura *= mix(.86, 1., smoothstep(-.62, -.5, ndl + .35 * n.y)); col = mix(escura, clara, luz);
    #if FEITO == HAIR
      // A ponta da franja clara deixa ver a pele quando o rosto está atrás dela; de lado, é cabelo até o fim.
      if (LIVRE > 0.) diffuseColor.a = mix(1., diffuseColor.a, smoothstep(.55, .8, frente));
      col += figura * emissive * (.18 + .82 * luz) * smoothstep(.25, .75, frente);
    #elif FEITO == METAL
      // Metal é uma faixa escura entre duas claras.
      float m = dot(reflect(-olho, n), normalize(vec3(.25, .85, .45))); col = col * mix(.62, 1., smoothstep(-.25, .05, m)) + clara * .9 * smoothstep(.8, .88, m) * (.3 + .7 * luz);
    #endif
    col += (clara * .55 + (FEITO == HAIR ? .015 : .06)) * smoothstep(.66, .74, 1. - frente) * smoothstep(.05, .35, dot(n, normalize(vec3(.9, .7, -.2)))) * (FEITO == FACE ? 0. : .6) * (.35 + .65 * luz);
    #if NUM_POINT_LIGHTS > 0
      // O orbe clareia só a sombra: o que já está claro fica na cor pintada.
      IncidentLight orbe; getPointLightInfo(pointLights[0], -vViewPosition, orbe); col += max(clara - col, 0.) * saturate(orbe.color * RECIPROCAL_PI) * smoothstep(-pena, pena, dot(normal, orbe.direction));
    #endif
  #endif
  #if FEITO != HAIR && FEITO != FACE
    col += figura * emissive;
  #endif
  col = saturate(col) * luzCor;

  `;

/**
 * The pet's anime light on the panel's MToon materials: two clean tones, cast shadow, hair shine, metal, rim light and what the face feels.
 * `luz` is the scene's main light, which starts casting shadow; its colour tints everything.
 */
export function criarLuz(luz) {
  const { shadow, target } = luz, { camera } = shadow, lado = new Vector3(0, 1, 0).cross(VEM).normalize(), alto = VEM.clone().cross(lado);
  const uniformes = { luzVem: { value: VEM }, luzCor: { value: luz.color }, luzMapa: { value: shadow.matrix }, humor: { value: new Vector2() }, ponto: { value: 0 } };
  Object.assign(camera, { left: -LADO, right: LADO, top: LADO, bottom: -LADO, near: 0, far: 2 * FUNDO }); shadow.mapSize.set(PONTOS, PONTOS); luz.castShadow = true;
  const recuado = new MeshDepthMaterial(); recuado.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n mvPosition.z -= ${RECUA}; gl_Position = projectionMatrix * mvPosition;`); };

  /** Two meshes can share the same material: it is taught only once. */
  function pintar(m, feito, mais) {
    if ('FEITO' in m.defines) return;
    Object.assign(m.uniforms, uniformes); Object.assign(m.defines, { FEITO: FEITOS.indexOf(feito), LIVRE: (m.userData.clear ?? 0).toFixed(3), ATRAS: (m.userData.behind ?? 0).toFixed(3) }, mais);
    m.vertexShader = DECLARA + m.vertexShader.replace(/#ifdef OUTLINE\s[\s\S]*?magic\s+#endif/, LINHA).replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vMundo = (modelMatrix * vec4(transformed, 1.)).xyz;');
    m.fragmentShader = DECLARA + m.fragmentShader.replace('// == main procedure', `${SOMBRA}// == main procedure`).replace(/\/\/ #include <emissivemap_fragment>[\s\S]*(?=#ifdef OPAQUE)/, TINTA);
    m.shadowSide = 2; m.needsUpdate = true;
  }
  return {
    /** Teaches the light to the newly loaded meshes. */
    vestir(raiz) {
      const malhas = []; raiz.traverse((o) => { if ([o.material ?? []].flat()[0]?.isMToonMaterial) malhas.push(o); });
      for (const o of malhas) {
        const todos = [o.material].flat(), feito = feitoDe(todos[0]);
        // Again, on top of the fringe and much brighter. The face moves on both: the shapes are the same.
        if (feito === 'lash' || feito === 'eye') { const outra = o.clone(); outra.material = todos[0].clone(); outra.morphTargetInfluences = o.morphTargetInfluences; outra.renderOrder = 2; pintar(outra.material, feito, feito === 'lash' ? { ATRAVES: '' } : undefined); o.parent.add(outra); }
        for (const m of todos) pintar(m, feito);
        if (feito === 'hair' && todos[0].transparent) o.renderOrder = 1; // the light fringe: after the eyes, before the eyebrow
        o.castShadow = !todos[0].transparent && !todos[0].userData.airy && !todos[0].userData.behind; if (feito === 'face') o.customDepthMaterial = recuado;
        // The outline casts no shadow: its turn on the map is left blank.
        o.onBeforeShadow = (...[, , , , malha, , grupo]) => { if (grupo?.materialIndex) malha.setDrawRange(0, 0); }; o.onAfterShadow = (...[, , , , malha]) => malha.setDrawRange(0, Infinity);
      }
    },
    /** The shadow box follows the hip, in steps of one map point: without this the edge would jitter while she walks. */
    mover(quadril, cora, fecha) {
      const passo = 2 * LADO / PONTOS, em = (eixo) => round(eixo.dot(quadril) / passo) * passo, x = em(lado), y = em(alto), z = VEM.dot(quadril);
      target.position.set(0, 0, 0).addScaledVector(lado, x).addScaledVector(alto, y).addScaledVector(VEM, z); luz.position.copy(target.position).addScaledVector(VEM, FUNDO); target.updateMatrixWorld();
      uniformes.humor.value.set(cora, fecha);
    },
    /** How many screen points tall the drawing is. */
    medir(altura) { uniformes.ponto.value = 1 / altura; },
  };
}
