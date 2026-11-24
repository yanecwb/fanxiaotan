<script setup lang="ts">
import { ref, watch } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import type { MapData, SearchResult, Shop } from '../../../shared/domain'
import { verificationLabels } from '../../../shared/domain'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import { api, errorMessage } from '../../lib/api'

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

function changeCity(event: { detail: { value: string | number } }) {
  city.value = Number(event.detail.value) > 0 ? cities.value[Number(event.detail.value)] : ''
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
    const data = await api<MapData>('getMap', { layer: 'cities' })
    cities.value = ['全部城市', ...data.cities.map(({ name }) => name)]
  } catch { /* 全国检索仍可使用 */ }
})
onUnload(() => { ++serial; if (delay) clearTimeout(delay) })
</script>

<template>
  <view class="content-shell search-page">
    <view class="search-control">
      <input v-model="query" class="field" placeholder="搜索店名或博主" confirm-type="search" maxlength="60" focus @confirm="search()" />
      <button v-if="query" aria-label="清除搜索" @click="query = ''">×</button>
    </view>
    <view class="search-tabs">
      <button :class="{ active: type === 'shops' }" @click="type = 'shops'">店铺</button>
      <button :class="{ active: type === 'bloggers' }" @click="type = 'bloggers'; city = ''">博主</button>
    </view>
    <picker v-if="type === 'shops'" :range="cities" :value="Math.max(0, cities.indexOf(city))" @change="changeCity">
      <view class="city-picker">{{ city || '全部城市' }} <text>⌄</text></view>
    </picker>

    <view v-if="error" class="state"><view>{{ error }}</view><button class="button secondary" @click="search()">重试</button></view>
    <view v-else-if="loading && !results.length" class="state">搜索中…</view>
    <view v-else-if="searched && !results.length" class="state empty-result">
      <view class="empty-mark" /><view>{{ type === 'shops' ? '未找到相关门店' : '未找到相关博主' }}</view>
      <button v-if="type === 'shops'" class="button secondary" @click="openRequest">申请收录</button>
    </view>
    <view v-if="results.length" class="results">
      <button v-for="result in results" :key="result.id" class="result" @click="pick(result)">
        <template v-if="isShop(result)">
          <image v-if="result.photo" class="store-photo" :src="result.photo" mode="aspectFill" />
          <view v-else class="store-photo store-monogram">{{ result.name.slice(0, 1) }}</view>
          <view class="result-main">
            <text class="result-name">{{ result.name }}</text>
            <text class="micro">{{ result.city }} · {{ result.address }}</text>
            <view class="result-meta"><text class="badge" :class="result.verifyStatus">{{ verificationLabels[result.verifyStatus] }}</text><text>{{ result.count }} 位博主探过</text></view>
          </view>
          <text class="arrow">›</text>
        </template>
        <template v-else>
          <CreatorAvatar :blogger="result" />
          <view class="result-main"><text class="result-name">{{ result.name }}</text><text class="micro">{{ result.platform }}</text></view>
          <text class="map-link">在地图查看 <text class="arrow">›</text></text>
        </template>
      </button>
      <button v-if="next !== null" class="button quiet more" :disabled="loading" @click="search(true)">查看更多</button>
    </view>
  </view>
</template>

<style scoped>
.search-page { min-height: 100vh; padding: 23rpx 29rpx; }
.search-control { position: relative; }
.search-control input { padding-right: 78rpx; }
.search-control button { position: absolute; right: 9rpx; top: 9rpx; min-width: 64rpx; height: 64rpx; line-height: 64rpx; padding: 0; background: transparent; color: var(--muted); font-size: 38rpx; }
.search-tabs { display: flex; gap: 30rpx; margin-top: 14rpx; border-bottom: 2rpx solid var(--line); }
.search-tabs button { min-width: 100rpx; min-height: 77rpx; padding: 0 9rpx; color: var(--muted); font-size: 28rpx; background: transparent; border-radius: 0; border-bottom: 5rpx solid transparent; }
.search-tabs button.active { color: var(--green); border-bottom-color: var(--green); font-weight: 720; }
.city-picker { border-bottom: 2rpx solid var(--line); padding: 17rpx 4rpx; font-size: 25rpx; }
.city-picker text { margin-left: 12rpx; color: var(--muted); }
.result { display: flex; width: 100%; align-items: center; gap: 19rpx; padding: 21rpx 3rpx; background: transparent; text-align: left; line-height: 1.4; border-radius: 0; border-bottom: 2rpx solid var(--line); }
.result-main { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 8rpx; }
.result-name { color: var(--ink); font-size: 29rpx; font-weight: 750; }
.result-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 9rpx; color: var(--muted); font-size: 22rpx; }
.store-photo { width: 101rpx; height: 101rpx; flex: none; border-radius: 18rpx; }
.store-monogram { display: grid; place-items: center; color: var(--green); background: var(--green-soft); font-family: 'Noto Serif SC', SimSun, serif; font-size: 38rpx; }
.arrow { color: var(--green); font-size: 40rpx; line-height: .8; }
.map-link { color: var(--green); font-size: 23rpx; white-space: nowrap; }
.empty-mark { margin: 0 auto 29rpx; position: relative; width: 57rpx; height: 57rpx; border: 4rpx solid #829186; border-radius: 50%; }
.empty-mark::after { content: ''; position: absolute; right: -19rpx; bottom: -9rpx; width: 27rpx; height: 4rpx; transform: rotate(48deg); background: #829186; }
.more { margin-top: 22rpx; width: 100%; }
</style>
