const { fail, idFor, nameKey, required, text } = require('./validation')

const settingsId = 'shop-categories'
const presets = [
  ['local-food', '地方菜', [], [
    ['sichuan', '川菜', ['川味', '四川菜']], ['cantonese', '粤菜', ['广东菜']], ['hunan', '湘菜', ['湖南菜']],
    ['jiangxi', '赣菜', ['江西菜']], ['shanghai', '本帮菜', ['上海菜']],
  ]],
  ['hotpot', '火锅串串', ['火锅'], [
    ['sichuan-hotpot', '川渝火锅', ['川味火锅', '四川火锅', '重庆火锅']],
    ['chaoshan-hotpot', '潮汕牛肉火锅', ['潮汕火锅']], ['copper-hotpot', '铜锅涮肉'], ['skewers-hotpot', '串串香', ['串串']],
  ]],
  ['grill', '烧烤烤肉', ['烧烤', '烤肉'], [['grilled-skewers', '烤串'], ['korean-grill', '韩式烤肉'], ['yakitori', '日式烧鸟']]],
  ['seafood', '海鲜河鲜', ['海鲜', '河鲜'], [['seafood-stall', '海鲜排档'], ['river-food', '河鲜馆'], ['crayfish', '小龙虾']]],
  ['noodles', '粉面饺子', ['粉面馆', '粉面'], [['rice-noodles', '米粉'], ['noodle-shop', '面馆'], ['dumplings', '饺子', ['水饺']], ['wonton', '馄饨']]],
  ['quick-meals', '小吃快餐', ['小吃', '快餐'], [['maocai', '冒菜'], ['malatang', '麻辣烫'], ['fried-chicken', '炸鸡'], ['rice-bowl', '盖饭']]],
  ['breakfast', '早餐早茶', ['早餐', '早茶'], [['steamed-buns', '包子铺'], ['congee', '粥铺'], ['dim-sum', '广式早茶']]],
  ['buffet', '自助餐', ['自助'], [['hotel-buffet', '酒店自助'], ['seafood-buffet', '海鲜自助']]],
  ['japanese-korean', '日料韩餐', ['日料', '日韩料理', '韩餐'], [['sushi', '寿司'], ['japanese-meal', '日式定食'], ['korean-rice-soup', '韩式汤饭']]],
  ['southeast-asian', '东南亚菜', ['东南亚料理'], [['thai', '泰餐', ['泰国菜']], ['vietnamese', '越南菜'], ['singapore-malaysian', '新马菜']]],
  ['western', '西餐', ['西式餐厅'], [['steak', '牛排'], ['pizza', '披萨'], ['pasta', '意面']]],
  ['drinks', '咖啡茶饮', ['茶饮'], [['coffee', '咖啡', ['咖啡厅']], ['milk-tea', '奶茶'], ['teahouse', '茶馆']]],
  ['dessert', '甜品烘焙', ['甜品', '烘焙'], [['sweet-soup', '糖水'], ['ice-cream', '冰淇淋'], ['bread', '面包'], ['cake', '蛋糕']]],
  ['pub', '酒馆', ['酒吧'], [['bistro', '小酒馆'], ['craft-beer', '精酿'], ['izakaya', '居酒屋']]],
  ['other', '其他', [], []],
].flatMap(([id, name, aliases, children]) => [
  { id, name, aliases },
  ...children.map(([childId, childName, childAliases = []]) => ({ id: childId, name: childName, parentId: id, aliases: childAliases })),
])
const builtIn = new Map(presets.map((category) => [category.id, category]))
const legacyCategories = new Map(presets.filter(({ id }) => id !== 'other').flatMap((category) =>
  [category.name, ...category.aliases].map((name) => [nameKey(name), category.id])))

function categoryDirectory(record) {
  return [...presets, ...(record?.categories || [])]
}

async function getShopCategories(_input, { repo }) {
  return categoryDirectory(await repo.get('settings', settingsId))
}

async function findShopCategory(repo, value) {
  const id = text(value, 80, '店铺分类')
  if (!id) return undefined
  const category = builtIn.get(id) || (await getShopCategories({}, { repo })).find((entry) => entry.id === id)
  if (!category) fail('店铺分类不存在，请重新选择')
  return category
}

function categoryIdForShop(shop) {
  if (shop.categoryId) return shop.categoryId
  const legacy = (shop.category || '').split(/[:：]/).pop().trim()
  return legacyCategories.get(nameKey(legacy))
}

async function shopCategoryPath(repo, shop) {
  const id = categoryIdForShop(shop)
  if (!id) return []
  const directory = builtIn.has(id) ? builtIn : new Map((await getShopCategories({}, { repo })).map((category) => [category.id, category]))
  const category = directory.get(id)
  if (!category) return []
  const parent = directory.get(category.parentId)
  return parent ? [parent.name, category.name] : [category.name]
}

async function shopCategoryFilter(repo, value) {
  const category = await findShopCategory(repo, value)
  if (!category) return undefined
  const ids = new Set([category.id])
  if (!category.parentId) {
    for (const child of await getShopCategories({}, { repo })) {
      if (child.parentId === category.id) ids.add(child.id)
    }
  }
  return (shop) => ids.has(categoryIdForShop(shop))
}

async function adminCreateShopCategory(input, { repo, now }) {
  const name = required(input.name, 20, '分类名称')
  const parentId = text(input.parentId, 80, '上级分类')
  const aliases = [...new Set(text(input.aliases, 80, '分类别名').split(/[,，、]/).map((alias) => alias.trim()).filter(Boolean))]
  return repo.transaction(async (tx) => {
    const record = await tx.get('settings', settingsId)
    const directory = categoryDirectory(record)
    if (parentId && !directory.some((entry) => entry.id === parentId && !entry.parentId)) fail('请选择有效的大类')
    const duplicate = directory.find((entry) => (entry.parentId || '') === parentId && nameKey(entry.name) === nameKey(name))
    if (duplicate) return duplicate
    const category = { id: idFor('shop-category', parentId, nameKey(name)), name, ...(parentId ? { parentId } : {}), aliases }
    await tx.put('settings', { id: settingsId, categories: [...(record?.categories || []), category], updatedAt: now })
    return category
  })
}

module.exports = { adminCreateShopCategory, findShopCategory, getShopCategories, shopCategoryFilter, shopCategoryPath }
