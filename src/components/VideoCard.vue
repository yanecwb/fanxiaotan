<script setup lang="ts">
import { formatVideoCount, type Blogger, type Video } from "../../shared/domain";
import CreatorAvatar from "./CreatorAvatar.vue";
import VideoCover from "./VideoCover.vue";

const props = defineProps<{
  video: Pick<Video, 'id' | 'title' | 'cover' | 'coverFileId' | 'visitDate' | 'stats'> & {
    blogger?: Pick<Blogger, 'name' | 'avatar'> & { avatarFileId?: string }
  }
  editUrl?: string
  status?: string
}>();
function open() {
  wx.navigateTo({
    url: props.editUrl || "/pages/video/index?id=" + encodeURIComponent(props.video.id),
  });
}

</script>

<template>
  <button class="video-card" @click="open">
    <view class="cover">
      <VideoCover :url="video.cover" :file-id="video.coverFileId" lazy />
      <text v-if="status" class="catalog-card-status">{{ status }}</text>
      <view v-if="!editUrl" class="play-mark"
        ><up-icon name="play-right-fill" color="#fff" size="24"
      /></view>
      <view v-if="video.stats || editUrl" class="video-stats">
        <view
          v-if="video.stats?.view != null || editUrl"
          class="video-stat"
          :aria-label="video.stats?.view == null ? '暂无播放数据' : '播放 ' + video.stats.view"
        >
          <image class="stat-icon" src="/static/eye.png" mode="aspectFit" />
          <text>{{ video.stats?.view == null ? '—' : formatVideoCount(video.stats.view) }}</text>
        </view>
        <view
          v-if="video.stats?.like != null || editUrl"
          class="video-stat"
          :aria-label="video.stats?.like == null ? '暂无点赞数据' : '点赞 ' + video.stats.like"
        >
          <image class="stat-icon" src="/static/zan.png" mode="aspectFit" />
          <text>{{ video.stats?.like == null ? '—' : formatVideoCount(video.stats.like) }}</text>
        </view>
      </view>
      <view v-if="video.blogger" class="cover-avatar">
        <CreatorAvatar :blogger="video.blogger" :file-id="video.blogger.avatarFileId" lazy />
      </view>
    </view>
    <view class="caption">
      <view v-if="video.blogger || video.visitDate" class="caption-by">
          <text v-if="video.blogger" class="byline-name">{{ video.blogger.name }}</text>
          <text v-if="video.visitDate" class="visit-date">{{
            video.visitDate
          }}</text>
      </view>
      <text class="title">{{ video.title }}</text>
      <slot name="details" />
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
.cover-avatar { position: absolute; bottom: 6rpx; left: 6rpx; }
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
.byline-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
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
