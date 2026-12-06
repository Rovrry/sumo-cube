import { createRouter, createWebHashHistory } from 'vue-router'
import WorkspaceView from '@/views/WorkspaceView.vue'
import TimerView from '@/views/TimerView.vue'
import SettingsView from '@/views/SettingsView.vue'
import DeveloperView from '@/views/DeveloperView.vue'
import AboutView from '@/views/AboutView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'workspace', component: WorkspaceView },
    { path: '/timer', name: 'timer', component: TimerView },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/developer', name: 'developer', component: DeveloperView },
    { path: '/about', name: 'about', component: AboutView }
  ]
})
