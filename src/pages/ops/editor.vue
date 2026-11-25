<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { AdminChoice, ManagedShop, PageResult, PhotoInput, Poi, PoiSearchResult, Task } from '../../../shared/domain'
import { chinaDate, feedbackLabels, verificationChecks } from '../../../shared/domain'
import OpsField from '../../components/OpsField.vue'
import { api, errorMessage } from '../../lib/api'
import { controlValue, sections, type Section } from '../../lib/operations'
import { catalogFields, offerTemplate, parseOfferBatch, reviewFields } from '../../lib/operations-editor'
import { pickImages, uploadCover, uploadShopPhoto } from '../../lib/media'

const section = ref<Section>('shops')
const id = ref('')
const requestId = ref('')
const batch = ref(false)
const form = ref<Record<string, unknown>>({})
const loaded = ref(false)
const shops = ref<AdminChoice[]>([])
const bloggers = ref<AdminChoice[]>([])
const task = ref<Task>()
const relatedShop = ref<ManagedShop>()
const photos = ref<PhotoInput[]>([])
const shopIds = ref<string[]>([])
const preview = ref('')
const uploading = ref(false)
const error = ref('')
const busy = ref(false)
const checks = ref<boolean[]>([false, false, false, false])
const poiKeyword = ref('')
const poiCity = ref('')
const showPoiSearch = ref(true)
const poiResults = ref<Poi[]>([])
const poiCities = ref<PoiSearchResult['cities']>([])
const poiNext = ref<number | null>(null)
const poiMessage = ref('')
const looking = ref(false)
let poiRequest = 0
const applyReview = ref(false)
const closeShop = ref(false)
const resolution = ref('')
const batchInput = ref('')
const action = computed(() => sections.find(({ key }) => key === section.value)!)
const editorFields = computed(() => catalogFields(section.value, shops.value, bloggers.value, form.value.ownContent === true))
const parsedOffers = computed(() => parseOfferBatch(batchInput.value, shops.value))
const hasMapPoint = computed(() => Boolean(form.value.name && form.value.address && Number.isFinite(form.value.lat) && Number.isFinite(form.value.lng)))

async function options(type: 'shops' | 'bloggers') {
  let cursor: number | null = 0
  const rows: AdminChoice[] = []
  while (cursor !== null) {
    const result: PageResult<AdminChoice> = await api('adminOptions', { type, cursor })
    rows.push(...result.rows)
    cursor = result.next
  }
  return rows
}

async function load() {
  error.value = ''
  try {
    const [existing, request, shopOptions, bloggerOptions] = await Promise.all([
      id.value ? api<Record<string, unknown>>('adminRecord', { section: section.value, id: id.value }) : undefined,
      requestId.value ? api<Task>('adminRecord', { section: 'tasks', id: requestId.value }) : undefined,
      section.value === 'videos' || section.value === 'offers' ? options('shops') : [],
      section.value === 'videos' ? options('bloggers') : [],
    ])
    const defaults: Partial<Record<Section, object>> = {
      shops: { name: request?.name, city: request?.city, status: 'draft', verifyStatus: 'pending' },
      bloggers: { status: 'active', ownContent: true }, videos: { status: 'draft', visitDate: chinaDate(new Date().toISOString()) },
      offers: { status: 'paused' },
    }
    shops.value = shopOptions
    bloggers.value = bloggerOptions
    task.value = section.value === 'tasks' ? existing as unknown as Task : undefined
    if (task.value?.shopId) relatedShop.value = await api<ManagedShop>('adminRecord', { section: 'shops', id: task.value.shopId })
    form.value = section.value === 'tasks' ? { ...relatedShop.value } : { ...defaults[section.value], ...existing }
    if (section.value === 'shops') {
      poiKeyword.value = String(form.value.name || '')
      poiCity.value = String(form.value.city || '')
      showPoiSearch.value = !hasMapPoint.value
    }
    photos.value = Array.isArray(existing?.photos) ? existing.photos : []
    shopIds.value = Array.isArray(existing?.shopIds) ? existing.shopIds : []
    preview.value = String(existing?.coverUrl || existing?.avatar || '')
    const savedChecks = form.value.checks
    checks.value = Array.from({ length: 4 }, (_, index) => Array.isArray(savedChecks) && savedChecks[index] === true)
    applyReview.value = Boolean(relatedShop.value)
    resolution.value = task.value?.resolution || ''
    const title = batch.value ? '批量导入套餐' : section.value === 'tasks' ? '处理待办' : id.value ? `编辑${action.value.label}` : action.value.create
    uni.setNavigationBarTitle({ title })
    loaded.value = true
  } catch (failure) { loaded.value = false; error.value = errorMessage(failure) }
}

