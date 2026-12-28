<template>
  <div
    class="singer-row"
    :class="{ hosted, compact: props.compact }"
    :aria-busy="props.isSingerLoading"
  >
    <CharacterSelectMenu :trackId="props.trackId">
      <button
        type="button"
        class="zone singer-zone"
        :disabled="uiLocked || props.isSingerLoading"
        :aria-label="
          props.isSingerLoading
            ? getEditorText('シンガー読み込み中', 'Loading singer')
            : undefined
        "
      >
        <SongSkeleton v-if="props.isSingerLoading" width="32px" height="32px" />
        <SongAvatar v-else size="32px" :src="singerStyle?.iconPath" />
        <span class="singer-info">
          <template v-if="props.isSingerLoading">
            <SongSkeleton width="80px" height="12px" />
            <SongSkeleton width="56px" height="9px" />
          </template>
          <template v-else>
            <span class="singer-name">{{ singerName }}</span>
            <span class="singer-style">{{ styleDescription }}</span>
          </template>
        </span>
      </button>
    </CharacterSelectMenu>
    <SingingSettingsPopover v-if="!props.compact" :trackId="props.trackId">
      <button
        type="button"
        class="zone settings-zone"
        :disabled="uiLocked || props.isSingerLoading"
        :aria-label="
          props.isSingerLoading
            ? getEditorText('歌い方読み込み中', 'Loading phrasing')
            : undefined
        "
      >
        <span class="settings-summary">
          <span class="summary-line">
            {{ getEditorText("歌い方", "Phrasing") }}
            <SongSkeleton
              v-if="props.isSingerLoading"
              class="teacher-skeleton"
              width="48px"
              height="10px"
            />
            <span v-else class="summary-value teacher-value">{{
              singingTeacherName
            }}</span>
          </span>
          <span class="summary-line">
            {{ getEditorText("声量", "Level") }}
            <span class="summary-value adjustment-value">{{
              formatAdjustment(track.volumeRangeAdjustment)
            }}</span>
            {{ getEditorText("音域", "Range") }}
            <span class="summary-value adjustment-value">{{
              formatAdjustment(track.keyRangeAdjustment)
            }}</span>
          </span>
        </span>
      </button>
    </SingingSettingsPopover>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import CharacterSelectMenu from "../CharacterMenuButton/CharacterSelectMenu.vue";
import SingingSettingsPopover from "../SingingSettings/Popover.vue";
import { getEditorText, getEnglishName, hosted } from "@/svcover";
import SongAvatar from "@/components/SongBase/SongAvatar.vue";
import SongSkeleton from "@/components/SongBase/SongSkeleton.vue";
import { getOrThrow } from "@/helpers/mapHelper";
import { getStyleDescription } from "@/song/viewHelper";
import { useStore } from "@/store";
import type { TrackId } from "@/type/preload";

defineOptions({
  name: "TrackCardSingerRow",
});

const props = defineProps<{
  trackId: TrackId;
  isSingerLoading: boolean;
  compact?: boolean;
}>();

const store = useStore();
const uiLocked = computed(() => store.getters.UI_LOCKED);
const track = computed(() => getOrThrow(store.state.tracks, props.trackId));

const singer = computed(() => track.value.singer);
const characterInfo = computed(() => {
  if (
    singer.value == undefined ||
    store.state.characterInfos[singer.value.engineId] == undefined
  ) {
    return undefined;
  }
  return store.getters.CHARACTER_INFO(
    singer.value.engineId,
    singer.value.styleId,
  );
});

const singerStyle = computed(() => {
  const currentSinger = singer.value;
  if (currentSinger == undefined) {
    return undefined;
  }
  return characterInfo.value?.metas.styles.find(
    (style) =>
      style.styleId === currentSinger.styleId &&
      style.engineId === currentSinger.engineId,
  );
});

const singerName = computed(() => {
  if (singer.value == undefined) {
    return getEditorText("未設定", "None");
  }
  return getEnglishName(
    characterInfo.value?.metas.speakerName ??
      getEditorText("不明なキャラクター", "Unknown singer"),
  );
});

const styleDescription = computed(() => {
  const style = singerStyle.value;
  return style == undefined ? "" : getStyleDescription(style);
});

const singingTeacherName = computed(() => {
  const currentSinger = singer.value;
  const singingTeacher = track.value.singingTeacher;
  if (currentSinger == undefined || singingTeacher == undefined) {
    return getEditorText("未設定", "None");
  }

  if (store.state.characterInfos[currentSinger.engineId] == undefined) {
    return getEditorText("不明なキャラクター", "Unknown singer");
  }
  const teacherCharacterInfo = store.getters.CHARACTER_INFO(
    currentSinger.engineId,
    singingTeacher.styleId,
  );
  if (teacherCharacterInfo == undefined) {
    return getEditorText("不明なキャラクター", "Unknown singer");
  }

  return getEnglishName(teacherCharacterInfo.metas.speakerName);
});

const formatAdjustment = (value: number) => {
  return value > 0 ? `+${value}` : value.toString();
};
</script>

<style scoped lang="scss">
@use "@/styles/v2/song-variables" as song-vars;
@use "@/styles/v2/song-mixin" as song-mixin;

.singer-row {
  display: flex;
  align-items: center;
  height: 48px;
}

.singer-row.compact {
  flex: 0 1 160px;
  min-width: 0;
}

.zone {
  display: flex;
  align-items: center;
  height: 100%;
  min-width: 0;
  padding: 0 song-vars.$space-12 0 song-vars.$space-8;
  border: none;
  border-radius: song-vars.$radius-12;
  background-color: transparent;
  color: var(--scheme-color-on-surface);
  font: inherit;
  text-align: left;
  cursor: pointer;
  @include song-mixin.state-layer;
  @include song-mixin.focus-ring;
  @include song-mixin.disabled;
}

.singer-row[aria-busy="true"] .zone {
  opacity: 1;
}

.teacher-skeleton {
  align-self: center;
}

.singer-zone {
  gap: song-vars.$space-8;
  width: 160px;
}

.settings-zone {
  width: 112px;
  padding: 0 song-vars.$space-6;
}

.hosted .settings-zone {
  width: 146px;
}

.singer-info,
.settings-summary {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: 18px 14px;
  align-items: center;
  gap: song-vars.$space-2;
  min-width: 0;
}

.singer-name,
.singer-style {
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.singer-name {
  font-size: song-vars.$font-size-value;
  font-weight: 700;
  line-height: 18px;
}

.singer-style {
  color: var(--scheme-color-song-on-surface-sub);
  font-size: song-vars.$font-size-caption;
  line-height: 14px;
}

.summary-line {
  display: flex;
  max-width: 100%;
  align-items: baseline;
  gap: song-vars.$space-4;
  color: var(--scheme-color-song-on-surface-sub);
  font-size: song-vars.$font-size-caption;
  white-space: nowrap;
}

.summary-value {
  color: var(--scheme-color-on-surface);
  @include song-mixin.font-medium;
}

.teacher-value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

// 値の増減で「音域」ラベルの位置が動かないように幅を確保する
.adjustment-value {
  min-width: 22px;
  font-variant-numeric: tabular-nums;
}
</style>
