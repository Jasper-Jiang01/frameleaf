<script setup lang="ts">
import { useBookmarks } from '../bookmarks'
withDefaults(defineProps<{ title?: string }>(), { title: 'Lakeside trail' })
const bookmarks = useBookmarks()
</script>

<template>
  <article class="card">
    <img src="../lake.svg" alt="Sunrise over a mountain lake">
    <section>
      <small>FIELD GUIDE　/　01</small>
      <h1>{{ title }}</h1>
      <p>6.4 km　 ·　 2 h 15 min　 ·　 Easy</p>
      <button class="save" @click="bookmarks.saved = !bookmarks.saved">
        {{ bookmarks.saved ? '✓　Saved' : '＋　Save trail' }}
      </button>
    </section>
  </article>
</template>

<style scoped>
.card { display: flex; align-items: center; gap: 6%; padding: 24px; border-radius: 32px; background: white; box-shadow: 0 18px 44px #2443370c; }
img { width: 45%; border-radius: 18px; }
small { color: #198466; font-weight: 700; letter-spacing: 2px; }
.save {
  width: 100%;
  padding: 15px;
  border: 0;
  border-radius: 12px;
  background: #12634e;
  color: white;
  font: 600 17px system-ui;
  cursor: pointer;
}
@media (max-width: 760px) {
  .card { flex-direction: column; gap: 24px; }
  img, section { width: 100%; }
}
</style>
