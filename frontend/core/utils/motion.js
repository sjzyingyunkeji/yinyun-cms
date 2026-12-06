/**
 * 影云CMS 2.0 | 基于 PHP + Node.js 的轻量内容管理系统
 * Copyright © 2026 影云网络科技（石家庄）有限公司
 * 开源协议：AGPLv3 License
 * GitHub：https://github.com/sjzyingyunkeji/yinyun-cms
 *
 * 通用动效指令：
 *   v-count-up="value"          数字缓慢生长（进入视口后开始）
 *   v-stagger                   列表项错峰入场（作用于直接子元素）
 *   v-fade                      滚动进入/离开视口时淡入淡出
 */

const reduceMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

const optionsOf = (value) =>
  value !== null && typeof value === 'object' ? value : { value }

const targetOf = (value) => Number(optionsOf(value).value)

const format = (value, decimals) => Number(value).toFixed(decimals)

function animateCount(el, target) {
  const state = el.__motionCount
  if (!state) return
  if (state.raf) cancelAnimationFrame(state.raf)

  const from = state.current ?? 0
  if (reduceMotion() || from === target) {
    state.current = target
    el.textContent = format(target, state.decimals)
    return
  }

  const started = performance.now()
  const duration = state.duration
  const tick = (now) => {
    const progress = Math.min((now - started) / duration, 1)
    const eased = 1 - Math.pow(1 - progress, 3)
    state.current = from + (target - from) * eased
    el.textContent = format(state.current, state.decimals)
    if (progress < 1) {
      state.raf = requestAnimationFrame(tick)
    } else {
      state.raf = 0
      state.current = target
      el.textContent = format(target, state.decimals)
    }
  }
  state.raf = requestAnimationFrame(tick)
}

function runWhenVisible(el, target) {
  const state = el.__motionCount
  if (!state) return
  if (state.observer) {
    state.observer.disconnect()
    state.observer = null
  }
  if (reduceMotion() || typeof IntersectionObserver === 'undefined') {
    animateCount(el, target)
    return
  }
  state.observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      state.observer?.disconnect()
      state.observer = null
      animateCount(el, target)
    },
    { threshold: 0.15 }
  )
  state.observer.observe(el)
}

export const countUpDirective = {
  mounted(el, binding) {
    const options = optionsOf(binding.value)
    const target = targetOf(binding.value)
    if (!Number.isFinite(target)) return
    const decimals = Number.isInteger(options.decimals)
      ? options.decimals
      : Number.isInteger(target) ? 0 : 2
    el.__motionCount = {
      current: 0,
      decimals,
      duration: Number(options.duration) > 0 ? Number(options.duration) : 1600,
      raf: 0,
      observer: null,
    }
    el.classList.add('motion-count')
    el.textContent = format(0, decimals)
    runWhenVisible(el, target)
  },
  updated(el, binding) {
    const state = el.__motionCount
    if (!state || binding.value === binding.oldValue) return
    const target = targetOf(binding.value)
    if (!Number.isFinite(target)) return
    runWhenVisible(el, target)
  },
  unmounted(el) {
    const state = el.__motionCount
    if (!state) return
    if (state.raf) cancelAnimationFrame(state.raf)
    state.observer?.disconnect()
    delete el.__motionCount
  },
}

function applyStagger(el, binding) {
  const options = optionsOf(binding.value)
  const step = Number(options.step) > 0 ? Number(options.step) : 65
  const selector = typeof options.selector === 'string' ? options.selector : ''
  const items = selector
    ? Array.from(el.querySelectorAll(selector))
    : Array.from(el.children)
  items.forEach((item, index) => {
    item.classList.add('motion-stagger-item')
    item.style.setProperty('--motion-stagger-delay', `${index * step}ms`)
  })
}

export const staggerDirective = {
  mounted: applyStagger,
  updated: applyStagger,
}

export const fadeDirective = {
  mounted(el, binding) {
    if (reduceMotion()) return
    const options = binding.value && typeof binding.value === 'object' ? binding.value : {}
    el.classList.add('motion-fade')
    if (typeof IntersectionObserver === 'undefined') {
      el.classList.add('is-visible')
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => el.classList.toggle('is-visible', entry.isIntersecting),
      {
        threshold: Number(options.threshold) > 0 ? Number(options.threshold) : 0.08,
        rootMargin: options.rootMargin || '0px 0px -5% 0px',
      }
    )
    el.__motionFade = observer
    observer.observe(el)
  },
  unmounted(el) {
    el.__motionFade?.disconnect()
    delete el.__motionFade
  },
}

const FADE_SELECTOR = 'section, .y-card, .stat-card, .glass-medium, .glass-strong'
const fadeSeen = typeof WeakSet !== 'undefined' ? new WeakSet() : null

function installGlobalFade() {
  if (typeof document === 'undefined' || reduceMotion() || typeof IntersectionObserver === 'undefined') return
  if (fadeSeen === null) return

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        entry.target.classList.toggle('is-visible', entry.isIntersecting)
      })
    },
    { threshold: 0.08, rootMargin: '0px 0px -5% 0px' }
  )

  let scheduled = false
  const scan = () => {
    scheduled = false
    if (!document.body) return
    document.body.querySelectorAll(FADE_SELECTOR).forEach((el) => {
      if (fadeSeen.has(el)) return
      fadeSeen.add(el)
      el.classList.add('motion-fade')
      observer.observe(el)
    })
  }
  const schedule = () => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(scan)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', schedule, { once: true })
  } else {
    schedule()
  }
  const mutations = new MutationObserver(schedule)
  mutations.observe(document.documentElement || document, { childList: true, subtree: true })
}

const GLOW_SELECTOR = '.star-glow-card'

function installGlobalGlow() {
  if (typeof document === 'undefined') return

  let current = null
  let frame = 0
  let pointerX = 0
  let pointerY = 0

  const paint = () => {
    frame = 0
    if (!current) return
    const rect = current.getBoundingClientRect()
    current.style.setProperty('--mx', `${pointerX - rect.left}px`)
    current.style.setProperty('--my', `${pointerY - rect.top}px`)
  }

  const clear = () => {
    if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
    if (!current) return
    current.style.removeProperty('--mx')
    current.style.removeProperty('--my')
    current = null
  }

  document.addEventListener(
    'pointermove',
    (event) => {
      const el = event.target && event.target.closest ? event.target.closest(GLOW_SELECTOR) : null
      if (el !== current) {
        if (current) {
          current.style.removeProperty('--mx')
          current.style.removeProperty('--my')
        }
        current = el
      }
      if (!current) return
      pointerX = event.clientX
      pointerY = event.clientY
      if (!frame) frame = requestAnimationFrame(paint)
    },
    { passive: true }
  )

  document.addEventListener('pointerleave', clear)
  window.addEventListener('blur', clear)
}

export const motionPlugin = {
  install(app) {
    app.directive('count-up', countUpDirective)
    app.directive('stagger', staggerDirective)
    app.directive('fade', fadeDirective)
    installGlobalFade()
    installGlobalGlow()
  },
}
