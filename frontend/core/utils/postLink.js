/**
 * 影云CMS 2.0 | 基于 PHP + Node.js 的轻量内容管理系统
 * Copyright © 2026 影云网络科技（石家庄）有限公司
 * 开源协议：AGPLv3 License
 * GitHub：https://github.com/sjzyingyunkeji/yinyun-cms
 * 本程序遵循 AGPLv3 协议：公网提供服务、衍生分发时，必须同步开放对应源码；
 * 如有商用授权、定制合作需求，欢迎联系：info@sjzyingyun.cn
 */

/**
 * 站点内链接构造
 *
 * 文章一律使用自增主键 ID 作为访问标识：`/post/{id}/`
 *  - 纯 ASCII 数字，不存在中文 slug 的编码 / 二次编码 / 大小写归一化问题
 *  - 改标题、改别名都不会让链接失效
 *  - 静态页目录名同样是 ID，部署与打包不受系统 locale 影响
 *
 * 分类 / 标签沿用主流博客的做法使用别名：`/category/{slug}/`、`/tag/{slug}/`
 */

/**
 * 文章路由对象（router.push / router-link 用）
 * @param {{ id?: number|string }} post
 * @returns {import('vue-router').RouteLocationRaw|null}
 */
export function postLocation(post) {
  const id = Number(post?.id || 0)
  return id > 0 ? { name: 'post-detail', params: { id } } : null
}

/**
 * 文章规范路径（href / canonical 等字符串场景）
 * @param {{ id?: number|string }} post
 * @returns {string}
 */
export function postPath(post) {
  const id = Number(post?.id || 0)
  return id > 0 ? `/post/${id}/` : '/posts'
}

/**
 * 分类路径
 * @param {{ slug?: string }} category
 * @returns {string}
 */
export function categoryPath(category) {
  const slug = String(category?.slug || '').trim()
  return slug ? `/category/${encodeURIComponent(slug)}/` : '/posts'
}

/**
 * 标签路径
 * @param {{ slug?: string }} tag
 * @returns {string}
 */
export function tagPath(tag) {
  const slug = String(tag?.slug || '').trim()
  return slug ? `/tag/${encodeURIComponent(slug)}/` : '/posts'
}
