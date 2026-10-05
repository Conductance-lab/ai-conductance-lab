// 右侧「课」列表的数据（**纯前端示例**，没有后端）。
//
// ★ 与 data/courses.json 里那些 COURSES 的区别，别混：
//   · COURSES（大课程）是**知识骨架的一部分** —— 每个知识点靠 `courses` 字段挂在它下面，
//     它决定「同课程」高亮、卡片里的"所属课程"，一门课覆盖几百个知识点。
//   · 这里的 MiniCourse 是**独立的课**（讲座 / 速通 / 项目课那种），是内容产品，
//     只挑若干知识点来讲，可能整门落在一门大课程里（速通手册），也可能横跨好几门。
//   所以 MiniCourse 的知识点用**显式 id 列表**描述，而不是从骨架里算出来。
import { NODE_INDEX } from './data'

export interface MiniCourse {
  id: string
  name: string
  nameEn: string
  /** 出品方（直接就是昵称，卡片上不写"出品"二字） */
  provider: string
  /** 涵盖的知识点（nodes.json 里的 id）。示例数据，故意与大课程 mcu 有交叠。 */
  nodes: string[]
  /** 浏览数据：多少人学过 */
  learners: number
  /** 封面矢量图的主色相（0-360） */
  hue: number
  /** 是否在"推荐课程"里 */
  recommended: boolean
  /** 是否在"我的课程"里（已报名） */
  enrolled: boolean
  /** 一句话简介 */
  blurb: string
}

export const MINI_COURSES: MiniCourse[] = [
  {
    id: 'mcu-quick',
    name: '嵌入式单片机速通手册',
    nameEn: 'Embedded MCU in One Sitting',
    provider: 'AICLASS 实验室',
    // 从 0 到能点亮一颗 LED：只挑"数字世界的地基"，不含总线与高级外设
    nodes: [
      'logic_level',
      'gpio_port',
      'gpio_pushpull',
      'gpio_input',
      'pull_resistor',
      'irq_concept',
      'isr',
      'timer_base',
      'timer_irq',
      'uart_frame',
      'reset',
    ],
    learners: 12840,
    hue: 205,
    recommended: true,
    enrolled: true,
    blurb: '一次坐下来，从数字电平走到串口打印 —— 只讲最低限度够用的那部分。',
  },
  {
    id: 'mcu-project',
    name: '一个项目学完单片机',
    nameEn: 'Learn MCU by Shipping a Project',
    provider: 'AICLASS × 芯火工坊',
    // 以"做一个能跑的装置"为主线：电源/驱动/人机接口/通信/可靠性
    nodes: [
      'voltage_reference',
      'dc_power',
      'mosfet',
      'gpio_opendrain',
      'timer_base',
      'pwm',
      'input_capture',
      'qei',
      'uart',
      'uart_dma',
      'i2c',
      'adc',
      'wdt',
      'low_power',
    ],
    learners: 8241,
    hue: 285,
    recommended: true,
    enrolled: false,
    blurb: '手里的板子不点亮不算学会：电源、驱动、编码器、通信一次串起来。',
  },
  {
    id: 'analog-prereq',
    name: '模拟电路先修：从电势到 ADC',
    nameEn: 'Analog Warm-up: Potential to ADC',
    provider: '开物学堂',
    nodes: ['voltage_reference', 'dc_power', 'mosfet', 'logic_level', 'pull_resistor', 'adc'],
    learners: 5286,
    hue: 168,
    recommended: true,
    enrolled: true,
    blurb: '先把"电压到底是什么"讲清楚，再进 ADC —— 给模电恐惧症的止血包。',
  },
  {
    id: 'comm-kit',
    name: '通信三件套：UART · I²C · SPI',
    nameEn: 'Serial Buses: UART, I2C, SPI',
    provider: '芯火工坊',
    nodes: ['serial_basics', 'uart_frame', 'uart', 'uart_dma', 'i2c', 'spi'],
    learners: 15360,
    hue: 28,
    recommended: true,
    enrolled: false,
    blurb: '三种总线的差别用一张时序图讲完；之后再看到"总线"两个字就不慌。',
  },
  {
    id: 'irq-timer',
    name: '中断与定时器进阶',
    nameEn: 'Interrupts & Timers, In Depth',
    provider: '开物学堂',
    nodes: ['irq_concept', 'nvic', 'isr', 'timer_base', 'timer_irq', 'pwm', 'input_capture', 'qei'],
    learners: 9130,
    hue: 260,
    recommended: true,
    enrolled: true,
    blurb: '优先级、嵌套、抢占与尾链：中断没搞懂时遇到的所有怪现象都在这里。',
  },
  {
    id: 'lowpower',
    name: '低功耗与可靠性实战',
    nameEn: 'Low Power & Reliability',
    provider: 'AICLASS × 芯火工坊',
    nodes: ['low_power', 'wdt', 'reset', 'clock_tree', 'dma'],
    learners: 4720,
    hue: 118,
    recommended: true,
    enrolled: false,
    blurb: '电池要用一年、现场不能死机：休眠策略、看门狗与复位来源排查。',
  },
  {
    id: 'min-board',
    name: '从零搭一块最小系统板',
    nameEn: 'Build a Minimal System Board',
    provider: '芯火工坊',
    nodes: ['dc_power', 'voltage_reference', 'mosfet', 'clock_tree', 'pull_resistor', 'logic_level', 'gpio_pushpull'],
    learners: 22480,
    hue: 340,
    recommended: true,
    enrolled: false,
    blurb: '供电、复位、时钟、下载口 —— 一块能跑起来的最小系统到底需要什么。',
  },
]

