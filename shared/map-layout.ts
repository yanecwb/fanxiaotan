import type { Bounds } from './domain'

export interface Rectangle { left: number; top: number; right: number; bottom: number }
export interface Anchor { id: number; x: number; y: number; selected?: boolean }

function mercatorLatitude(latitude: number) {
  const limit = 85.05112878
  const radians = Math.max(-limit, Math.min(limit, latitude)) * Math.PI / 180
  return Math.asinh(Math.tan(radians))
}

export function projectMapPoint(lat: number, lng: number, bounds: Bounds, width: number, height: number) {
  const longitudeSpan = bounds.east - bounds.west
  const north = mercatorLatitude(bounds.north)
  const latitudeSpan = north - mercatorLatitude(bounds.south)
  if (!(longitudeSpan > 0 && latitudeSpan > 0 && width > 0 && height > 0)) return null
  const x = (lng - bounds.west) / longitudeSpan * width
  const y = (north - mercatorLatitude(lat)) / latitudeSpan * height
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

function overlaps(a: Rectangle, b: Rectangle) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

export function placeCovers(anchors: Anchor[], width: number, height: number, exclusions: Rectangle[], coverWidth: number, coverHeight: number) {
  const distance = (point: Anchor) => Math.hypot(point.x - width / 2, point.y - height / 2)
  const ordered = [...anchors].sort((a, b) => Number(Boolean(b.selected)) - Number(Boolean(a.selected)) || distance(a) - distance(b) || a.id - b.id)
  const accepted: number[] = []
  const occupied = [...exclusions]
  for (const point of ordered) {
    const rectangle = { left: point.x - coverWidth / 2 - 4, right: point.x + coverWidth / 2 + 4, top: point.y - coverHeight - 4, bottom: point.y + 4 }
    if (rectangle.left < 3 || rectangle.top < 3 || rectangle.right > width - 3 || rectangle.bottom > height - 3) continue
    if (occupied.some((area) => overlaps(rectangle, area))) continue
    accepted.push(point.id)
    occupied.push(rectangle)
    if (accepted.length >= 12) break
  }
  return accepted
}
