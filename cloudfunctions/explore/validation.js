const { createHash } = require('node:crypto')

class AppError extends Error {
  constructor(code, message) { super(message); this.code = code }
}

function fail(message, code = 'INVALID_INPUT') { throw new AppError(code, message) }

function text(value, max, label) {
  if (value == null) return ''
  if (typeof value !== 'string' || value.trim().length > max) fail(label + '格式不正确')
  return value.trim()
}

function required(value, max, label) { return text(value, max, label) || fail('请填写' + label) }
function oneOf(value, choices, label) { return choices.includes(value) ? value : fail(label + '无效') }

function number(value, min, max, label) {
  if (typeof value !== 'string' && typeof value !== 'number' || String(value).trim() === '') fail('请填写' + label)
  const converted = Number(value)
  if (!Number.isFinite(converted) || converted < min || converted > max) fail(label + '超出范围')
  return converted
}

function url(value, label, mandatory = false) {
  const address = mandatory ? required(value, 1200, label) : text(value, 1200, label)
  if (!address) return ''
  const parsed = URL.canParse ? (URL.canParse(address) ? new URL(address) : null) : parseUrl(address)
  if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) fail(label + '须为 HTTPS 链接')
  return address
}

function parseUrl(value) { try { return new URL(value) } catch { return null } }

function imageLink(value) {
  const address = url(value, '图片链接')
  if (!address) return ''
  if (!/^https:\/\/[^/?#\s\\]+(?:[/?#][^\s\\]*)?$/i.test(address)) fail('请输入有效的 HTTPS 图片链接')
  return address
}

function day(value, label) {
  if (!value) return ''
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(label + '格式不正确')
  const parsed = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) fail(label + '无效')
  return value
}

function chinaDate(value) {
  if (typeof value !== 'string') return ''
  const local = new Date(Date.parse(value) + 8 * 60 * 60 * 1000)
  return Number.isFinite(local.getTime()) && local.getUTCFullYear() <= 9999 ? local.toISOString().slice(0, 10) : ''
}

function page(input, limit = 20) {
  const offset = input.cursor ?? 0
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) fail('分页参数无效')
  return { offset, limit }
}

function idFor(...parts) { return createHash('sha256').update(parts.join('\0')).digest('hex') }
function nameKey(value) { return value.normalize('NFKC').toLowerCase().replace(/\s+/g, '') }
function mustFind(record, label) { return record || fail(label + '已下架或不存在', 'NOT_FOUND') }
const contentStates = ['draft', 'published', 'archived']

module.exports = { AppError, fail, text, required, oneOf, number, url, imageLink, day, chinaDate, page, idFor, nameKey, mustFind, contentStates }
