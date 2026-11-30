// 渲染：InstancedMesh 节点 + 单个 LineSegments 边。
// 高亮只改颜色缓冲、选中只改两个实例的矩阵 —— 都不重建几何。
// ⚑ 交互/输入的完整设计说明（含平台限制与测试陷阱）见下方「输入与交互」注释块 —— 改输入前必读。
import * as THREE from 'three'
import { MOUSE } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { COURSE_MEMBERS, NODE_DISC, NODE_DISCS, NODES } from './data'
import type { Graph } from './graph'
import { R_COURSE, R_DOWN, R_NONE, R_RELATED, R_SELF, R_UP } from './graph'
import type { LayoutMeta } from './layout'

/**
 * 七个树根的**领域概括名 + 专属颜色**。
 * 名字：根节点本身是「第一课」式的具体知识点（认识数 / 点、线、面 / 物质的特征…），
 *   当方向名太细，所以底盘上改用上一层的领域描述。
 * 颜色：**不能直接用专业类的 DISC_HEX** —— 七个根里有四个（认识数/点、线、面/
 *   物质的特征/生物的基本特征）都落在「理学」同一个色相带里，只有明度微差，
 *   甚至「认识数」与「点、线、面」同属 0701 数学类、颜色**完全相同**。
 *   所以这七个方向用一套独立的、色相均匀错开的调色板。
 */
const ROOT_DOMAIN: Record<string, { name: string; color: string }> = {
  p_num_recognition: { name: '数字', color: '#3b82f6' }, // 蓝
  p_point_line: { name: '几何', color: '#d946ef' }, // 品红
  sci_matter: { name: '物质', color: '#8b5cf6' }, // 紫
  sci_life: { name: '生命', color: '#10b981' }, // 翠绿
  lng_shape_sound: { name: '语言', color: '#eab308' }, // 黄
  ctp_self: { name: '社会', color: '#84cc16' }, // 黄绿
  artp_sense: { name: '艺术', color: '#ef4444' }, // 红
}

const R_BASE = 1.5
const R_SELECTED = 3

// ── 底盘的两组参数（正式 / 开屏），由 introMix 在两者之间插值（见 layoutDeck）──
/** 每个扇区固定的分段数（参数化变形要求顶点数恒定） */
const DECK_STEPS = 24
const DECK_FILL_GAIN = 0.2
const DECK_RIM_GAIN = 0.7
/** 开屏环的内径比例 = 欢迎层 SVG 环（r 42 ± 描边 3.5 ⇒ 38.5 / 45.5）*/
const DECK_INTRO_RIM_IN = 38.5 / 45.5
/** 开屏环的外沿增益：× DECK_ON_GAIN × 材质 0.95 ≈ 1 ⇒ 加法混合后就是 SVG 里的原色 */
const DECK_INTRO_RIM_GAIN = 0.78
/** 开屏机位的极角（rad）：不能正好 0（lookAt 退化），极小值 ⇒ 视觉上就是正俯视 */
const INTRO_POLAR = 0.002
/** 开屏星空亮度（交接后淡入到这里；进场时再升到 1） */
export const INTRO_STARS = 0.45

// ── 默认取景（实现在 frameCamera）──
// 唯一判据：**所有节点都在画面内**（没有任何节点投影出界）。
// ★ 0.75 = 内容只占自由带的 ~3/4（用户要求"目标基本上在画面的 0.7~0.8 范围内显示，
//   不能放得太大"）；留出的余量也正好给"画面平移比侧栏慢半拍"当安全边。
const FIT_NODE_MAX = 0.75
/**
 * 聚焦（点课程 / 学科）时的画幅：比全览再小一档。
 * 用户反馈"点课程或学科时自动算出来的内容在画面中占比太大"→ 相机站得更远、内容显得更小，
 * 大约 1.5 倍 → 画幅目标 = 0.75 / 1.5 = 0.5（内容只占自由带一半）。
 * ⚠ 全览（frameCamera）仍用 FIT_NODE_MAX，两者不要混。
 */
const FOCUS_FIT_MAX = FIT_NODE_MAX / 1.5
/** 聚焦时"这簇内容有没有明显长轴"的阀值：水平面内 主/次 特征值比小于它就不转方位角 */
const FOCUS_ISOTROPY = 1.35
/**
 * ★ 每次聚焦给方位角 / 俯角加的**随机微扰**（弧度）。
 *   有些目标（单个知识点、或各向同性的一簇）算出来的方向与当前机位**一模一样** →
 *   切换时角度永远不动、只有距离在变，看着很"死"。所以每次聚焦都加一点随机偏角，
 *   让画面顺带缓慢地转一点点（走的是同一条缓入缓出，所以是"缓慢的角度变化"）。
 *   幅度：±16° / ±5°（用户看过第一版 ±8° / ±2.5° 后说"不太明显，提升一档到两倍"）。
 */
const FOCUS_JITTER_AZIM = (16 * Math.PI) / 180
const FOCUS_JITTER_ELEV = (5 * Math.PI) / 180
// ── 镜头缓动（"变换时间要比侧栏转换更慢"：侧栏 --slide 是 .34s）──
// ★ 用户要求"整个缓动动画更缓慢一些"：0.8 / 0.9 → 1.2 / 1.4
/** 秒：画面平移（setViewOffset 那条路）的缓入缓出时长 */
const PAN_DUR = 1.2
/** 秒：镜头聚焦（target + 机位 + 朝向）的缓入缓出时长 */
const MOVE_DUR = 1.4
/**
 * 标准视角：方位角 36°（沿用原来的构图）、俯角 11°。
 * 原来那个 (0.55, 0.37, 0.73) 相当于 ~22° 俯角，用户嫌"俯角太大"→ 要求"看得更平、
 * 摄像机更接近地面"。
 */
const CAM_AZIM = (36 * Math.PI) / 180
const CAM_ELEV = (11 * Math.PI) / 180
// ── 星辰模式（点顶部星芒）──
/**
 * ★ 星辰机位三件套（用户要求："摄像机上升 / 与 target 距离变小 / 视角向上看（平视偏上）"）：
 *   进入时把 rig 整体放到
 *     · target 沿 +Y 抬 **解出来的** 最低抬升量（见 solveStarRise）+ 一段 STAR_CLIMB 富余
 *       —— 前者保证整棵树完全出画，后者把这个上升动作做大（用户要求"大幅上升"）
 *     · 相机退到**固定的** STAR_DIST 世界单位（**距离变小 = 拉近**）
 *       用户明确：不是"原距离的几成"，就是个固定的、比较近的值，≈100
 *     · STAR_ELEV 取**负值** → 相机落在 target 下方 → 视线朝上（平视偏上）
 *   三件事同时动，画面里只剩星野 —— "向上穿梭"的观感就在这。
 *   ★ 退出同一条缓动反向跑回 `starHome`（进之前记下的机位），所以是**逐项复原**，不是近似。
 */
/** 星辰模式下相机与 target 的**固定**距离（世界单位；越近越有"钻进星野"的感觉） */
const STAR_DIST = 100
const STAR_ELEV = (-7 * Math.PI) / 180
/** 抬升量求解的余量（NDC；1.0 = 画面边缘，0.05 ≈ 1.3°）：让树不仅出画，还离下边缘有余量 */
const STAR_MARGIN = 0.05
/**
 * ★ 在"解出来的最低抬升"之上**再多抬这么多**（单位 = 全览距离 frameDist）。
 *   为什么用 frameDist（而不是固定世界单位）：整棵树的大小≈frameDist，用它的比例
 *   表达"抬多远"，才能让不同窗口/数据下的**观感一致**。
 *   为什么要有它：最低抬升只解决"看不见树"，而相机 Y = target Y − sin(7°)×100，
 *   抬 200 时相机只升 100 多 —— 动势太小。加上 0.55×frameDist 后上升幅度≈4 倍，
 *   近处的星点会明显向下奔流（星点是固定像素大小，所以"上升"主要靠这层视差）。
 *   上限：星壳半径到 maxR×11（≈ 2000+），0.55×frameDist 时相机只到几百，稳稳在壳内。
 */
const STAR_CLIMB = 0.55
/** 秒：进 / 出星辰模式的缓动时长（抬高后运动量变大，时长相应放长，否则太急） */
const STAR_DUR = 3
const STAR_BACK_DUR = 1.8
/** 星野在星辰模式里放大多少（0.18 = 18%，"略微加一点"） */
const STAR_BOOST = 0.18
/** 缓入缓出（三次）。侧栏那套 cubic-bezier(.33,1,.68,1) 起步太急，镜头要更柔和 */
function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

// 边的方向渐变：父端（前序）冷色 → 子端（延伸）暖色
const DIR_PARENT = [0.34, 0.56, 0.98]
const DIR_CHILD = [0.98, 0.72, 0.32]

// 选中着色：**色相永远是学科色**。
// 按用户要求：前置 / 下游 / 同课程 **一律保留本学科本色**（不再"越白越亮"），
// 区分方向靠边的冷→暖渐变与 tooltip 徽标；只有"关联"类边还留一点白以资辨识。
const WHITE = new THREE.Color('#ffffff')
const NONE_DIM = 0.09 // 未点亮：同一色相压暗
const RELATED_WHITE = 0.5
const RELATED_BRIGHT = 0.85
// 图例分类高亮时：不属于该类的边 → 中性灰（"应只标注相关的线条"）
const EDGE_GREY = 0.22
// 底盘未点亮的扇形 → 中性灰（"否则保持灰色"）
const DECK_OFF = new THREE.Color(0.42, 0.46, 0.54)
// 参与度渐变：w=0 → 灰且很暗（DECK_GREY_GAIN）；w=1 → 本色满亮（DECK_ON_GAIN）。
// ★★ 为什么灰要用 0.06 这么小：扇区是**线性**色值经 sRGB 传递函数输出到屏幕的，
//   暗部被大幅抬高、亮部被压缩 → 线性差 4 倍在屏幕上只剩 ~1.5 倍。
//   实测（只画底盘、黑底、9×9 均值，显示亮度 0~255）：
//     G=0.18 → 灰 35 / w0.1 42 / w0.9 65 / w1 68  ← 灰与"弱参与"几乎一样亮，看不出占比
//     G=0.35 → 灰 47 / w0.1 55 / w0.9 76 / w1 79  ← 更看不出（用户反馈的就是这个）
//     G=0.06 → 灰 17 / w0.1 32 / w0.3 38 / w0.5 48 / w0.9 65 / w1 68  ← 三档分明
//   （上表 w1 那档是 ON=1.45 时的值；ON 调到 1.35 后满亮再乘 0.93 线性
//     → 显示亮度约 68 → 66，约 -3%，用户要的"略微降一点"）
const DECK_GREY_GAIN = 0.06
// 默认态（所有 w=1）就是这个增益 → 它就是"底盘整体亮不亮"的旋钮
// 2026-10-04 迭代：1.45 → 1.35（"降 0.1"）→ 1.2（与节点拉齐）→ **1.0**（用户定：基数 1.0）
const DECK_ON_GAIN = 1
// 参与度 ≥ 25% 才完全是纯本色；更低则从灰向本色插值（饱和度也是可读的比例通道）
const DECK_HUE_AT = 0.25

// ── 透明度模型 ──────────────────────────────────────────────────────────
// 目标：默认状态整体半透明（避免视觉过于繁茂）；高亮时相关部分不透明、无关部分更透明。
// ⚠ 节点与边**都不写深度**（depthWrite:false），靠「边缘稀疏 → 通透 / 中心密集 → 多次混合
//   自然堆成实心」得到有体积感的云，同时彻底避开 InstancedMesh 无法逐实例排序的问题。
//   代价：没有硬遮挡，所以把无关部分的 alpha 压得很低，避免它给高亮部分“蒙灰”。
//   绘制顺序用 renderOrder 固定：边(0) → 节点(1) → 方向文字(2)。
const A_NODE_BASE = 1 // 默认状态的节点：完全不透明
const A_EDGE_BASE = 0.4 // 默认状态的边（内部连线只当一层薄雾，但不等于看不见）
const A_NODE_SELF = 1 // 选中：完全不透明
const A_NODE_LIT = 0.98 // 前置 / 同课程 / 同类
// 下游：比前置明显更透（0.85 实测用户看不出区别）+ 略微偏白，用来区分「它依赖你」和「你依赖它」
const A_NODE_DOWN = 0.7
const DOWN_WHITE = 0.3
const A_NODE_RELATED = 0.8
// 无关的节点：**不能压到看不见**（0.08 实测"直接消失"，用户要求仍能看到）。
// 定格在 0.2 —— 明显退到后面，但依旧看得见个体。
const A_NODE_DIM = 0.2
const A_EDGE_LIT = 1
/**
 * ★ 深度预写通道的"实心"门槛：实例 alpha ≥ 它才算实心、才写深度。
 *   高亮态的所有角色 alpha 都是 0.7~1（SELF/LIT/DOWN/RELATED），无关节点是 0.2，
 *   所以 0.5 恰好把"高亮出来的"与"压暗的"分开（见 nodeSolid 的说明）。
 */
const DEPTH_SOLID_MIN = 0.5
// ═════════════════════════════════════════════════════════════════════════════
//  输入与交互 —— **改这一块之前请先读完整块**（后续可能由其他 AI 重构）
// ═════════════════════════════════════════════════════════════════════════════
//
// 一、映射总表（只有这四件事）
//   滚轮            → 缩放      0.0005/px，一格 ≈100px = 5%
//   Shift + 滚轮    → 平移      想平移就按住 Shift（或启动时带 ?wheel=pan）
//   左键拖          → 旋转      OrbitControls.mouseButtons.LEFT  = ROTATE
//   右键拖          → 平移      OrbitControls.mouseButtons.RIGHT = PAN
//   双指捏合        → 缩放      Chrome 给捏合事件补 ctrlKey（触摸屏捏合走 pointer）
//
// 二、★ 为什么**不再按设备判断**（2026-11 改定，别改回去）
//   曾经用「|wheelDelta| / |delta| > 1.05 = 真滚轮，否则当滑动」来把滚动分成缩放/平移。
//   那条判据对**无极滚轮（平滑滚轮）、精密滚轮、触控板、Magic Mouse** 都给比值 ≈ 1.0，
//   于是它们全部被判成「滑动」→ 滚一下画面**上下平移**。用户侧看到的就是“滚轮不能缩放”。
//   而“滚动变成上下移动”是最不可接受的状态：它看起来像页面出 bug，且用户无从自救。
//   ⇒ 现在**一律缩放**（判据不存在，就不会误判）；平移只留两条显式通道：
//       Shift + 滚轮、右键拖、或 `?wheel=pan`（全局改成滚轮平移）。
//
// 三、平台事实（已实测，别再试图"找出设备字段"）
//   · `WheelEvent` 的全部 56 个可见属性里**没有任何设备/来源字段**；唯一沾边的
//     `sourceCapabilities` 在鼠标与触控板两条路径上**都是 null**。
//   · 触控板在 Windows 上不向页面发 pointer/touch 事件（系统把它当"鼠标 + 滚轮"），
//     所以连 `pointerType` 也用不上。
//   · Windows 把触控板双指拖动**模拟成滚轮**，且**一次手势只报一个主轴**（起手锁轴）：
//     竖滑起手后再横滑，横向分量在驱动层就丢了 —— 平台限制，JS 无解，只能抬手重起
//     （起手就是斜的则两轴都能出现，已实测）。
//     ⇒ 别为"竖滑中途转横滑"写补偿逻辑 —— 数据根本拿不到。
//
// 四、触摸屏（pointer 事件，与 wheel 无关）
//   · 单指旋转：交给 OrbitControls（TOUCH.ONE = ROTATE）。
//   · 双指：**全部由我们自己处理**（落下时临时把 controls.enablePan 关掉，避开它自带 TOUCH.TWO）：
//       间距变化        → 捏合缩放
//       重心竖直拖动    → 拖拽缩放（手指向上 = 放大）
//       重心水平拖动    → 平移
//     竖直方向只做缩放，不会再“一边缩放一边上下跑”。
//   · 双击：放大一档；已在近景（≤ 全览距离的一半）则回全览 —— 可逆循环。
//   · 触摸没有 hover：main.ts 里 `pointerType !== 'mouse'` 时不弹 tooltip。
//   · 页面滚动/双击放大 由 OrbitControls 设的 `touch-action: none` 挡住。
//   · ⚠ 测试陷阱：合成 `PointerEvent` 的 pointerId 不是"活动指针"，OrbitControls 的
//     `onPointerDown` 里 `setPointerCapture` 会抛 NotFoundError 并**中断它的手势状态机**
//     —— 表现为"双指平移不工作"的假故障。复现真机条件：测试前把
//     `canvas.setPointerCapture = () => {}` / `releasePointerCapture = () => {}` 置空
//     （pointerId = 1 恰好是鼠标的活动指针，不会抛；真机触摸是真实 pointerId，也不会）。
//
// 五、已知失效场景与兜底
//   · 曾经的两类误判（无极/平滑滚轮、Magic Mouse/触控板被当滑动）**已随设备判定一起删除**。
//   · 现在只剩一种"非默认"：启动时带 `?wheel=pan`（把滚轮全局改成平移），
//     或运行时 `__tree.view.wheelMode = 'pan'` —— 只给刻意要这种手感的场合用。
//
// 六、改完之后怎么验证（不要靠肉眼）
//   · 缩放：读 `camera.position.distanceTo(controls.target)` 的比值（期望 0.9500 / 0.9800 / 0.5000 …）
//   · 平移：取一个世界固定点投影成 NDC，位移应为 ±2Δ/H（x 轴再除以画幅比），
//     并且要等 `zoomTarget === 0 && panPending ≈ 0` 再读数（阈值太松只会量到"部分位移"）
//   · 设备判据：真值取「wheelDelta 是 120 的整数倍 = 整数档位 = 真滚轮」这一独立事实
//     （别用被测函数自己当下真值）
// ═════════════════════════════════════════════════════════════════════════════

