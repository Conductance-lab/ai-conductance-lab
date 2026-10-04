// 渲染：InstancedMesh 节点 + 单个 LineSegments 边。
// 高亮只改颜色缓冲、选中只改两个实例的矩阵 —— 都不重建几何。
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { DISCIPLINES, GROUPS, NODE_DISC, NODES } from './data'
import type { Graph } from './graph'
import { R_COURSE, R_DOWN, R_NONE, R_RELATED, R_SELF, R_UP } from './graph'

/**
 * 七个树根的**领域概括**名。
 * 根节点本身是「第一课」式的具体知识点（认识数 / 点、线、面 / 物质的特征…），
 * 当叶片方向名太细，所以底盘上改用上一层的领域描述。
 */
const ROOT_DOMAIN: Record<string, string> = {
  p_num_recognition: '数字',
  p_point_line: '几何',
  sci_matter: '物质',
  sci_life: '生命',
  lng_shape_sound: '语言',
  ctp_self: '社会',
  artp_sense: '艺术',
}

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
  /** 图例分类高亮：-1 = 无。与 roles 互斥，roles 优先 */
  private discHL = -1

  constructor(
    container: HTMLElement,
    g: Graph,
    pos: Float32Array,
    discHex: string[],
  ) {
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

    this.buildDecor(discHex)
    this.frameCamera()
  }

  // ══════════════════════════════════════════════════════════════════════
  // 装饰层：星空 + 大地 + 七个方向的扇形底盘 + 逐层投影环
  // 全部用 AdditiveBlending + depthWrite:false，所以不会遮挡节点。
  // ══════════════════════════════════════════════════════════════════════
  private buildDecor(discHex: string[]) {
    const g = this.g
    const pos = this.pos

    // 树的包围信息
    let minY = Infinity
    let maxY = -Infinity
    let maxR = 0
    for (let i = 0; i < g.n; i++) {
      const y = pos[i * 3 + 1]
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      const r = Math.hypot(pos[i * 3], pos[i * 3 + 2])
      if (r > maxR) maxR = r
    }
    const span = Math.max(1, maxY - minY)

    // ── 星空：填满整个环境（**球体积**分布，而不是一层壳）──
    // ⚠️ 旧版 bug：a 与 u 都从 (i/φ) 推出来，两者完全相关，于是 2600 颗星
    //    全落在**同一条螺旋线**上（看着只有一条带）。两个分量必须用独立随机。
    const hash = (i: number, salt: number) => {
      let x = (i + 1) * 2654435761 + salt * 40503
      x ^= x >>> 15
      x = Math.imul(x, 2246822519)
      x ^= x >>> 13
      return ((x >>> 0) % 100003) / 100003
    }
    const buildStars = (count: number, rNear: number, rFar: number, size: number, dim: number) => {
      const sp = new Float32Array(count * 3)
      const sc = new Float32Array(count * 3)
      for (let i = 0; i < count; i++) {
        // 均匀球面方向（两个独立随机：u 均匀、a 均匀）
        const u = hash(i, 1) * 2 - 1
        const a = hash(i, 2) * Math.PI * 2
        const s = Math.sqrt(Math.max(0, 1 - u * u))
        // 体积均匀：半径按立方根插值（否则会堆积在外壳上）
        const t = Math.cbrt(hash(i, 3))
        const R = maxR * (rNear + (rFar - rNear) * t)
        sp[i * 3] = Math.cos(a) * s * R
        sp[i * 3 + 1] = u * R
        sp[i * 3 + 2] = Math.sin(a) * s * R
        const k = (0.35 + hash(i, 4) * 0.65) * dim
        sc[i * 3] = k
        sc[i * 3 + 1] = k * (0.93 + hash(i, 5) * 0.07)
        sc[i * 3 + 2] = Math.min(1, k * 1.14)
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(sp, 3))
      geo.setAttribute('color', new THREE.BufferAttribute(sc, 3))
      return new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          size,
          sizeAttenuation: true,
          vertexColors: true,
          transparent: true,
          opacity: 1,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      )
    }
    // 两层：远处密集的微星 + 近处（但仍在树外）较亮较大的星
    this.scene.add(buildStars(5200, 2.2, 11, maxR * 0.022, 0.85))
    this.scene.add(buildStars(900, 1.6, 5, maxR * 0.042, 1.0))

    // ── 大地：一个大圆盘，径向外淡出（合星级背景）──
    const groundR = maxR * 3.4
    const groundY = minY - span * 0.06
    const tex = (() => {
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const ctx = c.getContext('2d')!
      const gr = ctx.createRadialGradient(128, 128, 8, 128, 128, 128)
      gr.addColorStop(0, 'rgba(56,84,140,0.55)')
      gr.addColorStop(0.45, 'rgba(28,46,84,0.30)')
      gr.addColorStop(1, 'rgba(8,12,22,0)')
      ctx.fillStyle = gr
      ctx.fillRect(0, 0, 256, 256)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      return t
    })()
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(groundR, 96),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.y = groundY
    this.scene.add(ground)

    // ── 七个方向的扇形底盘 + 方向文字 ──
    const roots = g.roots
    const slot = (Math.PI * 2) / roots.length
    const yBase = minY - span * 0.012
    const verts: number[] = []
    const cols: number[] = []
    const col = new THREE.Color()
    const pushSector = (
      c: THREE.Color,
      y: number,
      a0: number,
      a1: number,
      r0: number,
      r1: number,
      gain: number,
    ) => {
      const steps = Math.max(2, Math.round(64 * ((a1 - a0) / (Math.PI * 2))))
      for (let i = 0; i < steps; i++) {
        const t0 = a0 + ((a1 - a0) * i) / steps
        const t1 = a0 + ((a1 - a0) * (i + 1)) / steps
        const c0 = Math.cos(t0)
        const s0 = Math.sin(t0)
        const c1 = Math.cos(t1)
        const s1 = Math.sin(t1)
        verts.push(
          c0 * r0, y, s0 * r0, c1 * r0, y, s1 * r0, c1 * r1, y, s1 * r1,
          c0 * r0, y, s0 * r0, c1 * r1, y, s1 * r1, c0 * r1, y, s0 * r1,
        )
        for (let k = 0; k < 6; k++) cols.push(c.r * gain, c.g * gain, c.b * gain)
      }
    }
    // 底盘外半径：取第 1 层节点的最大半径，保证扇形铺到第一圈之外
    let rFirst = 0
    for (let i = 0; i < g.n; i++) {
      if (g.depth[i] !== 1) continue
      const r = Math.hypot(pos[i * 3], pos[i * 3 + 2])
      if (r > rFirst) rFirst = r
    }
    const rIn = maxR * 0.08
    const rOut = Math.max(rFirst * 1.35, maxR * 0.42)
    for (let k = 0; k < roots.length; k++) {
      col.copy(this.baseColor[roots[k]])
      pushSector(col, yBase, k * slot, (k + 1) * slot, rIn, rOut, 0.16)
      // 外沿亮边
      pushSector(col, yBase + 0.4, k * slot + slot * 0.06, (k + 1) * slot - slot * 0.06,
        rOut * 0.985, rOut, 0.5)
    }
    // 方向文字（Sprite，始终面向相机）—— 用领域概括名，不用根节点自己的名字
    for (let k = 0; k < roots.length; k++) {
      const mid = (k + 0.5) * slot
      const label = ROOT_DOMAIN[NODES[roots[k]].id] ?? NODES[roots[k]].name
      const sp = this.makeLabel(label, '#' + this.baseColor[roots[k]].getHexString())
      // 压在底盘上方一点点（而不是升到第 1 层），避免和该层节点重叠
      sp.position.set(Math.cos(mid) * rOut * 0.92, yBase + span * 0.022, Math.sin(mid) * rOut * 0.92)
      const hgt = maxR * 0.085
      sp.scale.set(hgt * (sp.userData.aspect as number), hgt, 1)
      this.scene.add(sp)
    }

    // ── 地面分类环：把图例上的类别投影到大地面上 ──
    // 一道环 = 一个**门类**（图例里的分组），环上按**专业类**的色相画区块，
    // 每个区块只画在「该类节点实际占据的角度」上；门类名压在环带外侧，
    // 专业类名压在各自区块上。环的半径顺序按门类在树里的**平均深度**，
    // 于是地面读起来就是这棵树纵向结构的投影（浅的靠内、深的靠外）。
    const usedGroup = new Set<string>()
    for (let i = 0; i < g.n; i++) usedGroup.add(DISCIPLINES[NODE_DISC[i]]?.group ?? '')
    const groups: string[] = []
    for (const grp of GROUPS) if (usedGroup.has(grp.code)) groups.push(grp.code)
    const groupMeanDepth = (code: string) => {
      let s = 0
      let c = 0
      for (let i = 0; i < g.n; i++) {
        if (DISCIPLINES[NODE_DISC[i]]?.group !== code) continue
        s += g.depth[i]
        c++
      }
      return c ? s / c : 0
    }
    groups.sort((a, b) => groupMeanDepth(a) - groupMeanDepth(b) || (a < b ? -1 : 1))

    const BINS = 360
    const ringR0 = maxR * 0.42
    const ringR1 = maxR * 3.0
    const dr = (ringR1 - ringR0) / Math.max(1, groups.length)
    const bw = dr * 0.66
    for (let gi = 0; gi < groups.length; gi++) {
      const code = groups[gi]
      const r = ringR0 + (gi + 0.5) * dr
      const inGroup: number[] = []
      for (let i = 0; i < g.n; i++) {
        if (DISCIPLINES[NODE_DISC[i]]?.group === code && !inGroup.includes(NODE_DISC[i])) {
          inGroup.push(NODE_DISC[i])
        }
      }
      let gMin = Number.POSITIVE_INFINITY
      let gMax = Number.NEGATIVE_INFINITY
      for (const d of inGroup) {
        const bins = new Uint8Array(BINS)
        for (let i = 0; i < g.n; i++) {
          if (NODE_DISC[i] !== d) continue
          const a = Math.atan2(pos[i * 3 + 2], pos[i * 3])
          let b = Math.floor(((a + Math.PI) / (Math.PI * 2)) * BINS)
          if (b < 0) b += BINS
          if (b >= BINS) b -= BINS
          bins[b] = 1
        }
        col.set(discHex[d] ?? '#8fa6c4')
        let start = -1
        let bestS = -1
        let bestL = 0
        for (let b = 0; b <= BINS; b++) {
          const on = b < BINS && bins[b] === 1
          if (on && start < 0) start = b
          if (!on && start >= 0) {
            const len = b - start
            if (len > bestL) {
              bestL = len
              bestS = start
            }
            const a0 = (start / BINS) * Math.PI * 2 - Math.PI
            const a1 = (b / BINS) * Math.PI * 2 - Math.PI
            pushSector(col, yBase + 0.3, a0, a1, r - bw / 2, r + bw / 2, 0.62)
            gMin = Math.min(gMin, a0)
            gMax = Math.max(gMax, a1)
            start = -1
          }
        }
        // 专业类名压在它自己最宽的那段弧中间
        if (bestS >= 0) {
          const mid = ((bestS + bestL / 2) / BINS) * Math.PI * 2 - Math.PI
          const sp = this.makeLabel(DISCIPLINES[d]?.name ?? String(d), '#' + col.getHexString())
          sp.position.set(Math.cos(mid) * r, yBase + span * 0.008, Math.sin(mid) * r)
          const hgt = Math.max(maxR * 0.019, bw * 0.62)
          sp.scale.set(hgt * (sp.userData.aspect as number), hgt, 1)
          this.scene.add(sp)
        }
      }
      // 门类名：压在环带外侧、该门类占据角度的中间
      if (Number.isFinite(gMin)) {
        const mid = (gMin + gMax) / 2
        const code2 = DISCIPLINES.findIndex(x => x.group === code)
        const label = GROUPS.find(x => x.code === code)?.name ?? code
        const cc = new THREE.Color(discHex[code2] ?? '#8fa6c4')
        const sp = this.makeLabel(label, '#' + cc.getHexString())
        sp.position.set(Math.cos(mid) * (r + bw * 0.95), yBase + span * 0.014, Math.sin(mid) * (r + bw * 0.95))
        const hgt = Math.max(maxR * 0.032, bw * 0.85)
        sp.scale.set(hgt * (sp.userData.aspect as number), hgt, 1)
        this.scene.add(sp)
      }
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
    this.scene.add(
      new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.95,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      ),
    )
  }

  /** 生成一张文字精灵（底盘方向标签用） */
  private makeLabel(text: string, color: string): THREE.Sprite {
    const pad = 12
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')!
    const font = '700 44px "Microsoft YaHei", sans-serif'
    ctx.font = font
    const w = Math.ceil(ctx.measureText(text).width) + pad * 2
    c.width = w
    c.height = 72
    const ctx2 = c.getContext('2d')!
    ctx2.font = font
    ctx2.fillStyle = color
    ctx2.textBaseline = 'middle'
    ctx2.shadowColor = color
    ctx2.shadowBlur = 14
    ctx2.fillText(text, pad, 38)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }))
    sp.userData.aspect = w / 72
    return sp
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
      // 取消选中时保留图例分类高亮
      if (this.discHL >= 0) this.setDiscHighlight(this.discHL)
      else this.applyBase()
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

  /** 底色（无选中、无分类高亮） */
  private applyBase() {
    for (let i = 0; i < this.g.n; i++) this.nodeMesh.setColorAt(i, this.baseColor[i])
    if (this.nodeMesh.instanceColor) this.nodeMesh.instanceColor.needsUpdate = true
  }

  /**
   * 图例分类高亮：按「专业类」点亮——属于该类的节点保持本色并提亮，其余压暗。
   * 底盘扇形同步只留该类所在的那个方向，让「点击图例 → 看它落在哪个区块」一目了然。
   */
  setDiscHighlight(disc: number) {
    this.discHL = disc
    if (disc < 0) {
      this.applyBase()
      return
    }
    for (let i = 0; i < this.g.n; i++) {
      const c = this.tmpColor.copy(this.baseColor[i])
      c.multiplyScalar(NODE_DISC[i] === disc ? 1.7 : 0.07)
      if (c.r > 1) c.r = 1
      if (c.g > 1) c.g = 1
      if (c.b > 1) c.b = 1
      this.nodeMesh.setColorAt(i, c)
    }
    if (this.nodeMesh.instanceColor) this.nodeMesh.instanceColor.needsUpdate = true
  }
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
