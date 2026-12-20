<script setup>
import { useBookmarks } from '../bookmarks'
const bookmarks = useBookmarks()
</script>

<template>
  <h1>Saved trails</h1>
  <p>{{ bookmarks.saved ? 'Lakeside trail' : 'Your collection is empty.' }}</p>
</template>
