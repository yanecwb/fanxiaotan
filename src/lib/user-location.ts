import { shallowRef } from 'vue'
import type { GeoPoint } from '../../shared/geo-distance'

export const userPosition = shallowRef<GeoPoint | null>()
