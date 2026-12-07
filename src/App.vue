<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { loadAdminAccess } from './lib/admin-access'
import { readCitySnapshot } from './lib/map-overview-prefetch'
import './styles.css'

onLaunch((options) => {
  void loadAdminAccess().catch(() => {})
  const path = options?.path
  if (!path || path === 'pages/map/index') void readCitySnapshot()
})
</script>

<style lang="scss">
@import 'uview-plus/index.scss';

page {
  --up-primary: #73151D;
  --up-primary-dark: #561016;
  --up-primary-light: #F4E5E7;
  --up-primary-disabled: #CDA3A8;
  --up-main-color: #202b24;
  --up-content-color: #525f54;
  --up-border-color: #dde3d8;
  --up-card-bg-color: #fffefa;
  --up-bg-color: #f3f5ef;
}
</style>
