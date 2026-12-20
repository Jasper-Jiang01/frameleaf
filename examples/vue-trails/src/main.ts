import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import Explore from '@/pages/Explore.vue'
import './base.css'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', component: Explore },
    { path: '/saved', component: () => import('./pages/Saved.vue') }
  ]
})

createApp(App).use(createPinia()).use(router).mount('#app')
