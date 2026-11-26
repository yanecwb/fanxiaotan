import type { Bounds } from './domain'

export interface Rectangle { left: number; top: number; right: number; bottom: number }
export interface Anchor { id: number; x: number; y: number; selected?: boolean }
export interface Camera { lat: number; lng: number; zoom: number }

function mercatorLatitude(latitude: number) {
  const limit = 85.05112878
  const radians = Math.max(-limit, Math.min(limit, latitude)) * Math.PI / 180
  return Math.asinh(Math.tan(radians))
}

export function cameraStops(from: Camera, to: Camera): Camera[] {
  const panning = Math.hypot(from.lat - to.lat, from.lng - to.lng) > 0.00001
  if (!panning || Math.abs(from.zoom - to.zoom) <= 0.05) return [to]
  return [to.zoom > from.zoom ? { ...to, zoom: from.zoom } : { ...from, zoom: to.zoom }, to]
}

function geographicLatitude(mercator: number) {
  return Math.atan(Math.sinh(mercator)) * 180 / Math.PI
}

export function viewportCamera(bounds: Bounds, zoom: number): Camera {
  return {
    lat: geographicLatitude((mercatorLatitude(bounds.north) + mercatorLatitude(bounds.south)) / 2),
    lng: (bounds.west + bounds.east) / 2,
    zoom,
  }
}

export function cameraFrame(bounds: Bounds, zoom: number, target: Camera) {
  const ratio = 2 ** (zoom - target.zoom)
  const latitudeSpan = (mercatorLatitude(bounds.north) - mercatorLatitude(bounds.south)) * ratio / 2
  const longitudeSpan = (bounds.east - bounds.west) * ratio / 2
  const latitude = mercatorLatitude(target.lat)
  const west = target.lng - longitudeSpan
  const east = target.lng + longitudeSpan
  if (latitudeSpan <= 0 || longitudeSpan <= 0 || west < -180 || east > 180) return
  return [
    { latitude: geographicLatitude(latitude - latitudeSpan), longitude: west },
    { latitude: geographicLatitude(latitude + latitudeSpan), longitude: east },
  ]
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
