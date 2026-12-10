<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import type { AdminChoice, ManagedShop, PhotoInput, Poi, PoiSearchResult, ShopRequestOutcome, Task, VisitShopChoice } from '../../../shared/domain'
import { chinaDate, feedbackLabels, shopRequestOutcomes } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import AppSearch from '../../components/AppSearch.vue'
import EmptyState from '../../components/EmptyState.vue'
import OpsField from './components/OpsField.vue'
import OpsOfferForm from './components/OpsOfferForm.vue'
import OpsShopForm from './components/OpsShopForm.vue'
import PhotoPicker from './components/PhotoPicker.vue'
import PhotoSizeBadge from './components/PhotoSizeBadge.vue'
import VisitShopPicker from './components/VisitShopPicker.vue'
import { api, errorMessage } from '../../lib/api'
import { markSectionsChanged, sectionRevision } from '../../lib/content-revisions'
import { sections, type Section } from './lib/operations'
import { loadOperationsChoices } from './lib/operations-choices'
import { biliPlatform, catalogFields, offerDefaults, offerFormError, offerSubmitFields, offerTemplate, parseOfferBatch, shopAveragePriceError, shopDealChanges, shopDealError, shopDealsDraft, shopPhotoSaveError } from './lib/operations-editor'
import type { PreparedImage } from '../../lib/media'
import { prepareCover, uploadCover, uploadShopPhotos, type ShopPhotoDraft } from './lib/upload-media'

