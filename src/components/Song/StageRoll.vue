<template>
  <div class="roll" :style="{ top: top + 'px', height: height + 'px' }">
    <SequencerKeys class="keys" :offset="offsetY" :blackKeyWidth="28" />
    <div ref="canvas" class="canvas">
      <SequencerGrid class="layer" :offsetX :offsetY />
      <div
        class="notes"
        :style="{
          transform: 'translate(' + -offsetX + 'px,' + -offsetY + 'px)',
        }"
      >
        <SequencerNote
          v-for="note in visible"
          :key="note.id"
          :note
          :isSelected="false"
          :isPreview="false"
          :isOverlapping="false"
          :previewLyric="null"
          :nowPreviewing="false"
          previewMode="IDLE"
          cursorClass=""
        />
      </div>
      <SequencerPitch class="layer" :offsetX :offsetY @curve="sendPitchCurve" />
      <div
        class="head"
        :style="{ left: (roll.head - roll.left) * pixelsPerBeat + 'px' }"
      />
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, provide, watchPostEffect } from "vue";
import SequencerKeys from "./SequencerKeys.vue";
import SequencerGrid from "./SequencerGrid/Container.vue";
import SequencerNote from "./SequencerNote.vue";
import SequencerPitch from "./SequencerPitch.vue";
import { getOrThrow } from "@/helpers/mapHelper";
import { storeKey, useStore, type Store } from "@/store";
import {
  getKeyBaseHeight,
  noteNumberToBaseY,
  tickToBaseX,
} from "@/song/viewHelper";
import {
  send,
  type StageRoll,
  type StageFrame,
  type StagePitchRun,
} from "@/svcover";
const props = defineProps<{
  roll: StageRoll;
  frame: StageFrame;
  headerOffset: number;
}>();
const store = useStore();
const canvas = ref<HTMLElement>();
const id = computed(() => store.state.trackOrder[props.roll.track - 1]);
const selected = computed(() => getOrThrow(store.state.tracks, id.value));
const inset = computed(() =>
  props.frame.crop || props.roll.y > 0 ? 0 : props.headerOffset,
);
const top = computed(() => props.roll.y + inset.value);
const height = computed(() => Math.max(1, props.roll.height - inset.value));
const width = computed(() => Math.max(1, props.roll.width - 48));
const pixelsPerBeat = computed(
  () => width.value / (props.roll.right - props.roll.left),
);
const zoomY = computed(
  () =>
    height.value / ((props.roll.high - props.roll.low) * getKeyBaseHeight()),
);
const offsetX = computed(() => props.roll.left * pixelsPerBeat.value);
const offsetY = computed(
  () => noteNumberToBaseY(props.roll.high) * zoomY.value,
);
const visible = computed(() =>
  selected.value.notes.filter(
    (note) =>
      note.position + note.duration >= props.roll.left * store.state.tpqn &&
      note.position <= props.roll.right * store.state.tpqn,
  ),
);
// Each roll inherits the live store but selects and scales its own track without changing the editing view.
const view = Object.create(store, {
  state: {
    value: Object.create(store.state, {
      sequencerZoomX: { get: () => pixelsPerBeat.value / tickToBaseX(1, 1) },
      sequencerZoomY: { get: () => zoomY.value },
      sequencerEditTarget: { value: "PITCH" },
    }),
  },
  getters: {
    value: Object.create(store.getters, {
      SELECTED_TRACK_ID: { get: () => id.value },
      SELECTED_TRACK: { get: () => selected.value },
    }),
  },
}) as Store;
provide(storeKey, view);
const createStageStamp = () => ({
  revision: props.frame.revision,
  edit: props.frame.edit,
  sequence: props.frame.sequence,
  track: props.roll.track,
});
watchPostEffect(() => {
  const box = canvas.value?.getBoundingClientRect();
  if (box && box.width > 0 && box.height > 0)
    send("stageView", {
      ...createStageStamp(),
      ...props.roll,
      x: box.left,
      y: box.top,
      width: box.width,
      height: box.height,
    });
});
function sendPitchCurve(pitch: StagePitchRun[]) {
  send("stagePitch", { ...createStageStamp(), pitch });
}
</script>
<style scoped>
.roll {
  position: fixed;
  left: 0;
  right: 0;
  display: flex;
  overflow: hidden;
  background: var(--scheme-color-surface, #202124);
  pointer-events: none;
  z-index: 2147483646;
}
.keys {
  width: 48px;
  flex: none;
  overflow: hidden;
}
.canvas {
  position: relative;
  overflow: hidden;
  flex: 1;
}
.canvas .layer,
.notes {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
.notes {
  overflow: visible;
}
.head {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--scheme-color-primary, #26ac7b);
  z-index: 1000;
}
</style>
