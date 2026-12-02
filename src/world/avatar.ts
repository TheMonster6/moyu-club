import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Studio, palette as P } from './model'
import type {ReactionLevel} from '../../shared/prank-rules.mjs'
import {reactionLabels} from '../reaction-copy'

export type {ReactionLevel}
export const reactionNames:Record<ReactionLevel,string>={...reactionLabels,calm:''}
export type AvatarAnchor='hand'|'leftHand'|'back'
export interface WorldPerson {
  id: string
  name: string
  seat: number
  kind?:'human'|'ai'
  pose?:{x:number;z:number;angle?:number;action?:string}|null
  status?: string
  action?: string
  x?: number
  z?: number
  appearance?: Record<string, any>
  decor?: Record<string, any>
  online?: boolean
  bubble?: string
  role?: string
  job?: string
  shift?: string
  angle?: number
  space?: string
  allowPlay?: boolean
  playPrefs?: { allowPlay?: boolean }
  reactionLevel?:ReactionLevel
  screenOff?:boolean
  insideBoss?:boolean
  pace?:number
  documents?:number
}
function hex(value: unknown, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value)
    ? value
    : fallback
}
export const activities = [
  'idle',
  'walk',
  'run',
  'sit',
  'stand',
  'type',
  'mouse',
  'read',
  'yawn',
  'stretch',
  'nap',
  'drink',
  'phone',
  'chat',
  'wave',
  'cheer',
  'sigh',
  'escape',
  'pack',
  'off',
] as const
export const seated = new Set(['sit', 'type', 'mouse', 'read', 'nap', 'pack'])
export function statusAction(value: string, role = '') {
  if (/设计/.test(value)) return 'mouse'
  if (/困|哈欠/.test(value)) return 'yawn'
  if (/午休|趴桌/.test(value)) return 'nap'
  if (/累|加班|爆炸/.test(value)) return 'sigh'
  if (/摸鱼|手机/.test(value)) return 'phone'
  if (/咖啡/.test(value)) return 'drink'
  if (/开心|不错/.test(value)) return 'cheer'
  if (/等待/.test(value)) return 'stretch'
  if (/代码|搬砖|工作/.test(value))
    return /行政|运营|产品/.test(role)
      ? 'read'
      : /设计/.test(role)
        ? 'mouse'
        : 'type'
  return 'idle'
}
const blend = (a: number, b: number, s: number) => a + (b - a) * s

// The toy's pieces are rigidly attached to one joint (weight X = 1 for
// every vertex). Three's general shader also samples three unused matrices.
function rigidSkinMaterial() {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
  })
  material.customProgramCacheKey = () => 'office-rigid-joint-v1'
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <skinbase_vertex>',
        `
        #ifdef USE_SKINNING
          mat4 rigidJoint = bindMatrixInverse * getBoneMatrix(skinIndex.x) * bindMatrix;
        #endif
      `,
      )
      .replace(
        '#include <skinnormal_vertex>',
        `
        #ifdef USE_SKINNING
          objectNormal = mat3(rigidJoint) * objectNormal;
          #ifdef USE_TANGENT
            objectTangent = mat3(rigidJoint) * objectTangent;
          #endif
        #endif
      `,
      )
      .replace(
        '#include <skinning_vertex>',
        `
        #ifdef USE_SKINNING
          transformed = (rigidJoint * vec4(transformed, 1.0)).xyz;
        #endif
      `,
      )
  }
  return material
}

