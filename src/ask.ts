/**
 * 顶部 AI 提问条 + 回复窗 —— 「星辰模式」的界面层。
 *
 * 职责边界（与 panel / hud / detail / user 同一规格）：
 *   · 只拥有 `#askBar` / `#askPanel` 里的 DOM 和它们自己的小交互（输入、示例提示词、卡片点击）；
 *   · **不碰任何布局类**（body class 一律由 sidebar.ts 的 applyLayout 写）；
 *   · 所有"有副作用"的动作都从 hooks 回上层；
 *   · 间距/宽度/位置全部自足：提问条与回复窗**永远在视口中心**（就是用户要的
 *     "屏幕中间偏上"）。曾经做过"宽度与水平位置跟着自由带走"的联动，迭代后已经多余：
 *     这两块只在星辰模式下出现，而星辰模式**必然**把两侧栏都折起来 ⇒ 自由带恒等于整个视口。
 *     更糟的是它每帧把目标宽度/位置写成内联变量，会让"星芒→长条"这段过渡反复重启（拖尾）。
 *
 * 后端还没接：`AskReply` 就是留给真接口的结构（intro + picks + tools），
 * sidebar.ts 的 askSend() 已经走真实 SSE（本地由 scripts/dev-chat-mock.mjs 模拟）。
 */
import { esc } from './text'
import { renderMarkdown } from './markdown'

export type AskPick = {
  /** 跳到哪一层内容：学科 / 课程 / 知识点 */
  kind: 'disc' | 'course' | 'node'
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
  /** 点了推荐卡片 */
  onPick(p: AskPick): void
  /** 收起星辰模式（✕ 或 Esc） */
  onClose(): void
}

export interface Ask {
  open(): void
  close(): void
  /** 「AI 正在回答」加载态（请求开始 → 第一个文字到达/结束 之间） */
  setBusy(on: boolean): void
  /** 新一轮提问：**整块覆盖**上一轮，先摆出问题行 + 空回答区 */
  beginAnswer(text: string): void
  appendAnswer(delta: string): void
  endAnswer(): void
  /** 请求失败：把那句友好提示写进当前回答区内 */
  failAnswer(msg?: string): void
  /** 追加一问一答（非流式，留给将来需要一次给全的接口） */
  push(text: string, reply: AskReply): void
  /** 清空对话、回到初始的示例提示词态 */
  reset(): void
}

/** 与顶部搜索钮**同一颗**四角星芒（保持视觉一致；见 index.html 的 .searchBtn） */
const SPARK_PATH =
  'M12 1.6C12.9 8.5 15.5 11.1 22.4 12C15.5 12.9 12.9 15.5 12 22.4C11.1 15.5 8.5 12.9 1.6 12C8.5 11.1 11.1 8.5 12 1.6Z'

/** 初始预设问题（只两个：怎么用、有什么） —— 其余交给 AI 自由发挥 */
const EXAMPLES = ['如何使用这个知识库？', '这里都有哪些内容？']

/**
 * 输入框的默认提示（用户定稿）：**一句话**，短到一行放得下
 * （长文案在下方回复窗的空态里，不塞进输入框）。
 */
const ASK_PLACEHOLDER = '问点什么，开始链接...'

/** 回复窗空态：介绍开放知识图谱与新站入口 */
const ASK_HELLO =
  '这里正在整理电子信息领域的课程脉络与知识节点，以电子信息为试点，让知识积累清晰可循。' +
  '完整知识库也保留了其他学科的图谱。将「ai.conductance-lab.xyz」告诉你的 AI，' +
  '即可从课程与知识点继续探索。'

/**
 * 「AI 正在回答」加载态：一句话 + 三个脉动的小点。
 * 放在回答区**上方**（分割线之下），第一个文字到达就整行撤掉 —— 所以不会跟正文抢位置。
 */
const THINK_HTML = '<div class="askThink" id="askThink"><span>AI 正在回答</span><i></i><i></i><i></i></div>'

