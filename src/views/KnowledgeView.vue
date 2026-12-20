<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { listKnowledgeBases, queryKnowledgeBase } from '../api'
import { formatTime } from '../format'

const TYPE_LABELS = {
  hybrid: '混合检索',
  semantic: '语义检索',
  fulltext: '全文检索',
}

const basesLoading = ref(false)
const querying = ref(false)
const bases = ref([])
const projectId = ref('')
const errorText = ref('')
const result = ref(null)
const form = reactive({
  knowledgebaseIds: [],
  query: '',
  type: 'hybrid',
  top: 6,
})

const kbOptions = computed(() => bases.value.map((item) => ({
  value: item.id,
  label: item.name ? `${item.name}（${item.id}）` : item.id,
})))

function friendlyError(error) {
  if (error?.code === 'FORBIDDEN') return '当前账号无知识库检索权限（仅分析员/管理员可用）'
  if (error?.code === 'QIANFAN_KB_UNAVAILABLE') {
    return '千帆知识库通道未配置，请联系管理员检查服务端环境变量/Secret。'
  }
  return error?.message || '请求失败'
}

async function loadBases() {
  basesLoading.value = true
  try {
    const data = await listKnowledgeBases({ pageNo: 1, pageSize: 100 })
    bases.value = data.items || []
    projectId.value = data.projectId || ''
    const ids = bases.value.map((item) => item.id).filter(Boolean)
    form.knowledgebaseIds = form.knowledgebaseIds.length
      ? form.knowledgebaseIds.filter((id) => ids.includes(id))
      : ids
    errorText.value = ''
  } catch (error) {
    errorText.value = friendlyError(error)
    ElMessage.error(errorText.value)
  } finally {
    basesLoading.value = false
  }
}

async function runQuery() {
  const text = form.query.trim()
  if (!text) {
    ElMessage.warning('请输入检索问题或关键词')
    return
  }
  querying.value = true
  errorText.value = ''
  try {
    result.value = await queryKnowledgeBase({
      query: text,
      knowledgebaseIds: form.knowledgebaseIds.length ? form.knowledgebaseIds : undefined,
      type: form.type,
      top: form.top,
      skip: 0,
    })
  } catch (error) {
    result.value = null
    errorText.value = friendlyError(error)
    ElMessage.error(errorText.value)
  } finally {
    querying.value = false
  }
}

function resetQuery() {
  form.query = ''
  form.type = 'hybrid'
  form.top = 6
  result.value = null
  errorText.value = ''
  form.knowledgebaseIds = bases.value.map((item) => item.id).filter(Boolean)
}

function typeLabel(type) {
  return TYPE_LABELS[type] || type || '—'
}

function scoreText(chunk) {
  const parts = []
  if (typeof chunk.rankScore === 'number') parts.push(`重排 ${chunk.rankScore.toFixed(3)}`)
  if (typeof chunk.retrievalScore === 'number') parts.push(`召回 ${chunk.retrievalScore.toFixed(2)}`)
  return parts.join(' · ')
}

function pageText(chunk) {
  const pages = chunk?.meta?.page_nums ?? chunk?.locations?.page_num
  if (!Array.isArray(pages) || pages.length === 0) return ''
  return `第 ${pages.join('、')} 页`
}

onMounted(loadBases)
</script>

