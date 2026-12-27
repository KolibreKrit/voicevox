<template>
  <EditToolBar>
    <template #start>
      <SongToggleGroup v-model="editTarget" class="edit-target" type="single">
        <SongToggleGroupItem
          :label="getEditorText('音素タイミング', 'Phonemes')"
          value="PHONEME_TIMING"
        />
        <SongToggleGroupItem
          :label="getEditorText('テンション', 'Tension')"
          value="TENSION"
          :disabled="!isTensionSupported"
        />
        <SongToggleGroupItem
          :label="getEditorText('ボリューム', 'Volume')"
          value="VOLUME"
        />
      </SongToggleGroup>
    </template>
    <!-- TODO: ツール名の語彙（描画・削除など）を、ピッチ・ボリューム・音素タイミングで揃える -->
    <template #center>
      <template v-if="editTarget === 'VOLUME'">
        <SongIconButton
          icon="stylus"
          :label="getEditorText('ボリューム描画', 'Draw volume')"
          size="small"
          :pressed="volumeTool === 'DRAW'"
          @click="volumeTool = 'DRAW'"
        />
        <SongIconButton
          icon="ink_eraser"
          :label="getEditorText('ボリューム削除', 'Erase volume')"
          size="small"
          :pressed="volumeTool === 'ERASE'"
          @click="volumeTool = 'ERASE'"
        />
      </template>
      <template v-else-if="editTarget === 'TENSION'">
        <SongIconButton
          icon="stylus"
          :label="getEditorText('テンション描画', 'Draw tension')"
          size="small"
          :pressed="tensionTool === 'DRAW'"
          @click="tensionTool = 'DRAW'"
        />
        <SongIconButton
          icon="ink_eraser"
          :label="getEditorText('テンション削除', 'Erase tension')"
          size="small"
          :pressed="tensionTool === 'ERASE'"
          @click="tensionTool = 'ERASE'"
        />
      </template>
      <template v-else-if="editTarget === 'PHONEME_TIMING'">
        <SongIconButton
          icon="swap_horiz"
          :label="getEditorText('移動', 'Move')"
          size="small"
          :pressed="phonemeTimingTool === 'MOVE'"
          @click="phonemeTimingTool = 'MOVE'"
        />
        <SongIconButton
          icon="ink_eraser"
          :label="getEditorText('削除', 'Erase')"
          size="small"
          :pressed="phonemeTimingTool === 'ERASE'"
          @click="phonemeTimingTool = 'ERASE'"
        />
      </template>
    </template>
  </EditToolBar>
</template>

<script setup lang="ts">
import EditToolBar from "../EditToolBar.vue";
import { getEditorText } from "@/svcover";
import SongToggleGroup from "@/components/SongBase/SongToggleGroup.vue";
import SongToggleGroupItem from "@/components/SongBase/SongToggleGroupItem.vue";
import SongIconButton from "@/components/SongBase/SongIconButton.vue";
import { SEQUENCER_KEYS_WIDTH } from "@/song/viewHelper";
import type {
  ParameterPanelEditTarget,
  PhonemeTimingEditTool,
  TensionEditTool,
  VolumeEditTool,
} from "@/store/type";

defineOptions({
  name: "ParameterPanelEditToolBarPresentation",
});

defineProps<{
  isTensionSupported: boolean;
}>();

const editTarget = defineModel<ParameterPanelEditTarget>("editTarget", {
  required: true,
});
const volumeTool = defineModel<VolumeEditTool>("volumeTool", {
  required: true,
});
const tensionTool = defineModel<TensionEditTool>("tensionTool", {
  required: true,
});
const phonemeTimingTool = defineModel<PhonemeTimingEditTool>(
  "phonemeTimingTool",
  { required: true },
);
</script>

<style scoped lang="scss">
@use "@/styles/v2/song-variables" as song-vars;

.edit-target {
  margin-left: calc(
    v-bind("`${SEQUENCER_KEYS_WIDTH}px`") + #{song-vars.$space-8}
  );
}
</style>
