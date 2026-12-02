<script setup lang="ts">
import { ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import type { VideoDetail } from "../../../shared/domain";
import AppButton from "../../components/AppButton.vue";
import CreatorAvatar from "../../components/CreatorAvatar.vue";
import VideoCover from "../../components/VideoCover.vue";
import { api, errorMessage } from "../../lib/api";

const video = ref<VideoDetail>();
const fallback = ref(false);
const error = ref("");
let id = "";
async function load() {
  error.value = "";
  try {
    video.value = await api("getVideo", { id });
  } catch (failure) {
    error.value = errorMessage(failure);
  }
}
function play() {
  const item = video.value;
  if (!item) return;
  const timestamp = new Date().getTime();
  item.appId = "wx7564fd5313d24844";//美团wx2c348cf579062e56
  item.path = `pages/video/video?__preload_=${timestamp * 10 + 3}&__key_=${timestamp * 10 + 4}&avid=${item.aid}`;
  if (item.appId && item.path) {
    wx.navigateToMiniProgram({
      appId: item.appId,
      path: item.path,
      fail: (e) => {
        !e.errMsg.includes("cancel") && (fallback.value = true);
      },
    });
  }else{
    fallback.value = true;
  }
}
function copyLink() {
  if (video.value) wx.setClipboardData({ data: video.value.sourceUrl });
}
function blogger() {
  if (video.value)
    wx.navigateTo({
      url:
        "/pages/blogger/index?id=" + encodeURIComponent(video.value.blogger.id),
    });
}
function shop(id: string) {
  wx.navigateTo({ url: "/pages/shop/index?id=" + encodeURIComponent(id) });
}
onLoad((query) => {
  id = query?.id || "";
  void load();
});
</script>

<template>
  <view class="content-shell video-page">
    <view v-if="!video" class="state">
      <up-loading-icon v-if="!error" text="加载视频…" />
      <template v-else
        ><up-alert type="error" :description="error" show-icon /><AppButton
          class="video-retry"
          variant="secondary"
          @click="load"
          >重试</AppButton
        ></template
      >
    </view>
    <template v-else>
      <button class="play-cover" aria-label="在来源平台播放" @click="play">
        <VideoCover :url="video.cover" :file-id="video.coverFileId" />
        <view class="play"
          ><up-icon name="play-right-fill" color="#fff" size="25"
        /></view>
      </button>
      <view class="video-info">
        <text class="section-title">{{ video.title }}</text
        ><text v-if="video.summary" class="summary">{{ video.summary }}</text>
        <up-cell
          class="byline"
          :title="video.blogger.name"
          :value="video.visitDate"
          :border="false"
          is-link
          @click="blogger"
        >
          <template #icon><CreatorAvatar :blogger="video.blogger" /></template>
        </up-cell>
        <view v-if="fallback" class="fallback"
          ><up-alert
            type="info"
            description="当前无法直达播放页，可复制原视频链接打开。"
          /><AppButton size="small" variant="secondary" @click="copyLink"
            >复制原链接</AppButton
          ></view
        >
      </view>
      <view class="associated">
        <text class="section-title">关联商家</text>
        <view class="shop-list">
          <up-cell
            v-for="(item, index) in video.shops"
            :key="item.id"
            :title="item.name"
            :label="[item.city, item.address].filter(Boolean).join(' · ')"
            :border="index < video.shops.length - 1"
            is-link
            @click="shop(item.id)"
          >
            <template v-if="item.photo" #icon
              ><up-image
                :src="item.photo"
                mode="aspectFill"
                width="110rpx"
                height="88rpx"
                radius="10rpx"
            /></template>
          </up-cell>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.video-page {
  padding: 23rpx;
}
.play-cover {
  padding: 0;
  width: 100%;
  height: 395rpx;
  border-radius: 22rpx;
  background: #5a1219;
  position: relative;
  color: white;
  overflow: hidden;
}
.play {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 100rpx;
  height: 100rpx;
  border-radius: 50%;
  display: flex;
  justify-content: center;
  align-items: center;
  background: #451016b8;
  font-size: 46rpx;
}
.cover-caption {
  position: absolute;
  bottom: 15rpx;
  right: 16rpx;
  border-radius: 90rpx;
  padding: 0 15rpx;
  font-size: 23rpx;
  background: #451016b8;
}
.video-info {
  margin-top: 16rpx;
  padding: 23rpx;
  border-radius: 20rpx;
  border: 2rpx solid var(--line);
  background: var(--surface);
}
.summary {
  display: block;
  margin-top: 9rpx;
  line-height: 1.5;
  color: var(--muted);
}
.byline {
  display: block;
  margin: 12rpx -22rpx 0;
}
.byline :deep(.avatar) {
  width: 58rpx;
  height: 58rpx;
}
.fallback {
  display: flex;
  flex-direction: column;
  gap: 11rpx;
  margin-top: 16rpx;
}
.video-retry {
  display: block;
  margin-top: 16rpx;
}
.associated {
  margin-top: 24rpx;
}
.shop-list {
  margin-top: 12rpx;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 18rpx;
}
</style>