<template>
  <div class="knowledge-page">
    <div class="page-card">
      <div class="page-head">
        <h2>知识库检索</h2>
        <p class="sub">
          千帆知识库（RAG）· 仅分析员/管理员可用；检索结果保留来源文档与切片定位，检索行为记入审计。
        </p>
      </div>

      <el-alert
        v-if="errorText"
        type="error"
        :closable="false"
        show-icon
        :title="errorText"
        style="margin-bottom: 16px"
      />

      <div class="section-head">
        <h3>可用知识库</h3>
        <div class="section-meta">
          <span v-if="projectId" class="muted">项目：{{ projectId }}</span>
          <el-button size="small" :loading="basesLoading" @click="loadBases">刷新</el-button>
        </div>
      </div>

      <el-table v-loading="basesLoading" :data="bases" size="small">
        <el-table-column label="名称" min-width="180" prop="name" />
        <el-table-column label="ID" min-width="300">
          <template #default="{ row }">
            <span class="mono">{{ row.id }}</span>
          </template>
        </el-table-column>
        <el-table-column label="描述" min-width="220" show-overflow-tooltip prop="description" />
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <template #empty>
          <el-empty :image-size="64" description="暂无可用知识库" />
        </template>
      </el-table>

      <div class="query-panel">
        <h3>检索问题</h3>
        <el-input
          v-model="form.query"
          type="textarea"
          :rows="3"
          maxlength="1024"
          show-word-limit
          resize="none"
          placeholder="请输入问题或关键词，例如：投标保证金比例不得超过预算金额的多少？"
          @keydown.ctrl.enter="runQuery"
        />

        <div class="query-options">
          <div class="field kb-field">
            <label>检索范围</label>
            <el-select
              v-model="form.knowledgebaseIds"
              multiple
              collapse-tags
              collapse-tags-tooltip
              placeholder="未选择时使用服务端默认知识库"
            >
              <el-option
                v-for="item in kbOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </div>
          <div class="field">
            <label>检索策略</label>
            <el-select v-model="form.type">
              <el-option label="混合检索" value="hybrid" />
              <el-option label="语义检索" value="semantic" />
              <el-option label="全文检索" value="fulltext" />
            </el-select>
          </div>
          <div class="field top-field">
            <label>返回切片数</label>
            <el-input-number v-model="form.top" :min="1" :max="10" controls-position="right" />
          </div>
          <div class="field actions">
            <el-button type="primary" :loading="querying" @click="runQuery">检 索</el-button>
            <el-button :disabled="querying" @click="resetQuery">重置</el-button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="result" class="page-card result-card">
      <div class="result-head">
        <div>
          <h3>检索结果</h3>
          <p class="muted result-meta">
            共 {{ result.totalCount }} 条 · {{ typeLabel(result.type) }}
            <span v-if="result.rerankModelName"> · 重排模型 {{ result.rerankModelName }}</span>
          </p>
        </div>
        <el-button size="small" :loading="querying" @click="runQuery">重新检索</el-button>
      </div>

      <div v-if="result.chunks && result.chunks.length" class="chunks">
        <article v-for="(chunk, index) in result.chunks" :key="chunk.chunkId || index" class="chunk">
          <div class="chunk-head">
            <div class="chunk-title">
              <span class="index">{{ index + 1 }}</span>
              {{ chunk.documentName || '未命名文档' }}
            </div>
            <div class="chunk-tags">
              <el-tag v-if="chunk.chunkType" size="small" type="info">{{ chunk.chunkType }}</el-tag>
              <span v-if="scoreText(chunk)" class="muted">{{ scoreText(chunk) }}</span>
            </div>
          </div>
          <div class="chunk-meta muted">
            <span v-if="pageText(chunk)">{{ pageText(chunk) }}</span>
            <span v-if="chunk.position !== null && chunk.position !== undefined">切片 #{{ chunk.position }}</span>
            <span v-if="chunk.chunkId" class="mono">{{ chunk.chunkId }}</span>
          </div>
          <div class="chunk-content">{{ chunk.content }}</div>
        </article>
      </div>
      <el-empty v-else :image-size="64" description="未检索到相关切片，可尝试更换关键词、策略或知识库范围" />
    </div>
  </div>
</template>

<style scoped>
.knowledge-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.section-head,
.result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.section-head {
  margin-bottom: 10px;
}

.section-head h3,
.query-panel h3,
.result-head h3 {
  margin: 0;
  font-size: 15px;
  letter-spacing: -0.1px;
}

.section-meta {
  display: flex;
  align-items: center;
  gap: 10px;
}

.query-panel {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--line);
}

.query-panel h3 {
  margin-bottom: 10px;
}

.query-options {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  align-items: flex-end;
  margin-top: 14px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 150px;
}

.field label {
  font-size: 12px;
  color: var(--ink2);
}

.kb-field {
  flex: 1 1 320px;
  min-width: 240px;
}

.top-field {
  width: 130px;
}

.actions {
  flex-direction: row;
  gap: 8px;
  min-width: auto;
}

.result-meta {
  margin: 4px 0 0;
}

.chunks {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 14px;
}

.chunk {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 14px 16px;
  background: #fbfdff;
}

.chunk-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.chunk-title {
  font-weight: 600;
  font-size: 14px;
  line-height: 1.5;
  display: flex;
  align-items: center;
  gap: 8px;
}

.chunk-title .index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-size: 12px;
  font-weight: 600;
}

.chunk-tags {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex-shrink: 0;
}

.chunk-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin: 6px 0 10px;
}

.chunk-content {
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.75;
  color: #1e293b;
  font-size: 13.5px;
}

@media (max-width: 720px) {
  .chunk-head,
  .result-head,
  .section-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .chunk-tags {
    justify-content: flex-start;
  }
}
</style>