// Each held accessory has one local transform; preserve its authored colors
// while submitting the complete object as a single draw.
function mergeAccessory(group: T.Group, material: T.MeshStandardMaterial) {
  const parts: T.BufferGeometry[] = []
  for (const child of [...group.children]) {
    if (!(child instanceof T.Mesh)) continue
    child.updateMatrix()
    const geometry: T.BufferGeometry = child.geometry
      .clone()
      .applyMatrix4(child.matrix)
    geometry.deleteAttribute('uv')
    const count = geometry.getAttribute('position').count
    const color = child.material.color
    const colors = new Uint8Array(count * 3)
    const r = Math.round(color.r * 255)
    const g = Math.round(color.g * 255)
    const b = Math.round(color.b * 255)
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = r
      colors[i + 1] = g
      colors[i + 2] = b
    }
    geometry.setAttribute('color', new T.Uint8BufferAttribute(colors, 3, true))
    parts.push(geometry)
    group.remove(child)
  }
  const geometry = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  const mesh = new T.Mesh(geometry, material)
  mesh.receiveShadow = true
  group.add(mesh)
  return geometry
}
// The wide shot reuses the same vertices, normals, colors and bone weights. Removing
// alternate latitude rings costs less than a screen pixel on these small figures.
function appendOverviewPart(indices:number[], piece:T.Mesh, offset:number) {
  const geometry=piece.geometry
  if (geometry instanceof T.SphereGeometry && geometry.parameters.widthSegments===12 && geometry.parameters.heightSegments===8) {
    const longitude=Math.max(piece.scale.x,piece.scale.y,piece.scale.z)<.13?2:1
    for(let y=0;y<8;y+=2)for(let x=0;x<12;x+=longitude) {
      const topLeft=offset+y*13+x, bottomLeft=topLeft+26
      if(y>0)indices.push(topLeft+longitude,topLeft,bottomLeft+longitude)
      if(y+2<8)indices.push(topLeft,bottomLeft,bottomLeft+longitude)
    }
  } else {
    for(const i of geometry.index!.array)indices.push(offset+i)
  }
}
/** Articulated toy figure. Every rigid panel receives a joint index and is drawn in one skinned mesh. */
export function makeAvatar(s: Studio, parent: T.Object3D, person: WorldPerson) {
  const scaleRoot = s.group(parent),
    root = s.group(scaleRoot),
    joints: T.Bone[] = []
  const bone = (
    p: T.Object3D | null,
    name: string,
    x: number,
    y: number,
    z: number,
  ) => {
    const b = new T.Bone()
    b.name = name
    b.position.set(x, y, z)
    p?.add(b)
    joints.push(b)
    return b
  }
  const pelvis = bone(null, 'pelvis', 0, 0.77, 0),
    spine = bone(pelvis, 'spine', 0, 0.07, 0),
    head = bone(spine, 'head', 0, 0.468, 0.007)
  const arms = [-1, 1].map((side) => {
    const upper = bone(spine, 'shoulder' + side, side * 0.228, 0.355, 0)
    const lower = bone(upper, 'elbow' + side, side * 0.016, -0.227, 0.012)
    return { upper, lower }
  })
  const legs = [-1, 1].map((side) => {
    const upper = bone(pelvis, 'hip' + side, side * 0.103, -0.013, 0)
    const lower = bone(upper, 'knee' + side, 0, -0.347, 0)
    return { upper, lower }
  })
  const h = person.appearance ?? {},
    index = Math.abs(person.seat) || 0
  const skin = hex(
    h.skin,
    ['#edb996', '#d9a181', '#e8b791', '#c99273'][index % 4],
  )
  const hair = hex(
    h.hairColor,
    ['#574536', '#583e35', '#72503a', '#403e37'][index % 4],
  )
  const top = hex(
    h.shirt,
    ['#b47961', '#548a7e', '#d4ad69', '#829eab', '#a8b686', '#cd8d75'][
      index % 6
    ],
  )
  const trousers = ['#65756a', '#667787', '#817460'][index % 3],
    shoes = '#f1dec0',
    dark = '#504637',
    outfit = h.outfit || ['shirt', 'hoodie', 'overalls'][index % 3]
  const hairStyle = h.hair || ['crop', 'bob', 'bun', 'waves'][index % 4]
  const B = s.box.bind(s),
    O = s.oval.bind(s),
    C = s.cyl.bind(s)
  O(pelvis, 0, 0.023, 0, 0.42, 0.233, 0.303, trousers)
  B(spine, 0, 0.223, 0, 0.453, 0.421, 0.305, top, 0.116)
  O(spine, 0, 0.431, 0.003, 0.175, 0.157, 0.174, skin)
  if (outfit === 'hoodie') {
    O(spine, 0, 0.398, -0.069, 0.359, 0.137, 0.236, top)
    for (const side of [-1, 1])
      s.rod(
        spine,
        [side * 0.047, 0.395, 0.119],
        [side * 0.061, 0.265, 0.161],
        0.009,
        shoes,
      )
    B(spine, 0, 0.112, 0.151, 0.221, 0.071, 0.022, top, 0.01)
  } else if (outfit === 'varsity') {
    B(spine, 0, 0.222, 0.153, 0.018, 0.304, 0.015, '#f7e4b7', 0.005)
    B(spine, 0, 0.055, 0, 0.426, 0.062, 0.286, '#ebe1bb', 0.026)
    B(spine, -0.115, 0.298, 0.145, 0.082, 0.102, 0.023, '#e8b865', 0.009)
    B(spine, -0.105, 0.296, 0.16, 0.029, 0.071, 0.011, '#4e7563', 0.004)
    for (const side of [-1, 1]) {
      const edge = B(
        spine,
        side * 0.069,
        0.382,
        0.111,
        0.105,
        0.073,
        0.047,
        '#f4dfbc',
        0.016,
      )
      edge.rotation.z = side * 0.42
    }
  } else if (outfit === 'sundress') {
    const skirt = C(pelvis, 0, -0.044, 0, 0.188, 0.286, 0.235, top, 22)
    skirt.scale.z = 0.78
    B(spine, 0, 0.191, 0.154, 0.289, 0.197, 0.033, top, 0.015)
    for (const side of [-1, 1]) {
      const strap = B(
        spine,
        side * 0.108,
        0.318,
        0.127,
        0.047,
        0.17,
        0.031,
        '#f5ddb7',
        0.01,
      )
      strap.rotation.z = -side * 0.1
      O(spine, side * 0.109, 0.259, 0.166, 0.031, 0.031, 0.016, '#c39862')
    }
    B(spine, 0, 0.093, 0.15, 0.283, 0.04, 0.025, '#e4bf91', 0.011)
  } else if (outfit === 'overalls') {
    B(spine, 0, 0.162, 0.146, 0.268, 0.247, 0.025, trousers, 0.012)
    for (const side of [-1, 1]) {
      const strap = B(
        spine,
        side * 0.109,
        0.312,
        0.12,
        0.047,
        0.167,
        0.04,
        trousers,
        0.009,
      )
      strap.rotation.z = -side * 0.1
      O(spine, side * 0.1, 0.264, 0.169, 0.025, 0.025, 0.016, P.brass)
    }
  } else {
    for (const side of [-1, 1]) {
      const collar = B(
        spine,
        side * 0.065,
        0.375,
        0.123,
        0.106,
        0.079,
        0.036,
        shoes,
        0.015,
      )
      collar.rotation.z = side * 0.37
    }
    for (let j = 0; j < 3; j++)
      O(spine, 0, 0.291 - j * 0.064, 0.157, 0.019, 0.019, 0.013, shoes)
  }
  O(head, 0, 0.193, 0.017, 0.487, 0.471, 0.435, skin)
  O(head, 0, 0.255, -0.037, 0.497, 0.408, 0.425, hair)
  O(head, 0.014, 0.248, 0.038, 0.454, 0.352, 0.399, skin)
  const eyes: T.Bone[] = [],brows:T.Bone[]=[],cheeks:T.Bone[]=[]
  for (const side of [-1, 1]) {
    O(head, side * 0.228, 0.198, 0.002, 0.09, 0.124, 0.081, skin)
    const eye = bone(head, 'eyelid' + side, side * 0.094, 0.237, 0.214)
    eyes.push(eye)
    O(eye, 0, 0, 0, 0.038, 0.053, 0.021, dark)
    O(eye, -0.004, 0.009, 0.01, 0.01, 0.01, 0.006, '#fff1cc')
    const brow=bone(head,'eyebrow'+side,side*.096,.282,.197);brows.push(brow)
    O(brow,0,0,0,.082,.021,.018,hair);brow.rotation.z=side*.09
    const cheek=bone(head,'cheek'+side,side*.149,.184,.178);cheeks.push(cheek)
    O(cheek,0,-.004,-.019,.089,.061,.044,skin)
    O(cheek,0,0,0,.053,.024,.014,'#db9b80')
  }
  O(head, 0, 0.198, 0.229, 0.065, 0.062, 0.051, skin)
  const mouth = bone(head, 'mouth', 0.005, 0.153, 0.216)
  O(mouth, 0, 0, 0, 0.054, 0.012, 0.014, '#9e6b59')
  const mouthCorners=[-1,1].map(side=>{
    const corner=bone(head,'frown'+side,side*.032,.145,.214)
    const line=O(corner,0,0,0,.035,.012,.012,'#9e6b59');line.rotation.z=-side*.47
    return corner
  })
  // Swept fringe reveals the eyebrows; volume at the back differentiates all four silhouettes.
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.076
    const strand = O(
      head,
      x,
      0.355 + 0.027 * Math.cos((i - 1) * 0.9),
      0.108 - Math.abs(x) * 0.18,
      0.18,
      0.165 + 0.012 * i,
      0.18,
      hair,
    )
    strand.rotation.z = (i - 2) * -0.21 + 0.34
  }
  if (hairStyle === 'bob' || hairStyle === 'waves') {
    for (const side of [-1, 1])
      for (let i = 0; i < (hairStyle === 'waves' ? 3 : 1); i++)
        O(
          head,
          side * (0.204 - 0.015 * i),
          0.198 - i * 0.038,
          -0.046 + i * 0.033,
          0.121,
          0.28 - i * 0.023,
          0.23,
          hair,
        )
    O(head, 0, 0.171, -0.128, 0.429, 0.279, 0.193, hair)
  } else if (hairStyle === 'bun') {
    O(head, 0, 0.433, -0.15, 0.223, 0.216, 0.215, hair)
    s.ring(head, 0, 0.411, -0.148, 0.094, 0.013, P.peach).rotation.x =
      Math.PI / 2
  } else {
    for (const side of [-1, 1])
      O(head, side * 0.208, 0.27, -0.012, 0.068, 0.136, 0.152, hair)
  }
  if (index % 4 === 2) {
    for (const side of [-1, 1]) {
      const lens = s.ring(head, side * 0.091, 0.239, 0.226, 0.064, 0.009, dark)
      lens.scale.y = 0.82
    }
    s.rod(head, [-0.027, 0.243, 0.228], [0.027, 0.243, 0.228], 0.008, dark)
  }
  arms.forEach(({ upper, lower }) => {
    const sleeve =
      outfit === 'varsity' ? '#eadfc7' : outfit === 'sundress' ? '#f3ddb9' : top
    O(upper, 0, -0.087, 0, 0.163, 0.264, 0.174, sleeve)
    O(lower, 0, 0.001, 0, 0.109, 0.108, 0.113, outfit === 'hoodie' ? top : skin)
    O(
      lower,
      0,
      -0.099,
      0,
      0.114,
      0.237,
      0.123,
      outfit === 'varsity' ? '#eadfc7' : outfit === 'hoodie' ? top : skin,
    )
    O(lower, 0, -0.218, 0.013, 0.119, 0.122, 0.122, skin)
  })
  legs.forEach(({ upper, lower }) => {
    O(upper, 0, -0.14, 0, 0.186, 0.391, 0.211, trousers)
    O(lower, 0, 0.015, 0, 0.156, 0.171, 0.159, trousers)
    B(lower, 0, -0.123, 0.003, 0.15, 0.303, 0.151, trousers, 0.058)
    B(lower, 0, -0.285, 0.049, 0.163, 0.112, 0.257, shoes, 0.05)
    B(lower, 0, -0.331, 0.049, 0.166, 0.036, 0.261, '#b29e81', 0.014)
  })
  pelvis.updateMatrixWorld(true)
  const parts: T.BufferGeometry[] = []
  const overviewFaces:number[]=[]
  let vertexOffset=0
  const skinMat = rigidSkinMaterial()
  for (const [j, b] of joints.entries()) {
    for (const child of [...b.children]) {
      if (!(child instanceof T.Mesh)) continue
      appendOverviewPart(overviewFaces,child,vertexOffset)
      vertexOffset+=child.geometry.getAttribute('position').count
      const geom = child.geometry.clone()
      geom.applyMatrix4(child.matrixWorld)
      geom.deleteAttribute('uv')
      const count = geom.getAttribute('position').count,
        col = new Uint8Array(count * 3),
        indices = new Uint8Array(count * 4),
        weights = new Uint8Array(count * 4),
        color = child.material.color
      for (let i = 0; i < count; i++) {
        col[i * 3] = Math.round(color.r * 255)
        col[i * 3 + 1] = Math.round(color.g * 255)
        col[i * 3 + 2] = Math.round(color.b * 255)
        indices[i * 4] = j
        weights[i * 4] = 255
      }
      geom.setAttribute('color', new T.Uint8BufferAttribute(col, 3, true))
      geom.setAttribute('skinIndex', new T.Uint8BufferAttribute(indices, 4))
      geom.setAttribute(
        'skinWeight',
        new T.Uint8BufferAttribute(weights, 4, true),
      )
      parts.push(geom)
      b.remove(child)
    }
  }
  const combined = mergeGeometries(parts)!
  const overview=new T.BufferGeometry()
  for(const [name,attr] of Object.entries(combined.attributes))overview.setAttribute(name,attr)
  overview.setIndex(overviewFaces)
  parts.forEach((p) => p.dispose())
  const mesh = new T.SkinnedMesh(combined, skinMat)
  mesh.add(pelvis)
  const skeleton = new T.Skeleton(joints)
  mesh.bind(skeleton)
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  root.add(mesh)
  const outlineMaterial = new T.MeshBasicMaterial({
    color: '#dc474b',
    side: T.BackSide,
    depthWrite: false,
    transparent: true,
    opacity: 0,
  })
  const outlineStep = new T.Vector2(),
    viewSize = new T.Vector2()
  outlineMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.outlineStep = { value: outlineStep }
    shader.vertexShader =
      'uniform vec2 outlineStep;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\ngl_Position.xy += normalize(normalMatrix * objectNormal).xy * outlineStep * gl_Position.w;',
      )
  }
  outlineMaterial.customProgramCacheKey = () => 'play-outline-pixel-v2'
  const outline = new T.SkinnedMesh(combined, outlineMaterial)
  outline.bind(skeleton, mesh.bindMatrix)
  outline.frustumCulled = false
  outline.visible = false
  outline.renderOrder = 1
  outline.onBeforeRender = (renderer) => {
    renderer.getSize(viewSize)
    outlineStep.set(3.2 / viewSize.x, 3.2 / viewSize.y)
  }
  root.add(outline)
  const prop = s.group(arms[1].lower, 0, -0.218, 0.021)
  const phone = s.group(prop, 0, 0.05, 0.043)
  B(phone, 0, 0, 0, 0.101, 0.18, 0.025, P.ink, 0.012)
  B(phone, 0, 0.005, -0.016, 0.083, 0.137, 0.008, '#a3c8bf', 0.003)
  O(phone, 0, 0.064, 0.017, 0.022, 0.022, 0.01, P.teal)
  const page = s.group(prop, -0.11, 0.051, 0.049)
  B(page, 0, 0, 0, 0.28, 0.292, 0.016, P.cream, 0.006)
  for (let i = 0; i < 3; i++)
    B(
      page,
      -0.018,
      0.071 - i * 0.045,
      0.012,
      0.178 - i * 0.022,
      0.013,
      0.009,
      '#9ca98d',
      0.003,
    )
  const cup = s.group(prop, 0, 0.041, 0.061)
  C(cup, 0, 0.03, 0, 0.062, 0.053, 0.111, P.peach)
  C(cup, 0, 0.088, 0, 0.05, 0.05, 0.006, '#6d4e3c')
  s.ring(cup, 0.064, 0.044, 0, 0.031, 0.009, P.peach)
  const bag = s.group(prop, 0.092, -0.115, 0)
  B(bag, 0, -0.052, 0, 0.087, 0.239, 0.35, '#af6c4b', 0.037)
  B(bag, 0.047, -0.01, 0, 0.024, 0.114, 0.333, '#cf8e62', 0.011)
  for (const z of [-0.079, 0.079])
    B(bag, 0.067, -0.046, z, 0.012, 0.039, 0.03, P.brass, 0.006)
  const handle = s.ring(bag, 0, 0.083, 0, 0.062, 0.013, '#855737')
  handle.rotation.y = Math.PI / 2
  handle.scale.y = 0.73
  const folders=s.group(prop,-.08,.015,.085)
  for(let n=0;n<5;n++)B(folders,(n%2)*.012,n*.024,0,.30,.023,.225,n%2?'#fff4d5':'#c78153',.004)
  const cue=s.group(prop,0,0,0)
  s.rod(cue,[0,0,-.75],[.015,.04,.72],.015,P.honey)
  const accessoryGeometry = [phone, page, cup, bag,folders,cue].map((group) =>
    mergeAccessory(group, skinMat),
  )
  const phase = index * 1.816
  let poseTime = 0,
    last = '',
    blink = 0,
    seatWeight = 0
  let beltCycle=0
  function tick(base: string, dt: number, t: number, atSeat = false, level:ReactionLevel='calm',gesture?:string,pace=5,documents=0) {
    const locomotion=['walk','run','happyRun','happyWalk','escape','pack','stand','gripChair','chairTurn','treadmill','carry'].includes(base)
    let action=locomotion?base:gesture||base
    if(level!=='calm'&&!gesture&&!locomotion)action='feeling'
    if(level==='angry'||level==='annoyed'){
      if(action==='happyRun')action='run'
      if(action==='happyWalk')action='walk'
      if(action==='cheer')action='feeling'
    }
    if (action !== last) {
      last = action
      poseTime = 0
    }
    poseTime += dt
    const happy = action === 'happyRun' || action === 'happyWalk'
    const speed =
      action === 'run' || action === 'escape' || action === 'happyRun'
        ? 11.5
        : 7.45
    if(action==='treadmill')beltCycle+=dt*(3.5+pace*.9)
    const stride = Math.sin(action==='treadmill'?beltCycle:t * speed + phase),
      breath = Math.sin(t * 2.17 + phase),
      micro = Math.sin(t * 0.97 + phase)
    const running =
        action === 'run' || action === 'escape' || action === 'happyRun'||action==='treadmill'&&pace>=7,
      walking = running || action === 'walk' || action === 'happyWalk'||action==='chairTurn'||action==='carry'||action==='treadmill'
    const isSeat =
      atSeat &&
      !walking &&
      action !== 'stand' &&
      action !== 'cheer' &&
      action !== 'stretch'
    const k = 1 - Math.exp(-dt * 11)
    seatWeight = blend(seatWeight, isSeat ? 1 : 0, k)
    let lean = walking ? (running ? 0.17 : 0.055) : 0.018 * breath,
      nod = 0.027 * micro,
      look = 0.09 * Math.sin(t * 0.7 + phase),
      tilt = 0,
      bob = 0.009 * breath
    let left = 0,
      right = 0,
      el = -0.16,
      er = -0.17,
      spreadL = -0.062,
      spreadR = 0.062
    const w = Math.sin(t * 4.7 + phase)
    if (walking) {
      left = -stride * (running ? 0.76 : 0.48)
      right = -left
      el = er = running ? -1.13 : -0.39
      bob = Math.abs(stride) * (running ? 0.077 : 0.042)
      if (action === 'escape') {
        right *= 0.64
        er = -0.31
        spreadR = -0.19
        tilt = -0.044
      }
      if (happy) {
        left = -2.57 + 0.18 * stride
        right = -2.57 - 0.18 * stride
        el = er = -0.32
        spreadL = -0.65
        spreadR = 0.65
        nod = -0.12
        bob += 0.045 * Math.abs(stride)
      }
      if(action==='chairTurn'){left=-.52;right=-.44;el=-.72;er=-.66;lean=.13;nod=.16;bob*=.55}
      if(action==='walk' && (gesture==='toss'||gesture==='tap')){
        // Upper-body gesture only: feet continue the original walk cycle.
        right=gesture==='toss'?-1.65:-1.16;er=-.53;spreadR=-.18
      }
    } else
      switch (action) {
        case 'answer':right=-1.34;er=-1.78;spreadR=-.30;look=.28*micro;left=-.35;break
        case 'collect':left=-.86;right=-.73+.24*w;el=-.77;er=-.92;lean=.19;nod=.25;break
        case 'knock':right=-1.45+.13*Math.sin(t*13);er=-.85;spreadR=-.18;break
        case 'remember':left=-1.62;el=-1.37;nod=-.19;look=.31*micro;right=-.72;er=-1.18;break
        case 'poolAim':left=-.71;el=-.62;right=-.49;er=-1.10;lean=.3;nod=.27;break
        case 'cueStrike':left=-.70;right=-.53-.42*Math.sin(Math.min(1,poseTime/.5)*Math.PI);er=-.75;lean=.36;break
        case 'gripChair':
          left=-.47;right=-.74;el=-.48;er=-.40;lean=.24;nod=.26;spreadL=.11;spreadR=-.16;break
        case 'feeling':
          if(level==='startled'){
            left=-1.52;right=-1.68;el=er=-1.20;spreadL=-.29;spreadR=.33;lean=-.10;nod=-.10;look=.20*micro
          }else if(level==='annoyed'){
            left=-.31;right=-1.50;el=-1.28;er=-1.47;spreadL=-.49;spreadR=-.43;look=.37;tilt=.075;nod=-.018
          }else{
            left=-.91;right=-.63;el=-1.79;er=-1.44;spreadL=1.08;spreadR=-1.09;look=.03;lean=.045;nod=.035;tilt=.027*w
          }
          break
        case 'unplug':
          right=-1.44-.24*w;er=-.54+.24*w;left=-.37;el=-.83;lean=.16;nod=.10;break
        case 'stick':
          right=-1.56-.34*w;er=-.36;spreadR=-.10;left=-.31;lean=.12;break
        case 'peekBack':
          look=-.63;tilt=-.11;left=.14;right=.12;el=-.47;er=-.72;break
        case 'squeeze':
          right=-1.85-.14*Math.sin(t*9);er=-.91;left=-.72;el=-1.05;spreadL=.26;spreadR=.49;nod=.08;break
        case 'offerTea':
          right=-1.20;er=-.85;spreadR=-.12;left=-.72;el=-1.1;lean=.10;break
        case 'receiveTea':
          right=-1.17;er=-1.16;spreadR=-.19;left=-.87;el=-1.05;spreadL=.26;nod=.055+.079*breath;lean=-.06;break
        case 'game':
          left = -1.02 + 0.12 * Math.sin(t * 5)
          right = -1.05 + 0.077 * Math.sin(t * 12)
          el = -0.93
          er = -1.05
          lean = 0.12
          nod = -0.06
          spreadL = -0.13
          spreadR = 0.11
          break
        case 'tap':
          right = -1.26 - 0.49 * Math.sin(t * 18)
          er = -0.37 + 0.23 * Math.sin(t * 18)
          left = -0.24
          lean = 0.11
          spreadR = -0.13
          break
        case 'toss':
          right = -1.56 - 0.67 * Math.sin(t * 9)
          er = -0.61 - 0.39 * Math.cos(t * 9)
          lean = 0.1 * Math.sin(t * 9)
          spreadR = 0.23
          break
        case 'argue':
          right = -1.1 - 0.34 * w
          left = -0.35 + 0.23 * w
          er = -0.75
          el = -1.05
          nod = 0.11 * Math.sin(t * 12)
          tilt = 0.054 * w
          break
        case 'surprised':
          left = -1.56
          right = -1.68
          el = er = -1.05
          spreadL = -0.33
          spreadR = 0.38
          lean = -0.12
          nod = -0.11
          break
        case 'type':
          left = -1.02 + 0.16 * Math.sin(t * 9 + phase)
          right = -1.02 - 0.16 * Math.sin(t * 9 + phase)
          el = -1.04 - 0.064*Math.sin(t*9+phase)
          er = -1.04 + 0.064*Math.sin(t*9+phase)
          spreadL = 0.09
          spreadR = -0.09
          nod = 0.12
          lean = 0.105
          break
        case 'mouse':
          right = -1.04
          er = -1.0
          el = -1.11
          left = -0.99
          spreadR = 0.24 + 0.056 * w
          nod = 0.1
          lean = 0.11
          break
        case 'read':
          left = -0.93
          right = -1.0
          el = er = -1.11
          spreadL = 0.17
          spreadR = -0.16
          nod = 0.24 + 0.029 * w
          break
        case 'yawn':
          right = -1.92
          er = -1.32
          spreadR = -0.65
          left = 0.09
          nod = -0.12 + 0.09 * Math.sin(t * 2)
          look = -0.08
          break
        case 'stretch':
          left = right = -2.74
          el = er = -0.38
          spreadL = -0.61
          spreadR = 0.61
          lean = -0.095
          nod = -0.2
          break
        case 'nap':
          lean = 0.65
          nod = 0.59
          left = -1.89
          right = -1.93
          el = er = -0.85
          spreadL = 0.3
          spreadR = -0.3
          tilt = -0.085
          break
        case 'drink':
          right = -1.62 - 0.24 * Math.sin(t * 2)
          er = -1.26
          spreadR = -0.39
          nod = -0.09 * Math.sin(t * 2)
          break
        case 'phone':
          right = -1.02
          left = -0.88
          el = -1.31
          er = -1.39
          spreadL = 0.26
          spreadR = -0.35
          nod = 0.28
          break
        case 'chat':
          right = -0.43 - 0.22 * w
          er = -0.98 + 0.21 * w
          left = -0.17 + 0.12 * w
          look = 0.15 * micro
          break
        case 'wave':
          right = -2.57
          er = -0.32
          spreadR = 0.61 + 0.25 * Math.sin(t * 9.3)
          tilt = 0.08
          break
        case 'cheer':
          left = right = -2.44 + 0.16 * w
          el = er = -0.4
          spreadL = -0.76
          spreadR = 0.76
          bob = 0.16 * Math.abs(Math.sin(t * 5.4))
          break
        case 'sigh':
          nod = 0.31 + 0.12 * Math.sin(t * 1.7)
          lean = 0.16 + 0.06 * breath
          right = -1.75
          er = -1.45
          spreadR = -0.34
          tilt = -0.13
          break
        case 'pack':
          left = -0.7 + 0.17 * w
          right = -0.66 - 0.21 * w
          el = -0.85
          er = -1.1
          look = 0.25 * w
          lean = 0.18
          break
        case 'sit':
          left = right = -0.28
          el = er = -0.64
          break
        case 'stand':
          lean = 0.29 * Math.max(0, 1 - poseTime / 0.44)
          left = right = -0.53
          el = er = -0.28
          break
        default:
          left = -0.045
          right = -0.032 + 0.025 * micro
          break
      }
    const ax = (b: T.Bone, a: number) => {
      b.rotation.x = blend(b.rotation.x, a, k)
    }
    pelvis.position.y = blend(
      pelvis.position.y,
      0.77 - seatWeight * 0.167 + bob,
      k,
    )
    spine.rotation.set(
      blend(spine.rotation.x, lean, k),
      0,
      blend(spine.rotation.z, tilt, k),
    )
    spine.position.z = blend(
      spine.position.z,
      isSeat && ['type', 'mouse', 'nap'].includes(action) ? 0.055 : 0,
      k,
    )
    head.rotation.set(
      blend(head.rotation.x, nod, k),
      blend(head.rotation.y, look, k),
      0,
    )
    const eyelid =
      level==='angry'?.68:level==='annoyed'?.78:level==='startled'?1.25:action==='receiveTea'?.64:action === 'nap'
        ? 0.14
        : action === 'yawn'
          ? 0.27
          : action === 'sigh'
            ? 0.54
            : (t + phase) % 4.68 < 0.13
              ? 0.17
              : 1
    for (const eye of eyes)
      eye.scale.y = blend(eye.scale.y, eyelid, 1 - Math.exp(-dt * 25))
    for(let i=0;i<brows.length;i++){
      const side=i===0?-1:1,angle=level==='angry'?.58:level==='annoyed'?(i?.39:.16):level==='startled'?-.21:.09
      brows[i].rotation.z=blend(brows[i].rotation.z,side*angle,k)
      brows[i].position.y=blend(brows[i].position.y,.282+(level==='startled'?.026:level==='angry'?-.015:0),k)
      brows[i].position.z=blend(brows[i].position.z,level==='angry'?.228:level==='annoyed'?.221:.207,k)
      const puff=level==='angry'?1.70:level==='annoyed'?1.22:1
      cheeks[i].scale.setScalar(blend(cheeks[i].scale.x,puff,k))
      cheeks[i].position.x=blend(cheeks[i].position.x,side*(level==='angry'?.159:.149),k)
      cheeks[i].position.z=blend(cheeks[i].position.z,level==='angry'?.187:.178,k)
      mouthCorners[i].scale.setScalar(blend(mouthCorners[i].scale.x,level==='angry'?1:level==='annoyed'?.69:.005,k))
    }
    mouth.rotation.z=blend(mouth.rotation.z,level==='annoyed'?-.20:0,k)
    mouth.scale.x=blend(mouth.scale.x,level==='angry'?1.04:level==='startled'?.76:1,k)
    mouth.scale.y = blend(
      mouth.scale.y,
      level==='angry'?1.42:level==='startled'?3:action === 'yawn'
        ? 4.8
        : action === 'chat'
          ? 1.7 + 0.6 * w
          : action === 'cheer'
            ? 2.1
            : 1,
      k,
    )
    if(documents>0&&(walking||action==='idle'||action==='carry')){left=-.80;right=-.85;el=er=-1.22;spreadL=.32;spreadR=-.35}
    for (let i = 0; i < arms.length; i++) {
      const { upper, lower } = arms[i]
      upper.rotation.set(
        blend(upper.rotation.x, i === 0 ? left : right, k),
        0,
        blend(upper.rotation.z, i === 0 ? spreadL : spreadR, k),
      )
      ax(lower, i === 0 ? el : er)
    }
    legs.forEach(({ upper, lower }, i) => {
      const swing = stride * (i ? 1 : -1)
      const stomp=action==='feeling'&&level==='angry'&&!atSeat&&i?Math.pow(Math.max(0,Math.sin(t*5.1+phase)),5):0
      ax(upper, walking ? swing * (running ? 0.84 : 0.49) : -seatWeight * 1.45-stomp*.63)
      ax(
        lower,
        walking
          ? Math.max(0, swing) * (running ? 1.31 : 0.62)
          : seatWeight * 1.48+stomp*.98,
      )
    })
    blink += dt // A small head check reoccurs independently of work cadence.
    if (blink > 7.1 + (phase % 3) && action === 'idle') {
      head.rotation.y += 0.008
      if (blink > 8.5 + (phase % 3)) blink = 0
    }
    phone.visible = action === 'phone'||action==='answer'
    folders.visible=documents>0;folders.scale.y=.35+documents*.24
    cue.visible=action==='poolAim'||action==='cueStrike'
    page.visible = action === 'read'
    cup.visible = action === 'drink'
    bag.visible = action === 'escape'
    prop.rotation.x =
      -arms[1].upper.rotation.x -
      arms[1].lower.rotation.x -
      spine.rotation.x +
      (action === 'drink'
        ? 0.13 + 0.11 * w
        : action === 'escape'
          ? 0.32 * stride
          : -0.22)
  }
  tick(person.action || 'idle', 1, 0, false)
  return {
    root: scaleRoot,
    setOverview(enabled:boolean){
      const geometry=enabled?overview:combined
      if(mesh.geometry!==geometry){mesh.geometry=geometry;outline.geometry=geometry}
    },
    anchor(part:AvatarAnchor,out:T.Vector3){
      if(part==='back')return spine.localToWorld(out.set(0,.29,-.165))
      return arms[part==='hand'?1:0].lower.localToWorld(out.set(part==='hand'?.018:-.018,-.214,.045))
    },
    tick,
    reaction(strength: number, t: number) {
      outline.visible = strength > 0.015
      outlineMaterial.opacity = Math.min(0.94, strength * 1.5)
      root.rotation.z = Math.sin(t * 35) * 0.063 * strength
      root.position.x = Math.sin(t * 41) * 0.055 * strength
    },
    dispose() {
      scaleRoot.removeFromParent()
      combined.dispose()
      overview.dispose()
      for (const geometry of accessoryGeometry) geometry.dispose()
      skinMat.dispose()
      outlineMaterial.dispose()
      skeleton.dispose()
    },
  }
}