export function createAsk(hooks: AskHooks): Ask {
  const bar = document.getElementById('askBar')!
  const panel = document.getElementById('askPanel')!

  // ── 提问条：星芒 + 输入 + 确定 + 收起（**不再有语音**，用户已否掉）──
  // ★ 前面那颗星芒也是**按钮**：点它 = 收回星辰（用户要求"重新点击后可自动恢复"）
  bar.innerHTML = `
    <div class="askRow">
      <button type="button" class="askSpark" aria-label="收回星辰">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="${SPARK_PATH}" fill="currentColor" />
        </svg>
      </button>
      <input class="askIn" type="text" autocomplete="off" spellcheck="false"
             placeholder="${esc(ASK_PLACEHOLDER)}" aria-label="向 AI 提问" />
      <button type="button" class="askGo" aria-label="发送">
        <svg class="send" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"
             stroke-linecap="round" stroke-linejoin="round"><path d="M21.4 2.6 2.7 9.3a.6.6 0 0 0 .05 1.14l7.2 2.6 2.6 7.2a.6.6 0 0 0 1.14.05L21.4 2.6Z" /><path d="M21.4 2.6 9.95 13.04" /></svg>
      </button>
      <button type="button" class="askX" aria-label="收起">✕</button>
    </div>`

  // ── 回复窗：一段可滚的对话区 ──
  panel.innerHTML = `<div class="askCard"><div class="askScroll"></div></div>`
  const scroll = panel.querySelector<HTMLElement>('.askScroll')!

  const input = bar.querySelector<HTMLInputElement>('.askIn')!
  const goBtn = bar.querySelector<HTMLButtonElement>('.askGo')!
  let streamedAnswer = ''
  let markdownTimer = 0

  function renderStreamedAnswer(): void {
    markdownTimer = 0
    const box = scroll.querySelector<HTMLElement>('.askA--stream')
    if (!box) return
    const near = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60
    box.innerHTML = renderMarkdown(streamedAnswer)
    if (near) scroll.scrollTop = scroll.scrollHeight
  }

  function flushStreamedAnswer(): void {
    if (markdownTimer) window.clearTimeout(markdownTimer)
    renderStreamedAnswer()
  }

  /** 初始态：一句定位（这是什么地方）+ 示例提示词（点一下就填进输入框并直接发送） */
  function renderIntro(): void {
    scroll.innerHTML = `
      <div class="askHello">
        <div class="askSub askSub--lead">${esc(ASK_HELLO)}</div>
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
  bar.querySelector<HTMLButtonElement>('.askX')!.addEventListener('click', () => hooks.onClose())
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault()
      send(input.value)
    }
  })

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
      if (!on) {
        document.getElementById('askThink')?.remove()
        return
      }
      if (document.getElementById('askThink')) return
      // 摆在回答区之**上**（问题行/分割线之下）：正文从它下面开始长，撤掉时不跳动
      const box = scroll.querySelector('.askA--stream') ?? scroll.querySelector('.askA')
      if (box) box.insertAdjacentHTML('beforebegin', THINK_HTML)
      else scroll.insertAdjacentHTML('beforeend', THINK_HTML)
    },
    push(text, reply): void {
      if (markdownTimer) window.clearTimeout(markdownTimer)
      markdownTimer = 0
      streamedAnswer = ''
      const tools = reply.tools?.length
        ? `<div class="askTools">${reply.tools.map(t => `<span class="tl">${esc(t)}</span>`).join('')}</div>`
        : ''
      const picks = reply.picks.length
        ? `<div class="askPicks">${reply.picks.map(pickHtml).join('')}</div>`
        : ''
      // 与流式一致：不留历史，直接换掉上一轮
      scroll.innerHTML = `<div class="askQ">${esc(text)}</div>
         <div class="askA">${renderMarkdown(reply.intro)}${tools}${picks}</div>`
      scroll.scrollTop = 0
    },

    // ── 新一轮提问：整块覆盖上一轮；问题就是回复窗的第一行 ──
    beginAnswer(text): void {
      // ★ 不留历史（用户要求）：上一次的问题和回答整块扔掉，重新显示新的问答
      if (markdownTimer) window.clearTimeout(markdownTimer)
      markdownTimer = 0
      streamedAnswer = ''
      scroll.innerHTML = ''
      // 第 1 行 = 问题本身（不是气泡，是一行标题；CSS 用下边框当分割线），下面是回答
      scroll.insertAdjacentHTML(
        'beforeend',
        `<div class="askQ">${esc(text)}</div><div class="askA askA--stream"></div>`,
      )
      scroll.scrollTop = 0
    },
    appendAnswer(delta): void {
      const box = scroll.querySelector<HTMLElement>('.askA--stream')
      if (!box) return
      document.getElementById('askThink')?.remove() // 第一个字到了就撤掉加载态
      streamedAnswer += delta
      if (!markdownTimer) markdownTimer = window.setTimeout(renderStreamedAnswer, 80)
    },
    endAnswer(): void {
      document.getElementById('askThink')?.remove()
      flushStreamedAnswer()
      scroll.querySelector('.askA--stream')?.classList.remove('askA--stream')
    },
    failAnswer(msg): void {
      document.getElementById('askThink')?.remove()
      const box = scroll.querySelector<HTMLElement>('.askA--stream')
      // ⚠ 文案只有一种（与 sidebar 的失败分支、agents/chat 的 FAIL_TEXT 一致）：
      //   对用户不暴露 HTTP / 网关 / 上游原因
      if (box) box.textContent = msg ?? '😵 AI 暂时没能回答，请稍后再试'
      streamedAnswer = ''
      if (markdownTimer) window.clearTimeout(markdownTimer)
      markdownTimer = 0
      scroll.scrollTop = scroll.scrollHeight
    },
    reset(): void {
      if (markdownTimer) window.clearTimeout(markdownTimer)
      markdownTimer = 0
      streamedAnswer = ''
      renderIntro()
    },
  }
}
