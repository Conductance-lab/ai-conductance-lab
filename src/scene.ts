// 渲染：InstancedMesh 节点 + 单个 LineSegments 边。
// 高亮只改颜色缓冲、选中只改两个实例的矩阵 —— 都不重建几何。
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { NODE_DISC } from './data'
import type { Graph } from './graph'
import { R_COURSE, R_DOWN, R_NONE, R_RELATED, R_SELF, R_UP } from './graph'

const R_BASE = 1.5
const R_SELECTED = 3

// 边的方向渐变：父端（前序）冷色 → 子端（延伸）暖色
const DIR_PARENT = [0.34, 0.56, 0.98]
const DIR_CHILD = [0.98, 0.72, 0.32]

// 选中着色：**色相永远是学科色**，只改「白度（与选中点的距离）+ 亮度（方向）」——
// 因此前序 / 延伸不会再和学科的黄、橙、青色撞色。
const WHITE = new THREE.Color('#ffffff')
const NONE_DIM = 0.09 // 未点亮：同一色相压暗
const NEAR_WHITE = 0.85 // 紧邻选中点：几乎白
const FAR_WHITE = 0.15 // 最远：几乎纯学科色
const COURSE_WHITE = 0 // 同课程：纯学科色
const RELATED_WHITE = 0.5
const UP_BRIGHT = 0.72 // 前序：偏暗（要打的地基）
const COURSE_BRIGHT = 1 // 同课程：本色
const DOWN_BRIGHT = 1.45 // 延伸：偏亮（它打开的方向）
const RELATED_BRIGHT = 0.85

export class View {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly controls: OrbitControls

  private nodeMesh: THREE.InstancedMesh
  private lineColor: THREE.BufferAttribute
  private readonly g: Graph
  private readonly pos: Float32Array
  private readonly baseColor: THREE.Color[]
  private readonly edgeBase: Float32Array // 每条边的基础亮度（树边 1 / 非树 0.5）
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointer = new THREE.Vector2()
  private readonly m4 = new THREE.Matrix4()
  private readonly tmpColor = new THREE.Color()
  private selected = -1