function setField(name: string, value: string | boolean | number) {
  if (name === 'city' && form.value.city !== value) form.value.cityCode = ''
  if (form.value[name] !== value && (name === 'lat' || name === 'lng' || name === 'address')) {
    checks.value[0] = false
    checks.value[3] = false
  }
  form.value[name] = value
}

function setChecks(event: { detail: { value: string[] } }) {
  checks.value = verificationChecks.map((_, index) => event.detail.value.includes(String(index)))
}

function changeSuspect(event: unknown) { form.value.verifyStatus = controlValue<boolean>(event) ? 'suspect' : 'pending' }
function changeReview(event: unknown) { applyReview.value = controlValue<boolean>(event) }
function changeClosed(event: unknown) { closeShop.value = controlValue<boolean>(event) }
function chooseShopCity(event: { detail: { value: string[]; code?: string[] } }) {
  form.value.city = event.detail.value[1] || event.detail.value[0]
  const code = event.detail.code?.[1] || event.detail.code?.[0]
  form.value.cityCode = code && code.slice(2, 4) !== '90' ? code.slice(0, 4) + '00' : code || ''
}
function changeShops(event: unknown) { shopIds.value = controlValue<string[]>(event) }

async function upload() {
  if (uploading.value) return
  uploading.value = true
  error.value = ''
  try {
    if (section.value === 'shops') {
      const paths = await pickImages(9 - photos.value.length)
      for (const path of paths) photos.value.push(await uploadShopPhoto(path))
    } else {
      const [path] = await pickImages(1)
      if (!path) return
      const avatar = section.value === 'bloggers'
      const result = await uploadCover(path, avatar ? 'avatar' : 'video')
      form.value[avatar ? 'avatarUploadId' : 'coverUploadId'] = result.id
      preview.value = result.url
    }
  } catch (failure) {
    const message = errorMessage(failure)
    if (!String((failure as { errMsg?: string })?.errMsg || message).includes('cancel')) error.value = message
  } finally { uploading.value = false }
}

function reorderPhoto(index: number, change: number) {
  const destination = index + change
  if (destination < 0 || destination >= photos.value.length) return
  const [photo] = photos.value.splice(index, 1)
  photos.value.splice(destination, 0, photo)
}

function choosePoint() {
  resetPoiResults()
  uni.chooseLocation({
    async success(point) {
      if (!point.name || !point.address) { poiMessage.value = '请在地图的搜索结果中选中一家门店'; return }
      const request = ++poiRequest
      looking.value = true
      try {
        const location = await api<{ city: string; cityCode: string }>('locateCity', {
          lat: point.latitude, lng: point.longitude,
        }).catch(() => undefined)
        if (request !== poiRequest) return
        usePoi({ id: '', name: point.name, address: point.address, city: location?.city || '',
          cityCode: location?.cityCode, lat: point.latitude, lng: point.longitude })
      } finally { if (request === poiRequest) looking.value = false }
    },
    fail(failure) {
      if (failure.errMsg.includes('cancel')) return
      poiMessage.value = failure.errMsg.includes('api scope is not declared')
        ? '地图选店需要微信公众平台的「选择的位置信息」声明生效'
        : '无法打开微信地图，请确认当前小程序已获位置权限'
    },
  })
}