// ── 缩放灵敏度（每屏幕像素的百分比，线性）──
const ZOOM_PER_PX_MOUSE = 0.0005 // 滚轮缩放：100px → 5%
const ZOOM_PER_PX_CTRL = 0.0002 // Ctrl+滚轮 / 捏合里的"一整格"：100px → 2%
const ZOOM_PER_PX_PAD = 0.004 // 捏合小步长：5px → 2%
const CTRL_NOTCH_PX = 80 // 上面两档只看步长：|Δy| ≥ 它 = 一整格
/** 触屏双指竖直拖拽的缩放灵敏度：向上拖 100px 约放大到 1/0.7 ≈ 1.43 倍 */
const ZOOM_PER_PX_TOUCH = 0.003
/** 双击放大一档的倍率（距离 ×它，< 1 = 靠近）：0.55 ≈ 放大 1.8 倍 */
const DOUBLE_TAP_ZOOM = 0.55
// 平移阻尼：与 OrbitControls 的 dampingFactor 共用同一个值
const PAN_DAMP = 0.08
// 无关的线：同为默认线的约 60%，看得出"退到后面"，又不会断成一片黑
const A_EDGE_DIM = 0.24
/**
 * 单点聚焦时的"近景倍率"：画幅判定需要至少两个点才能解，
 * 只有一个知识点时改用"当前距离 × 它"（越小越近）。
 */
const FOCUS_SINGLE_FACTOR = 0.35

/**
 * ── 空闲自动表演（用户要求：超过一段时间没动过 3D 视角就自动取景 + 缓慢自转）──
 *   · IDLE_MS       无手动操作多久后触发（用户要求 10s → 缩短到 5s）；
 *   · ORBIT_SPEED   OrbitControls 的 autoRotateSpeed（它按 `2π/60 × speed` rad/s 转，
 *                   0.6 ≈ 3.6°/s ≈ 一圈 100s —— 很慢，只当展示）。
 * 触发时**只在用户动过镜头之后**才重新取景：如果上一次聚焦/全览的机位还在，
 * 就不再缩一次（用户要求"已经缩放到焦点对象则不再缩放"）。
 * ⚠ 首屏**不等这 5 秒**：构造函数把 lastInput 假装成 IDLE_MS 之前，第一帧就开始淡入自转。
 */
const IDLE_MS = 5000
const ORBIT_SPEED = 0.6
/**
 * ★ 大地圆盘的「地平线淡出」阈值（正弦值的上下界，见 updateGroundFade）。
 *   sinEle = 相机高出地平面的高度 / 相机到盘心的距离 —— 它在 0 时就等于“相机正趴在地平线上”。
 *   ⚠ 别把 HI 设大：默认机位本身就很矮（俯角只有 ~10°，sin ≈ 0.18），
 *     阈值一高，正常视角下那片地面就一直是半透明的。
 */
const GROUND_FADE_HI = 0.12 // 高于它：完全不透明
const GROUND_FADE_LO = 0.02 // 低于它（含镜头钻到地下）：完全透明
/**
 * 自转的"油门"渐变时长（秒）。
 * ⚠ 为什么需要它：自转是**恒角速度**，而聚焦/全览是**缓入缓出**（首尾速度为 0）。
 *   两者直接接在一起，速度是阶跃的 —— 缓动刚停就立刻 3.6°/s 开转，看着就是一下抖。
 *   所以缓动期间把油门归零，缓动**结束后**再用 easeInOut 把转速从 0 推到满（首尾速度都是 0）。
 */
const ORBIT_RAMP = 1.8

/** 滚轮映射：默认 zoom（**一律缩放**）；pan 只给刻意要“滚动平移”的场合（`?wheel=pan`） */
export type WheelMode = 'zoom' | 'pan'

/** 高亮互斥：none = 全局默认；disc / course / set / node 各自按 id（或集合）高亮 */
export type ViewMode = 'none' | 'disc' | 'course' | 'set' | 'node'

export class View {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly controls: OrbitControls

  /** 滚轮缩放的**目标距离**（>0 表示还有待收敛的缩放）；见 applyDampedZoom */
  private zoomTarget = 0
  private readonly tmpDir = new THREE.Vector3()
  private readonly tmpUp = new THREE.Vector3()
  /** 待平移量（世界单位）：滚轮/双指滑动与 Shift+拖 都累加到它，每帧阻尼消耗 */
  private readonly panPending = new THREE.Vector3()
  /** 滚轮映射：默认 zoom（一律缩放）；`?wheel=pan` 或 `__tree.view.wheelMode=` 可改成平移 */
  private wheelMode: WheelMode = 'zoom'
  /** 触摸屏触点：pointerId → 最新位置（捏合缩放 / 双指拖拽缩放平移都用它） */
  private readonly touchPts = new Map<number, { x: number; y: number }>()
  /** 上一次测到的两指间距（0 = 不足两指） */
  private pinchPrev = 0
  /** 上一次两指重心的位置（双指拖拽用：竖直分量→缩放、水平分量→平移） */
  private readonly centroidPrev = { x: 0, y: 0 }
  /**
   * 侧栏感知的取景锚点（见 setFrameAnchor）：
   *   offsetX/Y = "视觉中心"相对画布中心的偏移（CSS 像素，正 = 右 / 下）
   *   spanW/H   = 未被侧栏遮住的那条自由带的尺寸（CSS 像素）
   * 取景（frameCamera / focusOn）会把这四条算进"内容是否装得下"的判定，
   * 渲染则用 offset 做 setViewOffset（**平移画面**，不是动相机）。
   */
  private anchor = { offsetX: 0, offsetY: 0, spanW: 0, spanH: 0 }
  /** 已经写进相机投影矩阵的那个偏移（整数像素；与实际不一致时才重写投影） */
  private appliedShift = { x: 0, y: 0 }
  /** 实际平移量（**连续值**，写进投影前才取整）—— 由 applyPan 缓动逼近 anchor */
  private panNow = { x: 0, y: 0 }
  /** 平移缓动段：起点值 / 起点时间 / 目标值 */
  private panAnim = { t0: 0, fromX: 0, fromY: 0, toX: 0, toY: 0 }
  /** 当前这一段平移用的时长（秒）。默认 PAN_DUR 1.2s */
  private panDur = PAN_DUR
  /**
   * ★ 下一段平移要用的时长（由 setStars 预置，段一开始就消耗掉并复位回 PAN_DUR）。
   *   为什么需要它：星辰模式里侧栏折叠（.52s）与镜头上升（3s）是两个数量级的动作，
   *   而画面平移是被折叠“推”出来的 —— 若仍用 1.2s，它会比镜头早 1.8s 跑完，
   *   视觉上就是“先横着顿一下，再继续往上”（用户报的）。
   *   置成与镜头同一段时长 + 同一个 easeInOut ⇒ 两者是**同一条曲线**（位移比例全程相等），
   *   顿挫从原理上消失。用完即复位，不会干扰后续普通的侧栏折叠。
   */
  private panNextDur = PAN_DUR
  private panDone = true
  private panStarted = false
  /**
   * 镜头缓动（focusOn / reframe(false) 登记；每帧按缓入缓出推进，用户一动就取消）。
   * 只动 **target / 机位**（绕 target 转的方位 + 距离）：
   *   ★ 绝不碰 `camera.fov` —— 焦段恒定（用户明确要求"只去改目标点和摄像机的位置"）；
   *   ★ 不用"每帧乘个系数逼近"的指数阻尼：那个"快起快落"，而要求是**缓入缓出**，
   *     所以按固定时长 MOVE_DUR 做时间插值；中途再点会从当前机位重开一段。
   */
  private move: {
    t0: number
    fromT: THREE.Vector3
    toT: THREE.Vector3
    fromDir: THREE.Vector3
    toDir: THREE.Vector3
    fromD: number
    toD: number
    /** 这趟要框住的点（x,y,z 平铺）；锚点停稳后按最终自由带重算 toD 要用（见 applyMove） */
    pts: readonly number[] | null
    /** 重算时的画幅目标（聚焦 = FOCUS_FIT_MAX，全览 = FIT_NODE_MAX） */
    maxTarget: number
    /** 这趟的缓动时长（秒）：聚焦 = MOVE_DUR，星辰模式进/出 = STAR_DUR / STAR_BACK_DUR */
    dur: number
    /** 登记时的自由带标识（变了说明侧栏还在动） */
    bandKey: number
  } | null = null
  /** 方向插值用的临时向量（不和 tmpDir / tmpFit 抢） */
  private readonly tmpA = new THREE.Vector3()
  private readonly tmpB = new THREE.Vector3()
  private readonly tmpC = new THREE.Vector3()
  /** 旋转轴临时量（只 slerpDir 用 —— 别和输出向量用同一个，会自己覆盖自己） */
  private readonly tmpAxis = new THREE.Vector3()
  /** 上一帧的自由带标识（用来判断锚点是否已经停稳，见 applyMove） */
  private lastBandKey = -1
  /** 两层星野（星辰模式会把它们略微放大一点，见 applyStarBoost） */
  private readonly starLayers: { pts: THREE.Points; baseSize: number }[] = []
  /** 地面圆盘的半径与高度（星辰模式解"要多高才看不见树"要用，见 solveStarRise） */
  private groundR = 0
  private groundY = 0
  /** 大地圆盘当前的地平线淡出系数 0..1（每帧由 updateGroundFade 写） */
  private groundFade = 1
  /** 底盘外沿半径 / 内径 / 高度 / 第 0 扇区起始角（buildDecor 写入） */
  private deckR = 0
  private deckRIn = 0
  private deckY = 0
  private deckA0 = 0
  /** 底盘顶点的身份：每顶点 4 个数 [扇区 k, 0扇面/1外沿, 角向分数 0..1, 0内/1外] */
  private readonly deckVert: number[] = []
  private groundMat: THREE.MeshBasicMaterial | null = null

  // ── 开屏（欢迎层）──────────────────────────────────────────────────────
  /** 0 = 开屏（只有一枚七色细环），1 = 正式场景；底盘形状与其余元素的显隐都由它决定 */
  private introMix = 1
  /** 星空亮度系数（开屏 0 → 交接后 INTRO_STARS → 进场 1） */
  private introStars = 1
  /** 开屏中：相机钉在俯视机位，不自转、不响应缩放 */
  private introOn = false
  /** 开屏机位（beginIntro 时记下的环外沿像素半径，resize 时重摆用） */
  private introPx = 0
  /** introMix / introStars 的补间 */
  private introTween: { t0: number; dur: number; m0: number; m1: number; s0: number; s1: number } | null = null
  /** 进场镜头：在球坐标里插值（方位角走最短弧），见 applyIntroMove */
  private introMove: {
    t0: number
    dur: number
    fromT: THREE.Vector3
    toT: THREE.Vector3
    az0: number
    az1: number
    el0: number
    el1: number
    d0: number
    d1: number
  } | null = null

  // ── 空闲自动表演（见 tickIdle）───────────────────────────────────────
  /** 最近一次**手动**操作镜头的时间戳（ms）。任何拖拽/平移/缩放都会刷新它 */
  private lastInput = 0
  /** 上次程序化取景之后，用户是否亲手动过镜头（只有动过才值得再取一次景） */
  private dirty = false
  /**
   * ★ 用户是否**亲自定过画幅**（滚轮 / 双指缩放 / 平移）。
   *   dirty 只回答"机位还是不是程序给的那个"，它**分不清**两种动手：
   *     · 拖拽旋转 → 构图可能歪了，空闲时该重新取景；
   *     · 滚轮缩放 / 平移 → 用户明确选定了画幅，空闲时**不能**把它抹掉。
   *   所以另立一个标记，只由 zoomBy / panByPixels 置位，由程序化取景
   *   （startMove=聚焦/星辰、reframe/refit=全览）清零。
   *   症状背景：以前滚轮缩进去，停 5 秒就被空闲自动取景弹回全览，看着像"滚轮不管用"。
   */
  private userFramed = false
  /**
   * 应用"想让你看的东西"：focusOn 记下来，reframe 清空。
   * 空闲自动取景要复现同一件事，所以必须记住参数（set 模式还要 members）。
   */
  private intent: { mode: ViewMode; id: number; members: readonly number[] | null } | null = null
  /** 是否正在缓慢自转（= 空闲表演中） */
  private orbitOn = false
  /**
   * 自转的"油门"（0..1）。
   *   · 缓动进行中 / 星辰模式 / 已被用户打断 → 直接归 0（此时自转本来就被 applyMove 覆盖，看不见）；
   *   · 缓动结束后从 0 用 easeInOut 升到 1（ORBIT_RAMP 秒），避免"缓动一停就匀速转"的硬接。
   */
  private orbitRamp = 0
  /**
   * 是否在星辰模式里。
   * ⚠ 不能用 `starHome !== null` 代它：退出星辰只是跑回 starHome，**不清** starHome
   *   （否则 reframe 那种绝对机位就没得回），拿它当判据会让空闲表演退出后再也不触发。
   */
  private starOn = false
  /** 渲染循环的上一帧时间戳（自动自转按真实 delta 推进，掉帧也不会变速） */
  private frameAt = 0
  /**
   * 星辰模式：
   *   · `starHome` = 进入前记下的机位（target / 方向 / 距离），退出时**逐项**跑回去；
   *   · `starBoost` = 星野放大进度 0~1（只影响两层 Points 的 size，不动相机）；
   *   · 机位变化本身走 `startMove`（同一条缓入缓出 / 同样的方向插值），这里只管星野。
   */
  private starHome: { target: THREE.Vector3; dir: THREE.Vector3; dist: number } | null = null
  private starBoost = 0
  private starAnim = { t0: 0, dur: 0, from: 0, to: 0 }
  /** fitDistance 里的临时向量（每帧可能调，避免反复分配） */
  private readonly tmpFit = new THREE.Vector3()
  /**
   * 全览距离（frameCamera 算出来的那个）。单点聚焦的倍率以**它**为基准 ——
   * 若以"当前距离"为基准，连点几个知识点就会越缩越近、最后贴到脸上。
   */
  private frameDist = 0
  /** 节点材质：需要在默认态临时打开 depthWrite（见 setView 里的说明） */
  private nodeMat!: THREE.MeshLambertMaterial
  /** 边材质：同上 */
  private lineMat!: THREE.LineBasicMaterial
  private nodeMesh: THREE.InstancedMesh
  /** 高亮态的节点深度预写（与 nodeMesh 共用几何与 instanceMatrix；见构造函数里的说明） */
  private nodeSolid!: THREE.InstancedMesh
  /** 逐实例透明度（InstancedMesh 的 instanceColor 只有 RGB，透明度得另加属性） */
  private nodeAlpha!: THREE.InstancedBufferAttribute
  private lineColor: THREE.BufferAttribute
  private readonly g: Graph
  private readonly pos: Float32Array
  private readonly meta: LayoutMeta
  private readonly baseColor: THREE.Color[]
  private readonly edgeBase: Float32Array // 每条边的基础亮度（树边 1 / 非树 0.5）
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointer = new THREE.Vector2()
  private readonly m4 = new THREE.Matrix4()
  private readonly tmpColor = new THREE.Color()
  private selected = -1
  /** ★ 唯一的视图状态：三种高亮互斥，同时只有一个生效 */
  private mode: ViewMode = 'none'
  private modeId = -1
  /** 当前 roles（仅 mode='node' 有值）；applyEdges 与卡片计数都用它 */
  private curRoles: Uint8Array | null = null
  /** 当前课程 / 自定义集合的成员（mode='course' 或 'set'）；applyEdges 判边用 */
  private courseSet: Set<number> | null = null
  /** 每个节点当前是否「被点亮」——同时也正是**可交互集合** */
  private lit: Uint8Array = new Uint8Array(0)

