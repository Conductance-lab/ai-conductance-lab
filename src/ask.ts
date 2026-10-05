/**
 * 顶部 AI 提问条 + 回复窗 —— 「星辰模式」的界面层。
 *
 * 职责边界（与 panel / hud / detail / user 同一规格）：
 *   · 只拥有 `#askBar` / `#askPanel` 里的 DOM 和它们自己的小交互（输入、示例提示词、卡片点击）；
 *   · **不碰任何布局类**（body class 一律由 sidebar.ts 的 applyLayout 写）；
 *   · 所有"有副作用"的动作都从 hooks 回上层；
 *   · 宽度与水平位置由上层每帧喂进来的"自由带"决定（见 setBand）—— 于是它**结构上不可能**
 *     压住任何一侧栏：项目最多同时开两列，自由带恒 ≥ 560px。
 *
 * 后端还没接：`AskReply` 就是留给真接口的结构（intro + picks + tools），
 * sidebar.ts 里的 `replyFor()` 目前是本地假回答，将来换成一次请求即可。
 */

export type AskPick = {
  /** 跳到哪一类内容：主题课（set）/ 标准课程（course）/ 知识点（node） */
  kind: 'set' | 'course' | 'node'
  id: number
  title: string
  sub?: string
}

export type AskReply = {
  /** 回复正文（纯文本，换行用 \n） */
  intro: string
  /** 推荐出来的内容卡片（点了会跳转） */
  picks: AskPick[]
  /** 工具调用痕迹 —— 真接口接进来后把"调用了哪个工具"填这里，UI 只负责显示 */
  tools?: string[]
}

export interface AskHooks {
  /** 用户按了回车 / 点了确定（文本已 trim，非空） */
  onSend(text: string): void
  /** 点了语音按钮（POC 里只提示未接入） */
  onVoice(): void
  /** 点了推荐卡片 */
  onPick(p: AskPick): void
  /** 收起星辰模式（✕ 或 Esc） */
  onClose(): void
}

export interface Ask {
  open(): void
  close(): void
  /** "思考中"占位（真接口接上后由请求的开始/结束驱动） */
  setBusy(on: boolean): void
  /** 追加一问一答（问答内容由上层给） */
  push(text: string, reply: AskReply): void
  /** 清空对话、回到初始的示例提示词态 */
  reset(): void
  /** 每帧由上层喂自由带（CSS 变量驱动，改到值变了才写） */
  setBand(offsetX: number, spanW: number): void
}

/** 与顶部搜索钮**同一颗**四角星芒（保持视觉一致；见 index.html 的 .searchBtn） */
const SPARK_PATH =
  'M12 1.6C12.9 8.5 15.5 11.1 22.4 12C15.5 12.9 12.9 15.5 12 22.4C11.1 15.5 8.5 12.9 1.6 12C8.5 11.1 11.1 8.5 12 1.6Z'

/** 初始示例提示词（用户要求"窗里应该有一个默认提示词"） */
const EXAMPLES = [
  '我想入门单片机，从哪开始？',
  '推荐一门能做出小项目的课',
  '「前置知识」是什么意思？',
  '有没有适合零基础的数据课？',
]

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 换行 → <br>（回复正文只支持这一种格式，够用且不会被注入） */
const lines = (s: string): string => esc(s).replace(/\n/g, '<br>')

