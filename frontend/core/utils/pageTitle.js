/**
 * 影云CMS 2.0 | 基于 PHP + Node.js 的轻量内容管理系统
 * Copyright © 2026 影云网络科技（石家庄）有限公司
 * 开源协议：AGPLv3 License
 * GitHub：https://github.com/sjzyingyunkeji/yinyun-cms
 * 本程序遵循 AGPLv3 协议：公网提供服务、衍生分发时，必须同步开放对应源码；
 * 如有商用授权、定制合作需求，欢迎联系：info@sjzyingyun.cn
 */

/**
 * 页面标题组合中心
 *
 * 前台所有页面标题统一在这里生成：`<页面标题> · <站点名>`。
 * 站点名来自后台「站点设置」（site_name），设置保存/加载后
 * 立即覆盖所有路由级页面标题——不再依赖写死的「影云CMS」。
 *
 * 归属跟踪：文章详情等页面会通过 applySeo 写入自定义标题，
 * 模块记录当前标题归属，站点名更新时只覆盖「路由级」标题，
 * 不会把文章标题冲成「阅读 · 站点名」。
 */

let siteName = '影云CMS'
let fullTitle = ''
let routePage = ''
let routeFull = false
let owner = 'none' // none：本模块未接过标题（如后台入口）；route：路由级；custom：页面级

function compose() {
  // 首页等「整站」页面直接用后台配置的完整标题；其余页面为 `<页面标题> · <站点名>`
  if (routeFull) return fullTitle || siteName
  return routePage ? `${routePage} · ${siteName}` : fullTitle || siteName
}

/**
 * 路由切换时设置标题（前台 router.afterEach 调用）
 * @param {string} page 路由 meta.title（如「首页」「阅读」），空串则使用站点完整标题
 * @param {{full?: boolean}} [options] full=true 表示整站页面（如首页），标题直接取 site_title
 */
export function applyRouteTitle(page, options = {}) {
  routePage = page || ''
  routeFull = !!options.full
  owner = 'route'
  document.title = compose()
}

/**
 * 页面写入自定义标题（文章页 applySeo）后标记归属，
 * 站点名更新时不再覆盖该标题
 */
export function markCustomTitle() {
  owner = 'custom'
}

/**
 * 后台站点设置加载/变更后调用：更新站点名并覆盖所有路由级页面标题
 * @param {string} name site_name（如「影云CMS」）
 * @param {string} title site_title（完整标题，作无页面级标题时的兜底）
 */
export function setSiteIdentity(name, title) {
  const prevName = siteName
  const nextName = String(name || '').trim()
  if (nextName) siteName = nextName
  const nextTitle = String(title || '').trim()
  if (nextTitle) fullTitle = nextTitle
  if (owner === 'route') {
    document.title = compose()
    return
  }
  // 页面级标题（文章/独立页面）不动主体，只把结尾的旧站点名换成新的，
  // 避免先渲染页面、后拿到站点设置时标题里残留旧站点名
  if (owner === 'custom' && prevName && prevName !== siteName) {
    const suffix = ` · ${prevName}`
    if (document.title.endsWith(suffix)) {
      document.title = document.title.slice(0, -suffix.length) + ` · ${siteName}`
    }
  }
}