  // ── 底盘（七个根方向）──
  /** 扇形顺序 = 角向顺序；deckRoots[k] 对应第 k 个扇区 */
  private deckRoots: number[] = []
  /** 七个方向的**颜色**，顺序 = 底盘扇区顺序（即角向顺序）；给 UI（侧栏 Logo 字母）用 */
  readonly deckHex: string[] = []
  /** 节点 → 属于哪个根（deckRoots 的下标）；-1 = 未归属 */
  private rootOf!: Int32Array
  /** 节点 → 若本身是根，则是它的扇区下标；否则 -1 */
  private rootSlotOf!: Int32Array
  /** rootHasDisc[k][di] = 第 k 个根的子树里是否含专业类 di */
  private rootHasDisc: Uint8Array[] = []
  /** rootDiscCount[k][di] = 第 k 个根的子树里专业类 di 的参与量（算参与度用，见 buildDiscIndex） */
  private rootDiscCount: Uint32Array[] = []
  /** discMask[di][i] = 节点 i 是否属于专业类 di（**全部 disciplines**，不只 disciplines[0]） */
  private discMask: Uint8Array[] = []
  /**
   * ★ closureRoots[i * NR + k] = 「{节点 i} ∪ 它的**全部前置**」里属于第 k 个方向的节点数
   *   （集合语义，每个祖先只算 1 票）。三种选择的底盘权重都从它求和得到，见 weightsOf。
   */
  private closureRoots: Uint16Array = new Uint16Array(0)
  private sectorMesh: THREE.Mesh | null = null
  private readonly rootLabels: THREE.Sprite[] = []
  /** 每个顶点所属的扇区下标 / 该顶点的基础增益 */
  private readonly secOf: number[] = []
  private readonly secGain: number[] = []
  /** 每个扇区的本色 */
  private readonly deckColor: THREE.Color[] = []
  /** 各根方向的**参与度** 0~1（长度 = 根数）；null = 全亮 */
  private deckWeights: number[] | null = null
  /** 专业类总数（rootHasDisc / rootDiscCount 的列数） */
  private discCount = 0
  /** 算扇区颜色用的临时色（不要和 tmpColor 混用） */
  private readonly tmpC2 = new THREE.Color()

