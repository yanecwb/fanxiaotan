<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { ShopCategory } from '../../shared/domain'
import { errorMessage } from '../lib/api'
import { createShopCategory, loadShopCategories } from '../lib/shop-categories'
import AppButton from './AppButton.vue'

const props = defineProps<{ selectedId?: string; allowCreate?: boolean }>()
const emit = defineEmits<{ close: []; select: [category: ShopCategory | null] }>()
const categories = shallowRef<ShopCategory[]>([])
const groupId = ref('')
const keyword = ref('')
const loading = ref(true)
const loadError = ref('')
const creating = ref(false)
const saving = ref(false)
const name = ref('')
const aliases = ref('')
const saveError = ref('')
const roots = computed(() => new Map(categories.value.filter(({ parentId }) => !parentId).map((entry) => [entry.id, entry])))
const group = computed(() => roots.value.get(groupId.value))
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const query = computed(() => normalize(keyword.value))
const visible = computed(() => query.value
  ? categories.value.filter((category) => [category.name, ...category.aliases].some((label) => normalize(label).includes(query.value)))
  : categories.value.filter(({ parentId }) => (parentId || '') === groupId.value))

async function load() {
  loading.value = true
  loadError.value = ''
  try { categories.value = await loadShopCategories() }
  catch (failure) { loadError.value = errorMessage(failure) }
  finally { loading.value = false }
}

function browse(id = '') {
  groupId.value = id
  keyword.value = ''
}

function choose(category: ShopCategory) {
  if (!category.parentId) browse(category.id)
  else emit('select', category)
}

function openCreate() {
  name.value = keyword.value.trim().slice(0, 20)
  aliases.value = ''
  saveError.value = ''
  creating.value = true
}

async function save() {
  if (!props.allowCreate || saving.value || !name.value.trim()) return
  saving.value = true
  saveError.value = ''
  try { emit('select', await createShopCategory(name.value.trim(), groupId.value, aliases.value.trim())) }
  catch (failure) { saveError.value = errorMessage(failure) }
  finally { saving.value = false }
}

function close() {
  if (!saving.value) emit('close')
}

onMounted(() => { void load() })
</script>

<template>
  <up-popup :show="true" mode="bottom" :round="20" :z-index="1100" @close="close">
    <view class="category-sheet">
      <view class="category-heading">
        <button v-if="group && !creating" class="category-back" aria-label="返回大类" @tap="browse()">
          <up-icon name="arrow-left" color="#73151D" size="17" />
        </button>
        <text class="category-title">{{ creating ? (group ? '新增' + group.name + '小类' : '新增大类') : group?.name || '店铺分类' }}</text>
        <button class="category-back" aria-label="关闭分类" @tap="close">
          <up-icon name="close" color="#73151D" size="16" />
        </button>
      </view>
      <template v-if="creating">
        <input v-model="name" class="category-input" maxlength="20" placeholder="分类名称" />
        <input v-model="aliases" class="category-input" maxlength="80" placeholder="别名（选填，多个用逗号分隔）" />
        <text v-if="saveError" class="category-error">{{ saveError }}</text>
        <view class="category-actions">
          <AppButton variant="secondary" :disabled="saving" @click="creating = false">返回</AppButton>
          <AppButton :loading="saving" :disabled="!name.trim() || saving" @click="save">新增并选中</AppButton>
        </view>
      </template>
      <template v-else>
        <input v-model="keyword" class="category-input" maxlength="40" placeholder="搜索分类或别名" confirm-type="search" />
        <view v-if="loading || loadError" class="category-state">
          <up-loading-icon v-if="loading" text="正在加载分类" />
          <template v-else>
            <text class="category-error">{{ loadError }}</text>
            <AppButton variant="secondary" size="small" @click="load">重试</AppButton>
          </template>
        </view>
        <template v-else>
          <scroll-view scroll-y class="category-scroll">
            <button v-if="!allowCreate && !query" class="category-row" :class="{ 'category-selected': selectedId === (group?.id || '') }"
              @tap="emit('select', group || null)">{{ group ? '全部' + group.name : '全部分类' }}</button>
            <button v-if="allowCreate && group && !query" class="category-row" :class="{ 'category-selected': selectedId === group.id }"
              @tap="emit('select', group)">只选择{{ group.name }}</button>
            <button v-for="category in visible" :key="category.id" class="category-row"
              :class="{ 'category-selected': selectedId === category.id }" @tap="choose(category)">
              <text>{{ query && category.parentId ? roots.get(category.parentId)?.name + ' / ' : '' }}{{ category.name }}</text>
              <up-icon v-if="!category.parentId" name="arrow-right" size="13" color="#73151D" />
            </button>
            <text v-if="query && !visible.length" class="category-empty">未找到分类</text>
          </scroll-view>
          <view v-if="allowCreate" class="category-create">
            <AppButton variant="secondary" icon="plus" @click="openCreate">{{ group ? '新增小类' : '新增大类' }}</AppButton>
          </view>
        </template>
      </template>
    </view>
  </up-popup>
</template>

<style scoped>
.category-sheet { padding: 22rpx 26rpx 20rpx; background: var(--surface); }
.category-heading { display: flex; align-items: center; gap: 12rpx; margin-bottom: 16rpx; }
.category-title { flex: 1; min-width: 0; color: var(--ink); font-size: 32rpx; font-weight: 750; }
.category-back { display: flex; align-items: center; justify-content: center; flex: none; width: 62rpx; height: 62rpx; padding: 0; border-radius: 999px; background: var(--brand-soft); }
.category-input { height: 72rpx; box-sizing: border-box; padding: 0 18rpx; margin-bottom: 12rpx; border: 1px solid var(--line); border-radius: 14rpx; background: var(--paper); color: var(--ink); font-size: 26rpx; }
.category-scroll { height: 44vh; }
.category-row { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 76rpx; padding: 10rpx 16rpx; border-bottom: 1px solid var(--line); border-radius: 0; background: transparent; color: var(--ink); text-align: left; font-size: 27rpx; line-height: 1.35; }
.category-selected { border-radius: 12rpx; background: var(--brand-soft); color: var(--brand); font-weight: 680; }
.category-empty, .category-error { display: block; padding: 18rpx 4rpx; color: var(--muted); font-size: 25rpx; }
.category-error { color: var(--brand); }
.category-state { display: grid; justify-items: center; gap: 12rpx; padding: 38rpx 0; }
.category-actions { display: flex; gap: 14rpx; margin-top: 14rpx; }
.category-create { padding-top: 14rpx; }
</style>
