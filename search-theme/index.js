// yuque-dl-search-theme
import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import SearchPalette from './SearchPalette.vue'
import OutlineToggle from './OutlineToggle.vue'
import YuqueOutline from './YuqueOutline.vue'
import YuqueSidebar from './YuqueSidebar.vue'
import SheetEnhancer from './SheetEnhancer.vue'
import AttachmentEnhancer from './AttachmentEnhancer.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'nav-bar-content-after': () => [h(SearchPalette), h(OutlineToggle)],
      'sidebar-nav-before': () => h(YuqueSidebar),
      'aside-top': () => h(YuqueOutline),
      'layout-bottom': () => [h(SheetEnhancer), h(AttachmentEnhancer)],
    })
  },
}
