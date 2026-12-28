import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import './table.css'
const router = createRouter({
  history: createWebHashHistory(),
  routes: ['/', '/room/:code', '/rules', '/history'].map((path) => ({
    path,
    component: App,
  })),
})
createApp(App).use(createPinia()).use(router).mount('#app')