const section = ref<Section>('shops')
const id = ref('')
const requestId = ref('')
const batch = ref(false)
const form = ref<Record<string, unknown>>({})
const loaded = ref(false)
const shops = shallowRef<AdminChoice[]>([])
const importShopPageSize = 20
const visibleShopCount = ref(importShopPageSize)
const task = ref<Task>()
const relatedShop = ref<ManagedShop & { photos?: PhotoInput[] }>()
const requestShop = ref<Pick<VisitShopChoice, 'id' | 'name' | 'address' | 'city'>>()
const showRequestShopSearch = ref(false)
const requestReply = ref('')
let taskRevision = -1
const photos = ref<ShopPhotoDraft[]>([])
const deals = ref(shopDealsDraft())
const offerShop = ref<VisitShopChoice>()
const showOfferShopSearch = ref(true)
const preview = ref('')
const pendingAvatar = ref<PreparedImage>()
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
const poiEmpty = ref(false)
const looking = ref(false)
let poiRequest = 0
const applyReview = ref(false)
const resolution = ref('')
const batchInput = ref('')
const action = computed(() => sections.find(({ key }) => key === section.value)!)
const editorFields = computed(() => catalogFields(section.value))
const formLabel = { fontWeight: '650', color: '#202b24' }
const shopsById = computed(() => new Map(shops.value.map((shop) => [shop.id, shop])))
const visibleImportShops = computed(() => shops.value.slice(0, visibleShopCount.value))
const parsedOffers = computed(() => parseOfferBatch(batchInput.value, shopsById.value))
const showShopReview = computed(() => applyReview.value && task.value?.kind === 'feedback' && task.value.status !== 'done' && Boolean(relatedShop.value))
const showShopEditor = computed(() => section.value === 'shops' || showShopReview.value)
const hasMapPoint = computed(() => Boolean(form.value.name && form.value.address && Number.isFinite(form.value.lat) && Number.isFinite(form.value.lng)))
async function load(preserveRequestReply = false) {
  const revision = sectionRevision('tasks')
  error.value = ''
  try {
    const [existing, request, shopsForImport] = await Promise.all([
      id.value ? api<Record<string, unknown>>('adminRecord', { section: section.value, id: id.value, includeOffers: section.value === 'shops' }) : undefined,
      requestId.value ? api<Task>('adminRecord', { section: 'tasks', id: requestId.value }) : undefined,
      batch.value ? loadOperationsChoices('shops') : [],
    ])
    const defaults: Partial<Record<Section, object>> = {
      shops: { name: request?.name, city: request?.city, status: 'published', verifyStatus: 'pending' },
      bloggers: { status: 'active', platform: biliPlatform },
      offers: offerDefaults,
    }
    shops.value = shopsForImport
    task.value = section.value === 'tasks' ? existing as unknown as Task : undefined
    relatedShop.value = task.value?.shopId
      ? await api<NonNullable<typeof relatedShop.value>>('adminRecord', {
        section: 'shops', id: task.value.shopId, includeOffers: task.value.kind === 'feedback' && task.value.status !== 'done',
      }).catch((failure) => {
        if (task.value?.kind !== 'request' || errorMessage(failure) !== '记录已下架或不存在') throw failure
        return undefined
      }) : undefined
    if (task.value?.kind === 'request') {
      requestShop.value = relatedShop.value
      if (!preserveRequestReply || task.value.status === 'done') requestReply.value = task.value.publicReply || ''
    }
    const { offers, platformShop, photos: existingPhotos, ...record } = (section.value === 'tasks' ? relatedShop.value : existing) || {}
    form.value = { ...defaults[section.value], ...record }
    if (section.value === 'offers') {
      offerShop.value = existing?.shop as VisitShopChoice | undefined
      showOfferShopSearch.value = !offerShop.value
    }
    if (section.value === 'shops' || task.value?.kind === 'feedback') {
      deals.value = shopDealsDraft({ offers, platformShop } as Pick<ManagedShop, 'offers' | 'platformShop'>)
      poiKeyword.value = String(form.value.name || '')
      poiCity.value = String(form.value.city || '')
      showPoiSearch.value = !hasMapPoint.value
    }
    photos.value = Array.isArray(existingPhotos) ? existingPhotos : []
    preview.value = String(existing?.avatar || '')
    pendingAvatar.value = undefined
    const savedChecks = form.value.checks
    checks.value = Array.from({ length: 4 }, (_, index) => Array.isArray(savedChecks) && savedChecks[index] === true)
    applyReview.value = false
    resolution.value = task.value?.resolution || ''
    const title = batch.value ? '批量导入套餐' : section.value === 'tasks' ? '处理待办' : id.value ? `编辑${action.value.label}` : action.value.create
    uni.setNavigationBarTitle({ title })
    taskRevision = revision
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

function selectOfferShop(shop: VisitShopChoice) {
  offerShop.value = shop
  form.value.shopId = shop.id
  showOfferShopSearch.value = false
}

function chooseShopCity(event: { detail: { value: string[]; code?: string[] } }) {
  form.value.city = event.detail.value[1] || event.detail.value[0]
  const code = event.detail.code?.[1] || event.detail.code?.[0]
  form.value.cityCode = code && code.slice(2, 4) !== '90' ? code.slice(0, 4) + '00' : code || ''
}
async function prepareAvatar(paths: string[]) {
  if (busy.value || uploading.value || !paths.length) return
  uploading.value = true
  error.value = ''
  try {
    const image = await prepareCover(paths[0], 'avatar')
    setImage(image.path, image)
  } catch (failure) {
    const message = errorMessage(failure)
    if (!String((failure as { errMsg?: string })?.errMsg || message).includes('cancel')) error.value = message
  } finally { uploading.value = false }
}

function setImage(url: string, image?: PreparedImage) {
  pendingAvatar.value = image
  form.value.avatarUploadId = ''
  form.value.avatarLink = image ? '' : url
  preview.value = url
  error.value = ''
}

function choosePoint() {
  resetPoiResults()
  uni.chooseLocation({
    async success(point) {
      if (!point.name || !point.address) { poiMessage.value = '请在地图的搜索结果中选中一家店铺'; return }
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
  poiEmpty.value = false
}

function setPoiKeyword(value: string) { if (poiKeyword.value !== value) { poiKeyword.value = value; resetPoiResults() } }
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
    poiEmpty.value = !poiResults.value.length && !poiCities.value.length
  } catch (failure) { if (request === poiRequest) poiMessage.value = errorMessage(failure) }
  finally { if (request === poiRequest) looking.value = false }
}

function usePoi(point: Poi) {
  const replaced = point.id !== form.value.poiId
  const changed = replaced || point.lat !== form.value.lat || point.lng !== form.value.lng
  setField('name', point.name)
  setField('city', point.city)
  setField('address', point.address)
  setField('lat', point.lat)
  setField('lng', point.lng)
  if (replaced) setField('categoryId', '')
  if (!form.value.categoryId && (changed || !form.value.category)) setField('category', (point.category || '').slice(0, 40))
  if (changed || !form.value.phone) setField('phone', (point.phone || '').split(/[;,，、]/)[0].trim().slice(0, 30))
  form.value.cityCode = point.cityCode || ''
  form.value.poiId = point.id
  error.value = ''
  showPoiSearch.value = false
  resetPoiResults()
}

function copyText(data: string) { uni.setClipboardData({ data }) }

function openRequestedShop() {
  uni.navigateTo({ url: `/pages/ops/editor?section=shops&request=${encodeURIComponent(id.value)}` })
}

function selectRequestShop(shop: VisitShopChoice) {
  requestShop.value = shop
  showRequestShopSearch.value = false
  error.value = ''
}

function openRequestedVisit() {
  if (requestShop.value) uni.navigateTo({ url: '/pages/ops/visit?shopId=' + encodeURIComponent(requestShop.value.id) })
}

async function save(statusOverride?: string, outcome?: ShopRequestOutcome) {
  if (busy.value || uploading.value || (showShopEditor.value && looking.value)) return
  const updatingShop = section.value === 'shops' || (statusOverride === 'done' && showShopReview.value)
  const status = statusOverride ?? form.value.status
  if (updatingShop && (!hasMapPoint.value || !form.value.city)) {
    error.value = '请先选择店铺和所在城市'
    return
  }
  if (updatingShop) {
    error.value = shopAveragePriceError(form.value.avgPrice) || shopDealError(deals.value)
      || (form.value.status === 'published' && !photos.value.length ? '发布店铺前请添加至少一张图片' : '')
    if (error.value) return
  }
  if (section.value === 'offers' && !batch.value && !form.value.shopId) {
    error.value = '请搜索并选择实际店铺'
    return
  }
  if (section.value === 'offers' && !batch.value) {
    error.value = offerFormError(form.value)
    if (error.value) return
  }
  if (section.value === 'bloggers' && !String(form.value.name ?? '').trim()) { error.value = '请填写博主昵称'; return }
  if (task.value?.kind === 'request' && statusOverride === 'done') {
    if (!requestReply.value.trim()) { error.value = '请填写给申请人的处理结果'; return }
    if (outcome === 'accepted' && !requestShop.value) { error.value = '请先关联实际店铺'; return }
  }
  busy.value = true
  error.value = ''
  try {
    const offerEdits = updatingShop ? await shopDealChanges(deals.value) : {}
    const shopFields = updatingShop ? { checks: checks.value, photos: await uploadShopPhotos(photos.value), ...offerEdits } : {}
    if (batch.value) {
      if (!parsedOffers.value.length || parsedOffers.value.length > 20 || parsedOffers.value.some(({ error }) => error)) throw new Error('请核对 1–20 条导入记录')
      await api('adminImportOffers', { rows: parsedOffers.value.map(({ value }) => value) })
    } else if (section.value === 'tasks') {
      if (task.value?.kind === 'request') {
        await api(action.value.save, { id: id.value, updatedAt: task.value.updatedAt, status, outcome,
          shopId: requestShop.value?.id, publicReply: requestReply.value.trim() })
      } else {
        const shopUpdate = updatingShop ? { ...form.value, ...shopFields } : undefined
        await api(action.value.save, { id: id.value, updatedAt: task.value?.updatedAt, status, resolution: resolution.value, shopUpdate })
        if (shopUpdate) markSectionsChanged('shops')
      }
    } else {
      const fields = section.value === 'offers' ? await offerSubmitFields(form.value) : { ...form.value }
      if (section.value === 'bloggers' && pendingAvatar.value) {
        fields.avatarUploadId = (await uploadCover(pendingAvatar.value, 'avatar')).id
      }
      await api(action.value.save, {
        ...fields, ...shopFields, status,
        ...(section.value === 'shops' && requestId.value ? { inclusionRequestId: requestId.value } : {}),
      })
    }
    if (section.value === 'shops' && requestId.value) markSectionsChanged('tasks')
    if (offerEdits.offerChanges?.length) markSectionsChanged('offers')
    markSectionsChanged(section.value)
    uni.navigateBack({ fail: () => uni.redirectTo({ url: '/pages/ops/index' }) })
  } catch (failure) {
    error.value = shopPhotoSaveError(failure, updatingShop && photos.value.some((photo) => Boolean(photo.externalUrl)))
  } finally { busy.value = false }
}

onLoad((query) => {
  if (query?.section === 'videos') {
    uni.redirectTo({ url: '/pages/ops/visit' + (query.id ? '?id=' + encodeURIComponent(query.id) : '') })
    return
  }
  section.value = sections.find(({ key }) => key === query?.section)?.key ?? 'shops'
  id.value = query?.id || ''
  requestId.value = query?.request || ''
  batch.value = section.value === 'offers' && query?.batch === '1'
  void load()
})

onShow(() => {
  if (loaded.value && task.value?.kind === 'request' && taskRevision !== sectionRevision('tasks')) void load(true)
})
</script>

<template>
  <view class="content-shell editor-page">
    <view v-if="!loaded" class="state">
      <up-loading-icon v-if="!error" text="载入运营数据…" />
      <template v-else><up-alert type="error" :description="error" show-icon /><AppButton variant="secondary" class="editor-retry" @click="load">重试</AppButton></template>
    </view>
    <template v-else>
      <view v-if="batch" class="editor-card">
        <text class="section-title">导入套餐</text>
        <text class="helper">每个套餐须填写 HTTPS 图片链接。导入后初始为停用。</text>
        <AppButton variant="secondary" size="small" @click="copyText(offerTemplate)">复制模板表头</AppButton>
        <up-textarea v-model="batchInput" class="editor-spaced" :maxlength="-1" height="114" placeholder="在这里粘贴表格单元格" />
        <up-cell v-for="shop in visibleImportShops" :key="shop.id" :title="shop.name" value="复制编号" clickable @click="copyText(shop.id)" />
        <AppButton v-if="visibleShopCount < shops.length" variant="quiet" size="small" @click="visibleShopCount += importShopPageSize">查看更多店铺编号</AppButton>
        <view v-if="parsedOffers.length" class="import-preview">
          <text class="field-label">预览 {{ parsedOffers.length }} 条记录</text>
          <text v-if="parsedOffers.length > 20" class="helper warning-text">每次最多导入 20 条套餐。</text>
          <text v-for="row in parsedOffers.slice(0, 20)" :key="row.line" class="helper" :class="{ 'warning-text': row.error }">第 {{ row.line }} 行 · {{ row.label }}</text>
        </view>
      </view>

      <template v-else-if="task">
        <view class="editor-card">
          <text class="section-title">{{ (task.kind === 'request' ? task.name : relatedShop?.name || task.name) || '店铺已移除' }}</text>
          <text class="helper">{{ task.kind === 'request' ? `收录申请 · ${task.city}` : feedbackLabels[task.type ?? 'other'] }}</text>
          <text v-if="task.kind === 'feedback'" class="task-content">{{ task.note?.trim() || '这条反馈没有补充说明' }}</text>
          <text v-else-if="task.source" class="task-content">{{ task.source }}</text>
        </view>
        <view v-if="task.kind === 'request'" class="editor-card">
          <text class="field-label">关联店铺</text>
          <text v-if="requestShop" class="helper">{{ [requestShop.name, requestShop.city, requestShop.address].filter(Boolean).join(' · ') }}</text>
          <view v-if="task.status !== 'done'" class="inline-actions editor-spaced">
            <AppButton variant="secondary" size="small" @click="showRequestShopSearch = !showRequestShopSearch">{{ showRequestShopSearch ? '收起搜索' : '关联已有店铺' }}</AppButton>
            <AppButton v-if="!task.shopId" variant="secondary" size="small" @click="openRequestedShop">按申请录入店铺</AppButton>
            <AppButton v-if="requestShop" variant="quiet" size="small" @click="openRequestedVisit">录入探店视频</AppButton>
          </view>
          <VisitShopPicker v-if="showRequestShopSearch && task.status !== 'done'" existing-only @existing="selectRequestShop" />
          <text v-if="task.status !== 'done'" class="helper">店铺关联已发布的探店视频后，可以确认收录。</text>
          <text v-else class="helper">{{ task.outcome ? shopRequestOutcomes[task.outcome] : '已处理' }}</text>
        </view>
        <view v-if="task.kind === 'feedback' && relatedShop && task.status !== 'done'" class="editor-card">
          <view class="compact-row"><text class="section-title">店铺复核</text><up-switch v-model="applyReview" :disabled="busy || uploading" active-color="#73151D" /></view>
          <text v-if="!applyReview" class="helper">需要修改店铺资料时开启。</text>
        </view>
      </template>

      <view v-else-if="section === 'comments'" class="editor-card">
        <text class="section-title">{{ form.name || '店铺评论' }}</text>
        <text class="task-content">{{ form.body }}</text>
        <text class="helper">{{ chinaDate(String(form.createdAt || '')) }}</text>
      </view>

      <template v-if="showShopEditor">
        <view v-if="showPoiSearch" class="editor-card">
          <text class="section-title">搜索腾讯地图店铺</text>
          <view class="inline-actions">
            <picker mode="region" level="city" @change="chooseSearchCity">
              <view class="region-trigger">{{ poiCity || '全国' }} <up-icon name="arrow-down" size="12" /></view>
            </picker>
            <AppButton v-if="poiCity" variant="quiet" size="small" @click="setPoiCity('')">搜索全国</AppButton>
          </view>
          <AppSearch class="editor-spaced" :model-value="poiKeyword" placeholder="输入店名或分店名" :maxlength="64" action-text="搜索"
            @update:model-value="setPoiKeyword" @submit="lookupPoi()" />
          <up-loading-icon v-if="looking && !poiResults.length" text="正在搜索" />
          <text v-if="poiMessage" class="helper">{{ poiMessage }}</text>
          <EmptyState v-else-if="!looking && poiEmpty" compact title="没有找到店铺" description="试试分店名或换个城市。" />
          <view v-if="poiCities.length" class="poi-cities">
            <text class="field-label">选择分店所在城市</text>
            <up-tag v-for="city in poiCities" :key="city.name" :text="city.name + ' ' + city.count" type="primary" size="mini" plain plain-fill @click="searchInCity(city.name)" />
          </view>
          <up-cell v-for="point in poiResults" :key="point.id" :title="point.name" :label="[point.city, point.district, point.category, point.address].filter(Boolean).join(' · ')" is-link @click="usePoi(point)" />
          <view class="inline-actions editor-spaced">
            <AppButton v-if="poiNext" variant="quiet" size="small" :loading="looking" @click="lookupPoi(poiNext)">加载更多店铺</AppButton>
            <AppButton variant="quiet" size="small" :disabled="looking" @click="choosePoint">在微信地图内搜索店铺</AppButton>
          </view>
        </view>
        <view v-if="hasMapPoint" class="editor-card">
          <view class="compact-row"><text class="section-title">{{ form.name }}</text>
            <AppButton v-if="!showPoiSearch" variant="quiet" size="small" :disabled="busy || uploading" @click="showPoiSearch = true">
              {{ showShopReview ? '重新选点' : '更换店铺' }}
            </AppButton>
          </view>
          <text class="helper">{{ [form.city, form.address].filter(Boolean).join(' · ') }}</text>
          <picker v-if="!form.poiId || !form.city" mode="region" level="city" @change="chooseShopCity">
            <view class="region-trigger">{{ form.city ? '更换店铺城市' : '确认店铺所在城市' }} <up-icon name="arrow-down" size="12" /></view>
          </picker>
        </view>
        <OpsShopForm v-if="hasMapPoint" :form="form" v-model:photos="photos" v-model:checks="checks" v-model:deals="deals"
          :disabled="busy || looking" @field="setField" @uploading="uploading = $event" @error="error = $event" />
      </template>

      <template v-if="task">
        <view v-if="task.kind === 'request'" class="editor-card">
          <text class="field-label">处理结果（完成后申请人可见）</text>
          <up-textarea v-model="requestReply" :disabled="task.status === 'done'" :maxlength="500" height="100" placeholder="填写给申请人的处理结果" />
          <text v-if="task.resolution" class="helper">历史内部处理说明 · {{ task.resolution }}</text>
        </view>
        <view v-else class="editor-card">
          <text class="field-label">处理结果（完成后反馈人可见）</text>
          <up-textarea v-model="resolution" :disabled="task.status === 'done'" :maxlength="500" height="100" placeholder="填写要回复给反馈人的结果" />
        </view>
      </template>

      <view v-if="!batch && !task && section !== 'comments' && section !== 'shops'" class="editor-card">
        <up-form :model="form" label-position="top" label-width="100%" :label-style="formLabel">
          <up-form-item v-if="section === 'offers'" label="实际店铺" prop="shopId">
            <view class="offer-shop-field">
              <view v-if="offerShop" class="offer-shop-selection">
                <view class="offer-shop-details">
                  <text class="offer-shop-name">{{ offerShop.name }}</text>
                  <text class="micro">{{ [offerShop.city, offerShop.address].filter(Boolean).join(' · ') }}</text>
                </view>
                <AppButton variant="quiet" size="small" @click="showOfferShopSearch = !showOfferShopSearch">
                  {{ showOfferShopSearch ? '收起' : '更换' }}
                </AppButton>
              </view>
              <VisitShopPicker v-if="showOfferShopSearch" existing-only @existing="selectOfferShop" />
            </view>
          </up-form-item>
          <template v-if="section !== 'offers'">
            <OpsField v-for="field in editorFields" :key="field.name" :field="field" :model-value="form[field.name]" @update:model-value="setField(field.name, $event)" />
          </template>
        </up-form>
        <OpsOfferForm v-if="section === 'offers'" v-model:form="form" :disabled="busy"
          @uploading="uploading = $event" @error="error = $event" />
      </view>

      <view v-if="section === 'bloggers'" class="editor-card">
        <text class="section-title">博主头像</text>
        <view class="inline-actions editor-spaced">
          <view v-if="preview" style="position: relative; flex: none;">
            <up-image :src="preview" mode="aspectFill" width="190rpx" height="130rpx" radius="14rpx" />
            <PhotoSizeBadge v-if="pendingAvatar" :bytes="pendingAvatar.bytes" />
          </view>
          <PhotoPicker :remaining="1" label="相册或拍照" :loading="uploading" :disabled="busy"
            :current-link="String(form.avatarLink || '')" @select="prepareAvatar" @link="setImage($event)" @error="error = $event" />
          <AppButton v-if="preview || form.avatarUploadId || form.avatarLink" variant="quiet" size="small"
            :disabled="busy || uploading" @click="setImage('')">移除头像</AppButton>
        </view>
      </view>

      <up-alert v-if="error" class="editor-error" type="error" :description="error" show-icon />
      <view v-if="task?.status !== 'done' && (section !== 'shops' || hasMapPoint)" class="save-row">
        <template v-if="task">
          <AppButton class="save-action" variant="secondary" :disabled="busy || uploading || looking" @click="save('working')">保存进度</AppButton>
          <template v-if="task.kind === 'request'">
            <AppButton class="save-action" variant="secondary" :disabled="busy" @click="save('done', 'declined')">不予收录</AppButton>
            <AppButton class="save-action" :disabled="busy" :loading="busy" @click="save('done', 'accepted')">确认收录</AppButton>
          </template>
          <AppButton v-else class="save-action" :disabled="busy || uploading || looking" :loading="busy" @click="save('done')">完成处理</AppButton>
        </template>
        <template v-else-if="section === 'comments'">
          <AppButton v-if="form.status === 'pending'" class="save-action" variant="secondary" :disabled="busy" @click="save('rejected')">拒绝</AppButton>
          <AppButton v-if="form.status === 'pending' || form.status === 'hidden' || form.status === 'rejected'" class="save-action" :disabled="busy" @click="save('approved')">审核通过</AppButton>
          <AppButton v-if="form.status === 'approved'" class="save-action" variant="secondary" :disabled="busy" @click="save('hidden')">下架</AppButton>
        </template>
        <AppButton v-else class="save-action" :disabled="busy || uploading || (section === 'shops' && !form.city)" :loading="busy" @click="save()">{{ batch ? '确认导入' : '保存' }}</AppButton>
      </view>
    </template>
  </view>
</template>

<style scoped>
.editor-page { padding: 25rpx 25rpx calc(32rpx + env(safe-area-inset-bottom)); }
.editor-card { background: var(--surface); border: 1px solid var(--line); border-radius: 22rpx; margin-bottom: 17rpx; padding: 24rpx; }
.helper { display: block; color: var(--muted); font-size: 25rpx; line-height: 1.55; margin: 10rpx 0 15rpx; }
.helper.warning-text { color: var(--orange); }
.editor-spaced, .editor-retry { display: block; margin-top: 16rpx; }
.import-preview, .task-content { margin-top: 15rpx; }
.task-content { display: block; margin-bottom: 16rpx; line-height: 1.5; }
.compact-row { display: flex; align-items: center; justify-content: space-between; gap: 13rpx; min-height: 70rpx; border-bottom: 2rpx solid var(--line); font-size: 26rpx; }
.compact-row { margin-bottom: 9rpx; }
.save-row, .inline-actions { display: flex; align-items: center; gap: 14rpx; }
.save-action { flex: 1; }
.inline-actions { flex-wrap: wrap; }
.region-trigger { display: flex; align-items: center; gap: 12rpx; min-height: 64rpx; padding: 0 18rpx; color: var(--brand); background: var(--brand-soft); border-radius: 12rpx; }
.poi-cities { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 16rpx; }
.poi-cities .field-label { width: 100%; }
.editor-error { display: block; margin-bottom: 16rpx; }
.offer-shop-field { width: 100%; min-width: 0; }
.offer-shop-selection { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; padding: 12rpx 14rpx; background: var(--paper); border-radius: 12rpx; }
.offer-shop-details { display: flex; flex-direction: column; gap: 4rpx; min-width: 0; }
.offer-shop-name { font-weight: 650; }
</style>
