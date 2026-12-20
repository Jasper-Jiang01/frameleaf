import { defineStore } from 'pinia'

export const useBookmarks = defineStore('bookmarks', {
  state: () => ({ saved: false })
})
