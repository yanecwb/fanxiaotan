export interface GeoPoint { lat: number; lng: number }

const radiansPerDegree = Math.PI / 180
const earthRadiusInMeters = 6_371_008.8

export function distanceInMeters(from: GeoPoint, to: GeoPoint) {
  const latitudeChange = (to.lat - from.lat) * radiansPerDegree
  const longitudeChange = (to.lng - from.lng) * radiansPerDegree
  const arc = Math.sin(latitudeChange / 2) ** 2 +
    Math.cos(from.lat * radiansPerDegree) * Math.cos(to.lat * radiansPerDegree) * Math.sin(longitudeChange / 2) ** 2
  return 2 * earthRadiusInMeters * Math.asin(Math.min(1, Math.sqrt(arc)))
}

export function formatDistance(meters: number) {
  return meters < 1000 ? Math.floor(meters) + '米' : (meters / 1000).toFixed(2) + '公里'
}
