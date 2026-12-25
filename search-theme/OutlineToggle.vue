<script setup>
import { outlineVisible, hasOutline } from './outlineState'

function toggle() {
  outlineVisible.value = !outlineVisible.value
}
</script>

<template>
  <button
    v-if="hasOutline"
    class="yq-outline-toggle"
    :class="{ active: outlineVisible }"
    type="button"
    :title="outlineVisible ? '隐藏大纲' : '显示大纲'"
    :aria-label="outlineVisible ? '隐藏大纲' : '显示大纲'"
    @click="toggle"
  >
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v17H7.5A2.5 2.5 0 0 0 5 21.5z"></path>
      <path d="M8.5 7h7M8.5 11h5"></path>
    </svg>
  </button>
</template>

<style scoped>
.yq-outline-toggle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  margin-left: 8px;
  padding: 0;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
  cursor: pointer;
  transition: border-color 0.2s, color 0.2s, background-color 0.2s;
}
.yq-outline-toggle:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-text-1);
}
.yq-outline-toggle.active {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}
@media (max-width: 1023px) {
  .yq-outline-toggle {
    display: none;
  }
}
</style>
