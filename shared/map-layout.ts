import type { Bounds } from './domain'

export interface Rectangle { left: number; top: number; right: number; bottom: number }
export interface Anchor { id: number; x: number; y: number; selected?: boolean }
export interface CoverPlacement { id: number; offsetX: number; below: boolean }
export interface Camera { lat: number; lng: number; zoom: number; fit?: Bounds }
export interface CameraRequest extends Camera { focusShop?: boolean }
export const shopDetailZoom = 11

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

export function zoomCameraAt(current: Camera, anchor: Pick<Camera, 'lat' | 'lng'>, zoom: number): Camera {
  const ratio = 2 ** (current.zoom - zoom)
  const anchorLatitude = mercatorLatitude(anchor.lat)
  return {
    lat: geographicLatitude(anchorLatitude + (mercatorLatitude(current.lat) - anchorLatitude) * ratio),
    lng: anchor.lng + (current.lng - anchor.lng) * ratio,
    zoom,
  }
}

export function fitMapBounds(bounds: Bounds, size: { width: number; height: number }, minZoom: number, maxZoom: number,
  current?: { zoom: number; bounds: Bounds }): Camera {
  const width = bounds.east - bounds.west
  const height = mercatorLatitude(bounds.north) - mercatorLatitude(bounds.south)
  const currentWidth = current ? current.bounds.east - current.bounds.west : 0
  const currentHeight = current ? mercatorLatitude(current.bounds.north) - mercatorLatitude(current.bounds.south) : 0
  const measured = current && currentWidth > 0 && currentHeight > 0
  const baseZoom = measured ? current.zoom : 0
  const baseWidth = measured ? currentWidth : size.width / 256 * 360
  const baseHeight = measured ? currentHeight : size.height / 256 * 2 * Math.PI
  const zoom = Math.min(
    width > 0 ? baseZoom + Math.log2(baseWidth * 0.84 / width) : maxZoom,
    height > 0 ? baseZoom + Math.log2(baseHeight * 0.78 / height) : maxZoom,
  )
  return viewportCamera(bounds, Math.max(minZoom, Math.min(maxZoom, Math.floor(zoom))))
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

export function mapProjection(bounds: Bounds, width: number, height: number) {
  const longitudeSpan = bounds.east - bounds.west
  const north = mercatorLatitude(bounds.north)
  const latitudeSpan = north - mercatorLatitude(bounds.south)
  if (!(longitudeSpan > 0 && latitudeSpan > 0 && width > 0 && height > 0)) return
  return (lat: number, lng: number) => {
    const x = (lng - bounds.west) / longitudeSpan * width
    const y = (north - mercatorLatitude(lat)) / latitudeSpan * height
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
  }
}

export function projectMapPoint(lat: number, lng: number, bounds: Bounds, width: number, height: number) {
  return mapProjection(bounds, width, height)?.(lat, lng) ?? null
}

function overlaps(a: Rectangle, b: Rectangle) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

export function placeCovers(anchors: Anchor[], width: number, height: number, exclusions: Rectangle[],
  cover: { width: number; height: number }, pin: { width: number; height: number; gap: number }) {
  const centerX = width / 2
  const centerY = height / 2
  const ordered = anchors.filter(({ x, y }) => x >= pin.width / 2 && x <= width - pin.width / 2 && y >= 0 && y <= height)
    .map((point) => ({ point, distance: (point.x - centerX) ** 2 + (point.y - centerY) ** 2 }))
    .sort((a, b) => Number(Boolean(b.point.selected)) - Number(Boolean(a.point.selected)) || a.distance - b.distance || a.point.id - b.point.id)
  const accepted: CoverPlacement[] = []
  const occupied = [...exclusions]
  const margin = 4
  const inset = Math.ceil(pin.width / 2) + margin
  const offsets = [cover.width / 2, inset, cover.width - inset]
  for (const { point } of ordered) {
    const above = point.y - pin.height - pin.gap - cover.height
    const below = point.y + pin.gap
    for (const offsetX of offsets) {
      const left = point.x - offsetX - margin
      const right = left + cover.width + margin * 2
      if (left < 3 || right > width - 3) continue
      const top = [above, below].find((y) => {
        const rectangle = { left, right, top: y - margin, bottom: y + cover.height + margin }
        return rectangle.top >= 3 && rectangle.bottom <= height - 3 && !occupied.some((area) => overlaps(rectangle, area))
      })
      if (top === undefined) continue
      accepted.push({ id: point.id, offsetX, below: top === below })
      occupied.push({ left, right, top: top - margin, bottom: top + cover.height + margin })
      break
    }
    if (accepted.length >= 12) break
  }
  return accepted
}