function resetPoiResults() {
  ++poiRequest
  looking.value = false
  poiResults.value = []
  poiCities.value = []
  poiNext.value = null
  poiMessage.value = ''
}

function setPoiKeyword(event: unknown) { poiKeyword.value = controlValue<string>(event); resetPoiResults() }
function setPoiCity(value: string) { poiCity.value = value; resetPoiResults() }
function chooseSearchCity(event: { detail: { value: string[] } }) {
  setPoiCity(event.detail.value[1] || event.detail.value[0])
}

function searchInCity(city: string) { setPoiCity(city); void lookupPoi() }

async function lookupPoi(pageIndex = 1) {
  const keyword = poiKeyword.value.trim()
  if (looking.value || !keyword) return
  if (pageIndex === 1) resetPoiResults()
  const request = ++poiRequest
  looking.value = true
  poiMessage.value = ''
  try {
    const result = await api<PoiSearchResult>('adminPoi', { keyword, city: poiCity.value, pageIndex })
    if (request !== poiRequest) return
    poiResults.value = [...new Map([...poiResults.value, ...result.rows].map((point) => [point.id, point])).values()]
    poiCities.value = result.cities
    poiNext.value = result.next
    if (!poiResults.value.length && !poiCities.value.length) poiMessage.value = '没有找到门店，可试试分店名或换个城市'
  } catch (failure) { if (request === poiRequest) poiMessage.value = errorMessage(failure) }
  finally { if (request === poiRequest) looking.value = false }
}

function usePoi(point: Poi) {
  const changed = point.id !== form.value.poiId || point.lat !== form.value.lat || point.lng !== form.value.lng
  setField('name', point.name)
  setField('city', point.city)
  setField('address', point.address)
  setField('lat', point.lat)
  setField('lng', point.lng)
  if (changed || !form.value.category) setField('category', (point.category || '').slice(0, 40))
  if (changed || !form.value.phone) setField('phone', (point.phone || '').split(/[;,，、]/)[0].trim().slice(0, 30))
  form.value.cityCode = point.cityCode || ''
  form.value.poiId = point.id
  error.value = ''
  showPoiSearch.value = false
  resetPoiResults()
}

function copyText(data: string) { uni.setClipboardData({ data }) }

function openRequestedShop() {
  uni.redirectTo({ url: `/pages/ops/editor?section=shops&request=${encodeURIComponent(id.value)}` })
}

async function save(statusOverride?: string) {
  if (busy.value || uploading.value) return
  if (section.value === 'shops' && (!hasMapPoint.value || !form.value.city)) {
    error.value = '请先选择门店和所在城市'
    return
  }
  busy.value = true
  error.value = ''
  const status = statusOverride ?? form.value.status
  try {
    if (batch.value) {
      if (!parsedOffers.value.length || parsedOffers.value.length > 20 || parsedOffers.value.some(({ error }) => error)) throw new Error('请核对 1–20 条导入记录')
      await api('adminImportOffers', { rows: parsedOffers.value.map(({ value }) => value) })
    } else if (section.value === 'tasks') {
      const shopUpdate = status === 'done' && applyReview.value ? { ...form.value, checks: checks.value, archive: closeShop.value } : undefined
      await api(action.value.save, { id: id.value, status, resolution: resolution.value, shopUpdate })
    } else {
      await api(action.value.save, {
        ...form.value, status,
        ...(section.value === 'shops' ? { checks: checks.value, photos: photos.value.map(({ uploadId, thumbUploadId }) => ({ uploadId, thumbUploadId })) } : {}),
        ...(section.value === 'videos' ? { shopIds: shopIds.value } : {}),
      })
    }
    uni.navigateBack({ fail: () => uni.redirectTo({ url: '/pages/ops/index' }) })
  } catch (failure) { error.value = errorMessage(failure) }
  finally { busy.value = false }
}

