import { createRouter, createWebHashHistory } from 'vue-router'
import WorkspaceView from '@/views/WorkspaceView.vue'
import TimerView from '@/views/TimerView.vue'
import SmartCubeView from '@/views/SmartCubeView.vue'
import SettingsView from '@/views/SettingsView.vue'
import AboutView from '@/views/AboutView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'workspace', component: WorkspaceView },
    { path: '/timer', name: 'timer', component: TimerView },
    { path: '/smart-cube', name: 'smart-cube', component: SmartCubeView },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/developer', redirect: '/smart-cube' },
    { path: '/about', name: 'about', component: AboutView }
  ]
})
