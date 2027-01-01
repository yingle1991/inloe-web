<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ISSUER_MOCK, createRun, getDiff, getFindings, rectifyFinding, uploadDocument } from '../../api/issuer'
import { DISPOSITION, RECTIFY, RISK } from './labels'

const route = useRoute()
const accepted = ref([])
const diffData = ref(null)
const fileName = ref('')
const file = ref(null)
const launching = ref(false)
const loading = ref(true)
const marking = ref('')

onMounted(async () => {
  try {
    accepted.value = (await getFindings(route.params.id)).list.filter((f) => f.confirmAction === 'ACCEPT')
    diffData.value = await getDiff(route.params.id)
  } finally {
    loading.value = false
  }
})

const groups = computed(() => {
  if (!diffData.value) return []
  const g = diffData.value.groups
  return [
    { key: 'added', label: '新增命中', items: g.added },
    { key: 'persisting', label: '存续（仍命中）', items: g.persisting },
    { key: 'suspectedFixed', label: '疑似已整改 / 复审通过', items: g.suspectedFixed },
    { key: 'pendingManualLink', label: '待人工关联', items: g.pendingManualLink },
  ]
})

async function mark(f, status) {
  marking.value = f.findingId + status
  try {
    Object.assign(f, await rectifyFinding(f.findingId, status, undefined, f.version))
    ElMessage.success('整改状态已更新')
  } catch (e) {
    ElMessage.error(e.status === 409 ? '该条已被他人处理，请刷新' : e.message || '更新失败')
  } finally { marking.value = '' }
}

function onFile(f) {
  file.value = f
  fileName.value = f.name
  return false
}

async function launchRecheck() {
  launching.value = true
  try {
    const doc = await uploadDocument(route.params.id, file.value)
    const run = await createRun(route.params.id, doc?.documentId ? { documentId: doc.documentId } : {})
    ElMessage.success(ISSUER_MOCK ? '复审已发起（mock）' : `复审已发起（轮次 ${run.roundNo ?? ''}）`)
    diffData.value = await getDiff(route.params.id)
  } catch (e) {
    ElMessage.error(e.message || '发起复审失败')
  } finally {
    launching.value = false
  }
}
</script>

<template>
  <div v-loading="loading">
    <el-card style="margin-bottom: 16px">
      <template #header>采纳项整改跟踪</template>
      <el-table :data="accepted" empty-text="暂无采纳项">
        <el-table-column prop="ruleId" label="规则" width="90" />
        <el-table-column prop="ruleName" label="名称" />
        <el-table-column label="处置档" width="150">
          <template #default="{ row }">
            <el-tag :type="DISPOSITION[row.disposition].type" size="small">{{ DISPOSITION[row.disposition].label }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="整改状态" width="120">
          <template #default="{ row }">{{ RECTIFY[row.rectifyStatus] }}</template>
        </el-table-column>
        <el-table-column label="操作" width="240">
          <template #default="{ row }">
            <el-button link type="primary" :loading="marking===row.findingId+'IN_PROGRESS'" :disabled="!!marking" @click="mark(row, 'IN_PROGRESS')">整改中</el-button>
            <el-button link type="success" :loading="marking===row.findingId+'DONE'" :disabled="!!marking" @click="mark(row, 'DONE')">已整改</el-button>
            <el-button link :loading="marking===row.findingId+'PARTIAL'" :disabled="!!marking" @click="mark(row, 'PARTIAL')">部分整改</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card style="margin-bottom: 16px">
      <template #header>上传整改后版本并发起复审</template>
      <el-upload drag :auto-upload="false" :show-file-list="false" :before-upload="onFile">
        <div>拖拽新版本文件到此处</div>
        <div v-if="fileName" class="file">已选：{{ fileName }}（版本链 v1 → v2）</div>
      </el-upload>
      <el-alert
        title="复审默认沿用上轮锁定规则版本；升新版会影响 diff 可比性"
        type="info"
        :closable="false"
        style="margin: 12px 0"
      />
      <el-button type="primary" :disabled="!fileName||launching" :loading="launching" @click="launchRecheck">{{ launching?'上传并复审中…':'发起复审' }}</el-button>
      <el-alert v-if="launching" title="正在上传新版本并发起复审，审查判定需等十几秒，请勿重复点击" type="info" show-icon :closable="false" style="margin-top:10px"><el-progress :percentage="100" :indeterminate="true" :duration="2" :show-text="false"/></el-alert>
    </el-card>

    <el-card v-if="diffData">
      <template #header>复审 diff（{{ diffData.ruleReleaseLabel }}）</template>
      <div v-for="g in groups" :key="g.key" class="group">
        <h4>{{ g.label }}（{{ g.items.length }}）</h4>
        <el-table :data="g.items" empty-text="无">
          <el-table-column prop="ruleId" label="规则" width="90" />
          <el-table-column prop="ruleName" label="名称" />
          <el-table-column label="等级" width="90">
            <template #default="{ row }">
              <el-tag :type="RISK[row.riskLevel].type" size="small">{{ RISK[row.riskLevel].label }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="matchLabel" label="配对结论" min-width="260" />
        </el-table>
      </div>
    </el-card>
  </div>
</template>

<style scoped>
.file { margin-top: 8px; color: #409eff; }
.group { margin-bottom: 20px; }
</style>