onLoad((query) => {
  section.value = sections.find(({ key }) => key === query?.section)?.key ?? 'shops'
  id.value = query?.id || ''
  requestId.value = query?.request || ''
  batch.value = section.value === 'offers' && query?.batch === '1'
  void load()
})
</script>

<template>
  <view class="content-shell editor-page">
    <view v-if="!loaded" class="state">
      <view>{{ error || '载入运营数据…' }}</view><button v-if="error" class="button secondary" @click="load">重试</button>
    </view>
    <template v-else>
      <view v-if="batch" class="editor-card">
        <text class="section-title">导入套餐</text>
        <text class="helper">粘贴表格内容，导入的套餐初始为停用。</text>
        <button class="button small secondary" @click="copyText(offerTemplate)">复制模板表头</button>
        <textarea v-model="batchInput" class="field paste" maxlength="-1" placeholder="在这里粘贴表格单元格" />
        <view v-for="shop in shops" :key="shop.id" class="compact-row"><text>{{ shop.name }}</text><button class="text-button" @click="copyText(shop.id)">复制门店编号</button></view>
        <view v-if="parsedOffers.length" class="import-preview">
          <text class="field-label">预览 {{ parsedOffers.length }} 条记录</text>
          <text v-for="row in parsedOffers" :key="row.line" class="helper" :class="{ 'warning-text': row.error }">第 {{ row.line }} 行 · {{ row.label }}</text>
        </view>
      </view>

      <template v-else-if="task">
        <view class="editor-card">
          <text class="section-title">{{ relatedShop?.name || task.name || '门店已移除' }}</text>
          <text class="helper">{{ task.kind === 'request' ? `收录申请 · ${task.city}` : feedbackLabels[task.type ?? 'other'] }}</text>
          <text v-if="task.note || task.source" class="task-content">{{ task.note || task.source }}</text>
          <button v-if="task.kind === 'request' && task.status !== 'done'" class="button small secondary" @click="openRequestedShop">按申请录入门店</button>
        </view>
        <view v-if="relatedShop && task.status !== 'done'" class="editor-card">
          <view class="compact-row"><text class="section-title">门店复核</text><switch :checked="applyReview" color="#164b39" @change="changeReview" /></view>
          <template v-if="applyReview">
            <OpsField v-for="field in reviewFields" :key="field.name" :field="field" :model-value="form[field.name]" @update:model-value="setField(field.name, $event)" />
            <label v-if="task.type === 'closed'" class="check-item"><text>确认停业并下架门店</text><switch :checked="closeShop" color="#164b39" @change="changeClosed" /></label>
          </template>
        </view>
        <view class="editor-card">
          <text class="field-label">处理说明</text>
          <textarea v-model="resolution" class="field paste" :disabled="task.status === 'done'" maxlength="500" placeholder="填写核对结果和处理记录" />
        </view>
      </template>

      <view v-else-if="section === 'comments'" class="editor-card">
        <text class="section-title">{{ form.name || '门店评论' }}</text>
        <text class="task-content">{{ form.body }}</text>
        <text class="helper">{{ chinaDate(String(form.createdAt || '')) }}</text>
      </view>

      <template v-else-if="section === 'shops'">
        <view v-if="showPoiSearch" class="editor-card">
          <text class="section-title">搜索腾讯地图门店</text>
          <view class="inline-actions">
            <picker mode="region" level="city" @change="chooseSearchCity">
              <view class="button small secondary">{{ poiCity || '全国' }} ▾</view>
            </picker>
            <button v-if="poiCity" class="button small quiet" @click="setPoiCity('')">搜索全国</button>
          </view>
          <view class="poi-search">
            <input class="field" :value="poiKeyword" placeholder="输入店名或分店名" maxlength="64" confirm-type="search"
              @input="setPoiKeyword" @confirm="lookupPoi()" />
            <button class="button small" :loading="looking" :disabled="looking || !poiKeyword.trim()" @click="lookupPoi()">搜索</button>
          </view>
          <text v-if="poiMessage" class="helper">{{ poiMessage }}</text>
          <view v-if="poiCities.length" class="poi-cities">
            <text class="field-label">选择分店所在城市</text>
            <button v-for="city in poiCities" :key="city.name" class="button small secondary" @click="searchInCity(city.name)">{{ city.name }} {{ city.count }}</button>
          </view>
          <button v-for="point in poiResults" :key="point.id" class="poi" @click="usePoi(point)">
            <text class="poi-name">{{ point.name }}</text>
            <text class="micro">{{ [point.city, point.district, point.category].filter(Boolean).join(' · ') }}</text>
            <text class="micro">{{ point.address }}</text>
          </button>
          <button v-if="poiNext" class="button small quiet" :disabled="looking" @click="lookupPoi(poiNext)">加载更多门店</button>
          <button class="button small quiet" :disabled="looking" @click="choosePoint">在微信地图内搜索门店</button>
        </view>
        <view v-if="hasMapPoint" class="editor-card">
          <view class="compact-row"><text class="section-title">{{ form.name }}</text><button v-if="!showPoiSearch" class="text-button" @click="showPoiSearch = true">更换门店</button></view>
          <text class="helper">{{ [form.city, form.address].filter(Boolean).join(' · ') }}</text>
          <picker v-if="!form.poiId || !form.city" mode="region" level="city" @change="chooseShopCity">
            <view class="button small secondary">{{ form.city ? '更换门店城市' : '确认门店所在城市' }}</view>
          </picker>
        </view>
      </template>

      <view v-if="!batch && !task && section !== 'comments' && (section !== 'shops' || hasMapPoint)" class="editor-card">
        <OpsField v-for="field in editorFields" :key="field.name" :field="field" :model-value="form[field.name]" @update:model-value="setField(field.name, $event)" />
      </view>

      <view v-if="section === 'videos'" class="editor-card">
        <text class="section-title">关联店铺</text>
        <text v-if="!shops.length" class="helper">请先录入门店</text>
        <checkbox-group @change="changeShops"><label v-for="shop in shops" :key="shop.id" class="check-item"><text>{{ shop.city }} · {{ shop.name }}</text><checkbox :value="shop.id" :checked="shopIds.includes(shop.id)" color="#164b39"/></label></checkbox-group>
      </view>
      <view v-if="section === 'shops' ? hasMapPoint : section === 'videos' || section === 'bloggers'" class="editor-card">
        <text class="section-title">{{ section === 'shops' ? '门店图片' : section === 'videos' ? '视频封面' : '博主头像' }}</text>
        <text v-if="section === 'shops'" class="helper">第一张为封面，发布前至少上传一张。</text>
        <view v-if="section === 'shops'" v-for="(photo, index) in photos" :key="photo.uploadId" class="photo-item">
          <image :src="photo.url" mode="aspectFill"/><text class="micro">{{ index === 0 ? '封面' : '第 ' + (index + 1) + ' 张' }}</text>
          <button class="text-button" :disabled="uploading || index === 0" @click="reorderPhoto(index, -1)">上移</button>
          <button class="text-button" :disabled="uploading || index === photos.length - 1" @click="reorderPhoto(index, 1)">下移</button>
          <button class="text-button" :disabled="uploading" @click="photos.splice(index, 1)">移除</button>
        </view>
        <image v-if="section !== 'shops' && preview" class="preview" :src="preview" mode="aspectFill"/>
        <button v-if="section === 'bloggers' && form.avatarUploadId" class="text-button" @click="form.avatarUploadId = ''; preview = ''">移除头像</button>
        <button class="button small secondary" :loading="uploading" :disabled="uploading || (section === 'shops' && photos.length >= 9)" @click="upload">{{ uploading ? '上传中…' : '从相册或相机上传' }}</button>
      </view>

      <view v-if="(section === 'shops' && hasMapPoint) || (relatedShop && applyReview && task?.status !== 'done')" class="editor-card checklist">
        <text class="section-title">核验清单</text>
        <checkbox-group @change="setChecks">
          <label v-for="(label, index) in verificationChecks" :key="label" class="check-item"><text>{{ label }}</text><checkbox :value="String(index)" :checked="checks[index]" color="#164b39" /></label>
        </checkbox-group>
        <view class="check-item"><text>标记信息存疑</text><switch :checked="form.verifyStatus === 'suspect'" color="#164b39" @change="changeSuspect" /></view>
      </view>

      <view v-if="error" class="editor-error" role="alert">{{ error }}</view>
      <view v-if="task?.status !== 'done' && (section !== 'shops' || hasMapPoint)" class="save-row">
        <template v-if="task">
          <button class="button secondary" :disabled="busy" @click="save('working')">保存进度</button>
          <button class="button" :disabled="busy" :loading="busy" @click="save('done')">完成处理</button>
        </template>
        <template v-else-if="section === 'comments'">
          <button v-if="form.status === 'pending'" class="button secondary" :disabled="busy" @click="save('rejected')">拒绝</button>
          <button v-if="form.status === 'pending' || form.status === 'hidden' || form.status === 'rejected'" class="button" :disabled="busy" @click="save('approved')">审核通过</button>
          <button v-if="form.status === 'approved'" class="button secondary" :disabled="busy" @click="save('hidden')">下架</button>
        </template>
        <button v-else class="button" :disabled="busy || uploading || (section === 'shops' && !form.city)" :loading="busy" @click="save()">{{ batch ? '确认导入' : '保存' }}</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.editor-page { padding: 25rpx 25rpx calc(32rpx + env(safe-area-inset-bottom)); }
