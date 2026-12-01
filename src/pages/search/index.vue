<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import type { SearchResult, Shop } from '../../../shared/domain'
import { verificationLabels } from '../../../shared/domain'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import AppButton from '../../components/AppButton.vue'
import AppSearch from '../../components/AppSearch.vue'
import { api, errorMessage } from '../../lib/api'
import { loadCityOverview } from '../../lib/map-overview'

type SearchType = 'shops' | 'bloggers'
const type = ref<SearchType>('shops')
const query = ref('')
const city = ref('')
const cities = ref(['全部城市'])
const results = ref<SearchResult[]>([])
const next = ref<number | null>(null)
const searched = ref(false)
const loading = ref(false)
const error = ref('')
const categories: { name: string; key: SearchType }[] = [{ name: '门店', key: 'shops' }, { name: '博主', key: 'bloggers' }]
const cityOptions = computed(() => cities.value.map((label, index) => ({ label, value: index ? label : '' })))
let serial = 0
let delay: ReturnType<typeof setTimeout> | undefined

function isShop(result: SearchResult): result is Shop & { count?: number } { return 'address' in result }

async function search(append = false) {
  if (delay) clearTimeout(delay)
  const request = ++serial
  const keyword = query.value.trim()
  if (!append) { results.value = []; next.value = null }
  searched.value = false
  error.value = ''
  loading.value = Boolean(keyword)
  if (!keyword) return
  try {
    const result = await api<{ results: SearchResult[]; next: number | null }>('search', { type: type.value, query: keyword, city: city.value, cursor: append ? next.value : null })
    if (request !== serial) return
    results.value = append ? [...results.value, ...result.results] : result.results
    next.value = result.next
    searched.value = true
  } catch (failure) {
    if (request === serial) error.value = errorMessage(failure)
  } finally {
    if (request === serial) loading.value = false
  }
}

watch([query, type, city], () => {
  ++serial
  if (delay) clearTimeout(delay)
  searched.value = false
  results.value = []
  next.value = null
  error.value = ''
  delay = setTimeout(() => { void search() }, 230)
})

function changeType(key: SearchType) {
  type.value = key
  if (key === 'bloggers') city.value = ''
}

function pick(result: SearchResult) {
  if (isShop(result)) {
    uni.navigateTo({ url: `/pages/shop/index?id=${encodeURIComponent(result.id)}` })
  } else {
    uni.$emit('select-blogger', result)
    uni.navigateBack({ fail: () => uni.reLaunch({ url: '/pages/map/index' }) })
  }
}

function openRequest() {
  uni.navigateTo({ url: `/pages/submit/index?kind=request&name=${encodeURIComponent(query.value)}&city=${encodeURIComponent(city.value)}` })
}

onLoad(async () => {
  try {
    const data = await loadCityOverview()
    cities.value = ['全部城市', ...data.cities.map(({ name }) => name)]
  } catch { /* 全国检索仍可使用 */ }
})
onUnload(() => { ++serial; if (delay) clearTimeout(delay) })
</script>

<template>
  <view class="content-shell search-page">
    <view class="search-panel">
      <AppSearch v-model="query" placeholder="搜索店名或博主" focus @submit="search()" />
      <up-tabs :list="categories" :current="type === 'shops' ? 0 : 1" :scrollable="false" line-color="#73151D"
        :active-style="{ color: '#73151D', fontWeight: '700' }" :item-style="{ height: '75rpx' }" @change="changeType($event.key)" />
      <up-select v-if="type === 'shops'" v-model:current="city" :options="cityOptions" key-name="value" label-name="label"
        label="全部城市" show-options-label border options-width="100%" :overlay="false" active-color="#73151D" />
    </view>
    <view v-if="error" class="search-state">
      <up-alert type="error" :description="error" show-icon /><AppButton size="small" variant="secondary" @click="search()">重试</AppButton>
    </view>
    <view v-else-if="loading && !results.length" class="state"><up-loading-icon text="搜索中…" /></view>
    <view v-else-if="searched && !results.length" class="search-state">
      <up-empty mode="search" :text="type === 'shops' ? '未找到相关门店' : '未找到相关博主'" icon-size="54" />
      <AppButton v-if="type === 'shops'" size="small" variant="secondary" @click="openRequest">申请收录</AppButton>
    </view>
    <view v-if="results.length" class="results">
      <button v-for="result in results" :key="result.id" class="result" @click="pick(result)">
        <template v-if="isShop(result)">
          <up-image v-if="result.photo" :src="result.photo" mode="aspectFill" width="102rpx" height="102rpx" radius="16rpx" />
          <view v-else class="store-photo store-monogram">{{ result.name.slice(0, 1) }}</view>
          <view class="result-main">
            <text class="result-name">{{ result.name }}</text>
            <text class="micro">{{ result.city }} · {{ result.address }}</text>
            <view class="result-meta"><up-tag :text="verificationLabels[result.verifyStatus]" size="mini" plain plain-fill :type="result.verifyStatus === 'suspect' ? 'warning' : 'primary'" /><text>{{ result.count }} 位博主探过</text></view>
          </view>
          <up-icon name="arrow-right" size="15" color="#73151D" />
        </template>
        <template v-else>
          <CreatorAvatar :blogger="result" />
          <view class="result-main"><text class="result-name">{{ result.name }}</text><text class="micro">{{ result.platform }}</text></view>
          <view class="map-link">在地图查看 <up-icon name="arrow-right" size="14" color="#73151D" /></view>
        </template>
      </button>
      <up-loadmore v-if="next !== null" :status="loading ? 'loading' : 'loadmore'" loadmore-text="查看更多" @loadmore="search(true)" />
    </view>
  </view>
</template>

<style scoped>
.search-page { min-height: 100vh; padding: 23rpx 24rpx; }
.search-panel { position: relative; z-index: 2; padding: 16rpx; background: var(--surface); border: 1px solid var(--line); border-radius: 22rpx; }
.search-state { display: flex; flex-direction: column; align-items: center; gap: 20rpx; padding: 25rpx 16rpx; }
.results { margin-top: 16rpx; padding: 0 16rpx; background: var(--surface); border: 1px solid var(--line); border-radius: 22rpx; }
.result { display: flex; width: 100%; align-items: center; gap: 17rpx; padding: 20rpx 0; background: transparent; text-align: left; line-height: 1.4; border-radius: 0; border-bottom: 1px solid var(--line); }
.result-main { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 8rpx; }
.result-name { color: var(--ink); font-size: 29rpx; font-weight: 750; }
.result-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 9rpx; color: var(--muted); font-size: 22rpx; }
.store-photo { width: 101rpx; height: 101rpx; flex: none; border-radius: 18rpx; }
.store-monogram { display: grid; place-items: center; color: var(--brand); background: var(--brand-soft); font-family: 'Noto Serif SC', SimSun, serif; font-size: 38rpx; }
.map-link { display: flex; align-items: center; gap: 5rpx; color: var(--brand); font-size: 23rpx; white-space: nowrap; }
</style>