  constructor(
    container: HTMLElement,
    g: Graph,
    pos: Float32Array,
    discHex: string[],
    meta: LayoutMeta,
  ) {
    this.g = g
    this.pos = pos
    this.meta = meta
    const n = g.n
    const w = container.clientWidth || window.innerWidth
    const h = container.clientHeight || window.innerHeight
    this.discCount = discHex.length
    // 滚轮映射的开关：只给“刻意要滚动平移”的场合（?wheel=pan）；默认就是 zoom
    const wq = new URLSearchParams(location.search).get('wheel')
    if (wq === 'pan') this.wheelMode = 'pan'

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
    // ★ OrbitControls 只给**旋转/平移**做了阻尼（`_spherical.theta += delta * dampingFactor`
    //   / `target.addScaledVector(panOffset, dampingFactor)`），滚轮缩放是
    //   `radius *= scale` **立即生效**的。所以关掉它自带的缩放，自己接滚轮做同系数阻尼。
    //   （触控板双指/捏合在 Chrome 里也走 wheel 事件，照样有缓动；
    //     触摸屏两指捏合失去了缩放 → 由 pointer 手势自己补，见 onGestureDown）
    this.controls.enableZoom = false
    // ★ 鼠标映射（改行为只看这一行）：左键 = 旋转、右键 = 平移（也就是 OrbitControls 的
    //   默认值，写出来是为了自文档）。中键的 DOLLY 被 enableZoom=false 关掉，不再用。
    this.controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }
    // ★ 任何手动操作（旋转 / 平移 / 滚轮 / 触屏手势）都立即放弃程序化聚焦 ——
    //   镜头缓动只是"帮你一眼看过去"，用户一动就无条件让位。
    //   同时把"空闲自动展示"的计时归零（见 tickIdle）。
    this.controls.addEventListener('start', () => {
      this.cancelFocus()
      this.onUserInput()
    })
    // 缓慢自转由 OrbitControls 自己转（它只在 state === NONE 时生效，不会和拖拽打架）
    this.controls.autoRotateSpeed = ORBIT_SPEED
    // ★ 首屏不等空闲计时：把“上次手动操作”假装成 IDLE_MS 之前，第一帧就开始自转
    //   （转速仍由 stepOrbit 的油门淡入，所以是“立刻开始、缓缓均匀”而不是一上来就满速）
    this.lastInput = performance.now() - IDLE_MS
    const el = this.renderer.domElement
    el.addEventListener('wheel', e => this.onWheel(e), { passive: false })
    // 触摸屏：单指旋转 / 双指拖动平移由 OrbitControls 负责，这里只补两指**捏合缩放**
    el.addEventListener('pointerdown', e => this.onGestureDown(e))
    el.addEventListener('pointermove', e => this.onGestureMove(e))
    for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
      el.addEventListener(t, e => this.onGestureUp(e))
    }

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.1))
    const key = new THREE.DirectionalLight(0xffffff, 1.4)
    key.position.set(60, 160, 120)
    this.scene.add(key)
    const rim = new THREE.DirectionalLight(0x88aaff, 0.6)
    rim.position.set(-80, -40, -100)
    this.scene.add(rim)

    // ── 节点 ──
    this.baseColor = new Array(n)
    this.lit = new Uint8Array(n).fill(1) // 默认全部可交互
    for (let i = 0; i < n; i++) {
      this.baseColor[i] = new THREE.Color(discHex[NODE_DISC[i]] ?? '#8fa6c4')
    }
    const nodeMat = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false })
    this.nodeMat = nodeMat
    // 初始 = 全局默认态（全亮）→ 与 setView('none') 保持一致；之后由 setView 接管
    nodeMat.depthWrite = true
    // 逐实例 alpha：MeshLambertMaterial 不认实例 alpha，补一处着色器注入
    nodeMat.onBeforeCompile = shader => {
      shader.vertexShader =
        'attribute float aAlpha;\nvarying float vAlpha;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAlpha = aAlpha;')
      shader.fragmentShader =
        'varying float vAlpha;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n  diffuseColor.a *= vAlpha;',
        )
    }
    this.nodeMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(R_BASE, 0), nodeMat, n)
    this.nodeAlpha = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(A_NODE_BASE), 1)
    this.nodeMesh.geometry.setAttribute('aAlpha', this.nodeAlpha)
    for (let i = 0; i < n; i++) {
      this.m4.makeTranslation(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
      this.nodeMesh.setMatrixAt(i, this.m4)
      this.nodeMesh.setColorAt(i, this.baseColor[i])
    }
    this.nodeMesh.instanceMatrix.needsUpdate = true
    if (this.nodeMesh.instanceColor) this.nodeMesh.instanceColor.needsUpdate = true
    this.nodeMesh.renderOrder = 1 // 先画边、再画节点（固定顺序，不依赖自动排序）
    this.scene.add(this.nodeMesh)

    // ── ★ 高亮态的"节点深度预写"通道（只写深度、不写颜色）──
    // 为什么需要：高亮态必须把 nodeMat.depthWrite 关掉（半透明片元写深度会把后面的亮点
    //   “挖空”），于是**方向文字（Sprite）就失去了遮挡依据** —— 文字的 renderOrder 比节点大、
    //   又没人写过深度，结果它永远盖在树上（用户反馈：“默认态前后关系对，一选中就错，
    //   连高亮部分也不对”）。
    // 做法：同一个几何 + **共用同一份 instanceMatrix**（不做复制、选中时也无需同步），
    //   只把"实心"的实例（alpha ≥ DEPTH_SOLID_MIN，即高亮出来的那些）写进深度缓冲，
    //   压暗的（0.2）直接 discard —— 于是文字能被高亮节点正确挡住，压暗的云依旧透得过去。
    // 默认态节点自己就写深度（depthWrite=true），所以这条通道在默认态直接关掉，不做无用功。
    const solidMat = new THREE.MeshBasicMaterial({ colorWrite: false })
    solidMat.onBeforeCompile = shader => {
      shader.vertexShader =
        'attribute float aAlpha;\nvarying float vAlpha;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAlpha = aAlpha;')
      shader.fragmentShader =
        'varying float vAlpha;\n' +
        shader.fragmentShader.replace(
          'void main() {',
          `void main() {\n  if (vAlpha < ${DEPTH_SOLID_MIN.toFixed(3)}) discard;`,
        )
    }
    this.nodeSolid = new THREE.InstancedMesh(this.nodeMesh.geometry, solidMat, n)
    this.nodeSolid.instanceMatrix = this.nodeMesh.instanceMatrix
    this.nodeSolid.renderOrder = 0.9 // 在节点之前、边之后（要让节点与文字都能测到它写的深度）
    this.nodeSolid.visible = false
    this.scene.add(this.nodeSolid)

    // ── 边（前置边，扁平索引对）──
    // ⚠ 颜色属性用 **itemSize 4（RGBA）**：three 见到 4 分量 color 会启用 USE_COLOR_ALPHA，
    //   于是每条边可以有自己的透明度（“无关的线更透明”靠它实现）
    const e = g.preFrom.length
    this.edgeBase = new Float32Array(e)
    const positions = new Float32Array(e * 6)
    const colors = new Float32Array(e * 8)
    this.lineColor = new THREE.BufferAttribute(colors, 4)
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
      this.writeEdge(i, this.edgeBase[i], A_EDGE_BASE)
    }
    const lineGeo = new THREE.BufferGeometry()
    lineGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    lineGeo.setAttribute('color', this.lineColor)
    const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })
    this.lineMat = lineMat
    const lines = new THREE.LineSegments(lineGeo, lineMat)
    lines.renderOrder = 0
    this.scene.add(lines)

    this.buildRootIndex()
    this.buildDecor(discHex)
    this.frameCamera()
  }

  /**
   * 根归属推导（O(n)）：
   * `deckRoots` 按 **角向顺序**（meta.t0）排 —— 于是「扇区下标 k」↔「deckRoots[k]」↔「该根所在的角向槽」
   * 三者天然一致。`rootHasDisc[k][di]` 给出「第 k 个根的子树里是否含专业类 di」，
   * 它是"点击图例 → 底盘哪些方向该亮"的探针。
   */
  private buildRootIndex() {
    const g = this.g
    this.deckRoots = g.roots.slice().sort((a, b) => this.meta.t0[a] - this.meta.t0[b])
    // 同顺序导出颜色：侧栏 Logo 的七个字母要"和七个根方向的颜色一致"
    this.deckHex.length = 0
    for (const r of this.deckRoots) this.deckHex.push(ROOT_DOMAIN[NODES[r].id]?.color ?? '#8fa6c4')
    this.rootOf = new Int32Array(g.n).fill(-1)
    this.rootSlotOf = new Int32Array(g.n).fill(-1)
    const stack: number[] = []
    for (let k = 0; k < this.deckRoots.length; k++) {
      const v = this.deckRoots[k]
      this.rootOf[v] = k
      this.rootSlotOf[v] = k
      stack.push(v)
    }
    while (stack.length) {
      const v = stack.pop()!
      for (const c of g.treeChildren[v]) {
        if (this.rootOf[c] < 0) {
          this.rootOf[c] = this.rootOf[v]
          stack.push(c)
        }
      }
    }
    this.rootHasDisc = this.deckRoots.map(() => new Uint8Array(this.discCount))
    this.rootDiscCount = this.deckRoots.map(() => new Uint32Array(this.discCount))
    for (let i = 0; i < g.n; i++) {
      const k = this.rootOf[i]
      if (k < 0) continue
      for (const di of NODE_DISCS[i]) {
        this.rootHasDisc[k][di] = 1
      }
    }
    this.buildDiscIndex()
  }

  /**
   * ★ 专业类成员（**全部 disciplines**，不只 disciplines[0]）+ 依赖闭包的根分布。
   *
   * `discMask[di][i]`：节点 i 是否属于专业类 di —— 全树 66 个节点同时属于两个专业类
   *   （K12 艺术三门课 = `['1302','1304']`），只看 `disciplines[0]` 会让音乐/美术类
   *   少算 3/4 的节点。
   *
   * `closureRoots[i*NR + k]`：「{节点 i} ∪ 它的全部前置」里属于第 k 个方向的**节点数**
   *   （集合语义，每个祖先 1 票）。三种选择的底盘权重都由它求和而来：
   *     node   → 选中那一个；course → 全部课程成员；disc → 全部该类成员
   *   于是三个模式用的是**同一套判据**：把"该选择涉及的知识点及其全部前置"各记 1 票。
   *   ⚠ 不能只看节点自身的 `rootOf`：`rootOf` 是沿 treeParent 单亲继承的，
   *     一门课的内部链只要共享一个起点，整门课就会退化成 100% 单方向
   *     （实测：课程 141/178、专业类 60/92 是单方向）。
   */
  private buildDiscIndex() {
    const g = this.g
    const n = g.n
    const NR = this.deckRoots.length
    this.discMask = Array.from({ length: this.discCount }, () => new Uint8Array(n))
    for (let i = 0; i < n; i++) for (const di of NODE_DISCS[i]) this.discMask[di][i] = 1

    this.closureRoots = new Uint16Array(n * NR)
    const seen = new Uint32Array(n)
    const st: number[] = []
    for (let i = 0; i < n; i++) {
      const base = i * NR
      const k0 = this.rootOf[i]
      if (k0 >= 0) this.closureRoots[base + k0] = 1
      seen[i] = i + 1
      st.length = 0
      st.push(i)
      while (st.length) {
        const x = st.pop()!
        for (const p of g.parents[x]) {
          if (seen[p] === i + 1) continue
          seen[p] = i + 1
          const k = this.rootOf[p]
          if (k >= 0) this.closureRoots[base + k]++
          st.push(p)
        }
      }
      // 顺带把该类的参与量累加进 rootDiscCount（用闭包分布，与权重口径一致）
      for (const di of NODE_DISCS[i]) {
        for (let k = 0; k < NR; k++) this.rootDiscCount[k][di] += this.closureRoots[base + k]
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // 装饰层：星空 + 大地 + 底盘七个「方向」扇区与文字
  // 全部用 AdditiveBlending + depthWrite:false，所以不会遮挡节点。
  // （曾有过一版「把图例类别投影到地面上」的分类环，按用户要求已整段删除）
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
    // 星点贴图：圆形柔光。**不贴图时 `PointsMaterial` 画的是硬边方块**，
    //   小尺寸下看起来像噪点、大尺寸下像色块，都不像"星辰"。
    const starTex = (() => {
      const c = document.createElement('canvas')
      c.width = c.height = 64
      const ctx = c.getContext('2d')!
      const gr = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
      gr.addColorStop(0, 'rgba(255,255,255,1)')
      gr.addColorStop(0.22, 'rgba(255,255,255,0.92)')
      gr.addColorStop(0.5, 'rgba(255,255,255,0.28)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = gr
      ctx.fillRect(0, 0, 64, 64)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      return t
    })()
    const buildStars = (count: number, rNear: number, rFar: number, sizePx: number, dim: number) => {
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
          // ★ 固定屏幕像素大小（sizeAttenuation:false），**不能用世界尺寸**：
          //   星壳半径是 maxR*2.2~11，相机又在壳内（约 maxR*4），于是总有几颗星
          //   距离相机极近 → 透视放大到占满半屏 → 镜头一转就“啪”地一大块变亮。
          //   真实星星本就是点光源，屏幕尺寸恒定才对。乘 dpr 保证 CSS 尺寸一致。
          size: sizePx * this.renderer.getPixelRatio(),
          sizeAttenuation: false,
          map: starTex,
          vertexColors: true,
          transparent: true,
          opacity: 1,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      )
    }
    // 两层：远处密集的微星 + 稍大稍亮的星（尺寸单位 = CSS 像素；贴图让实际亮心更小）
    for (const st of [buildStars(5200, 2.2, 11, 1.8, 0.85), buildStars(900, 1.6, 5, 2.6, 1)]) {
      st.renderOrder = -1
      this.scene.add(st)
      // 记下基础尺寸：星辰模式会把星点"略微放大"一点，让上升更有穿梭感（用户要求）
      this.starLayers.push({ pts: st, baseSize: (st.material as THREE.PointsMaterial).size })
    }

    // ── 大地：一个大圆盘，径向外淡出（合星级背景）──
    // ⚠️ 高度**必须跟着底盘走**：原来写的是 minY - span*0.06，比底盘（minY - span*0.012）
    //    低 span*0.048（≈14 单位），镜头一低就看到「大地面」与「根那一圈」中间空出一条缝。
    //    现在只比底盘高一线（minY - span*0.008）。两边都是加法混合、不写深度，不会 z-fighting。
    const groundR = maxR * 3.4
    const groundY = minY - span * 0.008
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
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        // ⚠ 必须加法混合：否则它会和底盘的加法扇区争抢绘制顺序，
        //   镜头一转到排序翻转的角度，地面就“盖”在扇区上 → 突然变暗的硬切。
        blending: THREE.AdditiveBlending,
      }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.y = groundY
    this.groundMat = ground.material as THREE.MeshBasicMaterial
    // 记下来：星辰模式解"抬多高才看不见树"时，地面外缘是最容易露出来的那一圈
    this.groundR = groundR
    this.groundY = groundY
    // 显式固定绘制顺序（全部 depthWrite:false，不靠自动排序）
    ground.renderOrder = -3
    this.scene.add(ground)

    // ── 七个方向的扇形底盘 + 方向文字 ──
    // ⚠ 扇区的角向区间**必须取自 `meta.t0/t1`**，不能用 k*slot 自己算：
    //   layout 里根是按 `NODE_DISC` 排序后依次分槽的，而 `g.roots` 是按节点下标升序
    //   （两者顺序不同）→ 自己算的 k*slot 会把颜色/名字配到**错误的根**上（用户报的"根与模块不对应"）。
    //   用 meta 既修正对应关系，又让扇形与 `snapRootsToCircle` 摆的根节点严格同心同角。
    const roots = this.deckRoots
    const yBase = minY - span * 0.012
    const cols: number[] = []
    const col = new THREE.Color()
    // ★ 底盘是**参数化**的：顶点只记"我是谁"（扇区 k / 填充或外沿 / 角向分数 / 径向内外），
    //   位置由 layoutDeck() 按 introMix 现算 —— 开屏时它是一枚等宽七段的细环（与欢迎层的
    //   SVG 环逐像素同形），进场时**同一个网格**连续变形成正式底盘，不存在"换一个东西"。
    //   因此每个扇区固定 DECK_STEPS 段（不再按角宽取段数），顶点数在变形中保持不变。
    const pushSector = (k: number, kind: 0 | 1, c: THREE.Color, gain: number) => {
      for (let i = 0; i < DECK_STEPS; i++) {
        // 一个四边形 = 两个三角形：(i,内) (i+1,内) (i+1,外) / (i,内) (i+1,外) (i,外)
        for (const [s, r] of [[i, 0], [i + 1, 0], [i + 1, 1], [i, 0], [i + 1, 1], [i, 1]]) {
          cols.push(c.r * gain, c.g * gain, c.b * gain)
          this.secOf.push(k)
          this.secGain.push(gain)
          this.deckVert.push(k, kind, s / DECK_STEPS, r)
        }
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
    // 底盘外径：既要罩住第一层节点（rFirst=43.3），又不能太远。
    // 实测原来的 maxR*0.42 = 74.1 是"绑定项"，盘子摊得太大（用户反馈"太大"）
    // → 两项同时收紧，约 -26%：rFirst*1.25 = 54.1 / maxR*0.31 = 54.7
    const rOut = Math.max(rFirst * 1.25, maxR * 0.31)
    // 记下来：底盘是参数化的（layoutDeck 按 introMix 现算顶点），开屏机位也按 deckR 解距离
    this.deckR = rOut
    this.deckY = yBase
    this.deckRIn = rIn
    // 开屏等宽环的起点 = 第 0 个扇区的真实起点（deckRoots 按 t0 升序，所以它最小）
    this.deckA0 = this.meta.t0[roots[0]]
    for (let k = 0; k < roots.length; k++) {
      const root = roots[k]
      const dom = ROOT_DOMAIN[NODES[root].id]
      col.set(dom?.color ?? '#' + this.baseColor[root].getHexString())
      this.deckColor.push(col.clone())
      pushSector(k, 0, col, DECK_FILL_GAIN) // 扇面
      pushSector(k, 1, col, DECK_RIM_GAIN) // 外沿亮边
    }
    // 方向文字（Sprite，始终面向相机）—— 用领域概括名 + 该领域的专属色
    for (let k = 0; k < roots.length; k++) {
      const mid = (this.meta.t0[roots[k]] + this.meta.t1[roots[k]]) / 2
      const dom = ROOT_DOMAIN[NODES[roots[k]].id]
      const label = dom?.name ?? NODES[roots[k]].name
      const sp = this.makeLabel(label, dom?.color ?? '#' + this.baseColor[roots[k]].getHexString())
      // 压在底盘上方一点点（而不是升到第 1 层），避免和该层节点重叠
      sp.position.set(Math.cos(mid) * rOut * 0.92, yBase + span * 0.022, Math.sin(mid) * rOut * 0.92)
      const hgt = maxR * 0.085
      sp.scale.set(hgt * (sp.userData.aspect as number), hgt, 1)
      sp.renderOrder = 2 // 排在节点之后画
      // ★ depthTest 保持打开：方向文字也要按**几何关系**排序 ——
      //   它压在底盘上方、树根之间，从多数视角看是"在树的下方/后方"，
      //   被近处的节点挡住就该被挡住（之前关掉它是为了让文字永远最上层，用户反馈那样不对）。
      ;(sp.material as THREE.SpriteMaterial).depthTest = true
      this.rootLabels.push(sp)
      this.scene.add(sp)
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(cols.length), 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
    const sectorMesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    // 固定顺序：地面(-3) → 底盘扇区(-2) → 星空(-1) → 节点/边(0)
    sectorMesh.renderOrder = -2
    this.sectorMesh = sectorMesh
    this.scene.add(sectorMesh)
    this.layoutDeck()
  }

  /**
   * 按 introMix 摆底盘顶点（0 = 开屏细环，1 = 正式底盘；中间连续）：
   *   · 角度：第 k 段从等宽 [A + k·W, A + (k+1)·W] 插到真实的 [t0, t1]
   *   · 外沿：径向从粗环（内径 0.846R，与 SVG 环同比例）收成细边（0.985R），
   *           两端从首尾相接（缩进 0）收到各留 6% 的缝
   *   · 增益：外沿 0.78 → 0.7（开屏要与 SVG 环同亮），扇面 0 → 0.2（开屏不铺面）
   * 顶点颜色仍由 applyDeck 统一写（它读 secGain），所以这里改完增益顺手调一次。
   */
  private layoutDeck(): void {
    const mesh = this.sectorMesh
    if (!mesh) return
    const m = this.introMix
    const pa = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
    const arr = pa.array as Float32Array
    const W = (Math.PI * 2) / this.deckRoots.length
    const A = this.deckA0
    const R = this.deckR
    const rimIn = R * (DECK_INTRO_RIM_IN + (0.985 - DECK_INTRO_RIM_IN) * m)
    const inset = 0.06 * m
    const rimGain = DECK_INTRO_RIM_GAIN + (DECK_RIM_GAIN - DECK_INTRO_RIM_GAIN) * m
    const fillGain = DECK_FILL_GAIN * m
    const dv = this.deckVert
    for (let v = 0, n = dv.length / 4; v < n; v++) {
      const k = dv[v * 4]
      const rim = dv[v * 4 + 1] === 1
      const f = dv[v * 4 + 2]
      const outer = dv[v * 4 + 3] === 1
      const root = this.deckRoots[k]
      const a0 = A + k * W + (this.meta.t0[root] - (A + k * W)) * m
      const a1 = A + (k + 1) * W + (this.meta.t1[root] - (A + (k + 1) * W)) * m
      const a = a0 + (a1 - a0) * (rim ? inset + (1 - 2 * inset) * f : f)
      const r = outer ? R : rim ? rimIn : this.deckRIn
      arr[v * 3] = Math.cos(a) * r
      arr[v * 3 + 1] = rim ? this.deckY + 0.4 : this.deckY
      arr[v * 3 + 2] = Math.sin(a) * r
      this.secGain[v] = rim ? rimGain : fillGain
    }
    pa.needsUpdate = true
    mesh.geometry.computeBoundingSphere()
    this.applyDeck(this.deckWeights)
  }

  /**
   * 底盘反应：`weights[k]` = 第 k 个根方向的**参与度** 0~1。
   *   w = 0  → 中性灰且压暗（完全没参与）
   *   w > 0  → 本色，**亮度与饱和度都按参与度递增**：
   *            增益 DECK_GREY_GAIN(0.06) → DECK_ON_GAIN(1.35)，色相在 w≥DECK_HUE_AT 时满饱和
   *   `null` = 全亮。
   * ★ 参与度而不是布尔：一个方向只被"顺带带亮"（比如 3/31）时就很淡，
   *   不会和真正的主力方向一样显眼。
   */
  applyDeck(weights: number[] | null) {
    this.deckWeights = weights
    if (!this.sectorMesh) return
    const ca = this.sectorMesh.geometry.getAttribute('color') as THREE.BufferAttribute
    const arr = ca.array as Float32Array
    for (let v = 0; v < this.secOf.length; v++) {
      const k = this.secOf[v]
      const w = weights ? weights[k] : 1
      const c = this.tmpC2.copy(DECK_OFF)
      const gain = this.secGain[v] * (DECK_GREY_GAIN + (DECK_ON_GAIN - DECK_GREY_GAIN) * w)
      if (w > 0) c.lerp(this.deckColor[k], Math.min(1, w / DECK_HUE_AT))
      arr[v * 3] = Math.min(1, c.r * gain)
      arr[v * 3 + 1] = Math.min(1, c.g * gain)
      arr[v * 3 + 2] = Math.min(1, c.b * gain)
    }
    ca.needsUpdate = true
    for (let k = 0; k < this.rootLabels.length; k++) {
      const w = weights ? weights[k] : 1
      const on = w > 0
      const sp = this.rootLabels[k]
      const m = sp.material as THREE.SpriteMaterial
      // 未点亮 → 换成**中性灰**贴图（文字不能只变暗，否则仍是"暗颜色"）
      const want = on ? sp.userData.texOn : sp.userData.texOff
      if (m.map !== want) m.map = want
      m.color.setScalar(1)
      // 参与度低的标签淡一点（文字没法真的做连续色，用不透明度代替）
      // × 开屏进场系数：方向文字在底盘"躺平"的后半程才浮现
      const lab = Math.max(0, (this.introMix - 0.55) / 0.45)
      m.opacity = (on ? 0.45 + 0.55 * Math.min(1, w / 0.6) : 0.85) * lab
    }
  }

  /** 专业类：该类的全部成员（含各自依赖闭包）落在各根方向的占比 */
  private weightsForDisc(di: number): number[] | null {
    if (di < 0) return null
    let total = 0
    for (const row of this.rootDiscCount) total += row[di]
    if (total <= 0) return this.rootDiscCount.map(() => 0)
    return this.rootDiscCount.map(row => row[di] / total)
  }

  /**
   * ★ 统一的底盘权重：把「这一组知识点的依赖闭包」各记 1 票，按根归一化。
   *
   * `nodes` 传的是该**选择对象的知识点集合**，函数各自加上它们的前置：
   *   node   → 只传选中的那一个（→ 选中 + 全部前置）
   *   course → 传全部课程成员（→ 成员 + 全部前置）
   *   disc   → 直接查 rootDiscCount（→ 该类成员 + 全部前置）
   * **三个模式判据完全一致**，都回答「这个选择在依赖上牵动哪些方向」。
   *
   * ⚠ 不要退回「只看节点自身的 rootOf」：那是沿 treeParent 单亲继承的，
   *   一门课的内部链只要共享一个起点就会退化成 100% 单方向
   *   （实测：课程 141/178、专业类 60/92 单方向；改用闭包后 → 70/178、18/92）。
   * ⚠ 也**不看下游**：靠前的节点下游会铺满全树（7 个盘全亮 = 零信息）。
   */
  private weightsForNodes(nodes: number[]): number[] {
    const NR = this.deckRoots.length
    const c = new Array<number>(NR).fill(0)
    for (const i of nodes) {
      const base = i * NR
      for (let k = 0; k < NR; k++) c[k] += this.closureRoots[base + k]
    }
    const total = c.reduce((a, b) => a + b, 0) || 1
    return c.map(x => x / total)
  }

  /**
   * 生成一张文字精灵（底盘方向标签用）。
   * ⚠ 文字**不能直接用扇区本色**：扇区是加法混合、gain 仅 0.2，底色很暗，
   *   同色相的文字贴上去亮度差不多 → 看着「糊」在一起（用户反馈）。
   *   所以文字用「本色→白」的亮色（白 72%），发光仍用纯本色以保留方向色辨识度，
   *   再叠一层深色描边保证任何背景（亮节点/星星）上都可读。
   * ★ 同时生成一张**中性灰**版本：该方向未点亮时（圆盘已转灰）文字也必须同灰，
   *   否则会剩下一块“暗掉的颜色”和灰色圆盘不搭。两张贴图切换，不用重编译着色器。
   */
  private makeLabel(text: string, color: string): THREE.Sprite {
    const pad = 12
    const font = '700 44px "Microsoft YaHei", sans-serif'
    const w0 = (() => {
      const c = document.createElement('canvas').getContext('2d')!
      c.font = font
      return Math.ceil(c.measureText(text).width) + pad * 2
    })()
    const draw = (fill: string, glow: string) => {
      const c = document.createElement('canvas')
      c.width = w0
      c.height = 72
      const x = c.getContext('2d')!
      x.font = font
      x.textBaseline = 'middle'
      x.lineJoin = 'round'
      x.lineWidth = 4
      x.strokeStyle = 'rgba(0,0,0,0.55)'
      x.strokeText(text, pad, 38)
      x.shadowColor = glow
      x.shadowBlur = 18
      x.fillStyle = fill
      x.fillText(text, pad, 38)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      return t
    }
    const bright = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.72)
    const texOn = draw('#' + bright.getHexString(), color)
    // 灰版：填充与发光都是中性灰（跟底盘 DECK_OFF 同一色系）
    const texOff = draw('#9aa3b2', '#7d8698')
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texOn, transparent: true, depthWrite: false }))
    sp.userData.aspect = w0 / 72
    sp.userData.texOn = texOn
    sp.userData.texOff = texOff
    return sp
  }

  private writeEdge(i: number, k: number, alpha: number) {
    const a = this.lineColor.array as Float32Array
    const o = i * 8
    a[o] = Math.min(1, DIR_PARENT[0] * k)
    a[o + 1] = Math.min(1, DIR_PARENT[1] * k)
    a[o + 2] = Math.min(1, DIR_PARENT[2] * k)
    a[o + 3] = alpha
    a[o + 4] = Math.min(1, DIR_CHILD[0] * k)
    a[o + 5] = Math.min(1, DIR_CHILD[1] * k)
    a[o + 6] = Math.min(1, DIR_CHILD[2] * k)
    a[o + 7] = alpha
  }

  /** 中性灰的边（两端口色相同 → 看起来就是一条灰线） */
  private writeEdgeGrey(i: number, alpha: number) {
    const a = this.lineColor.array as Float32Array
    const o = i * 8
    for (let j = 0; j < 4; j++) a[o + j] = j === 3 ? alpha : EDGE_GREY
    for (let j = 4; j < 8; j++) a[o + j] = j === 7 ? alpha : EDGE_GREY
  }

  /** 纯白的边：前端链（选中 → 一路往上）专用 */
  private writeEdgeWhite(i: number, alpha: number) {
    const a = this.lineColor.array as Float32Array
    const o = i * 8
    for (let j = 0; j < 4; j++) a[o + j] = j === 3 ? alpha : 1
    for (let j = 4; j < 8; j++) a[o + j] = j === 7 ? alpha : 1
  }

  /**
   * 默认取景。★ 只用**一条**判据：**所有节点都落在自由区里**（自由区 = 画布去掉侧栏遮挡后
   *   剩下的那条带，见 setFrameAnchor；侧栏都没开时它就是整个画布）。
   * 视角 = `viewDir()`（方位角 36°、俯角 11° —— "看得更平、摄像机更接近地面"）。
   *   instant=true  → 瞬时落位（首屏 / 用户主动重取景）；
   *   instant=false → 缓入缓出（MOVE_DUR）：给"自由带还在变"的场合用，不会先贴错再跳。
   */
  private frameCamera(instant = true) {
    const box = new THREE.Box3()
    const p = new THREE.Vector3()
    const nodes: number[] = [] // 取景点：全部节点（x,y,z 平铺）
    for (let i = 0; i < this.g.n; i++) {
      const x = this.pos[i * 3]
      const y = this.pos[i * 3 + 1]
      const z = this.pos[i * 3 + 2]
      box.expandByPoint(p.set(x, y, z))
      nodes.push(x, y, z)
    }
    const center = box.getCenter(new THREE.Vector3())
    const dir = this.viewDir(this.tmpB)
    const dist = this.fitDistance(nodes, center, dir)
    this.frameDist = dist
    this.camera.near = Math.max(0.5, dist * 0.004)
    this.camera.far = dist * 4 + 500
    this.camera.updateProjectionMatrix()
    // 缩放范围：别推穿到树心（距离 0），也别退到什么都看不见。
    // ★ 下界必须**远小于**全览距离（这里取 2%）：课程/知识点的"贴合画幅"距离往往只有
    //   全览的十分之一量级，若下界取 0.15×（曾经就是），程序化聚焦会被夹住、根本推不近。
    this.controls.minDistance = Math.max(1, dist * 0.02)
    this.controls.maxDistance = dist * 8
    // 开屏中相机钉在俯视机位：只更新取景参数（frameDist / 远近裁剪面），不动相机
    if (this.introOn) {
      this.camera.far = Math.max(this.camera.far, this.introDist() * 3)
      this.camera.updateProjectionMatrix()
      return
    }
    if (instant) {
      this.move = null
      this.placeCamera(center, dir, dist)
      this.controls.target.copy(center)
      this.controls.update()
    } else {
      this.startMove(center, dir, dist, nodes)
    }
  }

  /** (方位角, 俯角) → 相机方向单位向量 */
  private dirFrom(azim: number, elev: number, out: THREE.Vector3): THREE.Vector3 {
    const ce = Math.cos(elev)
    return out.set(Math.sin(azim) * ce, Math.sin(elev), Math.cos(azim) * ce).normalize()
  }

  /**
   * 标准视角方向（方位角 CAM_AZIM、俯角 CAM_ELEV）—— 只给"全览"用，**不加扰动**
   * （首屏/重取景要稳定可复现；带随机的是聚焦，见 jitterDir）。
   */
  private viewDir(out: THREE.Vector3): THREE.Vector3 {
    return this.dirFrom(CAM_AZIM, CAM_ELEV, out)
  }

  /**
   * 给一个方向加一点随机偏角（幅度见 FOCUS_JITTER_*），**只在聚焦时用**。
   * 目的：同一个知识点反复点、或"各向同性的一簇"这种算出来的角度与当前机位相同的情况，
   * 也要有一点缓慢的角度变化，而不是全程只有距离在动。
   */
  private jitterDir(base: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const az = Math.atan2(base.x, base.z) + (Math.random() * 2 - 1) * FOCUS_JITTER_AZIM
    const el =
      Math.asin(Math.max(-1, Math.min(1, base.y))) + (Math.random() * 2 - 1) * FOCUS_JITTER_ELEV
    return this.dirFrom(az, el, out)
  }

  /** 把相机摆在 center 沿 dir 方向距离 dist 处（顺带更新 matrixWorld —— project() 要用） */
  private placeCamera(center: THREE.Vector3, dir: THREE.Vector3, dist: number): void {
    this.camera.position.copy(center).addScaledVector(dir, dist)
    this.camera.lookAt(center)
    this.camera.updateMatrixWorld(true)
  }

  /**
   * 解一个距离：让 `pts`（x,y,z 平铺的世界点）**全部落进自由区**。
   * 判据：自由区在 NDC 里是 [cx−hw, cx+hw] × [cy−hh, cy+hh]（±1 = 画布边缘），
   *   m = 所有点里 max(|px−cx|/hw, |py−cy|/hh)，越界就 >1；目标是 m = maxOut（默认全览的
   *   FIT_NODE_MAX，聚焦传 FOCUS_FIT_MAX 让内容显得更小）。
   * 求解：**二分**（m 关于 dist 单调递减），24 次即可到 ~1e-7 相对精度。
   *   ⚠ 别用 `dist ← dist·m/maxOut` 那种乘性不动点迭代：近距离时 m 陡升，
   *     它会左右震荡永不收敛（实测在 86 ↔ 203 之间来回弹，最后停在完全不贴合的 203）。
   * ⚠ 自由区由 setFrameAnchor 给，侧栏一开就能把内容"挤"到没被遮住的那一侧 —— 这是有意的。
   */
  private fitDistance(
    pts: readonly number[],
    center: THREE.Vector3,
    dir: THREE.Vector3,
    maxOutTarget: number = FIT_NODE_MAX,
  ): number {
    const el = this.renderer.domElement
    const W = el.clientWidth || 1
    const H = el.clientHeight || 1
    // ★ 测量靠"把相机真的放到候选位置再量投影"，所以会临时搬动相机；
    //   结尾必须原样还回去 —— 否则调用方（focusOn）的缓动起点已经被挪到终点了，缓动形同虚设。
    const keepPos = this.camera.position.clone()
    const keepQuat = this.camera.quaternion.clone()
    // ★★ 测量期间把投影平移对到**锚点目标值**：appliedShift 是缓动后的实际值，可能还在
    //   追赶 anchor（画面平移 1.2s、聚焦 1.4s）—— 拿"平移中间态"的画面去量、却用锚点目标值
    //   当窗口中心，量出来的 m 是错的（实测差了 7%，内容比要求的 0.5 胖一圈）。
    //   量完立刻还原，渲染用的仍然是缓动值。
    const keepShift = { ...this.appliedShift }
    const wantShift = { x: Math.round(this.anchor.offsetX), y: Math.round(this.anchor.offsetY) }
    if (wantShift.x !== keepShift.x || wantShift.y !== keepShift.y) {
      this.appliedShift = wantShift
      this.applyViewOffset()
    }
    // 自由区中心（NDC）与半宽高（NDC；= 自由区尺寸 / 画布尺寸）
    const cx = (this.anchor.offsetX * 2) / W
    const cy = (-this.anchor.offsetY * 2) / H
    const hw = Math.max(0.2, (this.anchor.spanW || W) / W)
    const hh = Math.max(0.2, (this.anchor.spanH || H) / H)
    const p = this.tmpFit
    const maxOut = () => {
      let m = 0
      for (let i = 0; i < pts.length; i += 3) {
        p.set(pts[i], pts[i + 1], pts[i + 2]).project(this.camera)
        const v = Math.max(Math.abs(p.x - cx) / hw, Math.abs(p.y - cy) / hh)
        if (v > m) m = v
      }
      return m
    }
    // 在某个距离上量一次越界比（会摆相机）
    const measure = (dist: number): number => {
      this.placeCamera(center, dir, dist)
      return maxOut()
    }
    // 包围球半径 → 定二分区间
    let radius = 0
    for (let i = 0; i < pts.length; i += 3) {
      const d = p.set(pts[i] - center.x, pts[i + 1] - center.y, pts[i + 2] - center.z).length()
      if (d > radius) radius = d
    }
    // 高界：从包围球初值往外推，直到内容真的装得下（m ≤ maxOutTarget）
    let hi = (radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov) / 2)) * 1.08
    for (let k = 0; k < 24 && measure(hi) > maxOutTarget; k++) hi *= 1.35
    // 低界：取高界的一个零头即可（不去试探 0：太近时投影数值会给得很夸张，且没必要）
    let lo = hi * 1e-3
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2
      if (measure(mid) > maxOutTarget) lo = mid
      else hi = mid
    }
    // 还原相机（只还位置/朝向；target 由调用方决定，这里从头到尾没碰过）
    this.camera.position.copy(keepPos)
    this.camera.quaternion.copy(keepQuat)
    this.camera.updateMatrixWorld(true)
    // 还原投影平移（渲染用的是缓动值，不是锚点目标值）
    if (this.appliedShift.x !== keepShift.x || this.appliedShift.y !== keepShift.y) {
      this.appliedShift = keepShift
      this.applyViewOffset()
    }
    return hi
  }

  /**
   * ★ 侧栏感知的取景锚点（每帧由装配层传入，见 main.ts 的 tick / sidebar.anchor()）。
   * 只用 offset 做**画面平移**：`camera.setViewOffset` 改的是**投影视锥**，
   * 相机位置/朝向一点没动 —— 也就是"3D 渲染图的平移"，而不是摄像机的平移。
   *   offsetX > 0 → 画面整体右移（正好把原本在画布中心的点挪到"视觉中心"上）
   *   spanW/H     → 取景（fitDistance）用的自由区尺寸
   * ★ 平移本身也是**缓入缓出**的（默认 PAN_DUR，比侧栏那 .34s 更慢），由 applyPan 每帧推进：
   *   侧栏滑动期间每一帧都会把目标往前推，但缓动段一旦开始就**不重启**（否则每帧只走
   *   0.1%、变成蜗牛），只在段内改目标值 —— 于是它平滑地落后侧栏半拍，并在该段时长时
   *   准确停在终点。段已跑完又来新目标 → 从现在的位置另起一段。
   * ★ 段时长可**预置**（panNextDur，见字段注释）：星辰模式进出时设成镜头那段时长，
   *   于是画面横向与镜头上升是**同一条缓入缓出曲线**（位移比例全程相等），不会出现
   *   “横着先跑完、纵向还在升”的顿挫。
   * ✗ 首次调用直接落位（不缓动）：刷新/首屏画面就该在原地，绝不能"滑进来一下"。
   */
  setFrameAnchor(a: { offsetX: number; offsetY: number; spanW: number; spanH: number }): void {
    this.anchor = a
    const tx = a.offsetX
    const ty = a.offsetY
    if (!this.panStarted) {
      this.panStarted = true
      this.panNow = { x: tx, y: ty }
      this.panAnim = { t0: 0, fromX: tx, fromY: ty, toX: tx, toY: ty }
      this.panDone = true
      this.writeShift()
      return
    }
    if (Math.abs(tx - this.panAnim.toX) < 0.01 && Math.abs(ty - this.panAnim.toY) < 0.01) return
    if (this.panDone) {
      // 新起一段：消耗预置时长（星辰进出时是镜头那段），然后复位回默认
      this.panDur = this.panNextDur
      this.panNextDur = PAN_DUR
      this.panAnim = { t0: performance.now(), fromX: this.panNow.x, fromY: this.panNow.y, toX: tx, toY: ty }
      this.panDone = false
    } else {
      this.panAnim.toX = tx
      this.panAnim.toY = ty
    }
  }

  /** 每帧推进画面平移的缓动（渲染前调；只动投影视锥，不碰相机） */
  private applyPan(): void {
    if (this.panDone) return
    const a = this.panAnim
    const p = (performance.now() - a.t0) / 1000 / this.panDur
    const e = easeInOut(p < 0 ? 0 : p > 1 ? 1 : p)
    this.panNow.x = a.fromX + (a.toX - a.fromX) * e
    this.panNow.y = a.fromY + (a.toY - a.fromY) * e
    if (p >= 1) {
      this.panNow.x = a.toX
      this.panNow.y = a.toY
      this.panDone = true
    }
    this.writeShift()
  }

  /** 把 panNow 取整写进投影；只在整数像素变了时才重写（避免同帧白算一次投影矩阵） */
  private writeShift(): void {
    const x = Math.round(this.panNow.x)
    const y = Math.round(this.panNow.y)
    if (x === this.appliedShift.x && y === this.appliedShift.y) return
    this.appliedShift = { x, y }
    this.applyViewOffset()
  }

  /**
   * 把 appliedShift 写进投影视锥（尺寸变了也要重写，所以 resize 里也会调）。
   * ★★ 两个符号都取反：`setViewOffset(fullW, fullH, x, y, w, h)` 的 x/y 是"在整幅图里
   *   取哪块子窗口"（y 从**上边**量），所以正 x/y 会让画面往**左/上**跑。
   *   而 anchor 的语义是"视觉中心相对画布中心的偏移（正 = 右 / 下）" ⇒ 画面要往右/下跑，
   *   两个都要取反。
   *   ⚠ 纵向这一半在横屏里永远是 0（只有左右两栏），所以**从未被验证过**；竖屏接入后
   *   才发现原来写的是 `y`（没取反）→ 抽屉一开、内容反而往抽屉那边跑。
   */
  private applyViewOffset(): void {
    const el = this.renderer.domElement
    const w = el.clientWidth
    const h = el.clientHeight
    if (!w || !h) return
    const { x, y } = this.appliedShift
    if (x || y) this.camera.setViewOffset(w, h, -x, -y, w, h)
    else this.camera.clearViewOffset()
    // setViewOffset / clearViewOffset 内部都会 updateProjectionMatrix()
  }

  /**
   * 缓动聚焦到"某个模式下的那批内容"（侧栏**明确点选**时才调，见 sidebar.ts）。
   *   · 中心 = 这批点的包围盒中心；
   *   · 角度 = `bestDirFor()`：挑一个**好展示的角度**（沿内容长轴的垂向看，俯角收到 CAM_ELEV），
   *     再叠 `jitterDir()` 的随机微扰（让每次切换角度都缓慢动一点）；
   *   · 距离 = 沿该方向把内容装到自由带的 **FOCUS_FIT_MAX（= 0.75/1.5 = 0.5）** 画幅
   *     （fitDistance 二分求解；比全览再远 1.5 倍，所以点课程/学科时内容显得更小）；
   *   · 缓动 = **缓入缓出**（MOVE_DUR = 1.4s，比侧栏 .34s 慢得多），只动 target / 方位 / 距离，
   *     **焦段（camera.fov）恒定不变**；
   *   · 只有一个点时无法求"装进画幅"与"长轴"，改用固定近景倍率（FOCUS_SINGLE_FACTOR）。
   * ★ 这是**一次性动作**，不是状态：不记任何"已缩放"，也不会在别处自动恢复；
   *   用户一动手（旋转/平移/滚轮）立刻取消，交还给用户。
   */
  focusOn(mode: ViewMode, id: number, members: readonly number[] | null = null): void {
    if (mode === 'none' || id < 0) return
    // 记住"该看什么"：空闲自动取景要复现的就是这一句（见 tickIdle）
    this.intent = { mode, id, members }
    this.dirty = false
    const idx: number[] = []
    if (mode === 'disc') {
      for (let i = 0; i < this.g.n; i++) if (NODE_DISCS[i].includes(id)) idx.push(i)
    } else if (mode === 'course') {
      idx.push(...(COURSE_MEMBERS[id] ?? []))
    } else if (mode === 'set') {
      idx.push(...(members ?? []))
    } else {
      idx.push(id)
    }
    if (!idx.length) return
    // 包围盒中心
    const box = new THREE.Box3()
    const p = new THREE.Vector3()
    const pts: number[] = []
    for (const i of idx) {
      const x = this.pos[i * 3]
      const y = this.pos[i * 3 + 1]
      const z = this.pos[i * 3 + 2]
      box.expandByPoint(p.set(x, y, z))
      pts.push(x, y, z)
    }
    if (pts.length < 6) {
      // 只有一个点：没法定画幅、也判不出"长轴" —— 方位角保留当前值（同一个知识点不该乱转），
      // 但叠一个随机偏角（jitterDir），让每切换一次都缓慢地转一点点；
      // 距离用**全览**距离的固定倍率（以当前距离为基准的话，连点会越缩越近、最后贴到脸上）
      const base = this.frameDist || this.camera.position.distanceTo(this.controls.target)
      const cur = this.tmpC.copy(this.camera.position).sub(this.controls.target)
      const dir = this.jitterDir(this.dirFrom(Math.atan2(cur.x, cur.z), CAM_ELEV, this.tmpA), this.tmpB)
      this.startMove(p.set(pts[0], pts[1], pts[2]).clone(), dir, base * FOCUS_SINGLE_FACTOR)
      return
    }
    const center = box.getCenter(new THREE.Vector3())
    // ★ 先挑"好展示"的方位（bestDirFor），再叠随机微扰 —— 即使是各向同性的一簇也会有一点偏角；
    //   画幅用 FOCUS_FIT_MAX（比全览再小一档，用户要求"内容显得更小，大概 1.5 倍"）
    const dir = this.jitterDir(this.bestDirFor(pts, center), this.tmpB)
    this.startMove(center, dir, this.fitDistance(pts, center, dir, FOCUS_FIT_MAX), pts, FOCUS_FIT_MAX)
  }

  /**
   * 这批内容的"最佳展示方向"（相机相对 center 的**单位**向量）：
   *   · 用 (x,z) 协方差找水平长轴 u（内容铺得最开的那个方向）；
   *   · 相机取 **垂直于 u** 的两个方位里离当前机位更近的那个 —— 垂直看过去内容铺得最开、
   *     结构最清楚；顺着 u 看会叠成一坨（这就是"自由的旋转，以选择一个好的展示效果"）；
   *   · 各向同性（λ1/λ2 < FOCUS_ISOTROPY）= 没有明显长轴 → 方位角不动，只把俯角收到 CAM_ELEV；
   *   · 俯角统一用 CAM_ELEV（很平、相机接近地面）。
   */
  private bestDirFor(pts: readonly number[], center: THREE.Vector3): THREE.Vector3 {
    const m = pts.length / 3
    let sxx = 0
    let szz = 0
    let sxz = 0
    for (let i = 0; i < pts.length; i += 3) {
      const dx = pts[i] - center.x
      const dz = pts[i + 2] - center.z
      sxx += dx * dx
      szz += dz * dz
      sxz += dx * dz
    }
    sxx /= m
    szz /= m
    sxz /= m
    const tr = sxx + szz
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - (sxx * szz - sxz * sxz)))
    const l1 = tr / 2 + disc
    const l2 = Math.max(1e-9, tr / 2 - disc)
    // 当前机位的水平方位（用来在两个垂向里挑"转得少"的那个）
    const cur = this.tmpC.copy(this.camera.position).sub(this.controls.target)
    cur.y = 0
    if (cur.lengthSq() < 1e-9) cur.set(0, 0, 1)
    cur.normalize()
    const ce = Math.cos(CAM_ELEV)
    const se = Math.sin(CAM_ELEV)
    if (l1 / l2 < FOCUS_ISOTROPY || !Number.isFinite(l1 / l2)) {
      const az = Math.atan2(cur.x, cur.z)
      return new THREE.Vector3(Math.sin(az) * ce, se, Math.cos(az) * ce)
    }
    // 主特征向量（对 [[sxx,sxz],[sxz,szz]]，λ1 的特征向量可取 (sxz, λ1 − sxx)）
    let ux = sxz
    let uz = l1 - sxx
    if (Math.hypot(ux, uz) < 1e-9) {
      ux = 1
      uz = 0
    }
    let px = -uz
    let pz = ux
    const L = Math.hypot(px, pz) || 1
    px /= L
    pz /= L
    if (px * cur.x + pz * cur.z < 0) {
      px = -px
      pz = -pz
    }
    return new THREE.Vector3(px * ce, se, pz * ce)
  }

  /** 从**当前机位**缓动到 (center 沿 dir 距离 dist)，缓入缓出；dur 默认 MOVE_DUR（聚焦用） */
  private startMove(
    center: THREE.Vector3,
    dir: THREE.Vector3,
    dist: number,
    pts: readonly number[] | null = null,
    maxTarget: number = FIT_NODE_MAX,
    dur: number = MOVE_DUR,
  ): void {
    if (this.introOn) return // 开屏中不接受程序化取景（进场时由 endIntro 统一接管）
    const c = this.controls
    // 程序化的一趟缓动也算"刚刚有动作"：空闲倒计时从这里重新开始
    this.lastInput = performance.now()
    // ★ 这是程序化的取景（聚焦 / 星辰 / 全览）：画幅由程序决定，清掉"用户自己定过"的标记
    this.userFramed = false
    // 目的距离可能远小于当前 minDistance（贴得很近的一簇），先把范围放开，
    // 否则 controls.update() 会把机位夹回去、缓动被"顶着"走
    c.minDistance = Math.min(c.minDistance, dist * 0.8)
    c.maxDistance = Math.max(c.maxDistance, dist * 1.2)
    const off = this.tmpA.copy(this.camera.position).sub(c.target)
    const fromD = off.length() || 1
    this.move = {
      t0: performance.now(),
      fromT: c.target.clone(),
      toT: center.clone(),
      fromDir: off.divideScalar(fromD).clone(),
      toDir: dir.clone().normalize(),
      fromD,
      toD: Math.max(1e-3, dist),
      pts,
      maxTarget,
      dur,
      bandKey: this.bandKey(),
    }
    this.zoomTarget = 0 // 别和滚轮缩放的阻尼打架
    this.panPending.set(0, 0, 0)
  }

  /**
   * 自由带标识 —— 只用来判"变了没 / 停稳了没"。
   * ⚠ 必须同时含**横向与纵向**分量：横屏只靠左右两栏切（横向），
   *   而竖屏的自由带是纵向的（抽屉上沿），只算 spanW/offsetX 就永远认为"没变"，
   *   于是 applyMove 里那条"按最终自由带重算距离"永远不触发。
   */
  private bandKey(): number {
    return (
      Math.round(this.anchor.spanW + this.anchor.offsetX) * 1e6 +
      Math.round(this.anchor.spanH + this.anchor.offsetY)
    )
  }

  /**
   * 空闲自动展示（用户要求）：超过 {@link IDLE_MS} 没手动动过 3D 视角，就
   *   ① **只在用户确实动过镜头（dirty）时**才重新取景 —— 有焦点对象就复现它的 focusOn，
   *     没有就回全览；已经停在那个取景上就不再缩一次（用户明确要求）；
   *     ★ 但**用户自己缩放过 / 平移过**（userFramed）就跳过整段取景：那是他选定的画幅，
   *       不许抹掉（否则"滚轮缩进去 → 停 5 秒 → 弹回全览"，看起来就像滚轮不管用）。
   *   ② 然后开始绕 controls.target **缓慢自转**，直到用户再动手。
   * 星辰模式（树已沉出画面）、已在自转、或正在缓动时不触发。
   * 返回是否已进入自转（调试/自检用）。
   */
  private tickIdle(now: number): boolean {
    // 星辰模式（树已沉出画面）不表演；未满 IDLE_MS 不动
    if (this.starOn) return this.orbitOn
    if (now - this.lastInput < IDLE_MS) return this.orbitOn
    // ★ 先看 dirty 再判 orbitOn：一旦"用户动过镜头"就先归位，再接着转 —— 不要因为
    //   已经在自转就跳过归位（那样只会围着一个被随手拉歪的机位继续转）。
    if (this.dirty) {
      this.dirty = false
      // ★ 用户自己定过画幅（滚轮缩放 / 平移）⇒ 保持不动，直接进自转
      if (this.userFramed) return this.startOrbit()
      const it = this.intent
      // focusOn 会重新登记 intent；reframe 会清空它（全览本来就没有 intent）
      if (it) this.focusOn(it.mode, it.id, it.members)
      else this.reframe(false)
    }
    return this.startOrbit()
  }

  /** 开启缓慢自转（幂等）—— 只置"想转"，真正的转速由 stepOrbit 淡入 */
  private startOrbit(): boolean {
    if (this.orbitOn) return true
    this.orbitOn = true
    this.controls.autoRotate = true
    return true
  }

  /** 停下自转（幂等）：用户一动手就**硬停**，不留滑行，否则松手后画面还在自己转 */
  private stopOrbit(): void {
    if (!this.orbitOn) return
    this.orbitOn = false
    this.controls.autoRotate = false
    this.controls.autoRotateSpeed = 0
    this.orbitRamp = 0
  }

  /**
   * 每帧推进自转油门（在 controls.update() **之前**调，转速本帧就生效）：
   *   want = 1 只有当「开着自转 && 没在缓动 && 不在星辰模式」同时成立；
   *   否则立刻归 0（缓动/星辰期间自转反正被覆盖/无意义）；
   *   want = 1 时按 ORBIT_RAMP 秒把 0→1 推进，再经 easeInOut 映到转速（首尾速度为 0）。
   */
  private stepOrbit(dt: number): void {
    const want = this.orbitOn && !this.move && !this.introMove && !this.introOn && !this.starOn
    if (!want) this.orbitRamp = 0
    else if (this.orbitRamp < 1) this.orbitRamp = Math.min(1, this.orbitRamp + dt / ORBIT_RAMP)
    // ramp = 0 时 speed = 0：autoRotate 即使开着也不动，所以不需要每帧改 autoRotate 开关
    this.controls.autoRotateSpeed = want ? ORBIT_SPEED * easeInOut(this.orbitRamp) : 0
  }

  /** 用户亲手动了镜头：空闲计时归零 + 收起自转 + 标记"机位已不是程序给的那个" */
  private onUserInput(): void {
    this.lastInput = performance.now()
    this.dirty = true
    this.stopOrbit()
  }

  /** 用户一动手就放弃程序化的聚焦（滚轮 / 拖拽 / 触屏手势都会调它） */
  private cancelFocus(): void {
    this.move = null
    this.introMove = null // 进场镜头也一样：用户一动手就让位（显隐补间照常走完）
  }

  /** 单位方向插值（绕两者公法线转过 e·夹角）；Vector3 没有自带 slerp */
  private slerpDir(from: THREE.Vector3, to: THREE.Vector3, e: number, out: THREE.Vector3): void {
    const dot = Math.max(-1, Math.min(1, from.dot(to)))
    const ang = Math.acos(dot)
    const axis = this.tmpAxis.crossVectors(from, to)
    if (ang < 1e-4 || axis.lengthSq() < 1e-12) {
      out.copy(dot > 0 ? to : from) // 同向 / 恰好反向（反向没有唯一轴，直接保持不动）
      return
    }
    out.copy(from).applyAxisAngle(axis.normalize(), ang * e)
  }

  /**
   * 每帧推进镜头缓动（在 controls.update() 之后调，理由同 applyDampedZoom）：
   * 时间进度 p → 缓入缓出 e → target / 方位 / 距离三者一起插值。
   * 全程只写 `camera.position` 与 `controls.target`，**焦段不动**。
   */
  private applyMove(): void {
    const m = this.move
    if (!m) return
    const c = this.controls
    // ★ 聚焦那一刻侧栏可能还在滑（自由带在变）→ 当时算出的画幅是"旧带"的。
    //   等锚点停稳（连续两帧一致）就按**最终**自由带重算一次距离，否则内容会偏大/偏小；
    //   toD 是插值终点、改它位置连续（只是速度有个小拐点），不会跳。
    const key = this.bandKey()
    if (m.pts && key !== m.bandKey && key === this.lastBandKey) {
      m.bandKey = key
      m.toD = Math.max(1e-3, this.fitDistance(m.pts, m.toT, m.toDir, m.maxTarget))
      c.minDistance = Math.min(c.minDistance, m.toD * 0.8)
      c.maxDistance = Math.max(c.maxDistance, m.toD * 1.2)
    }
    this.lastBandKey = key
    const p = (performance.now() - m.t0) / 1000 / m.dur
    const e = easeInOut(p < 0 ? 0 : p > 1 ? 1 : p)
    c.target.lerpVectors(m.fromT, m.toT, e)
    this.slerpDir(m.fromDir, m.toDir, e, this.tmpB)
    const d = m.fromD + (m.toD - m.fromD) * e
    this.camera.position.copy(c.target).addScaledVector(this.tmpB, d)
    this.camera.lookAt(c.target)
    if (p >= 1) {
      c.target.copy(m.toT)
      this.camera.position.copy(m.toT).addScaledVector(m.toDir, m.toD)
      this.camera.lookAt(m.toT)
      this.move = null
    }
  }

  /**
   * ★ 星辰模式（点顶部星芒）：**目标上移 + 距离拉近 + 视线朝上** 三件事一起动
   *   （参数见 STAR_* 常量），整条走同一条缓入缓出；退出时沿原路跑回 `starHome`，
   *   所以是**逐项复原**而不是近似。焦段（camera.fov）全程不动。
   */
  setStars(on: boolean): void {
    const c = this.controls
    // 星辰模式期间不做空闲表演（树已经沉出画面了，转起来只是白白费电）
    this.stopOrbit()
    this.starOn = on
    this.dirty = false
    this.lastInput = performance.now()
    // ★ 画面平移与镜头**同一段时长**（进 3s / 出 1.8s）：侧栏折叠会把内容挤出画面中心，
    //   这段横向回正必须和纵向上升同起同止，否则就是“先横着顿一下再往上”。
    //   在这里预置，只为紧跟着的那一段平移生效；普通侧栏折叠仍是 PAN_DUR。
    this.panNextDur = on ? STAR_DUR : STAR_BACK_DUR
    if (on) {
      const cur = this.tmpA.copy(this.camera.position).sub(c.target)
      this.starHome = {
        target: c.target.clone(),
        dir: cur.clone().divideScalar(cur.length() || 1),
        dist: cur.length() || 1,
      }
      // 方位角不变，只把俯角翻到 STAR_ELEV（负值 = 相机在 target 下方 = 抬头看）
      const azimuth = Math.atan2(this.starHome.dir.x, this.starHome.dir.z)
      const dir = this.dirFrom(azimuth, STAR_ELEV, this.tmpB)
      // ★ 固定距离（不是原距离的比例）：与全览距离、窗口大小、进之前手动拉多远都无关
      const dist = STAR_DIST
      const to = this.starHome.target.clone()
      // ★ 抬升量 = 两段相加：
      //   ① 解出来的**最低**抬升（树刚好全部沉出画面下方 → 画面里只剩星野）；
      //   ② STAR_CLIMB × 全览距离（超出最低量的一段富余 = 用户要的"大幅上升运动"）。
      to.y += this.solveStarRise(to, dir, dist) + (this.frameDist || 300) * STAR_CLIMB
      this.startMove(to, dir, dist, null, FIT_NODE_MAX, STAR_DUR)
    } else if (this.starHome) {
      this.startMove(
        this.starHome.target,
        this.starHome.dir,
        this.starHome.dist,
        null,
        FIT_NODE_MAX,
        STAR_BACK_DUR,
      )
    }
    this.starAnim = {
      t0: performance.now(),
      dur: on ? STAR_DUR : STAR_BACK_DUR,
      from: this.starBoost,
      to: on ? 1 : 0,
    }
    this.zoomTarget = 0
    this.panPending.set(0, 0, 0)
  }

  /**
   * ★ 解一个"抬升量"：让**整个场景**都落到画面**下边缘之外**，于是星辰模式里画面只剩星野
   *   （用户要求："画面里不出现树的部分，全是星星"）。
   *   变的是 `center` 的 Y（相机 = center + dir×dist，所以两者一起抬），其余参数固定。
   *   判据用**真实投影**（与 frameCamera / fitDistance 同源）：把相机摆到候选抬升量上，
   *   取所有候选点里最大的 NDC.y，要求它 ≤ −(1 + STAR_MARGIN)。
   *   候选点 = 所有节点（树本体）+ 地面圆盘外缘 16 向（地面，也是底盘的外包）+ 方向文字
   *   （含它自己的半高）—— 这三类分别代表"露出来会很难看"的三样东西。
   *   单调性：抬得越高所有东西越往下沉 → 二分 20 次稳收敛（约 1~2ms，只在进星辰时算一次）。
   */
  private solveStarRise(center: THREE.Vector3, dir: THREE.Vector3, dist: number): number {
    const pts: number[] = []
    for (let i = 0; i < this.g.n; i++) pts.push(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])
    const N_RIM = 16
    for (let k = 0; k < N_RIM; k++) {
      const a = (k / N_RIM) * Math.PI * 2
      pts.push(center.x + Math.cos(a) * this.groundR, this.groundY, center.z + Math.sin(a) * this.groundR)
    }
    for (const sp of this.rootLabels) {
      pts.push(sp.position.x, sp.position.y + sp.scale.y * 0.5, sp.position.z)
    }
    // 测量会临时搬相机 → 结尾原样还回去（同 fitDistance 的理由）
    const keepPos = this.camera.position.clone()
    const keepQuat = this.camera.quaternion.clone()
    const raised = center.clone()
    const p = this.tmpFit
    const cam = this.tmpC
    const maxNdcY = (rise: number): number => {
      raised.set(center.x, center.y + rise, center.z)
      this.placeCamera(raised, dir, dist)
      const inv = this.camera.matrixWorldInverse
      let m = -Infinity
      for (let i = 0; i < pts.length; i += 3) {
        // ★ 只算**相机前方**的点：相机看向 −Z，背后的点投影出来是垃圾值（实测能到 17 / 104），
        //   会把求解器一路推到无穷高（踩过）。
        cam.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(inv)
        if (cam.z > -1e-3) continue
        p.set(pts[i], pts[i + 1], pts[i + 2]).project(this.camera)
        if (p.y > m) m = p.y
      }
      return m === -Infinity ? 1 : m // 一个前方点都没有（不可能）时当作"还没出画"，别误判为满足
    }
    const limit = -(1 + STAR_MARGIN)
    let lo = 0
    let hi = Math.max(1, (this.frameDist || 300) * 0.5)
    for (let k = 0; k < 24 && maxNdcY(hi) > limit; k++) hi *= 1.5
    for (let k = 0; k < 20; k++) {
      const mid = (lo + hi) / 2
      if (maxNdcY(mid) > limit) lo = mid
      else hi = mid
    }
    this.camera.position.copy(keepPos)
    this.camera.quaternion.copy(keepQuat)
    this.camera.updateMatrixWorld(true)
    return hi
  }

  /** 每帧推进星野放大（只改两层 Points 的 size，不碰相机） */
  private applyStarBoost(): void {
    const a = this.starAnim
    if (!a.dur) return
    const p = (performance.now() - a.t0) / 1000 / a.dur
    const e = easeInOut(p < 0 ? 0 : p > 1 ? 1 : p)
    this.starBoost = a.from + (a.to - a.from) * e
    if (p >= 1) {
      this.starBoost = a.to
      a.dur = 0
    }
    for (const s of this.starLayers) {
      ;(s.pts.material as THREE.PointsMaterial).size = s.baseSize * (1 + STAR_BOOST * this.starBoost)
    }
  }

  /**
   * 按当前锚点重新全览（首屏用）。
   *   instant=true  瞬时到位（首屏 / 用户主动重取景）；
   *   instant=false 缓入缓出 —— 给"自由带还在变"的场合（例如布局入场动画期间）。
   * ⚠ 它会写绝对机位，所以顺便把星辰模式记下的"老家"清掉（否则退出时会跑回一个旧机位）。
   */
  reframe(instant = true): void {
    this.cancelFocus()
    this.starHome = null
    this.starOn = false
    this.starBoost = 0
    this.starAnim.dur = 0
    this.intent = null
    this.dirty = false
    this.userFramed = false // 回到全览 = 画幅重新由程序决定
    this.frameCamera(instant)
  }

  /**
   * 自由带的**形态**变了（横屏↔竖屏：从"左右两条栏之间的横向带"变成"抽屉上方的纵向带"）时
   * 重新取景：有 intent 就重现它（还在看同一个对象），没有就回全览。
   * 不这么做的话，新画幅下内容会按旧画幅算出的距离挂着 —— 竖屏一看就溢出。
   */
  refit(): void {
    const it = this.intent
    if (it) this.focusOn(it.mode, it.id, it.members)
    else this.reframe(false)
  }

  /**
   * ★ 四种高亮（专业类 / 课程 / 自定义集合 / 节点）**互斥**，统一从这里切换，同一时间只有一种生效。
   * 这样就不存在"某个模式忘了清另一个模式"的 bug 面。
   *   mode='none'   → 全局默认（半透明、全部可交互）
   *   mode='disc'   → id = 专业类下标
   *   mode='course' → id = 课程下标
   *   mode='set'    → id = 调用方自己的标识（View 不解释它），成员由 members 给出
   *                   —— "独立的课"（hud 里那种）用它：只高亮点名的那些知识点，
   *                      不走 COURSE_MEMBERS 的骨架归属
   *   mode='node'   → id = 节点下标，roles 由调用方传入（图例计数也要用）
   * 同时维护 `lit`：当前被点亮的节点 = 可交互集合（isInteractable）。
   */
  setView(mode: ViewMode, id: number, roles: Uint8Array | null = null, members: readonly number[] | null = null) {
    this.mode = mode
    this.modeId = mode === 'none' ? -1 : id
    this.curRoles = mode === 'node' ? roles : null
    this.courseSet =
      mode === 'course'
        ? new Set<number>(COURSE_MEMBERS[id] ?? [])
        : mode === 'set'
          ? new Set<number>(members ?? [])
          : null
    const g = this.g
    const n = g.n
    const na = this.nodeAlpha.array as Float32Array
    const hit: number[] = []

    for (let i = 0; i < n; i++) {
      const c = this.tmpColor.copy(this.baseColor[i])
      let on = false
      let a = A_NODE_LIT
      if (mode === 'none') {
        on = true
        a = A_NODE_BASE
      } else if (mode === 'disc') {
        // 根节点的"本学科"意义特殊：它代表一个方向，只要它的**子树**涉及该类就该亮
        const slot = this.rootSlotOf[i]
        on = this.discMask[id][i] === 1 || (slot >= 0 && this.rootHasDisc[slot][id] === 1)
        if (on) c.multiplyScalar(1.7)
      } else if (mode === 'course' || mode === 'set') {
        on = this.courseSet!.has(i)
      } else {
        const r = this.curRoles![i]
        on = r !== R_NONE
        if (r === R_NONE) a = A_NODE_DIM
        else if (r === R_SELF) {
          c.setRGB(1, 1, 1)
          a = A_NODE_SELF
        } else if (r === R_DOWN) {
          c.lerp(WHITE, DOWN_WHITE)
          a = A_NODE_DOWN
        } else if (r === R_RELATED) {
          c.lerp(WHITE, RELATED_WHITE).multiplyScalar(RELATED_BRIGHT)
          a = A_NODE_RELATED
        }
      }
      if (mode !== 'none' && !on) {
        c.multiplyScalar(NONE_DIM)
        a = A_NODE_DIM
      }
      if (on) hit.push(i)
      this.lit[i] = on ? 1 : 0
      if (c.r > 1) c.r = 1
      if (c.g > 1) c.g = 1
      if (c.b > 1) c.b = 1
      this.nodeMesh.setColorAt(i, c)
      na[i] = a
    }
    this.nodeAlpha.needsUpdate = true
    if (this.nodeMesh.instanceColor) this.nodeMesh.instanceColor.needsUpdate = true
    // ── 底盘 ──
    // ★ 三个模式用**同一套判据**：把「该选择涉及的知识点 + 它们的全部前置」各记 1 票，
    //   再按根归一化（weightsForNodes / weightsForDisc 都基于 closureRoots）。
    //   node   → 选中的那一个（→ 选中 + 全部前置）
    //   course → 全部课程成员（→ 成员 + 全部前置）
    //   disc   → 该类全部成员（→ 成员 + 全部前置）
    // ★ 参与度是连续量，不是开关 → 只被"顺带"牵动的方向自然很淡。
    let deck: number[] | null = null
    if (mode === 'disc') deck = this.weightsForDisc(id)
    else if (mode === 'course' || mode === 'set') deck = this.weightsForNodes(hit)
    else if (mode === 'node') deck = this.weightsForNodes([id])
    this.applyDeck(deck)
    this.applyEdges()

    // ★ 默认态把**深度写入打开**，让 z-buffer 决定前后关系。
    //   原因：InstancedMesh 只能整批绘制一次，实例的绘制顺序 = 实例下标顺序
    //   ×（也就是 nodes.json 的录入顺序，与深度无关）→ 归一化混合下
    //   “远的点混在近的点上面” = 前后关系看着是错的。
    //   为什么只在默认态开：半透明片元写深度会把后面“挖空”（后面的片元深度测试直接失败），
    //   所以 alpha 越低代价越大 —— 默认态节点 alpha 0.9，挖空只有 10%（实测几乎看不出）；
    //   高亮态压暗节点 alpha 0.2，挖空达 80%，会把后面的亮点直接挡没，所以不开。
    //   边不写深度：边 alpha 仅 0.4，靠多层叠加做“薄雾”，挖空代价太大。
    this.nodeMat.depthWrite = mode === 'none'
    // ★ 高亮态改用"只让实心节点写深度"的预写通道补上遮挡（见构造函数的 nodeSolid）：
    //   这样方向文字能被高亮节点挡住，而压暗的节点仍不写深度、不会“挖空”后面的亮点。
    this.nodeSolid.visible = mode !== 'none'
    // 边不写深度：实测「边也写深度」会让树心区 3.5% 的像素改变——
    //   0.4 alpha 的边靠多层叠加做薄雾，一旦写深度，后面的边段被直接丢掉（挖空 60%）。
    //   侧效果：近处的边不再被远处的点盖住（点与点的顺序已经正确了，交叉处肉眼几乎看不出）
    this.lineMat.depthWrite = false
  }

  /** 只有当前被点亮的节点可交互；全局默认状态（mode='none'）下全部可交互 */
  isInteractable(i: number): boolean {
    return i >= 0 && i < this.g.n && this.lit[i] === 1
  }

  /**
   * 重写全部边的颜色与透明度。分支与 setView 的 mode 一一对应：
   *   node   → 前置链纯白不透明；下游 / 同课程子图内部渐变；其余中性灰且很透
   *   course / set → 两端都在集合内的边高亮；否则中性灰且很透
   *   disc   → 两端都属于该专业类的边高亮；否则中性灰且很透
   *   none   → 全部默认半透明
   */
  private applyEdges() {
    const g = this.g
    const R = this.curRoles
    const C = this.courseSet
    for (let i = 0; i < this.edgeBase.length; i++) {
      let k = this.edgeBase[i]
      let style = 0 // 0 = 渐变高亮 · 1 = 中性灰 · 2 = 纯白
      let alpha = A_EDGE_BASE
      if (R) {
        const ra = R[g.preFrom[i]]
        const rb = R[g.preTo[i]]
        const aOn = ra === R_SELF || ra === R_UP
        const bOn = rb === R_SELF || rb === R_UP
        if (ra === R_NONE || rb === R_NONE) {
          style = 1
          alpha = A_EDGE_DIM
        } else {
          alpha = A_EDGE_LIT
          if (aOn && bOn) style = 2
          else k *= 1.4
        }
      } else if (C) {
        if (C.has(g.preFrom[i]) && C.has(g.preTo[i])) {
          k *= 1.6
          alpha = A_EDGE_LIT
        } else {
          style = 1
          alpha = A_EDGE_DIM
        }
      } else if (this.mode === 'disc') {
        const m = this.discMask[this.modeId]
        if (m[g.preFrom[i]] === 1 && m[g.preTo[i]] === 1) {
          k *= 1.6
          alpha = A_EDGE_LIT
        } else {
          style = 1
          alpha = A_EDGE_DIM
        }
      }
      if (style === 1) this.writeEdgeGrey(i, alpha)
      else if (style === 2) this.writeEdgeWhite(i, alpha)
      else this.writeEdge(i, k, alpha)
    }
    this.lineColor.needsUpdate = true
  }

  setSelected(i: number) {
    if (i === this.selected) return
    const prev = this.selected
    this.selected = i
    if (prev >= 0) this.applyScale(prev, R_BASE)
    if (i >= 0) this.applyScale(i, R_SELECTED)
    this.nodeMesh.instanceMatrix.needsUpdate = true
    // 底盘不在这里动 —— 它由 setView（按高亮集合涉及的根）决定
  }

  private applyScale(k: number, r: number) {
    const s = r / R_BASE
    this.m4.makeScale(s, s, s)
    this.m4.setPosition(this.pos[k * 3], this.pos[k * 3 + 1], this.pos[k * 3 + 2])
    this.nodeMesh.setMatrixAt(k, this.m4)
  }

  /**
   * 返回节点下标；-1 = 未命中。
   * onlyInteractive=true 时**穿过**未点亮的（灰色）节点 —— 灰色是失效层，不是遮挡物：
   * 射线遇到灰点不返回，继续往后找第一个真正点亮的节点，
   * 所以被灰点挡住的亮点依然选得到（intersectObject 已按距离升序）。
   */
  pick(clientX: number, clientY: number, onlyInteractive = false): number {
    const rect = this.renderer.domElement.getBoundingClientRect()
    // ★ 画面虽然被 setViewOffset 平移过，这里也**不需要**补偿：
    //   `setFromCamera` 走的是与渲染完全相同的投影矩阵（P'），所以同样的 NDC 一定
    //   对应该 NDC 在屏幕上画出来的那条射线 —— 多减一个偏移反而会错位（踩过）。
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObject(this.nodeMesh)
    for (const h of hits) {
      const id = h.instanceId
      if (id === undefined) continue
      if (!onlyInteractive || this.lit[id] === 1) return id
    }
    return -1
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
    // ★ 尺寸变了，setViewOffset 的 fullSize 也得重写（否则偏移量会按旧尺寸换算）
    this.applyViewOffset()
    if (this.introOn) this.placeIntroCamera()
  }

  // ══ 开屏：同一个 3D 场景的两种显示状态 ═══════════════════════════════════
  //   开屏 = 相机正俯视底盘、底盘收成一枚等宽七色细环（与欢迎层 SVG 环逐像素同形）、
  //          节点 / 连线 / 方向文字 / 地面全透明、星空极淡。
  //   进场 = endIntro：相机从俯视**倒向**标准机位（球坐标插值，边倾倒边转到标准方位），
  //          同时 introMix 0→1：环展开成正式底盘，树与其余元素淡入。
  //   ⚠ 只改显示属性与相机；不碰 controls 的配置以外的任何交互状态（上一版的教训）。

  /** 进入开屏：ringPx = 欢迎层 SVG 环的外沿像素半径（相机距离据此解出，使两者同大） */
  beginIntro(ringPx: number): void {
    this.introOn = true
    this.introPx = ringPx
    this.controls.enabled = false
    this.introMix = 0
    this.introStars = 0
    this.applyIntroLook()
    this.placeIntroCamera()
  }

  /**
   * 开屏镜头是否还在飞（开屏状态中，或进场镜头补间还没落地）。
   * ★ 首屏默认聚焦要等它落地再走 —— 否则聚焦补间会和 endIntro 抢同一个相机。
   */
  get introFlying(): boolean {
    return this.introOn || this.introMove !== null
  }

  /** 交接后把星空淡入到开屏亮度（只是背景气氛，不影响环） */
  introStarsTo(to: number, dur: number): void {
    this.introTween = { t0: performance.now(), dur, m0: this.introMix, m1: this.introMix, s0: this.introStars, s1: to }
  }

  /** 离开开屏：镜头倒向全览机位 + 底盘展开 + 其余元素淡入，dur 秒 */
  endIntro(dur: number): void {
    if (!this.introOn) return
    const fromT = this.controls.target.clone()
    const fromDir = this.tmpA.copy(this.camera.position).sub(fromT)
    const d0 = fromDir.length() || 1
    fromDir.divideScalar(d0)
    const az0 = Math.atan2(fromDir.x, fromDir.z)
    const el0 = Math.asin(Math.max(-1, Math.min(1, fromDir.y)))
    // 借 reframe 解出全览机位（会瞬时摆过去），读完再摆回开屏机位，从这里起跑
    this.introOn = false
    this.reframe(true)
    const toT = this.controls.target.clone()
    const off = this.tmpB.copy(this.camera.position).sub(toT)
    const d1 = off.length() || 1
    off.divideScalar(d1)
    const az1raw = Math.atan2(off.x, off.z)
    const el1 = Math.asin(Math.max(-1, Math.min(1, off.y)))
    const az1 = az0 + Math.atan2(Math.sin(az1raw - az0), Math.cos(az1raw - az0)) // 最短弧
    this.camera.far = Math.max(this.camera.far, d0 * 3)
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(fromT)
    this.camera.position.copy(fromT).addScaledVector(fromDir, d0)
    this.camera.lookAt(fromT)
    this.controls.enabled = true
    this.introMove = { t0: performance.now(), dur, fromT, toT, az0, az1, el0, el1, d0, d1 }
    this.introTween = { t0: performance.now(), dur, m0: this.introMix, m1: 1, s0: this.introStars, s1: 1 }
    // 镜头落地后立即开始缓慢自转（与原来首屏的行为一致）
    this.lastInput = performance.now() - IDLE_MS
  }

  /** 开屏机位的距离：底盘外沿（世界半径 deckR）正好投影成 introPx 像素 */
  private introDist(): number {
    const H = this.renderer.domElement.clientHeight || innerHeight
    const t = Math.tan(((this.camera.fov / 2) * Math.PI) / 180)
    return (this.deckR * (H / 2)) / (Math.max(1, this.introPx) * t)
  }

  /**
   * 正俯视底盘中心。方位角取 π − A：屏幕上方 = 世界 −(sinθ, cosθ)，右 = (cosθ, −sinθ)，
   * 于是世界角 A（第 0 扇区起点）恰好落在 9 点钟、角度增大方向为顺时针 ——
   * 与 SVG 环（rotate(180) 后从 9 点钟顺时针）完全一致。
   */
  private placeIntroCamera(): void {
    const dist = this.introDist()
    const az = Math.PI - this.deckA0
    const dir = this.tmpA.set(Math.sin(INTRO_POLAR) * Math.sin(az), Math.cos(INTRO_POLAR), Math.sin(INTRO_POLAR) * Math.cos(az))
    const target = new THREE.Vector3(0, this.deckY, 0)
    this.camera.far = Math.max(this.camera.far, dist * 3)
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(target)
    this.placeCamera(target, dir, dist)
  }

  /** 按 introMix / introStars 写各图层的显示属性 */
  private applyIntroLook(): void {
    const m = this.introMix
    // 树（节点 / 连线）在底盘展开过半后才浮现，避免和"环倒下去"的动作抢戏
    const tree = Math.max(0, Math.min(1, (m - 0.3) / 0.7))
    ;(this.nodeMesh.material as THREE.Material).opacity = tree
    this.nodeMesh.visible = tree > 0.001
    this.lineMat.opacity = tree
    if (this.groundMat) this.groundMat.opacity = m * this.groundFade
    for (const s of this.starLayers) (s.pts.material as THREE.PointsMaterial).opacity = this.introStars
    this.layoutDeck() // 底盘形状 + 方向文字（applyDeck 里按 introMix 算不透明度）
  }

  private applyIntroTween(now: number): void {
    const tw = this.introTween
    if (!tw) return
    const p = Math.min(1, (now - tw.t0) / 1000 / Math.max(1e-3, tw.dur))
    const e = easeInOut(p)
    this.introMix = tw.m0 + (tw.m1 - tw.m0) * e
    this.introStars = tw.s0 + (tw.s1 - tw.s0) * e
    this.applyIntroLook()
    if (p >= 1) this.introTween = null
  }

  private applyIntroMove(now: number): void {
    const m = this.introMove
    if (!m) return
    const p = Math.min(1, (now - m.t0) / 1000 / m.dur)
    const e = easeInOut(p)
    const c = this.controls
    c.target.lerpVectors(m.fromT, m.toT, e)
    const az = m.az0 + (m.az1 - m.az0) * e
    const el = m.el0 + (m.el1 - m.el0) * e
    const d = m.d0 + (m.d1 - m.d0) * e
    this.dirFrom(az, el, this.tmpB)
    this.camera.position.copy(c.target).addScaledVector(this.tmpB, d)
    this.camera.lookAt(c.target)
    if (p >= 1) this.introMove = null
  }

  render() {
    // 真实 delta 喂给 OrbitControls：自转速度与帧率无关（掉帧不会变慢/变快）
    const now = performance.now()
    const dt = this.frameAt ? Math.min(0.1, (now - this.frameAt) / 1000) : 0
    this.frameAt = now
    this.applyIntroTween(now)
    this.updateGroundFade()
    if (this.introOn) {
      // 开屏：相机钉死（不自转 / 不缩放 / 不缓动），只保留画面平移（开屏锚点恒为 0）
      this.applyPan()
      this.renderer.render(this.scene, this.camera)
      return
    }
    this.stepOrbit(dt)
    this.controls.update(dt)
    this.tickIdle(now)
    this.applyDampedZoom()
    this.applyMove()
    this.applyIntroMove(now)
    this.applyStarBoost()
    this.applyDampedPan()
    this.applyPan()
    this.renderer.render(this.scene, this.camera)
  }

  /**
   * ★ 大地圆盘的「地平线淡出」（用户要求）。
   *
   * 为什么需要：地面是一片 `CircleGeometry`（单面，法线朝上）。镜头一旦压到地平面以下，
   * 背面剔除就会让它**整块瞬间消失** —— 这就是“镜头移到地下，那圈灰蒙蒙的渐变突然没了”。
   * 硬切很难看，而且切在半空中更难看。
   *
   * 做法：按相机俯角连续地给一个 0..1 的系数 —— 接近地平线就淡出，钻到地下就是 0。
   *   sinEle = 相机高出地平面的高度 / 相机到盘心的距离（0 = 正趴在地平线上）
   *   在 [LO, HI] 之间用 smoothstep（两端斜率为 0）过渡，所以淡出很“缓”。
   * 这样“消失”变成“渐渐褪去”，背面剔除那一下发生在已经完全透明之后，看不出来。
   * ⚠ 它只乘在 opacity 上，量级由 intro 的 m（开屏展开）再乘一次。
   */
  private updateGroundFade(): void {
    if (!this.groundMat) return
    const cam = this.camera.position
    const dy = cam.y - this.groundY
    const r = Math.hypot(cam.x, dy, cam.z) || 1
    const sinEle = dy / r
    const t = Math.max(0, Math.min(1, (sinEle - GROUND_FADE_LO) / (GROUND_FADE_HI - GROUND_FADE_LO)))
    this.groundFade = t * t * (3 - 2 * t)
    this.groundMat.opacity = this.introMix * this.groundFade
  }

  /**
   * 滚轮缩放：只把「目标距离」记下来，每帧向它逼近 dampingFactor 的比例
   * （与旋转/平移同一个系数，所以手感一致）。
   * 必须在 `controls.update()` **之后**改 camera.position ——
   * OrbitControls 每次 update 会先从当前相机位置反推球坐标，所以改动会被它接住。
   */
  private applyDampedZoom() {
    if (this.zoomTarget <= 0) return
    const c = this.controls
    const dir = this.tmpDir.copy(this.camera.position).sub(c.target)
    const cur = dir.length()
    if (cur < 1e-6) return
    const f = c.enableDamping ? c.dampingFactor : 1
    const next = cur + (this.zoomTarget - cur) * f
    // 足够接近就吸附到目标并结束，避免无限逼近
    const near = Math.abs(this.zoomTarget - cur) <= Math.max(cur * 1e-3, 0.01)
    this.camera.position.copy(c.target).addScaledVector(dir.divideScalar(cur), near ? this.zoomTarget : next)
    if (near) this.zoomTarget = 0
  }

  /** 把一次缩放意图乘进目标距离（含 min/maxDistance 夹取） */
  private zoomBy(f: number) {
    const c = this.controls
    if (!c.enabled || !Number.isFinite(f) || f <= 0) return
    const cur = this.zoomTarget > 0 ? this.zoomTarget : this.camera.position.distanceTo(c.target)
    const want = cur * f
    this.zoomTarget = Math.min(c.maxDistance, Math.max(c.minDistance, want))
    // 用户在挑画幅：空闲自动取景不要再插手（见 userFramed）
    this.userFramed = true
  }

  /**
   * 滚轮/双指滑动、Shift+拖 的平移：累加到 panPending，由 applyDampedPan 每帧阻尼消耗
   * （与 OrbitControls 给旋转/平移的 dampingFactor 同一套手感）。
   * ⚠ 只看 `enabled`，**不看 `enablePan`**：双指手势期间会把 `enablePan` 关掉（为了不让
   * OrbitControls 的 TOUCH.TWO 再叠一层平移），而那时的水平平移正是走这里。
   */
  private panByPixels(dx: number, dy: number) {
    const c = this.controls
    if (!c.enabled) return
    const el = this.renderer.domElement
    const dist = this.camera.position.distanceTo(c.target)
    // 屏幕像素 → 世界单位：视口高度对应的世界高度 = 2·dist·tan(fov/2)
    const k = (2 * dist * Math.tan(((this.camera.fov / 2) * Math.PI) / 180)) / (el.clientHeight || 1)
    // 相机右/上向量（屏幕空间平移，与 OrbitControls 的 screenSpacePanning 一致）
    const right = this.tmpDir.setFromMatrixColumn(this.camera.matrix, 0)
    const up = this.tmpUp.setFromMatrixColumn(this.camera.matrix, 1)
    this.panPending.addScaledVector(right, dx * k).addScaledVector(up, dy * k)
    // 平移同样是"用户自己构图"：空闲自动取景不要再插手（见 userFramed）
    this.userFramed = true
  }

  /** 每帧把待平移量消耗掉一部分（相机与 target 同步位移，所以旋转中心不变） */
  private applyDampedPan() {
    if (this.panPending.lengthSq() < 1e-8) {
      this.panPending.set(0, 0, 0)
      return
    }
    const c = this.controls
    const f = c.enableDamping ? PAN_DAMP : 1
    this.camera.position.addScaledVector(this.panPending, f)
    c.target.addScaledVector(this.panPending, f)
    this.panPending.multiplyScalar(1 - f)
  }

  /**
   * 滚轮的唯一入口。
   * ★ 规则只有两条（用户要求：**滚动永远缩放**，任何情况下都不能变成“画面上下跑”）：
   *   ① 普通滚动 / 捏合 / Ctrl+滚轮 → 缩放；
   *   ② 只有 Shift + 滚轮（或启动时 `?wheel=pan`）才平移 —— 显式意图，不靠猜设备。
   * 左键旋转 / 右键平移仍在 OrbitControls 里。
   */
  private onWheel(e: WheelEvent) {
    // 用户一滚，程序化的聚焦缓动就交还给用户
    this.cancelFocus()
    this.onUserInput()
    const c = this.controls
    if (!c.enabled) return
    e.preventDefault() // 同时拦住浏览器的页面缩放与两指返回手势
    // deltaMode 归一化成像素：行(1)×16、页(2)×100
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1
    const px = e.deltaY * k
    const pxX = e.deltaX * k
    // 双指捏合（Chrome 给它补了 ctrlKey；真按 Ctrl 滚滚轮结果一样）
    if (e.ctrlKey) {
      if (!px) return
      const per = Math.abs(px) >= CTRL_NOTCH_PX ? ZOOM_PER_PX_CTRL : ZOOM_PER_PX_PAD
      this.zoomBy(1 + px * per) // 上滚（px<0）→ f<1 → 距离变小 = 放大
      return
    }
    // ① 缩放（默认）。Shift 按下 = 明确要平移，跳过缩放。
    if (this.wheelMode === 'zoom' && !e.shiftKey) {
      if (px) this.zoomBy(1 + px * ZOOM_PER_PX_MOUSE)
      return
    }
    // ② 平移（Shift + 滚轮，或 ?wheel=pan）。方向与**可滚动容器**一致：页面滚动
    //   deltaY 像素的效果是内容上移 deltaY 像素，等价于相机沿 up **反向**移动；横向同理。
    //   这样 OS 的"自然滚动"开关自动被 delta 符号带进来，不需要我们判方向。
    if (px || pxX) this.panByPixels(pxX, -px)
  }

  /**
   * 触摸屏（路线见文件上方「输入与交互」第四条）。
   * OrbitControls 只负责**单指旋转**；两指的一切都归这里（因为要同时做两件事：
   *   · 间距变化 → 捏合缩放；
   *   · 重心竖直拖 → 拖拽缩放（用户要求 2026-11）；重心水平拖 → 平移。
   * 所以两指落下时临时把 `enablePan` 关掉，否则 OrbitControls 会用自己的 TOUCH.TWO=PAN
   * 再叠一层平移，竖直方向就会“一边缩放一边上下跑”。
   * ⚠ 测试用合成 PointerEvent 时要先屏蔽 setPointerCapture（否则会中断 OrbitControls 的手势）。
   */
  private onGestureDown(e: PointerEvent) {
    if (!this.controls.enabled) return
    if (e.pointerType !== 'touch') {
      if (e.button === 1) e.preventDefault() // 拦掉 Windows 中键自动滚动
      return
    }
    this.touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    // 触屏：摸到画布就算"在看东西"，空闲计时归零
    this.onUserInput()
    // 触点数变了 → 只重算基准，**不施加缩放/平移**，否则换指/加减指瞬间会跳一下
    this.pinchPrev = this.pinchDistance()
    this.syncGestureBase()
    // 合成事件（测试）没有真实 pointer，setPointerCapture 会抛；真实触摸不会
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }

  /** 两指以上的手势期间，平移由我们自己算（见 onGestureMove），先把 OrbitControls 的 TOUCH.TWO 让开 */
  private syncGestureBase(): void {
    const two = this.touchPts.size >= 2
    this.controls.enablePan = !two
    if (two) {
      const c = this.centroid()
      this.centroidPrev.x = c.x
      this.centroidPrev.y = c.y
    }
  }

  private onGestureMove(e: PointerEvent) {
    if (!this.controls.enabled || e.pointerType !== 'touch') return
    const p = this.touchPts.get(e.pointerId)
    if (!p) return
    p.x = e.clientX
    p.y = e.clientY

    // ── 双指：捏合 + 拖拽（竖直→缩放，水平→平移）──
    if (this.touchPts.size >= 2) {
      const d = this.pinchDistance()
      const c = this.centroid()
      const dx = c.x - this.centroidPrev.x
      const dy = c.y - this.centroidPrev.y
      let f = 1
      // ① 间距变化 → 捏合缩放（撑开 = 放大）
      if (d > 0 && this.pinchPrev > 0) f *= this.pinchPrev / d
      // ② 重心竖直拖 → 拖拽缩放（手指向上 = 放大）；水平分量不参与缩放
      f *= 1 + dy * ZOOM_PER_PX_TOUCH
      if (f !== 1 && Number.isFinite(f)) this.zoomBy(f)
      // ③ 重心水平拖 → 平移（竖直方向留给缩放，所以只喂 x）。
      //   取负号：与 OrbitControls 的 panLeft 同向 —— 内容跟着手指走（手右移，画面右移）。
      if (dx) this.panByPixels(-dx, 0)
      this.pinchPrev = d
      this.centroidPrev.x = c.x
      this.centroidPrev.y = c.y
      return
    }

    // ── 单指：什么都不做（旋转交给 OrbitControls）──
    this.pinchPrev = this.pinchDistance()
  }

  private onGestureUp(e: PointerEvent) {
    if (this.touchPts.delete(e.pointerId)) {
      this.pinchPrev = this.pinchDistance()
      this.syncGestureBase() // 少于两指 → 把平移权交回 OrbitControls
    }
  }

  /** 最早两个触点的间距（不足两指 = 0）；Map 保持插入顺序，所以换指也稳定 */
  private pinchDistance(): number {
    const it = this.touchPts.values()
    const a = it.next()
    if (a.done) return 0
    const b = it.next()
    if (b.done) return 0
    return Math.hypot(a.value.x - b.value.x, a.value.y - b.value.y)
  }

  /** 最早两个触点的重心（不足两指 = 0,0） */
  private centroid(): { x: number; y: number } {
    const it = this.touchPts.values()
    const a = it.next()
    if (a.done) return { x: 0, y: 0 }
    const b = it.next()
    if (b.done) return { x: a.value.x, y: a.value.y }
    return { x: (a.value.x + b.value.x) / 2, y: (a.value.y + b.value.y) / 2 }
  }

  /**
   * ★ 双击放大 / 还原（触屏，用户要求 2026-11）。
   * 直接落到全览距离的一半以下就不再继续放大 —— 再双击一次回全览，
   * 这样"放大 → 还原"成一个可逆的循环，不需要用户自己缩回去。
   */
  doubleTapZoom(): void {
    if (!this.controls.enabled) return
    // 与滚轮一致：一动手就放弃程序化聚焦，空闲计时归零
    this.cancelFocus()
    // 与滚轮/手势一致：双击也算"用户自己在构图"，空闲自动取景不要马上把画幅拉回去
    this.onUserInput()
    const cur = this.camera.position.distanceTo(this.controls.target)
    const fit = this.frameDist || cur
    if (cur <= fit * 0.5) this.reframe(false)
    else this.zoomBy(DOUBLE_TAP_ZOOM)
  }
}
