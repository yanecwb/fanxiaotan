<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { Shop } from '../../shared/domain'
import { verificationLabels } from '../../shared/domain'
import { api, errorMessage } from '../lib/api'
import { loadCityOverview } from '../lib/map-overview'
import { mergePageRows } from '../lib/paged-records'
import { openShop } from '../lib/public-navigation'
import EmptyState from './EmptyState.vue'

type ShopMatch = Shop & { count: number }
const props = defineProps<{ keyword: string; categoryId?: string; initialCity?: string }>()
const emit = defineEmits<{ close: [] }>()
const city = ref(props.initialCity || '')
const knownCities = shallowRef<string[]>([])
const cities = computed(() => ['全部城市', ...new Set([...knownCities.value, ...[city.value].filter(Boolean)])])
const cityIndex = computed(() => city.value ? cities.value.indexOf(city.value) : 0)
const results = shallowRef<ShopMatch[]>([])
const next = ref<number | null>(null)
const loading = ref(false)
const error = ref('')
const resultsHeight = computed(() => Math.min(results.value.length * 110 + (next.value !== null ? 60 : 0), 396) + 'rpx')
let serial = 0

async function search(append = false) {
  if (append && (loading.value || next.value === null)) return
  const request = ++serial
  if (!append) { results.value = []; next.value = null }
  error.value = ''
  loading.value = true
  try {
    const result = await api<{ results: ShopMatch[]; next: number | null; appliedCategoryId?: string }>('search', {
      type: 'shops', query: props.keyword, city: city.value, cursor: append ? next.value : null, categoryId: props.categoryId,
    })
    if (request !== serial) return
    if (props.categoryId && result.appliedCategoryId !== props.categoryId) throw new Error('店铺分类筛选暂不可用')
    results.value = append ? mergePageRows(results.value, result.results) : result.results
    next.value = result.next
  } catch (failure) {
    if (request === serial) error.value = errorMessage(failure)
  } finally {
    if (request === serial) loading.value = false
  }
}

watch([() => props.keyword, () => props.categoryId, city], () => { void search() }, { immediate: true })

function changeCity(event: { detail: { value: string | number } }) {
  const index = Number(event.detail.value)
  city.value = index > 0 ? cities.value[index] || '' : ''
}

function openRequest() {
  uni.navigateTo({ url: `/pages/submit/index?kind=request&name=${encodeURIComponent(props.keyword)}&city=${encodeURIComponent(city.value)}` })
}

onMounted(async () => {
  try {
    const data = await loadCityOverview()
    knownCities.value = data.cities.map(({ name }) => name)
  } catch { /* 全国检索仍可使用 */ }
})
onBeforeUnmount(() => { ++serial })
</script>

<template>
  <view class="search-results" aria-label="店名搜索结果">
    <view class="results-header">
      <picker mode="selector" :range="cities" :value="cityIndex" @change="changeCity">
        <view class="city-filter"><text>{{ cities[cityIndex] }}</text><up-icon name="arrow-down" size="10" color="#73151D" /></view>
      </picker>
      <button class="results-close" aria-label="收起搜索结果" @tap="emit('close')">收起</button>
    </view>
    <scroll-view v-if="results.length" scroll-y class="results-list" :style="{ height: resultsHeight }">
      <button v-for="result in results" :key="result.id" class="result" @tap="openShop(result.id)">
        <image v-if="result.photo" class="store-photo" :src="result.photo" mode="aspectFill" lazy-load />
        <view v-else class="store-photo store-monogram">{{ result.name.slice(0, 1) }}</view>
        <view class="result-main">
          <text class="result-name">{{ result.name }}</text>
          <text class="result-address">{{ result.city }} · {{ result.address }}</text>
          <text class="result-meta">{{ verificationLabels[result.verifyStatus] }} · {{ result.count }} 位博主探过</text>
        </view>
        <up-icon name="arrow-right" size="12" color="#73151D" />
      </button>
      <button v-if="next !== null" class="results-more" :disabled="loading" @tap="search(true)">
        {{ loading ? '加载中…' : error ? '加载失败，重试' : '查看更多' }}
      </button>
    </scroll-view>
    <view v-else-if="loading || error" class="results-state">
      <up-loading-icon v-if="loading" text="搜索中…" />
      <template v-else>
        <text>{{ error }}</text><button class="state-action" @tap="search()">重试</button>
      </template>
    </view>
    <EmptyState v-else compact title="未找到相关店铺" :description="categoryId ? '可以调整店名、城市或分类后再试。' : '可以调整店名或城市后再试。'">
      <button class="state-action" @tap="openRequest">申请收录</button>
    </EmptyState>
  </view>
</template>

<style scoped>
.search-results { background: var(--surface); border: 1px solid #e9dadd; border-radius: 22rpx; overflow: hidden; box-shadow: 0 10rpx 26rpx #52232b26; }
.results-header { display: flex; align-items: center; justify-content: space-between; min-height: 60rpx; padding: 0 18rpx; border-bottom: 1px solid var(--line); }
.city-filter { display: flex; align-items: center; gap: 8rpx; color: var(--brand); font-size: 23rpx; }
.results-close, .results-more, .state-action { padding: 0 8rpx; background: transparent; color: var(--brand); font-size: 23rpx; }
.results-close { line-height: 58rpx; }
.results-more { width: 100%; height: 60rpx; line-height: 60rpx; }
.results-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8rpx; min-height: 116rpx; padding: 16rpx; color: var(--muted); font-size: 25rpx; }
.state-action { line-height: 52rpx; }
.result { display: flex; width: 100%; height: 110rpx; align-items: center; gap: 13rpx; padding: 0 17rpx; background: transparent; text-align: left; line-height: 1.25; border-radius: 0; border-bottom: 1px solid var(--line); }
.result-main { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 4rpx; }
.result-name, .result-address, .result-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.result-name { color: var(--ink); font-size: 26rpx; font-weight: 750; }
.result-address, .result-meta { color: var(--muted); font-size: 20rpx; }
.store-photo { width: 80rpx; height: 80rpx; flex: none; border-radius: 14rpx; }
.store-monogram { display: flex; align-items: center; justify-content: center; color: var(--brand); background: var(--brand-soft); font-size: 32rpx; }
</style>
