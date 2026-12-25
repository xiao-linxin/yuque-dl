// yuque-dl-search-theme
import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import SearchPalette from './SearchPalette.vue'
import YuqueSidebar from './YuqueSidebar.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'nav-bar-content-after': () => h(SearchPalette),
      'sidebar-nav-before': () => h(YuqueSidebar),
    })
  },
}
