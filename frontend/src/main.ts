import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import './styles/global.css'
import { installEntryBus } from './load-check/entry-bus'
import './load-check/service'

installEntryBus()

const app = createApp(App)
app.use(router)
app.mount('#app')