  constructor(container: HTMLElement, g: Graph, pos: Float32Array, discHex: string[]) {
    this.g = g
    this.pos = pos
    const n = g.n
    const w = container.clientWidth || window.innerWidth
    const h = container.clientHeight || window.innerHeight

    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(w, h)
    container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color('#0b0f1a')
    this.camera = new THREE.PerspectiveCamera(50, w / h, 1, 5000)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.1))
    const key = new THREE.DirectionalLight(0xffffff, 1.4)
    key.position.set(60, 160, 120)
    this.scene.add(key)
    const rim = new THREE.DirectionalLight(0x88aaff, 0.6)
    rim.position.set(-80, -40, -100)
    this.scene.add(rim)

    // ── 节点 ──
    this.baseColor = new Array(n)
    for (let i = 0; i < n; i++) {
      this.baseColor[i] = new THREE.Color(discHex[NODE_DISC[i]] ?? '#8fa6c4')
    }
    this.nodeMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(R_BASE, 0),
      new THREE.MeshLambertMaterial(),
      n,
    )
    for (let i = 0; i < n; i++) {
      this.m4.makeTranslation(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
      this.nodeMesh.setMatrixAt(i, this.m4)
      this.nodeMesh.setColorAt(i, this.baseColor[i])
    }
    this.nodeMesh.instanceMatrix.needsUpdate = true
    if (this.nodeMesh.instanceColor) this.nodeMesh.instanceColor.needsUpdate = true
    this.scene.add(this.nodeMesh)

    // ── 边（前置边，扁平索引对）──
    const e = g.preFrom.length
    this.edgeBase = new Float32Array(e)
    const positions = new Float32Array(e * 6)
    const colors = new Float32Array(e * 6)
    this.lineColor = new THREE.BufferAttribute(colors, 3)
    for (let i = 0; i < e; i++) {
      const a = g.preFrom[i]
      const b = g.preTo[i]
      positions[i * 6 + 0] = pos[a * 3]
      positions[i * 6 + 1] = pos[a * 3 + 1]
      positions[i * 6 + 2] = pos[a * 3 + 2]
      positions[i * 6 + 3] = pos[b * 3]
      positions[i * 6 + 4] = pos[b * 3 + 1]
      positions[i * 6 + 5] = pos[b * 3 + 2]
      const isTree = g.treeParent[b] === a
      this.edgeBase[i] = isTree ? 1 : 0.5
      this.writeEdge(i, this.edgeBase[i])
    }
    const lineGeo = new THREE.BufferGeometry()
    lineGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    lineGeo.setAttribute('color', this.lineColor)
    this.scene.add(
      new THREE.LineSegments(
        lineGeo,
        new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }),
      ),
    )

    this.frameCamera()
  }

  private writeEdge(i: number, k: number) {
    const a = this.lineColor.array as Float32Array
    const o = i * 6
    a[o] = Math.min(1, DIR_PARENT[0] * k)
    a[o + 1] = Math.min(1, DIR_PARENT[1] * k)
    a[o + 2] = Math.min(1, DIR_PARENT[2] * k)
    a[o + 3] = Math.min(1, DIR_CHILD[0] * k)
    a[o + 4] = Math.min(1, DIR_CHILD[1] * k)
    a[o + 5] = Math.min(1, DIR_CHILD[2] * k)
  }

  private frameCamera() {
    const box = new THREE.Box3()
    const p = new THREE.Vector3()
    for (let i = 0; i < this.g.n; i++) {
      p.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])
      box.expandByPoint(p)
    }
    const center = box.getCenter(new THREE.Vector3())
    const radius = box.getBoundingSphere(new THREE.Sphere()).radius
    const dist = (radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov) / 2)) * 1.08
    this.camera.position
      .copy(center)
      .addScaledVector(new THREE.Vector3(0.55, 0.4, 0.73).normalize(), dist)
    this.camera.near = Math.max(1, dist * 0.02)
    this.camera.far = dist * 4 + 500
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(center)
    this.controls.update()
  }

  /** roles = null 表示无选中；sel = 选中节点下标 */
  setRoles(roles: Uint8Array | null, sel = -1) {
    const g = this.g
    if (!roles || sel < 0) {
      for (let i = 0; i < g.n; i++) this.nodeMesh.setColorAt(i, this.baseColor[i])
    } else {
      const depth = g.depth
      const selDepth = depth[sel]
      // 白度渐变的归一化尺度（只统计被点亮的点）
      let maxD = 1
      for (let i = 0; i < g.n; i++) {
        const r = roles[i]
        if (r === R_NONE) continue
        const dd = Math.abs(depth[i] - selDepth)
        if (dd > maxD) maxD = dd
      }
      for (let i = 0; i < g.n; i++) {
        const r = roles[i]
        const c = this.tmpColor.copy(this.baseColor[i])
        if (r === R_NONE) {
          c.multiplyScalar(NONE_DIM)
        } else if (r === R_SELF) {
          c.setRGB(1, 1, 1)
        } else {
          const t = Math.min(1, Math.abs(depth[i] - selDepth) / maxD)
          let white = NEAR_WHITE - (NEAR_WHITE - FAR_WHITE) * t
          let bright: number
          if (r === R_UP) {
            bright = UP_BRIGHT
          } else if (r === R_DOWN) {
            bright = DOWN_BRIGHT
          } else if (r === R_COURSE) {
            bright = COURSE_BRIGHT
            white = COURSE_WHITE
          } else {
            bright = RELATED_BRIGHT
            white = RELATED_WHITE
          }
          c.lerp(WHITE, white).multiplyScalar(bright)
        }
        if (c.r > 1) c.r = 1
        if (c.g > 1) c.g = 1
        if (c.b > 1) c.b = 1
        this.nodeMesh.setColorAt(i, c)
      }
    }
    if (this.nodeMesh.instanceColor) this.nodeMesh.instanceColor.needsUpdate = true

    // 边：方向渐变（父端冷 → 子端暖），被点亮的子图提亮
    for (let i = 0; i < this.edgeBase.length; i++) {
      let k = this.edgeBase[i]
      if (roles) {
        const ra = roles[g.preFrom[i]]
        const rb = roles[g.preTo[i]]
        k *= ra === R_NONE && rb === R_NONE ? 0.12 : 1.4
      }
      this.writeEdge(i, k)
    }
    this.lineColor.needsUpdate = true
  }

  /** 选中只动两个实例（O(1)），不再全量重建矩阵 */
  setSelected(i: number) {
    if (i === this.selected) return
    const prev = this.selected
    this.selected = i
    if (prev >= 0) this.applyScale(prev, R_BASE)
    if (i >= 0) this.applyScale(i, R_SELECTED)
    this.nodeMesh.instanceMatrix.needsUpdate = true
  }

  private applyScale(k: number, r: number) {
    const s = r / R_BASE
    this.m4.makeScale(s, s, s)
    this.m4.setPosition(this.pos[k * 3], this.pos[k * 3 + 1], this.pos[k * 3 + 2])
    this.nodeMesh.setMatrixAt(k, this.m4)
  }

  /** 返回节点下标；-1 = 未命中 */
  pick(clientX: number, clientY: number): number {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObject(this.nodeMesh)
    return hits.length && hits[0].instanceId !== undefined ? hits[0].instanceId : -1
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
  }

  render() {
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }
}
