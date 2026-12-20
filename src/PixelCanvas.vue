<script setup lang="ts">
import { ref, watchEffect } from 'vue'
const props = defineProps<{ image: ImageData }>()
const canvas = ref<HTMLCanvasElement>()
watchEffect(() => {
  const el = canvas.value
  if (!el) return
  el.width = props.image.width
  el.height = props.image.height
  el.getContext('2d')!.putImageData(props.image, 0, 0)
})
</script>
<template><canvas ref="canvas" /></template>
