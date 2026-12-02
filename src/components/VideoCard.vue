<script setup lang="ts">
import type { Video } from "../../shared/domain";
import CreatorAvatar from "./CreatorAvatar.vue";
import VideoCover from "./VideoCover.vue";

const props = defineProps<{ video: Video }>();
function open() {
  wx.navigateTo({
    url: "/pages/video/index?id=" + encodeURIComponent(props.video.id),
  });
}

function formatCount(count: number) {
  return count > 10000
    ? (count / 10000).toFixed(1).replace(/\.0$/, "") + "w"
    : String(count);
}
</script>

<template>
  <button class="video-card" @click="open">
    <view class="cover">
      <VideoCover :url="video.cover" :file-id="video.coverFileId" lazy />
      <view class="play-mark"
        ><up-icon name="play-right-fill" color="#fff" size="24"
      /></view>
      <view v-if="video.stats" class="video-stats">
        <view
          v-if="video.stats.view != null"
          class="video-stat"
          :aria-label="'播放 ' + video.stats.view"
        >
          <image class="stat-icon" src="/static/eye.png" mode="aspectFit" />
          <text>{{ formatCount(video.stats.view) }}</text>
        </view>
        <view
          v-if="video.stats.like != null"
          class="video-stat"
          :aria-label="'点赞 ' + video.stats.like"
        >
          <image class="stat-icon" src="/static/zan.png" mode="aspectFit" />
          <text>{{ formatCount(video.stats.like) }}</text>
        </view>
      </view>
      <view style="position: absolute;  bottom: 6rpx; left: 6rpx;">
        <CreatorAvatar :blogger="video.blogger" />
      </view>
    </view>
    <view class="caption">
      <view class="caption-by">
          <text>{{ video.blogger.name }}</text>
          <text v-if="video.visitDate" class="visit-date">{{
            video.visitDate
          }}</text>
      </view>
      <text class="title">{{ video.title }}</text>
    </view>
  </button>
</template>

<style scoped>
.video-card {
  display: block;
  padding: 0;
  width: 100%;
  overflow: hidden;
  background: var(--surface);
  border: 2rpx solid var(--line);
  border-radius: 17rpx;
  text-align: left;
  color: var(--ink);
  line-height: 1.4;
}
.cover {
  height: 200rpx;
  position: relative;
  background: var(--brand-soft);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
.play-mark {
  position: absolute;
  border-radius: 50%;
  padding: 12rpx;
  background: rgba(44, 29, 27, 0.33);
}
.caption {
  padding: 10rpx;
}
.title {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 26rpx;
  font-weight: 750;
}
.caption-by {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  font-size: 19rpx;
}
.caption-by :deep(.avatar) {
  width: 33rpx;
  height: 33rpx;
  font-size: 17rpx;
}
.visit-date {
  display: block;
  margin-top: 7rpx;
  color: var(--muted);
  font-size: 21rpx;
}
.video-stats {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 16rpx;
  padding: 36rpx 13rpx 10rpx;
  background: linear-gradient(
    to bottom,
    transparent,
    rgba(17, 11, 12, 0.55) 55%,
    rgba(17, 11, 12, 0.85)
  );
  color: #fff;
  font-size: 22rpx;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  pointer-events: none;
}
.video-stat {
  display: flex;
  align-items: center;
  gap: 6rpx;
  white-space: nowrap;
}
.stat-icon {
  flex: none;
  width: 22rpx;
  height: 22rpx;
}
</style>