/** 课程 → 节点下标（过滤掉数据里不存在的 id，避免一行数据打错就整页崩） */
export const MINI_MEMBERS: number[][] = MINI_COURSES.map(c => {
  const out: number[] = []
  const missing: string[] = []
  for (const id of c.nodes) {
    const i = NODE_INDEX.get(id)
    if (i === undefined) missing.push(id)
    else out.push(i)
  }
  if (missing.length) console.warn(`[课] ${c.name} 有 ${missing.length} 个知识点 id 不在数据里：`, missing)
  return out
})

// ── 展示用的小工具 ──

/**
 * 词元数 → 数值 + 单位（K / M / G / T / P，千进制，三位有效数字）。
 * 例：12840 → {v:'12.8', u:'K'}；2_410_000_000 → {v:'2.41', u:'G'}
 */
export function formatTokens(n: number): { v: string; u: string } {
  const UNITS = ['', 'K', 'M', 'G', 'T', 'P']
  let x = Math.max(0, n)
  let i = 0
  while (x >= 1000 && i < UNITS.length - 1) {
    x /= 1000
    i++
  }
  const v = i === 0 ? String(Math.round(x)) : x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2)
  return { v, u: UNITS[i] }
}

/** 人数 → 「1.28 万」这种中文习惯的写法（< 1 万就直给） */
export function formatPeople(n: number): string {
  if (n < 10000) return n.toLocaleString('zh-CN')
  return `${(n / 10000).toFixed(n < 100000 ? 2 : 1)} 万`
}

// ── 封面：按课程 id 确定性生成的「AI 矢量图」 ──
// 不引任何图片资源：一串种子 → 一批散点 + 近邻连线，画成知识图谱的样子。
// 同一门课永远得到同一张图（PRNG 种子取自 id 的哈希）。
function seedOf(s: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h || 1
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >> 17
    s ^= s << 5
    s >>>= 0
    return s / 4294967296
  }
}

const COVER_W = 112
const COVER_H = 64

/** 一张封面 SVG（内联字符串，宽度自适应容器） */
export function coverSvg(c: MiniCourse): string {
  const rand = rng(seedOf(c.id))
  const pts: [number, number, number][] = []
  for (let i = 0; i < 11; i++) {
    pts.push([6 + rand() * (COVER_W - 12), 8 + rand() * (COVER_H - 16), rand()])
  }
  // 近邻连线：距离 < 42 才连，最多 16 条 —— 太密就看不出结构了
  const lines: string[] = []
  for (let i = 0; i < pts.length && lines.length < 16; i++) {
    for (let j = i + 1; j < pts.length && lines.length < 16; j++) {
      const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])
      if (d < 42) {
        lines.push(
          `<line x1="${pts[i][0].toFixed(1)}" y1="${pts[i][1].toFixed(1)}" x2="${pts[j][0].toFixed(1)}" y2="${pts[j][1].toFixed(1)}"/>`,
        )
      }
    }
  }
  const dots = pts
    .map(
      ([x, y, t]) =>
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.4 + t * 2.2).toFixed(1)}" opacity="${(0.55 + t * 0.45).toFixed(2)}"/>`,
    )
    .join('')
  const gid = `cvg-${c.id}`
  const a = `hsl(${c.hue} 88% 58%)`
  const b = `hsl(${(c.hue + 46) % 360} 78% 40%)`
  return `<svg class="cover" viewBox="0 0 ${COVER_W} ${COVER_H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${b}"/>
      <stop offset="1" stop-color="${a}"/>
    </linearGradient>
  </defs>
  <rect width="${COVER_W}" height="${COVER_H}" rx="8" fill="url(#${gid})"/>
  <g stroke="#fff" stroke-width="0.9" opacity="0.42" fill="none">${lines.join('')}</g>
  <g fill="#fff">${dots}</g>
</svg>`
}