export function createAsk(hooks: AskHooks): Ask {
  const bar = document.getElementById('askBar')!
  const panel = document.getElementById('askPanel')!

  // ── 提问条：星芒 + 输入 + 语音 + 确定 + 收起 ──
  // ★ 前面那颗星芒也是**按钮**：点它 = 收回星辰（用户要求"重新点击后可自动恢复"）
  bar.innerHTML = `
    <div class="askRow">
      <button type="button" class="askSpark" title="收回星辰（Esc）" aria-label="收回星辰">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="${SPARK_PATH}" fill="currentColor" />
        </svg>
      </button>
      <input class="askIn" type="text" autocomplete="off" spellcheck="false"
             placeholder="想探索什么？说说你今天想学的东西…" aria-label="向 AI 提问" />
      <button type="button" class="askMic" title="语音输入（未接入）" aria-label="语音输入">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
             stroke-linecap="round" stroke-linejoin="round">
          <rect x="9" y="2.5" width="6" height="11" rx="3" />
          <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
          <path d="M12 17.5V21" />
        </svg>
      </button>
      <button type="button" class="askGo">确定</button>
      <button type="button" class="askX" title="收起（Esc）" aria-label="收起">✕</button>
    </div>`

  // ── 回复窗：一段可滚的对话区 ──
  panel.innerHTML = `<div class="askCard"><div class="askScroll"></div></div>`
  const scroll = panel.querySelector<HTMLElement>('.askScroll')!

  const input = bar.querySelector<HTMLInputElement>('.askIn')!
  const goBtn = bar.querySelector<HTMLButtonElement>('.askGo')!

  /** 初始态：一句引导 + 示例提示词（点一下就填进输入框并直接发送） */
  function renderIntro(): void {
    scroll.innerHTML = `
      <div class="askHello">
        <div class="askHi">想学点什么？</div>
        <div class="askSub">可以直接说人话：想做什么项目、哪门课听不懂、要不要从零开始……我会推荐课程或知识点给你。</div>
        <div class="askEx">
          ${EXAMPLES.map(t => `<button type="button" class="askChip" data-ex="${esc(t)}">${esc(t)}</button>`).join('')}
        </div>
      </div>`
  }

  /** 推荐卡片：整块可点（键盘也能回车触发） */
  function pickHtml(p: AskPick): string {
    return `<button type="button" class="askPick" data-kind="${p.kind}" data-id="${p.id}">
      <span class="pkTitle">${esc(p.title)}</span>
      ${p.sub ? `<span class="pkSub">${esc(p.sub)}</span>` : ''}
      <span class="pkGo">›</span>
    </button>`
  }

  scroll.addEventListener('click', e => {
    const el = e.target as HTMLElement
    const chip = el.closest<HTMLElement>('.askChip')
    if (chip) {
      send(chip.dataset.ex ?? '')
      return
    }
    const pick = el.closest<HTMLElement>('.askPick')
    if (pick) {
      hooks.onPick({
        kind: pick.dataset.kind as AskPick['kind'],
        id: Number(pick.dataset.id),
        title: pick.querySelector('.pkTitle')?.textContent ?? '',
      })
    }
  })

  function send(text: string): void {
    const t = text.trim()
    if (!t) return
    input.value = ''
    hooks.onSend(t)
  }

  goBtn.addEventListener('click', () => send(input.value))
  bar.querySelector<HTMLButtonElement>('.askSpark')!.addEventListener('click', () => hooks.onClose())
  bar.querySelector<HTMLButtonElement>('.askMic')!.addEventListener('click', () => hooks.onVoice())
  bar.querySelector<HTMLButtonElement>('.askX')!.addEventListener('click', () => hooks.onClose())
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault()
      send(input.value)
    }
  })

  // 自由带：只在值真的变了才写 CSS 变量（每帧调用）
  let lastX = NaN
  let lastW = NaN

  return {
    open(): void {
      if (!scroll.childElementCount) renderIntro()
      // 等入场过渡起来再聚焦：直接 focus 会在元素还 visibility:hidden 时被浏览器忽略
      window.requestAnimationFrame(() => input.focus({ preventScroll: true }))
    },
    close(): void {
      input.blur()
    },
    setBusy(on): void {
      // ⚠ 挂 .askCard（不是外层 #askPanel）—— CSS 的高亮写的是 `.askCard.busy`
      panel.querySelector('.askCard')?.classList.toggle('busy', on)
      if (on) {
        const d = document.createElement('div')
        d.className = 'askThink'
        d.id = 'askThink'
        d.textContent = '正在想…'
        scroll.appendChild(d)
        scroll.scrollTop = scroll.scrollHeight
      } else {
        document.getElementById('askThink')?.remove()
      }
    },
    push(text, reply): void {
      document.getElementById('askThink')?.remove()
      const tools = reply.tools?.length
        ? `<div class="askTools">${reply.tools.map(t => `<span class="tl">${esc(t)}</span>`).join('')}</div>`
        : ''
      const picks = reply.picks.length
        ? `<div class="askPicks">${reply.picks.map(pickHtml).join('')}</div>`
        : ''
      scroll.insertAdjacentHTML(
        'beforeend',
        `<div class="askQ">${esc(text)}</div>
         <div class="askA">${lines(reply.intro)}${tools}${picks}</div>`,
      )
      scroll.scrollTop = scroll.scrollHeight
    },
    reset(): void {
      renderIntro()
    },
    setBand(offsetX, spanW): void {
      const x = Math.round(offsetX)
      const w = Math.max(360, Math.round(spanW) - 32)
      if (x === lastX && w === lastW) return
      lastX = x
      lastW = w
      panel.style.setProperty('--ask-x', `${x}px`)
      panel.style.setProperty('--ask-w', `${w}px`)
      bar.style.setProperty('--ask-x', `${x}px`)
      bar.style.setProperty('--ask-w', `${w}px`)
    },
  }
}
