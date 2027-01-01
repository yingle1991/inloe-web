<script setup>
import { onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { homePathForRole, loadUser, roleLabel, state } from '../store'

const route = useRoute()
const router = useRouter()

onMounted(async () => {
  if (!state.user) await loadUser().catch(() => {})
  // 已知角色直接分流；?stay=1 时停留在选择页（切换入口用）
  if (route.query.stay !== '1') {
    const home = homePathForRole(state.user)
    if (home !== '/entry') router.replace(home)
  }
})
</script>

<template>
  <div class="entry-page">
    <div class="entry-card">
      <div class="brand">
        <div class="logo">IN</div>
        <div>
          <b>INLOE</b>
          <div class="muted">AI 招投标数字员工平台</div>
        </div>
      </div>
      <h2>选择入口</h2>
      <p v-if="state.user" class="muted">
        {{ state.user.displayName }}（{{ roleLabel(state.user.role) }}），请选择要进入的工作台。
      </p>
      <div class="choices">
        <button class="choice" @click="router.push('/workbench')">
          <b>业务工作台</b>
          <span>招标侧事前审查：新建审查、看报告、整改复审</span>
        </button>
        <button class="choice" @click="router.push('/checklists')">
          <b>管理端</b>
          <span>标注清单、规则库、组织与系统配置</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.entry-page { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; background: #f5f6f8; }
.entry-card { width: 440px; max-width: 100%; box-sizing: border-box; background: #fff; border: 1px solid #e2e7f0; border-radius: 16px; padding: 36px 32px 28px; box-shadow: 0 12px 40px #0f111514; }
.brand { display: flex; align-items: center; gap: 12px; }
.logo { width: 48px; height: 48px; border-radius: 14px; flex: 0 0 48px; background: #0f1115; color: #fff; font-weight: 700; font-size: 16px; display: flex; align-items: center; justify-content: center; }
.brand b { font-size: 15px; color: #0f1115; }
.muted { font-size: 13px; color: #61666b; margin-top: 2px; }
h2 { margin: 24px 0 8px; font-size: 24px; color: #0f1115; }
p.muted { font-size: 14px; line-height: 1.6; margin: 0 0 20px; }
.choices { display: flex; flex-direction: column; gap: 12px; }
.choice { text-align: left; border: 1px solid #e2e7f0; background: #fff; border-radius: 12px; padding: 16px 18px; cursor: pointer; display: flex; flex-direction: column; gap: 4px; }
.choice:hover { border-color: #0f1115; background: #f8f9fb; }
.choice b { font-size: 15px; color: #0f1115; }
.choice span { font-size: 13px; color: #61666b; }
</style>
