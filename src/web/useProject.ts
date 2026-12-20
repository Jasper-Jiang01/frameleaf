import { computed, onUnmounted, ref, shallowRef, toRaw, watch } from 'vue'
import type { Editor } from '@open-pencil/core'
import { storedDraft } from '../files'
import {
  assetUrls,
  blankProject,
  downloadProject,
  fromDesign,
  importProject,
  type Project
} from './project'

export type Mode = 'design' | 'code' | 'split'
export function useProject(ed: Editor, notify: (text: string) => void) {
  const mode = ref<Mode>('design')
  const project = ref<Project>()
  const loading = ref(false)
  const version = ref(0)
  const urls = shallowRef(new Map<string, string>())
  const saved = ref('')
  const web = computed(() => mode.value !== 'design')
  const changed = computed(
    () => project.value?.sources.filter((f) => f.original !== f.text).length ?? 0
  )
  let timer: number,
    revision = 0
  let queue = Promise.resolve()
  const storageKey = 'web-v1'
  function schedule() {
    if (!project.value) return
    const id = ++revision
    saved.value = '保存中…'
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      queue = queue
        .then(async () => {
          if (id !== revision || !project.value) return
          const snapshot = structuredClone(toRaw(project.value))
          await storedDraft(storageKey, snapshot)
          if (id === revision) saved.value = '网页已保存到本地'
        })
        .catch(() => {
          if (id === revision) saved.value = '未保存，请下载 ZIP'
        })
    }, 350)
  }
  watch(project, schedule, { deep: true })
  onUnmounted(() => clearTimeout(timer))
  type Action = File[] | 'generate' | 'blank' | 'example' | 'vue'
  let pending: { next: Mode; action: Action } | undefined
  async function open(next: Mode, action?: Action) {
    if (loading.value) {
      if (action) pending = { next, action }
      return
    }
    if (next === 'design' || (!action && project.value)) {
      mode.value = next
      return
    }
    loading.value = true
    try {
      const previous =
        project.value ??
        (await storedDraft<Project>(storageKey).catch(() => {
          notify('无法读取网页草稿，请下载 ZIP 保留修改')
          return undefined
        }))
      if (
        previous &&
        action &&
        !window.confirm('这会替换当前网页草稿。请先下载需要保留的网页 ZIP。设计稿不会改变。')
      )
        return
      let result: Project
      if (Array.isArray(action)) result = await importProject(action)
      else if (action === 'blank') result = blankProject()
      else if (action === 'vue') result = await (await import('./sample')).vueExample()
      else if (action === 'example') {
        const { example } = await import('./sample')
        result = example()
      } else if (!action && previous) result = previous
      else result = await fromDesign(ed)
      urls.value = await assetUrls(result.assets)
      project.value = result
      version.value++
      mode.value = next
    } catch (e) {
      notify(e instanceof Error ? e.message : '无法打开网页文件')
    } finally {
      loading.value = false
      const request = pending
      pending = undefined
      if (request) void open(request.next, request.action)
    }
  }
  function exportWeb() {
    if (project.value) downloadProject(project.value)
  }
  return { mode, web, open, project, saved, loading, changed, urls, version, exportWeb }
}
