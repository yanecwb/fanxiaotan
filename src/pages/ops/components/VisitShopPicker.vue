<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import AppButton from '../../../components/AppButton.vue'
import AppSearch from '../../../components/AppSearch.vue'
import EmptyState from '../../../components/EmptyState.vue'
import type { PageResult, Poi, PoiSearchResult, VisitShopChoice } from '../../../../shared/domain'
import { api, errorMessage } from '../../../lib/api'
import { mergePageRows } from '../../../lib/paged-records'

defineProps<{ existingOnly?: boolean }>()
const emit = defineEmits<{ existing: [shop: VisitShopChoice]; newPoint: [point: Poi] }>()
const searchMap = ref(false)
const keyword = ref('')
const city = ref('')
const rows = shallowRef<VisitShopChoice[]>([])
const places = shallowRef<Poi[]>([])
const cities = shallowRef<PoiSearchResult['cities']>([])
const next = ref<number | null>(null)
const loading = ref(false)
const checked = ref(false)
const error = ref('')
const sources = [{ name: '已收录店铺', map: false }, { name: '腾讯地图', map: true }]
let serial = 0

function reset() {
  ++serial
  loading.value = false
  checked.value = false
  rows.value = []
  places.value = []
  cities.value = []
  next.value = null
  error.value = ''
}
function changeSource(map: boolean) { searchMap.value = map; reset() }
function changeKeyword(value: string) { if (keyword.value !== value) { keyword.value = value; reset() } }

async function search(more = false) {
  if (loading.value || !keyword.value.trim() || (more && next.value === null)) return
  if (!more) reset()
  const request = ++serial
  loading.value = true
  try {
    if (searchMap.value) {
      const result = await api<PoiSearchResult>('adminPoi', { keyword: keyword.value, city: city.value, pageIndex: next.value ?? 1 })
      if (request !== serial) return
      places.value = mergePageRows(places.value, result.rows)
      cities.value = result.cities
      next.value = result.next
    } else {
      const result = await api<PageResult<VisitShopChoice>>('adminOptions', { type: 'shops', query: keyword.value, cursor: next.value ?? 0 })
      if (request !== serial) return
      rows.value = mergePageRows(rows.value, result.rows)
      next.value = result.next
    }
    checked.value = true
  } catch (failure) { if (request === serial) error.value = errorMessage(failure) }
  finally { if (request === serial) loading.value = false }
}
function changeCity(value: string) { city.value = value; reset(); void search() }
function pickCity(event: { detail: { value: string[] } }) { changeCity(event.detail.value[1] || event.detail.value[0]) }
</script>

<template>
  <view class="shop-search">
    <up-tabs v-if="!existingOnly" :list="sources" :current="searchMap ? 1 : 0" :scrollable="false" line-color="#73151D"
      :active-style="{ color: '#73151D', fontWeight: '700' }" :item-style="{ height: '70rpx' }" @change="changeSource($event.map)" />
    <picker v-if="searchMap" mode="region" level="city" @change="pickCity">
      <view class="city-filter"><up-icon name="map" color="#73151D" size="16" />{{ city || '全国' }}<up-icon name="arrow-down" size="12" /></view>
    </picker>
    <AppSearch class="shop-query" :model-value="keyword" placeholder="输入店名或分店名" action-text="搜索"
      @update:model-value="changeKeyword" @submit="search()" />
    <up-alert v-if="error" type="error" :description="error" show-icon />
    <up-loading-icon v-if="loading && !rows.length && !places.length" class="search-message" text="正在搜索" />
    <view v-if="cities.length" class="city-list">
      <up-tag v-for="item in cities" :key="item.name" :text="item.name + ' ' + item.count" type="primary" size="mini" plain plain-fill @click="changeCity(item.name)" />
    </view>
    <up-cell v-for="row in rows" :key="row.id" :title="row.name" :label="[row.city, row.address].filter(Boolean).join(' · ')"
      is-link @click="emit('existing', row)" />
    <up-cell v-for="point in places" :key="point.id" :title="point.name" :label="[point.city, point.address].filter(Boolean).join(' · ')"
      is-link @click="emit('newPoint', point)" />
    <EmptyState v-if="checked && !cities.length && !rows.length && !places.length" compact title="没有匹配结果" description="换个关键词再试试。" />
    <AppButton v-if="next !== null" variant="quiet" size="small" :loading="loading" @click="search(true)">加载更多</AppButton>
  </view>
</template>

<style scoped>
.shop-search { margin-top: 18rpx; }
.city-filter { display: inline-flex; align-items: center; gap: 10rpx; margin: 12rpx 0 0; padding: 10rpx 18rpx; background: var(--brand-soft); color: var(--brand); border-radius: 12rpx; }
.shop-query, .search-message { display: block; margin: 14rpx 0; }
.city-list { display: flex; flex-wrap: wrap; gap: 10rpx; margin: 12rpx 0; }
</style>
