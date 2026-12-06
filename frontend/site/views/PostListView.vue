<script setup>
/**
 * 影云CMS 2.0 | 基于 PHP + Node.js 的轻量内容管理系统
 * Copyright © 2026 影云网络科技（石家庄）有限公司
 * 开源协议：AGPLv3 License
 * GitHub：https://github.com/sjzyingyunkeji/yinyun-cms
 * 本程序遵循 AGPLv3 协议：公网提供服务、衍生分发时，必须同步开放对应源码；
 * 如有商用授权、定制合作需求，欢迎联系：info@sjzyingyun.cn
 */


import { onMounted, computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { postApi, categoryApi, tagApi } from '../../core/api/index.js'
import { useSiteStore } from '../../core/stores/site.js'
import { applySeo, absoluteUrl } from '../../core/utils/seo.js'
import { postLocation } from '../../core/utils/postLink.js'
import Pagination from '../../shared/components/Pagination.vue'
import EmptyState from '../../shared/components/EmptyState.vue'
import LoadingSpinner from '../../shared/components/LoadingSpinner.vue'

const route = useRoute()
const router = useRouter()
const site = useSiteStore()

const posts = ref([])
const categories = ref([])
const tags = ref([])
const loading = ref(true)
const page = ref(1)
const pages = ref(1)
const total = ref(0)

// 排序方式：latest 按发布时间 / hot 按热度
const sort = ref('latest')
const sortOptions = [
  { value: 'latest', label: '最新发布' },
  { value: 'hot', label: '热门阅读' },
]

const isCategory = () => route.name === 'category-posts'
const isTag = () => route.name === 'tag-posts'

const title = ref('全部文章')

// 当前分类 / 标签（按路由里的 slug 匹配，地址沿用主流博客的别名形式）
const currentCategory = computed(() => categories.value.find((c) => c.slug === route.params.slug) || null)
const currentTag = computed(() => tags.value.find((t) => t.slug === route.params.slug) || null)

async function loadPosts(p = 1) {
  loading.value = true
  try {
    // 接口按数字 id 过滤，这里用已加载的分类/标签列表把 slug 换成 id
    const params = { page: p, size: 10, sort: sort.value }
    if (isCategory() && currentCategory.value) {
      params.category_id = currentCategory.value.id
    } else if (isTag() && currentTag.value) {
      params.tag_id = currentTag.value.id
    }
    const data = await postApi.list(params)
    posts.value = data.items || []
    page.value = data.page || p
    pages.value = data.pages || 1
    total.value = data.total || 0

    if (isCategory()) {
      title.value = currentCategory.value ? `分类 · ${currentCategory.value.name}` : '分类文章'
    } else if (isTag()) {
      title.value = currentTag.value ? `标签 · ${currentTag.value.name}` : '标签文章'
    } else {
      title.value = '全部文章'
    }

    // 标题与静态页里服务端渲染的一致：`<页面名> · <站点名>`
    applySeo({
      title: `${title.value} · ${site.settings.site_name || '影云CMS'}`,
      url: absoluteUrl(route.path),
    })
  } finally {
    loading.value = false
  }
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  return dateStr.slice(0, 10)
}

function onPageChange(p) {
  loadPosts(p)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

// a-radio-group 的 v-model 先更新，change 拿到的是新值，此处直接重新加载
function changeSort() {
  loadPosts(1)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

onMounted(async () => {
  // 分类/标签名用于页面标题，先取回再加载文章列表，避免标题先显示兜底文案
  try {
    const [cats, tagList] = await Promise.all([categoryApi.list(), tagApi.list()])
    categories.value = Array.isArray(cats) ? cats : []
    tags.value = Array.isArray(tagList) ? tagList : []
  } finally { /* ignore */ }
  await loadPosts(1)
})

// 同一组件复用于「文章 / 分类 / 标签」三种路由：路由名变化也必须重新加载，
// 否则 /tag/php → /category/tech 这类跨类型切换会停留在旧数据与旧标题上
watch(
  () => [route.name, route.params.slug],
  () => loadPosts(1)
)
</script>

<template>
  <div class="y-container py-12 page-enter">
    <!-- 标题区 -->
    <div class="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl md:text-3xl font-bold text-[var(--y-text)]">{{ title }}</h1>
        <p class="text-sm text-[var(--y-text-muted)] mt-2">共 <span v-count-up="total">{{ total }}</span> 篇文章</p>
      </div>
      <!-- 排序切换 -->
      <a-radio-group v-model="sort" type="button" size="small" @change="changeSort">
        <a-radio v-for="opt in sortOptions" :key="opt.value" :value="opt.value">
          {{ opt.label }}
        </a-radio>
      </a-radio-group>
    </div>

    <!-- 分类筛选条（胶囊样式） -->
    <div v-stagger class="flex flex-wrap gap-2 mb-8">
      <button
        class="h-8 px-4 rounded-[var(--y-radius-pill)] text-sm transition-all duration-200"
        :class="!isCategory() && !isTag()
          ? 'bg-[var(--y-primary)] text-white font-medium'
          : 'bg-[var(--y-surface)] border border-[var(--y-border)] text-[var(--y-text-secondary)] hover:text-[var(--y-primary)] hover:border-[var(--y-primary)]'"
        @click="router.push({ name: 'posts' })"
      >
        全部
      </button>
      <button
        v-for="cat in categories"
        :key="cat.id"
        class="h-8 px-4 rounded-[var(--y-radius-pill)] text-sm transition-all duration-200 inline-flex items-center gap-1.5"
        :class="isCategory() && route.params.slug === cat.slug
          ? 'bg-[var(--y-primary)] text-white font-medium'
          : 'bg-[var(--y-surface)] border border-[var(--y-border)] text-[var(--y-text-secondary)] hover:text-[var(--y-primary)] hover:border-[var(--y-primary)]'"
        @click="router.push({ name: 'category-posts', params: { slug: cat.slug } })"
      >
        {{ cat.name }}
        <span :class="isCategory() && route.params.slug === cat.slug ? 'text-white/70' : 'text-[var(--y-text-muted)]'" class="text-xs">{{ cat.post_count }}</span>
      </button>
    </div>

    <LoadingSpinner variant="flat" v-if="loading" text="加载中…" />

    <template v-else>
      <div v-if="posts.length" v-stagger class="space-y-3">
        <router-link
          v-for="post in posts"
          :key="post.id"
          :to="postLocation(post)"
          class="block group"
        >
          <div class="y-card y-card-hover p-5 md:p-6 flex gap-5">
            <!-- 封面 -->
            <div v-if="post.cover_image" class="hidden sm:block w-32 h-24 rounded-[var(--y-radius-sm)] overflow-hidden flex-shrink-0 border border-[var(--y-border)]">
              <img :src="post.cover_image" :alt="post.title" class="w-full h-full object-cover" loading="lazy" />
            </div>
            <div class="flex-1 min-w-0">
              <div class="flex flex-wrap items-center gap-2.5 text-xs mb-2">
                <span class="y-tag y-tag-primary">{{ post.category_name || '未分类' }}</span>
                <span v-if="post.is_top" class="y-tag y-tag-top">置顶</span>
                <span class="text-[var(--y-text-muted)]">{{ formatDate(post.published_at || post.created_at) }}</span>
              </div>
              <h2 class="text-base md:text-lg font-semibold text-[var(--y-text)] group-hover:text-[var(--y-primary)] transition-colors duration-200 mb-1.5 leading-snug">
                {{ post.title }}
              </h2>
              <p class="text-sm text-[var(--y-text-secondary)] leading-relaxed line-clamp-2">{{ post.summary || '暂无摘要。' }}</p>
              <div class="mt-3 flex flex-wrap items-center gap-4 text-xs text-[var(--y-text-muted)]">
                <span class="flex items-center gap-1">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                  <span v-count-up="post.views">{{ post.views }}</span>
                </span>
                <span class="flex items-center gap-1">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" /></svg>
                  <span v-count-up="post.comment_count">{{ post.comment_count }}</span>
                </span>
                <span v-for="tag in post.tags" :key="tag.id" class="px-2 h-5 inline-flex items-center rounded bg-[var(--y-surface-hover)] text-[var(--y-text-secondary)]">
                  #{{ tag.name }}
                </span>
              </div>
            </div>
          </div>
        </router-link>
      </div>

      <div v-else class="y-card">
        <EmptyState variant="flat" icon="file" text="暂无文章" />
      </div>

      <div class="mt-10">
        <Pagination variant="flat" :page="page" :pages="pages" :total="total" @change="onPageChange" />
      </div>
    </template>
  </div>
</template>
