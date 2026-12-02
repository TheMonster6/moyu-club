import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {
  mergeGeometries,
  mergeVertices,
} from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type Parent = T.Object3D
export type Shade = string | T.Material
export const palette = {
  ink: '#354941',
  forest: '#366b5a',
  leaf: '#689970',
  mint: '#87b9a0',
  pale: '#c4d6ac',
  cream: '#fff0cf',
  snow: '#fff9e8',
  oak: '#c89259',
  wood: '#aa7448',
  honey: '#edbd7b',
  coral: '#de7856',
  peach: '#e6a17e',
  brass: '#cc9a57',
  teal: '#589587',
  blue: '#81aeb6',
  coal: '#454f4a',
}

/** Every geometry/material is owned by its room, including items removed during profile updates. */
export class Studio {
  private geometries = new Map<string, T.BufferGeometry>()
  private materials = new Map<string, T.MeshStandardMaterial>()
  private ownedTextures = new Set<T.Texture>()
  private otherMaterials = new Set<T.Material>()
  private merged = new Set<T.BufferGeometry>()
  private geo(key: string, make: () => T.BufferGeometry) {
    if (!this.geometries.has(key)) {
      const raw = make()
      if (raw.index) this.geometries.set(key, raw)
      else {
        const indexed = mergeVertices(raw)
        raw.dispose()
        this.geometries.set(key, indexed)
      }
    }
    return this.geometries.get(key)!
  }
  material(color: Shade) {
    if (typeof color !== 'string') return color
    if (!this.materials.has(color))
      this.materials.set(
        color,
        new T.MeshStandardMaterial({ color, roughness: 0.86 }),
      )
    return this.materials.get(color)!
  }
  private mesh(
    parent: Parent,
    geo: T.BufferGeometry,
    color: Shade,
    x: number,
    y: number,
    z: number,
  ) {
    const item = new T.Mesh(geo, this.material(color))
    item.position.set(x, y, z)
    item.castShadow = true
    item.receiveShadow = true
    parent.add(item)
    return item
  }
  group(parent: Parent, x = 0, y = 0, z = 0, yaw = 0) {
    const item = new T.Group()
    item.position.set(x, y, z)
    item.rotation.y = yaw
    parent.add(item)
    return item
  }
  box(
    parent: Parent,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: Shade,
    r = 0.03,
  ) {
    const radius = Math.min(r, w * 0.46, h * 0.46, d * 0.46)
    if (radius <= 0.006) {
      const m = this.mesh(
        parent,
        this.geo('box', () => new T.BoxGeometry(1, 1, 1)),
        color,
        x,
        y,
        z,
      )
      m.scale.set(w, h, d)
      return m
    }
    return this.mesh(
      parent,
      this.geo(
        [w, h, d, radius].join(':'),
        () => new RoundedBoxGeometry(w, h, d, 1, radius),
      ),
      color,
      x,
      y,
      z,
    )
  }
  oval(
    parent: Parent,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: Shade,
  ) {
    const m = this.mesh(
      parent,
      this.geo('ball', () => new T.SphereGeometry(1, 12, 8)),
      color,
      x,
      y,
      z,
    )
    m.scale.set(w / 2, h / 2, d / 2)
    return m
  }
  cyl(
    parent: Parent,
    x: number,
    y: number,
    z: number,
    top: number,
    bottom: number,
    height: number,
    color: Shade,
    segments = 20,
  ) {
    return this.mesh(
      parent,
      this.geo(
        [top, bottom, height, segments, 'cyl'].join(':'),
        () => new T.CylinderGeometry(top, bottom, height, segments),
      ),
      color,
      x,
      y,
      z,
    )
  }
  rod(parent: Parent, a: number[], b: number[], radius: number, color: Shade) {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b),
      delta = end.clone().sub(start)
    const m = this.cyl(
      parent,
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
      (a[2] + b[2]) / 2,
      radius,
      radius,
      delta.length(),
      color,
      8,
    )
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize())
    return m
  }
  ring(
    parent: Parent,
    x: number,
    y: number,
    z: number,
    r: number,
    tube: number,
    color: Shade,
  ) {
    return this.mesh(
      parent,
      this.geo(
        [r, tube, 'torus'].join(':'),
        () => new T.TorusGeometry(r, tube, 7, 24),
      ),
      color,
      x,
      y,
      z,
    )
  }
  canvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    draw(ctx)
    const tex = new T.CanvasTexture(canvas)
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = 4
    this.ownedTextures.add(tex)
    const mat = new T.MeshBasicMaterial({
      map: tex,
      side: T.DoubleSide,
      transparent: false,
    })
    this.otherMaterials.add(mat)
    return mat
  }
  card(
    parent: Parent,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    material: T.Material,
    yaw = 0,
  ) {
    const mesh = this.mesh(
      parent,
      this.geo('plane', () => new T.PlaneGeometry(1, 1)),
      material,
      x,
      y,
      z,
    )
    mesh.scale.set(w, h, 1)
    mesh.rotation.y = yaw
    mesh.castShadow = false
    mesh.receiveShadow = false
    return mesh
  }
  /** Bake colors and transforms into static geometry. A detailed desk never costs hundreds of draws. */
  batch(group: T.Group) {
    group.updateWorldMatrix(true, true)
    const inv = group.matrixWorld.clone().invert()
    const batches = new Map<
      string,
      { mat: T.Material; geos: T.BufferGeometry[]; shadow: boolean }
    >()
    const opaque = new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
    })
    this.otherMaterials.add(opaque)
    group.traverse((o) => {
      if (!(o instanceof T.Mesh) || Array.isArray(o.material)) return
      const solid =
        o.material instanceof T.MeshStandardMaterial && !o.material.map
      const material = solid ? opaque : o.material
      const key = material.uuid + (o.castShadow ? '1' : '0')
      const g = o.geometry.clone()
      g.applyMatrix4(inv.clone().multiply(o.matrixWorld))
      // Optimize size: static untextured assets only need positions, normals and vertex color.
      if (solid) {
        g.deleteAttribute('uv')
        const count = g.getAttribute('position').count
        const data = new Uint8Array(count * 3),
          c = o.material.color
        for (let i = 0; i < count; i++) {
          data[i * 3] = Math.round(c.r * 255)
          data[i * 3 + 1] = Math.round(c.g * 255)
          data[i * 3 + 2] = Math.round(c.b * 255)
        }
        g.setAttribute('color', new T.Uint8BufferAttribute(data, 3, true))
      }
      if (!batches.has(key))
        batches.set(key, { mat: material, geos: [], shadow: o.castShadow })
      batches.get(key)!.geos.push(g)
    })
    group.clear()
    for (const { mat, geos, shadow } of batches.values()) {
      const g = mergeGeometries(geos)
      geos.forEach((x) => x.dispose())
      if (!g) continue
      this.merged.add(g)
      const mesh = new T.Mesh(g, mat)
      mesh.castShadow = shadow
      mesh.receiveShadow = true
      group.add(mesh)
    }
  }
  dispose() {
    for (const g of [...this.geometries.values(), ...this.merged]) g.dispose()
    for (const m of [...this.materials.values(), ...this.otherMaterials])
      m.dispose()
    for (const t of this.ownedTextures) t.dispose()
  }
}