.editor-card { background: var(--surface); border: 2rpx solid var(--line); border-radius: 22rpx; margin-bottom: 17rpx; padding: 24rpx; }
.helper { display: block; color: var(--muted); font-size: 25rpx; line-height: 1.55; margin: 10rpx 0 15rpx; }
.helper.warning-text { color: var(--orange); }
.paste { min-height: 157rpx; padding: 16rpx 22rpx; }
.import-preview, .task-content { margin-top: 15rpx; }
.task-content { display: block; margin-bottom: 16rpx; line-height: 1.5; }
.check-item, .compact-row { display: flex; align-items: center; justify-content: space-between; gap: 13rpx; min-height: 70rpx; border-bottom: 2rpx solid var(--line); font-size: 26rpx; }
.check-item:last-child { border-bottom: 0; }
.checklist .section-title { display: block; margin-bottom: 13rpx; }
.compact-row { margin-bottom: 9rpx; }
.save-row, .inline-actions { display: flex; gap: 14rpx; }
.save-row button { flex: 1; }
.poi-search { display: flex; align-items: stretch; gap: 12rpx; margin-top: 14rpx; }
.poi-search input { flex: 1; min-width: 0; }
.poi-search button { flex: none; }
.poi-cities { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 16rpx; }
.poi-cities .field-label { width: 100%; }
.editor-error { color: #8d381b; background: var(--orange-soft); border-radius: 16rpx; padding: 17rpx; margin-bottom: 16rpx; }
.poi { display: flex; flex-direction: column; width: 100%; align-items: flex-start; justify-content: center; padding: 13rpx 17rpx; margin-top: 12rpx; background: var(--green-soft); color: var(--green); font-size: 25rpx; line-height: 1.45; }
.poi-name { font-weight: 700; }
.text-button { font-size: 24rpx; background: none; color: var(--green); }
.photo-item { display: flex; align-items: center; gap: 11rpx; margin: 13rpx 0; }
.photo-item image { width: 112rpx; height: 78rpx; border-radius: 10rpx; flex: none; }
.photo-item button { margin: 0; padding: 0 6rpx; }
.preview { width: 160rpx; height: 120rpx; display: block; border-radius: 10rpx; margin: 12rpx 0; }
</style>
