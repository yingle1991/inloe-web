<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  askVideo,
  canRunTask,
  completeVideoUpload,
  confirmVideoAnalysis,
  deleteVideo,
  downloadVideoKbSync,
  getVideo,
  isAnalyst,
  kbSyncVideo,
  listVideos,
  presignVideoUpload,
  reprocessVideo,
  saveVideoAnalysis,
  searchVideos,
} from '../api'
import { state as session } from '../store'
import { formatTime } from '../format'

const CATEGORY_LABELS = { meeting: '会议', training: '培训', presentation: '宣讲', other: '其他' }
const STATUS_LABELS = {
  UPLOADING: '待上传',
  QUEUED: '排队中',
  PROCESSING: '解析中',
  READY: '已解析',
  FAILED: '解析失败',
}
const STATUS_TYPES = {
  UPLOADING: 'info',
  QUEUED: 'warning',
  PROCESSING: 'primary',
  READY: 'success',
  FAILED: 'danger',
}
const CLASSIFICATION_LABELS = { public: '公开', internal: '内部', restricted: '受限' }
const CHUNK_KIND_LABELS = {
  CHAPTER: '章节切片',
  SPEAKER: '发言切片',
  SEMANTIC: '语义切片',
  TIME: '时间窗切片',
}
const SOURCE_LABELS = {
  SUBTITLE: '字幕文件',
  SIDECAR: '字幕文件',
  ASR: '语音识别',
  OCR: '画面文字识别',
  VLM: '画面理解',
  FFMPEG: '抽帧',
}
const KB_MODE_LABELS = {
  EXPORT: '生成同步包',
  REGISTER: '登记映射',
  PUSH: '推送端点',
  QIANFAN: '直接写入千帆',
}
const KB_STATUS_LABELS = {
  PACKAGED: '已打包',
  REGISTERED: '已登记',
  PUSHED: '已推送',
  SYNCED: '已写入千帆',
  FAILED: '失败',
}
const QA_QIANFAN_LABELS = {
  OK: '已融合千帆知识库',
  SKIPPED: '已跳过千帆知识库',
  NOT_CONFIGURED: '千帆知识库未配置，仅用视频证据',
  DEGRADED: '千帆知识库调用降级，仅用视频证据',
}

const loading = ref(false)
const errorText = ref('')
const videos = ref([])
const filters = reactive({ query: '', category: '', status: '' })

const canUpload = computed(() => canRunTask(session.user) || isAnalyst(session.user))

function friendlyError(error) {
  if (error?.code === 'FORBIDDEN') return error.message || '当前账号无该操作权限'
  return error?.message || '请求失败'
}

function categoryLabel(value) {
  return CATEGORY_LABELS[value] || value || '其他'
}

function statusLabel(value) {
  return STATUS_LABELS[value] || value || '—'
}

function sourceLabel(value) {
  if (!value || value === 'MOCK') return ''
  return SOURCE_LABELS[value] || value
}

function fmtClock(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return '—'
  const total = Math.max(0, Math.floor(Number(ms) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

function renderAnswer(text) {
  const escaped = String(text || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]))
  return escaped
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^#{1,6}\s*(.+)$/gm, '<strong>$1</strong>')
}

function fmtDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—'
  return fmtClock(Number(seconds) * 1000)
}

function fmtSize(bytes) {
  const n = Number(bytes || 0)
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${n} B`
}

// ---------------------------------------------------------------- list

async function loadList() {
  loading.value = true
  errorText.value = ''
  try {
    const data = await listVideos({
      query: filters.query.trim() || undefined,
      category: filters.category || undefined,
      status: filters.status || undefined,
      limit: 100,
    })
    videos.value = data.items || []
  } catch (error) {
    videos.value = []
    errorText.value = friendlyError(error)
    ElMessage.error(errorText.value)
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.query = ''
  filters.category = ''
  filters.status = ''
  loadList()
}

// ---------------------------------------------------------------- upload

const uploadDialog = ref(false)
const uploading = ref(false)
const uploadStage = ref('')
const uploadForm = reactive({
  file: null,
  filename: '',
  title: '',
  description: '',
  category: 'meeting',
  tagsText: '',
  classification: 'internal',
})

function openUpload() {
  uploadForm.file = null
  uploadForm.filename = ''
  uploadForm.title = ''
  uploadForm.description = ''
  uploadForm.category = 'meeting'
  uploadForm.tagsText = ''
  uploadForm.classification = 'internal'
  uploadStage.value = ''
  uploadDialog.value = true
}

function onFileChange(uploadFile) {
  const file = uploadFile?.raw
  if (!file) return
  uploadForm.file = file
  uploadForm.filename = file.name
  if (!uploadForm.title) {
    const idx = file.name.lastIndexOf('.')
    uploadForm.title = idx > 0 ? file.name.slice(0, idx) : file.name
  }
}

function onFileRemove() {
  uploadForm.file = null
  uploadForm.filename = ''
}

async function sha256Hex(file) {
  const buffer = await file.arrayBuffer()
  const subtle = globalThis.crypto?.subtle
  if (subtle?.digest) {
    const digest = await subtle.digest('SHA-256', buffer)
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }
  return sha256FallbackHex(new Uint8Array(buffer))
}

// 非 HTTPS/非 localhost 页面没有 crypto.subtle，上传哈希改走纯 JS 实现
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function sha256FallbackHex(bytes) {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const paddedLength = ((bytes.length + 9 + 63) >> 6) << 6
  const padded = new Uint8Array(paddedLength)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  const bitLength = bytes.length * 8
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false)
  view.setUint32(paddedLength - 4, bitLength >>> 0, false)
  const w = new Uint32Array(64)
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3)
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h[0] = (h[0] + a) >>> 0
    h[1] = (h[1] + b) >>> 0
    h[2] = (h[2] + c) >>> 0
    h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0
    h[5] = (h[5] + f) >>> 0
    h[6] = (h[6] + g) >>> 0
    h[7] = (h[7] + hh) >>> 0
  }
  return Array.from(h)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('')
}

async function submitUpload() {
  const file = uploadForm.file
  if (!file) {
    ElMessage.warning('请先选择视频文件')
    return
  }
  if (!uploadForm.title.trim()) {
    ElMessage.warning('请填写视频标题')
    return
  }
  uploading.value = true
  try {
    uploadStage.value = '正在计算文件校验值…'
    const sha256 = await sha256Hex(file)
    uploadStage.value = '正在申请上传地址…'
    const presigned = await presignVideoUpload({
      filename: uploadForm.filename || file.name,
      contentType: file.type || 'video/mp4',
      sizeBytes: file.size,
      sha256,
      title: uploadForm.title.trim(),
      description: uploadForm.description.trim() || undefined,
      category: uploadForm.category,
      tags: uploadForm.tagsText
        .split(/[,，、\s]+/)
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 20),
      classification: uploadForm.classification,
    })
    uploadStage.value = '正在上传视频文件…'
    const putRes = await fetch(presigned.uploadUrl, {
      method: presigned.method || 'PUT',
      headers: presigned.headers || {},
      body: file,
    })
    if (!putRes.ok) {
      throw new Error(`文件上传到对象存储失败（HTTP ${putRes.status}）`)
    }
    uploadStage.value = '正在校验并提交解析…'
    await completeVideoUpload(presigned.assetId)
    uploadDialog.value = false
    ElMessage.success('上传完成，已提交后台解析')
    await loadList()
    await openDetail(presigned.assetId)
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    uploading.value = false
    uploadStage.value = ''
  }
}

// ---------------------------------------------------------------- cross-video search

const searchState = reactive({ query: '', loading: false, result: null })
const searchError = ref('')

async function runSearch() {
  const text = searchState.query.trim()
  if (!text) {
    ElMessage.warning('请输入要检索的关键词')
    return
  }
  searchState.loading = true
  searchError.value = ''
  try {
    searchState.result = await searchVideos({ q: text, limit: 20 })
  } catch (error) {
    searchState.result = null
    searchError.value = friendlyError(error)
    ElMessage.error(searchError.value)
  } finally {
    searchState.loading = false
  }
}

function clearSearch() {
  searchState.query = ''
  searchState.result = null
  searchError.value = ''
}

async function openMatch(match) {
  await openDetail(match.assetId, match.startMs)
}

// ---------------------------------------------------------------- detail drawer

const drawerVisible = ref(false)
const detailLoading = ref(false)
const detail = ref(null)
const activeTab = ref('overview')
const playerRef = ref(null)
let detailTimer = null
let pendingSeekMs = null
let summaryDirty = false

const asset = computed(() => detail.value?.asset || null)
const job = computed(() => detail.value?.job || null)
const analysis = computed(() => detail.value?.analysis || null)
const capabilities = computed(() => detail.value?.capabilities || {})
const playbackUrl = computed(() => detail.value?.playback?.url || '')
const playbackError = computed(() => detail.value?.playback?.error || '')
const isProcessing = computed(() => ['QUEUED', 'PROCESSING'].includes(asset.value?.status))
const analysisConfirmed = computed(() => analysis.value?.status === 'CONFIRMED')

const summaryDraft = ref('')
const summaryEditVisible = ref(false)
const analysisSaving = ref(false)
const analysisConfirming = ref(false)

function syncSummaryDraft() {
  if (!summaryDirty) summaryDraft.value = analysis.value?.summary || ''
}

function stopDetailPolling() {
  if (detailTimer) {
    clearTimeout(detailTimer)
    detailTimer = null
  }
}

function schedulePolling() {
  stopDetailPolling()
  if (!drawerVisible.value || !asset.value) return
  if (!isProcessing.value) return
  detailTimer = setTimeout(async () => {
    if (!drawerVisible.value || !detail.value?.asset) return
    const assetId = detail.value.asset.assetId
    try {
      const fresh = await getVideo(assetId)
      if (detail.value?.asset?.assetId !== assetId) return
      detail.value = fresh
      syncSummaryDraft()
      if (['READY', 'FAILED'].includes(fresh.asset?.status)) {
        loadList()
        if (fresh.asset?.status === 'READY') {
          ElMessage.success('视频解析完成')
        } else {
          ElMessage.error(fresh.asset?.errorMessage || '视频解析失败')
        }
        return
      }
    } catch {
      // 轮询失败不打断页面，下一轮重试
    }
    schedulePolling()
  }, 1800)
}

async function refreshDetail({ silent = false } = {}) {
  if (!detail.value?.asset?.assetId) return
  if (!silent) detailLoading.value = true
  try {
    const fresh = await getVideo(detail.value.asset.assetId)
    detail.value = fresh
    syncSummaryDraft()
    schedulePolling()
  } catch (error) {
    if (!silent) ElMessage.error(friendlyError(error))
  } finally {
    if (!silent) detailLoading.value = false
  }
}

async function openDetail(assetId, seekMs = null) {
  stopDetailPolling()
  drawerVisible.value = true
  detailLoading.value = true
  detail.value = null
  activeTab.value = 'overview'
  pendingSeekMs = seekMs
  summaryDirty = false
  summaryEditVisible.value = false
  resetQaResult()
  try {
    const data = await getVideo(assetId)
    detail.value = data
    syncSummaryDraft()
    schedulePolling()
    if (seekMs !== null && seekMs !== undefined) {
      await nextTick()
      seekTo(seekMs, true)
    }
  } catch (error) {
    ElMessage.error(friendlyError(error))
    drawerVisible.value = false
  } finally {
    detailLoading.value = false
  }
}

function closeDrawer() {
  stopDetailPolling()
  drawerVisible.value = false
  if (playerRef.value) playerRef.value.pause()
}

function seekTo(ms, autoplay = false) {
  if (ms === null || ms === undefined) return
  const target = Math.max(0, Number(ms) / 1000)
  const player = playerRef.value
  if (!player) {
    pendingSeekMs = ms
    return
  }
  const apply = () => {
    try {
      player.currentTime = target
      if (autoplay) player.play().catch(() => {})
    } catch {
      pendingSeekMs = ms
    }
  }
  if (player.readyState >= 1) {
    apply()
  } else {
    pendingSeekMs = ms
    player.addEventListener('loadedmetadata', () => {
      if (pendingSeekMs !== null) {
        const pending = pendingSeekMs
        pendingSeekMs = null
        seekTo(pending, autoplay)
      }
    }, { once: true })
  }
}

function onPlayerLoaded() {
  if (pendingSeekMs !== null) {
    const pending = pendingSeekMs
    pendingSeekMs = null
    seekTo(pending, true)
  }
}

async function saveSummary() {
  if (!asset.value) return
  const text = summaryDraft.value.trim()
  if (!text) {
    ElMessage.warning('摘要不能为空')
    return
  }
  analysisSaving.value = true
  try {
    await saveVideoAnalysis(asset.value.assetId, { summary: text, comment: '人工修订摘要' })
    summaryDirty = false
    summaryEditVisible.value = false
    ElMessage.success('摘要已修订，解析结论回到待确认，知识切片已重建')
    await refreshDetail()
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    analysisSaving.value = false
  }
}

async function confirmAnalysis() {
  if (!asset.value) return
  try {
    await ElMessageBox.confirm(
      '确认后该解析结论将被固化并自动生成千帆知识库同步包，确认前请核对摘要、决议与行动项。',
      '确认解析结论',
      { confirmButtonText: '确认结论', cancelButtonText: '再核对一下', type: 'warning' },
    )
  } catch {
    return
  }
  analysisConfirming.value = true
  try {
    const res = await confirmVideoAnalysis(asset.value.assetId, {})
    if (res.kbSync) {
      ElMessage.success(`结论已确认，已生成知识库同步包（${res.kbSync.chunkCount ?? 0} 条切片）`)
    } else {
      ElMessage.success('结论已确认')
    }
    await refreshDetail()
    await loadList()
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    analysisConfirming.value = false
  }
}

// ---------------------------------------------------------------- row actions

async function handleReprocess(row) {
  try {
    await ElMessageBox.confirm(`确定重新解析《${row.title}》吗？将重新执行转写、抽帧与切片。`, '重新解析', {
      confirmButtonText: '重新解析',
      cancelButtonText: '取消',
      type: 'warning',
    })
  } catch {
    return
  }
  try {
    await reprocessVideo(row.assetId)
    ElMessage.success('已重新提交解析')
    await loadList()
    if (drawerVisible.value && detail.value?.asset?.assetId === row.assetId) {
      await refreshDetail()
    }
  } catch (error) {
    ElMessage.error(friendlyError(error))
  }
}

async function handleDelete(row) {
  try {
    await ElMessageBox.confirm(`确定删除《${row.title}》吗？该操作不可恢复。`, '删除视频', {
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      type: 'error',
    })
  } catch {
    return
  }
  try {
    await deleteVideo(row.assetId)
    ElMessage.success('已删除')
    if (detail.value?.asset?.assetId === row.assetId) closeDrawer()
    await loadList()
  } catch (error) {
    ElMessage.error(friendlyError(error))
  }
}

// ---------------------------------------------------------------- QA

const qaForm = reactive({ query: '', topK: 6, useQianfan: true })
const qaLoading = ref(false)
const qaResult = ref(null)
const qaError = ref('')

function resetQaResult() {
  qaResult.value = null
  qaError.value = ''
}

async function runQa() {
  if (!asset.value) return
  const text = qaForm.query.trim()
  if (!text) {
    ElMessage.warning('请输入视频问答问题')
    return
  }
  qaLoading.value = true
  qaError.value = ''
  try {
    qaResult.value = await askVideo(asset.value.assetId, {
      query: text,
      topK: qaForm.topK,
      useQianfan: qaForm.useQianfan,
    })
  } catch (error) {
    qaResult.value = null
    qaError.value = friendlyError(error)
    ElMessage.error(qaError.value)
  } finally {
    qaLoading.value = false
  }
}

function citationKindLabel(kind) {
  return { chunk: '知识切片', transcript: '转写片段', keyframe: '关键帧' }[kind] || kind
}

function clickCitation(item) {
  if (item && item.kind !== 'qianfan' && item.startMs !== null && item.startMs !== undefined) {
    seekTo(item.startMs, true)
  }
}

// ---------------------------------------------------------------- KB sync

const kbForm = reactive({
  mode: 'QIANFAN',
  knowledgebaseId: '',
  documentId: '',
  comment: '',
})
const kbSubmitting = ref(false)
const kbError = ref('')

async function submitKbSync() {
  if (!asset.value) return
  if (kbForm.mode === 'QIANFAN' && !kbForm.knowledgebaseId.trim()) {
    ElMessage.warning('直接写入千帆需要填写目标千帆知识库 ID')
    return
  }
  if (kbForm.mode === 'REGISTER' && (!kbForm.knowledgebaseId.trim() || !kbForm.documentId.trim())) {
    ElMessage.warning('登记映射需要填写千帆知识库 ID 与文档 ID')
    return
  }
  if (kbForm.mode === 'PUSH' && !kbForm.knowledgebaseId.trim()) {
    ElMessage.warning('推送模式需要填写千帆知识库 ID')
    return
  }
  kbSubmitting.value = true
  kbError.value = ''
  try {
    const res = await kbSyncVideo(asset.value.assetId, {
      mode: kbForm.mode,
      knowledgebaseId: kbForm.knowledgebaseId.trim() || undefined,
      documentId: kbForm.documentId.trim() || undefined,
      comment: kbForm.comment.trim() || undefined,
    })
    ElMessage.success(res.message || '同步动作已完成')
    kbForm.comment = ''
    await refreshDetail()
  } catch (error) {
    kbError.value = friendlyError(error)
    ElMessage.error(kbError.value)
  } finally {
    kbSubmitting.value = false
  }
}

async function downloadSync(row) {
  try {
    await downloadVideoKbSync(asset.value.assetId, row.syncId)
  } catch (error) {
    ElMessage.error(friendlyError(error))
  }
}

onMounted(loadList)
onBeforeUnmount(() => {
  stopDetailPolling()
  if (playerRef.value) playerRef.value.pause()
})
</script>

<template>
  <div class="video-page">
    <div class="page-card">
      <div class="page-head">
        <h2>视频知识</h2>
        <p class="sub">
          统一视频解析与多模态知识管理 · 上传后自动探测/转写/抽帧/结构化解析并生成带时间点的混合知识切片，支持人工复核、视频问答与千帆知识库同步。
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

      <div class="toolbar">
        <el-input
          v-model="filters.query"
          placeholder="按标题或描述搜索"
          clearable
          style="width: 240px"
          @keyup.enter="loadList"
        />
        <el-select v-model="filters.category" placeholder="全部类型" clearable style="width: 140px">
          <el-option label="会议" value="meeting" />
          <el-option label="培训" value="training" />
          <el-option label="宣讲" value="presentation" />
          <el-option label="其他" value="other" />
        </el-select>
        <el-select v-model="filters.status" placeholder="全部状态" clearable style="width: 140px">
          <el-option label="待上传" value="UPLOADING" />
          <el-option label="排队中" value="QUEUED" />
          <el-option label="解析中" value="PROCESSING" />
          <el-option label="已解析" value="READY" />
          <el-option label="解析失败" value="FAILED" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="loadList">查 询</el-button>
        <el-button :disabled="loading" @click="resetFilters">重置</el-button>
        <div class="toolbar-spacer" />
        <el-button v-if="canUpload" type="primary" plain @click="openUpload">上传视频</el-button>
      </div>

      <el-table v-loading="loading" :data="videos" size="small" style="margin-top: 14px">
        <el-table-column label="视频" min-width="260">
          <template #default="{ row }">
            <div class="video-title">{{ row.title }}</div>
            <div class="video-sub muted">
              <span>{{ row.filename }}</span>
              <span v-if="row.tags && row.tags.length"> · {{ row.tags.join(' / ') }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="类型" width="90">
          <template #default="{ row }">
            <el-tag size="small" type="info">{{ categoryLabel(row.category) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="190">
          <template #default="{ row }">
            <div class="status-cell">
              <el-tag size="small" :type="STATUS_TYPES[row.status] || 'info'">
                {{ statusLabel(row.status) }}
              </el-tag>
              <el-progress
                v-if="['QUEUED', 'PROCESSING'].includes(row.status) && row.job"
                :percentage="row.job.progress || 0"
                :stroke-width="6"
                style="width: 90px"
              />
            </div>
            <div v-if="row.status === 'FAILED' && row.errorMessage" class="video-sub danger">
              {{ row.errorMessage }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="时长" width="90">
          <template #default="{ row }">{{ fmtDuration(row.durationSeconds) }}</template>
        </el-table-column>
        <el-table-column label="密级" width="80">
          <template #default="{ row }">
            <el-tag
              size="small"
              :type="row.classification === 'restricted' ? 'danger' : row.classification === 'public' ? 'success' : 'info'"
              effect="plain"
            >
              {{ CLASSIFICATION_LABELS[row.classification] || row.classification }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="上传人" width="110" prop="ownerName" />
        <el-table-column label="上传时间" width="160">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.assetId)">详情</el-button>
            <el-button
              v-if="canUpload && ['READY', 'FAILED'].includes(row.status)"
              link
              type="primary"
              @click="handleReprocess(row)"
            >
              重新解析
            </el-button>
            <el-button v-if="session.user?.role === 'ADMIN' || session.user?.userId === row.ownerId" link type="danger" @click="handleDelete(row)">
              删除
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty :image-size="64" description="暂无视频，点击右上角上传或等待他人共享" />
        </template>
      </el-table>
    </div>

    <div class="page-card">
      <div class="section-head">
        <div>
          <h3>跨视频检索</h3>
          <p class="muted section-sub">在已解析视频的切片、转写与关键帧中检索，结果带视频时间点，点击可跳转定位。</p>
        </div>
      </div>
      <div class="search-bar">
        <el-input
          v-model="searchState.query"
          placeholder="输入关键词，例如：风险清单、付款条件、验收标准"
          clearable
          @keyup.enter="runSearch"
        />
        <el-button type="primary" :loading="searchState.loading" @click="runSearch">检 索</el-button>
        <el-button :disabled="searchState.loading" @click="clearSearch">清空</el-button>
      </div>

      <el-alert
        v-if="searchError"
        type="error"
        :closable="false"
        show-icon
        :title="searchError"
        style="margin-top: 12px"
      />

      <template v-if="searchState.result">
        <p class="muted" style="margin: 12px 0 8px">
          共命中 {{ searchState.result.total }} 条证据（关键词：{{ searchState.result.query }}）
        </p>
        <div v-if="searchState.result.matches?.length" class="match-list">
          <div
            v-for="(match, index) in searchState.result.matches"
            :key="`${match.assetId}-${match.kind}-${match.id}-${index}`"
            class="match-item"
            @click="openMatch(match)"
          >
            <div class="match-head">
              <div class="match-title">
                <span class="index">{{ index + 1 }}</span>
                <span class="time-chip">{{ match.startTime || fmtClock(match.startMs) }}</span>
                <b>{{ match.assetTitle || match.assetId }}</b>
              </div>
              <div class="match-tags">
                <el-tag size="small" type="info">{{ categoryLabel(match.assetCategory) }}</el-tag>
                <el-tag size="small" effect="plain">{{ match.kind }}</el-tag>
                <span v-if="match.title" class="muted">{{ match.title }}</span>
              </div>
            </div>
            <div class="match-text">{{ match.text || match.quote }}</div>
          </div>
        </div>
        <el-empty v-else :image-size="56" description="未检索到相关视频证据，可尝试更换关键词" />
      </template>
    </div>

    <!-- 上传对话框 -->
    <el-dialog v-model="uploadDialog" title="上传视频" width="560px" :close-on-click-modal="!uploading" :show-close="!uploading">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="支持 mp4 / mov / mkv / webm / avi / flv / wmv / mpeg / ts / 3gp；上传后自动进入解析队列。解析使用真实的字幕/语音识别/画面识别服务，服务不可用时将提示解析失败，不会生成模拟内容。"
        style="margin-bottom: 14px"
      />
      <el-form label-width="76px" label-position="right">
        <el-form-item label="视频文件" required>
          <el-upload
            drag
            :auto-upload="false"
            :limit="1"
            accept=".mp4,.mov,.mkv,.webm,.avi,.flv,.wmv,.mpeg,.ts,.3gp,video/*"
            :on-change="onFileChange"
            :on-remove="onFileRemove"
            :disabled="uploading"
            style="width: 100%"
          >
            <div class="upload-tip">
              <div class="upload-icon">＋</div>
              <div>点击或拖拽视频到此处</div>
              <div class="muted" style="font-size: 12px">单个视频建议不超过 512 MB</div>
            </div>
          </el-upload>
        </el-form-item>
        <el-form-item label="标题" required>
          <el-input v-model="uploadForm.title" maxlength="200" show-word-limit placeholder="视频标题" :disabled="uploading" />
        </el-form-item>
        <el-form-item label="类型">
          <el-select v-model="uploadForm.category" style="width: 100%" :disabled="uploading">
            <el-option label="会议（摘要/决议/行动项）" value="meeting" />
            <el-option label="培训（章节/知识点/测验）" value="training" />
            <el-option label="宣讲" value="presentation" />
            <el-option label="其他" value="other" />
          </el-select>
        </el-form-item>
        <el-form-item label="密级">
          <el-select v-model="uploadForm.classification" style="width: 100%" :disabled="uploading">
            <el-option label="内部：按组织范围可见" value="internal" />
            <el-option label="公开：同租户内部可见" value="public" />
            <el-option label="受限：仅上传人/分析员/管理员可见" value="restricted" />
          </el-select>
        </el-form-item>
        <el-form-item label="标签">
          <el-input v-model="uploadForm.tagsText" placeholder="多个标签用逗号分隔，例如：周例会, 风险" :disabled="uploading" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="uploadForm.description" type="textarea" :rows="2" maxlength="1000" placeholder="可选" :disabled="uploading" />
        </el-form-item>
      </el-form>
      <div v-if="uploading && uploadStage" class="upload-stage muted">{{ uploadStage }}</div>
      <template #footer>
        <el-button :disabled="uploading" @click="uploadDialog = false">取 消</el-button>
        <el-button type="primary" :loading="uploading" @click="submitUpload">上传并解析</el-button>
      </template>
    </el-dialog>

    <!-- 视频详情抽屉 -->
    <el-drawer
      v-model="drawerVisible"
      :size="'74%'"
      :destroy-on-close="false"
      @close="closeDrawer"
    >
      <template #header>
        <div class="drawer-title">
          <b>{{ asset?.title || '视频详情' }}</b>
          <div v-if="asset" class="drawer-tags">
            <el-tag size="small" :type="STATUS_TYPES[asset.status] || 'info'">{{ statusLabel(asset.status) }}</el-tag>
            <el-tag size="small" type="info">{{ categoryLabel(asset.category) }}</el-tag>
            <el-tag size="small" effect="plain">{{ CLASSIFICATION_LABELS[asset.classification] || asset.classification }}</el-tag>
            <span class="muted">{{ asset.filename }} · {{ fmtDuration(asset.durationSeconds) }} · {{ fmtSize(asset.sizeBytes) }}</span>
          </div>
        </div>
      </template>

      <div v-loading="detailLoading" class="drawer-body">
        <template v-if="detail && asset">
          <el-alert
            v-if="isProcessing"
            type="info"
            :closable="false"
            show-icon
            :title="`${statusLabel(asset.status)} · ${job?.stage || '准备中'}${job?.progress ? ` · ${job.progress}%` : ''} · ${job?.message || '正在解析视频'}`"
            style="margin-bottom: 12px"
          />
          <el-alert
            v-if="asset.status === 'FAILED'"
            type="error"
            :closable="false"
            show-icon
            :title="`解析失败：${asset.errorMessage || asset.errorCode || '未知错误'}`"
            style="margin-bottom: 12px"
          />

          <div class="play-row">
            <div class="player-wrap">
              <video
                v-if="playbackUrl"
                ref="playerRef"
                :src="playbackUrl"
                controls
                preload="metadata"
                class="player"
                @loadedmetadata="onPlayerLoaded"
              />
              <div v-else class="player-placeholder">
                <span>{{ playbackError ? `暂时无法播放：${playbackError}` : '暂无可播放地址' }}</span>
              </div>
            </div>
          </div>

          <el-tabs v-model="activeTab" class="detail-tabs">
            <el-tab-pane label="解析结论" name="overview">
              <div v-if="analysis" class="analysis-wrap">
                <div class="analysis-meta">
                  <el-tag size="small" :type="analysisConfirmed ? 'success' : 'warning'">
                    {{ analysisConfirmed ? '已人工确认' : '待人工确认（草稿）' }}
                  </el-tag>
                  <el-tag size="small" type="info" effect="plain">
                    {{ analysis.generator === 'LLM' ? '大模型解析' : '规则抽取' }}
                  </el-tag>
                  <span class="muted">版本 {{ analysis.promptVersion }}</span>
                  <span v-if="analysis.model" class="muted">· 模型 {{ analysis.model }}</span>
                  <span class="muted">· 人工修订 {{ analysis.manualRevision || 0 }} 次</span>
                  <span v-if="analysis.reviewedByName" class="muted">
                    · {{ analysis.reviewedByName }} 于 {{ formatTime(analysis.reviewedAt) }} 确认
                  </span>
                </div>

                <el-alert
                  v-if="analysis.generator !== 'LLM'"
                  type="warning"
                  :closable="false"
                  show-icon
                  title="当前解析结论由确定性规则从转写与关键帧中抽取生成（未调用或未获取到可用大模型输出），请人工核对后再确认。"
                  style="margin: 10px 0"
                />

                <div class="analysis-actions">
                  <el-button
                    v-if="capabilities.canReview && !analysisConfirmed && !summaryEditVisible"
                    size="small"
                    @click="summaryEditVisible = true"
                  >
                    修订摘要
                  </el-button>
                  <el-button
                    v-if="capabilities.canReview && !analysisConfirmed"
                    size="small"
                    type="primary"
                    :loading="analysisConfirming"
                    @click="confirmAnalysis"
                  >
                    确认解析结论
                  </el-button>
                  <span v-if="!analysisConfirmed" class="muted">确认后自动生成千帆知识库同步包</span>
                </div>

                <div class="block">
                  <h4>摘要</h4>
                  <template v-if="summaryEditVisible">
                    <el-input
                      v-model="summaryDraft"
                      type="textarea"
                      :rows="4"
                      maxlength="5000"
                      show-word-limit
                      @input="summaryDirty = true"
                    />
                    <div class="edit-actions">
                      <el-button size="small" type="primary" :loading="analysisSaving" @click="saveSummary">保存修订</el-button>
                      <el-button
                        size="small"
                        :disabled="analysisSaving"
                        @click="summaryEditVisible = false; summaryDirty = false; syncSummaryDraft()"
                      >
                        取消
                      </el-button>
                    </div>
                  </template>
                  <p v-else class="summary-text">{{ analysis.summary || '暂无摘要' }}</p>
                </div>

                <div v-if="analysis.topics?.length" class="block">
                  <h4>内容主题</h4>
                  <div class="chip-row">
                    <el-tag v-for="(topic, i) in analysis.topics" :key="i" size="small" effect="plain">
                      {{ topic.title }}<template v-if="topic.startMs !== null && topic.startMs !== undefined"> · {{ fmtClock(topic.startMs) }}</template>
                    </el-tag>
                  </div>
                </div>

                <div v-if="analysis.chapters?.length" class="block">
                  <h4>章节脉络</h4>
                  <div class="timeline-list">
                    <div
                      v-for="(chapter, i) in analysis.chapters"
                      :key="i"
                      class="timeline-item clickable"
                      @click="seekTo(chapter.startMs, true)"
                    >
                      <span class="time-chip">{{ fmtClock(chapter.startMs) }} – {{ fmtClock(chapter.endMs) }}</span>
                      <div class="timeline-content">
                        <b>{{ chapter.title }}</b>
                        <p>{{ chapter.summary }}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div v-if="analysis.decisions?.length" class="block">
                  <h4>会议决定（{{ analysis.decisions.length }}）</h4>
                  <div class="timeline-list">
                    <div
                      v-for="(item, i) in analysis.decisions"
                      :key="i"
                      class="timeline-item clickable"
                      @click="seekTo(item.startMs, true)"
                    >
                      <span class="time-chip">{{ fmtClock(item.startMs) }}</span>
                      <div class="timeline-content">{{ item.decision }}</div>
                    </div>
                  </div>
                </div>

                <div v-if="analysis.actions?.length" class="block">
                  <h4>行动项（{{ analysis.actions.length }}）</h4>
                  <el-table :data="analysis.actions" size="small">
                    <el-table-column label="时间" width="84">
                      <template #default="{ row }">
                        <span class="time-chip clickable" @click="seekTo(row.startMs, true)">{{ fmtClock(row.startMs) }}</span>
                      </template>
                    </el-table-column>
                    <el-table-column label="事项" min-width="260" prop="item" />
                    <el-table-column label="负责人" width="110">
                      <template #default="{ row }">{{ row.owner || '未明确' }}</template>
                    </el-table-column>
                    <el-table-column label="时限" width="110">
                      <template #default="{ row }">{{ row.dueDate || '未明确' }}</template>
                    </el-table-column>
                  </el-table>
                </div>

                <div v-if="analysis.knowledgePoints?.length" class="block">
                  <h4>知识点（{{ analysis.knowledgePoints.length }}）</h4>
                  <div class="card-grid">
                    <div
                      v-for="(kp, i) in analysis.knowledgePoints"
                      :key="i"
                      class="mini-card clickable"
                      @click="seekTo(kp.startMs, true)"
                    >
                      <div class="mini-card-head">
                        <b>{{ kp.title }}</b>
                        <span class="time-chip">{{ fmtClock(kp.startMs) }}</span>
                      </div>
                      <p>{{ kp.detail }}</p>
                    </div>
                  </div>
                </div>

                <div v-if="analysis.keyClips?.length" class="block">
                  <h4>关键片段（{{ analysis.keyClips.length }}）</h4>
                  <div class="timeline-list">
                    <div
                      v-for="(clip, i) in analysis.keyClips"
                      :key="i"
                      class="timeline-item clickable"
                      @click="seekTo(clip.startMs, true)"
                    >
                      <span class="time-chip">{{ fmtClock(clip.startMs) }} – {{ fmtClock(clip.endMs) }}</span>
                      <div class="timeline-content">
                        <b>{{ clip.title }}</b>
                        <span v-if="clip.reason" class="muted"> · {{ clip.reason }}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div v-if="analysis.quiz?.length" class="block">
                  <h4>随堂测验（{{ analysis.quiz.length }}）</h4>
                  <div class="card-grid">
                    <div v-for="(q, i) in analysis.quiz" :key="i" class="mini-card">
                      <div class="mini-card-head">
                        <b>{{ i + 1 }}. {{ q.question }}</b>
                        <span class="time-chip clickable" @click="seekTo(q.startMs, true)">{{ fmtClock(q.startMs) }}</span>
                      </div>
                      <ul class="quiz-options">
                        <li v-for="(opt, oi) in q.options || []" :key="oi">{{ opt }}</li>
                      </ul>
                      <div class="quiz-answer muted">
                        答案：<b>{{ q.answer }}</b>
                        <span v-if="q.explanation"> · {{ q.explanation }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <el-empty v-else :image-size="64" :description="isProcessing ? '正在解析，完成后将生成结构化结论' : '暂无解析结论，请先解析或重新解析'" />
            </el-tab-pane>

            <el-tab-pane :label="`转写文本（${detail.transcript?.length || 0}）`" name="transcript">
              <div v-if="detail.transcript?.length" class="transcript-list">
                <div
                  v-for="seg in detail.transcript"
                  :key="seg.segmentId || seg.seq"
                  class="transcript-item"
                  @click="seekTo(seg.startMs, true)"
                >
                  <span class="time-chip">{{ seg.startTime }}</span>
                  <div class="transcript-content">
                    <div class="transcript-meta">
                      <el-tag v-if="seg.speaker" size="small" effect="plain">{{ seg.speaker }}</el-tag>
                      <el-tag v-if="sourceLabel(seg.source)" size="small" type="info" effect="plain">{{ sourceLabel(seg.source) }}</el-tag>
                    </div>
                    <div class="transcript-text">{{ seg.text }}</div>
                  </div>
                </div>
              </div>
              <el-empty v-else :image-size="64" description="暂无转写文本" />
            </el-tab-pane>

            <el-tab-pane :label="`关键帧（${detail.keyframes?.length || 0}）`" name="keyframes">
              <div v-if="detail.keyframes?.length" class="keyframe-grid">
                <div
                  v-for="kf in detail.keyframes"
                  :key="kf.keyframeId"
                  class="keyframe-card"
                  @click="seekTo(kf.timeMs, true)"
                >
                  <div class="keyframe-thumb">
                    <img v-if="kf.imageUrl" :src="kf.imageUrl" :alt="kf.caption || `关键帧 ${kf.time}`" loading="lazy" />
                    <span v-else class="muted">无画面截图</span>
                    <span class="keyframe-time">{{ kf.time }}</span>
                  </div>
                  <div class="keyframe-body">
                    <div class="keyframe-meta">
                      <el-tag size="small" effect="plain">{{ kf.sceneLabel || '关键帧' }}</el-tag>
                      <el-tag v-if="sourceLabel(kf.source)" size="small" type="info" effect="plain">{{ sourceLabel(kf.source) }}</el-tag>
                    </div>
                    <p v-if="kf.caption" class="keyframe-caption">{{ kf.caption }}</p>
                    <p v-if="kf.ocrText" class="keyframe-ocr">画面文字：{{ kf.ocrText }}</p>
                  </div>
                </div>
              </div>
              <el-empty v-else :image-size="64" description="暂无关键帧" />
            </el-tab-pane>

            <el-tab-pane :label="`知识切片（${detail.chunks?.length || 0}）`" name="chunks">
              <el-alert
                type="info"
                :closable="false"
                show-icon
                title="按章节/发言/时间窗混合切片，每条保留视频 ID、起止时间、关键帧、转写片段引用、模型版本与人工修订号；同步千帆知识库时逐条导出。"
                style="margin-bottom: 12px"
              />
              <div v-if="detail.chunks?.length" class="chunk-list">
                <div
                  v-for="chunk in detail.chunks"
                  :key="chunk.chunkId"
                  class="chunk-card"
                  @click="seekTo(chunk.startMs, true)"
                >
                  <div class="chunk-card-head">
                    <div class="match-title">
                      <span class="index">{{ chunk.seq + 1 }}</span>
                      <span class="time-chip">{{ chunk.startTime }} – {{ chunk.endTime }}</span>
                      <b>{{ chunk.title }}</b>
                    </div>
                    <div class="chunk-tags">
                      <el-tag size="small" type="info">{{ CHUNK_KIND_LABELS[chunk.kind] || chunk.kind }}</el-tag>
                      <el-tag v-if="chunk.speaker" size="small" effect="plain">{{ chunk.speaker }}</el-tag>
                      <el-tag v-if="chunk.manualRevision" size="small" type="warning" effect="plain">人工修订 r{{ chunk.manualRevision }}</el-tag>
                    </div>
                  </div>
                  <div class="chunk-text">{{ chunk.text }}</div>
                  <div class="chunk-foot muted">
                    <span>{{ chunk.charCount }} 字</span>
                    <span>模型版本 {{ chunk.modelVersion || '—' }}</span>
                    <span v-if="chunk.keyframeSeq !== null && chunk.keyframeSeq !== undefined">关键帧 #{{ chunk.keyframeSeq }} @ {{ fmtClock(chunk.keyframeTimeMs) }}</span>
                    <span v-if="chunk.transcriptSeq !== null && chunk.transcriptSeq !== undefined">转写片段 #{{ chunk.transcriptSeq }}</span>
                  </div>
                </div>
              </div>
              <el-empty v-else :image-size="64" description="暂无知识切片" />
            </el-tab-pane>

            <el-tab-pane label="视频问答" name="qa">
              <div class="qa-panel">
                <el-input
                  v-model="qaForm.query"
                  type="textarea"
                  :rows="2"
                  maxlength="1024"
                  show-word-limit
                  resize="none"
                  placeholder="针对本视频提问，例如：本次会议确定了哪些行动项，分别由谁负责？"
                  @keydown.ctrl.enter="runQa"
                />
                <div class="qa-options">
                  <div class="qa-field">
                    <label>引用证据数</label>
                    <el-input-number v-model="qaForm.topK" :min="1" :max="12" controls-position="right" />
                  </div>
                  <div class="qa-field">
                    <label>融合千帆知识库</label>
                    <el-switch v-model="qaForm.useQianfan" />
                  </div>
                  <el-button type="primary" :loading="qaLoading" @click="runQa">提 问</el-button>
                </div>

                <el-alert v-if="qaError" type="error" :closable="false" show-icon :title="qaError" style="margin-top: 12px" />

                <div v-if="qaResult" class="qa-result">
                  <div class="qa-result-head">
                    <el-tag size="small" type="info">{{ qaResult.generator === 'LLM' ? `大模型回答${qaResult.model ? ` · ${qaResult.model}` : ''}` : '证据摘录回答' }}</el-tag>
                    <el-tag
                      size="small"
                      :type="qaResult.qianfan?.status === 'OK' ? 'success' : qaResult.qianfan?.status === 'DEGRADED' ? 'warning' : 'info'"
                      effect="plain"
                    >
                      {{ QA_QIANFAN_LABELS[qaResult.qianfan?.status] || qaResult.qianfan?.status }}
                    </el-tag>
                    <span class="muted">耗时 {{ qaResult.tookMs }} ms</span>
                  </div>
                  <p class="qa-answer" v-html="renderAnswer(qaResult.answer)"></p>

                  <template v-if="qaResult.citations?.length">
                    <h4>引用证据（点击视频时间点定位播放）</h4>
                    <div class="citation-list">
                      <div
                        v-for="(c, i) in qaResult.citations"
                        :key="`${c.kind}-${c.id}-${i}`"
                        class="citation-item"
                        :class="{ clickable: c.kind !== 'qianfan' && c.startMs !== null && c.startMs !== undefined }"
                        @click="clickCitation(c)"
                      >
                        <div class="match-head">
                          <div class="match-title">
                            <span class="index">{{ i + 1 }}</span>
                            <span v-if="c.kind !== 'qianfan'" class="time-chip">{{ c.startTime || fmtClock(c.startMs) }}</span>
                            <b>{{ c.title || c.id }}</b>
                          </div>
                          <div class="match-tags">
                            <el-tag size="small" effect="plain">{{ c.kind }}</el-tag>
                            <span v-if="c.kind !== 'qianfan'" class="muted">{{ citationKindLabel(c.kind) }}</span>
                          </div>
                        </div>
                        <div class="match-text">{{ c.quote || c.content }}</div>
                      </div>
                    </div>
                  </template>
                  <el-alert
                    v-if="qaResult.qianfan?.error"
                    type="warning"
                    :closable="false"
                    show-icon
                    :title="`千帆知识库检索提示：${qaResult.qianfan.error}`"
                    style="margin-top: 10px"
                  />
                </div>
              </div>
            </el-tab-pane>

            <el-tab-pane label="千帆知识库同步" name="kbsync">
              <div class="kb-sync-panel">
                <el-alert
                  type="info"
                  :closable="false"
                  show-icon
                  title="直接写入千帆：填写目标知识库 ID，系统通过千帆 8847 OpenAPI 的 CreateChunk 把确认后的切片写入目标知识库指定文档（文档 ID 留空时自动使用唯一文档；若知识库为空，请先在千帆平台上传一个占位文档，8847 未提供文档创建接口）；重复同步会先清理上次由本平台写入的切片。另可生成 JSONL 同步包、登记映射或调用自定义推送端点。"
                  style="margin-bottom: 12px"
                />
                <el-form label-width="96px" label-position="right" class="kb-form">
                  <el-form-item label="同步模式">
                    <el-radio-group v-model="kbForm.mode" :disabled="!capabilities.canKbSync">
                      <el-radio-button value="QIANFAN">直接写入千帆</el-radio-button>
                      <el-radio-button value="EXPORT">生成同步包</el-radio-button>
                      <el-radio-button value="REGISTER">登记映射</el-radio-button>
                      <el-radio-button value="PUSH">推送端点</el-radio-button>
                    </el-radio-group>
                  </el-form-item>
                  <el-form-item label="千帆知识库 ID">
                    <el-input
                      v-model="kbForm.knowledgebaseId"
                      placeholder="直接写入千帆 / REGISTER / PUSH 模式必填；可先在「知识库」页查看可用知识库 ID"
                      :disabled="!capabilities.canKbSync"
                    />
                  </el-form-item>
                  <el-form-item v-if="kbForm.mode === 'REGISTER' || kbForm.mode === 'QIANFAN'" label="文档 ID">
                    <el-input
                      v-model="kbForm.documentId"
                      :placeholder="kbForm.mode === 'REGISTER' ? '千帆知识库中对应文档 ID（必填）' : '可选：目标知识库中的承载文档 ID（留空自动匹配唯一文档；多文档必填）'"
                      :disabled="!capabilities.canKbSync"
                    />
                  </el-form-item>
                  <el-form-item label="备注">
                    <el-input v-model="kbForm.comment" maxlength="480" placeholder="可选，记入同步记录" :disabled="!capabilities.canKbSync" />
                  </el-form-item>
                  <el-form-item>
                    <el-button type="primary" :loading="kbSubmitting" :disabled="!capabilities.canKbSync" @click="submitKbSync">
                      执行同步
                    </el-button>
                    <span v-if="!capabilities.canKbSync" class="muted" style="margin-left: 10px">
                      {{ asset.status !== 'READY' ? '视频解析完成后可同步' : '仅 ADMIN/ANALYST 可同步知识库' }}
                    </span>
                  </el-form-item>
                </el-form>

                <el-alert v-if="kbError" type="error" :closable="false" show-icon :title="kbError" style="margin-bottom: 12px" />

                <h4>同步记录（{{ detail.kbSyncs?.length || 0 }}）</h4>
                <el-table v-if="detail.kbSyncs?.length" :data="detail.kbSyncs" size="small">
                  <el-table-column label="时间" width="150">
                    <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
                  </el-table-column>
                  <el-table-column label="模式" width="110">
                    <template #default="{ row }">{{ KB_MODE_LABELS[row.mode] || row.mode }}</template>
                  </el-table-column>
                  <el-table-column label="状态" width="100">
                    <template #default="{ row }">
                      <el-tag size="small" :type="['PACKAGED', 'REGISTERED', 'PUSHED', 'SYNCED'].includes(row.status) ? 'success' : 'warning'">
                        {{ KB_STATUS_LABELS[row.status] || row.status }}
                      </el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column label="切片数" width="76" prop="chunkCount" />
                  <el-table-column label="目标知识库/文档" min-width="180">
                    <template #default="{ row }">
                      <span v-if="row.knowledgebaseId || row.documentId" class="mono">
                        {{ row.knowledgebaseId || '—' }}<template v-if="row.documentId"> / {{ row.documentId }}</template>
                      </span>
                      <span v-else class="muted">—</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="说明" min-width="220" prop="message" show-overflow-tooltip />
                  <el-table-column label="操作" width="150">
                    <template #default="{ row }">
                      <el-button v-if="row.packageKey || row.mode !== 'REGISTER'" link type="primary" @click="downloadSync(row)">下载同步包</el-button>
                    </template>
                  </el-table-column>
                  <template #empty>
                    <el-empty :image-size="56" description="暂无同步记录" />
                  </template>
                </el-table>
                <el-empty v-else :image-size="56" description="暂无同步记录，确认解析结论后会自动生成同步包，也可手动执行" />
              </div>
            </el-tab-pane>
          </el-tabs>
        </template>
        <div v-else-if="detailLoading" class="drawer-loading muted">正在加载视频详情…</div>
      </div>
    </el-drawer>
  </div>
</template>

<style scoped>
.video-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}

.toolbar-spacer {
  flex: 1;
}

.video-title {
  font-weight: 600;
  font-size: 13.5px;
  line-height: 1.5;
}

.video-sub {
  font-size: 12px;
  line-height: 1.5;
  word-break: break-all;
}

.video-sub.danger {
  color: var(--el-color-danger);
}

.status-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.section-head h3 {
  margin: 0;
  font-size: 15px;
}

.section-sub {
  margin: 4px 0 0;
  font-size: 12.5px;
}

.search-bar {
  display: flex;
  gap: 10px;
  align-items: center;
}

.match-list,
.citation-list,
.transcript-list,
.chunk-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.match-item,
.citation-item {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 12px 14px;
  background: #FFFFFF;
}

.clickable {
  cursor: pointer;
}

.match-item:hover,
.citation-item.clickable:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.match-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.match-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 13.5px;
}

.match-title .index {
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

.match-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex-shrink: 0;
}

.match-text {
  margin-top: 8px;
  line-height: 1.7;
  font-size: 13px;
  color: #0F1115;
  white-space: pre-wrap;
  word-break: break-word;
}

.time-chip {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 5px;
  background: #EBEEF2;
  color: #3A3D42;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  white-space: nowrap;
}

.upload-tip {
  padding: 16px 0;
  line-height: 1.8;
  color: var(--ink2);
}

.upload-icon {
  font-size: 26px;
  color: var(--el-color-primary);
}

.upload-stage {
  margin-top: 4px;
  font-size: 12.5px;
}

.drawer-title {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.drawer-title b {
  font-size: 15px;
}

.drawer-tags {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.drawer-body {
  min-height: 300px;
}

.drawer-loading {
  padding: 40px 0;
  text-align: center;
}

.play-row {
  margin-bottom: 12px;
}

.player-wrap {
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
  background: #0F1115;
  border-radius: 10px;
  overflow: hidden;
  aspect-ratio: 16 / 9;
}

.player {
  width: 100%;
  height: 100%;
  display: block;
  background: #000;
}

.player-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #cbd5e1;
  font-size: 13px;
  padding: 16px;
  text-align: center;
}

.analysis-wrap .block {
  margin-top: 16px;
}

.analysis-wrap h4,
.kb-sync-panel h4,
.qa-panel h4 {
  margin: 0 0 8px;
  font-size: 13.5px;
}

.analysis-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12.5px;
}

.analysis-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  flex-wrap: wrap;
}

.summary-text {
  margin: 0;
  line-height: 1.8;
  font-size: 13.5px;
  background: #F9FAFB;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 10px 12px;
  white-space: pre-wrap;
}

.edit-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.timeline-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.timeline-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
}

.timeline-item.clickable:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.timeline-content {
  flex: 1;
  line-height: 1.65;
  font-size: 13px;
}

.timeline-content p {
  margin: 2px 0 0;
  color: var(--ink2);
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 10px;
}

.mini-card {
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 10px 12px;
  background: #fff;
}

.mini-card.clickable:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.mini-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.mini-card p {
  margin: 6px 0 0;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink2);
}

.quiz-options {
  margin: 6px 0 0;
  padding-left: 18px;
  font-size: 12.5px;
  line-height: 1.7;
  color: #3A3D42;
}

.quiz-answer {
  margin-top: 6px;
  font-size: 12.5px;
  line-height: 1.6;
}

.transcript-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  cursor: pointer;
}

.transcript-item:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.transcript-content {
  flex: 1;
}

.transcript-meta {
  display: flex;
  gap: 6px;
  margin-bottom: 3px;
}

.transcript-text {
  font-size: 13px;
  line-height: 1.7;
  color: #0F1115;
}

.keyframe-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 12px;
}

.keyframe-card {
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  background: #fff;
  cursor: pointer;
}

.keyframe-card:hover {
  border-color: var(--el-color-primary-light-5);
}

.keyframe-thumb {
  position: relative;
  height: 140px;
  background: #0F1115;
  display: flex;
  align-items: center;
  justify-content: center;
}

.keyframe-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.keyframe-time {
  position: absolute;
  right: 8px;
  bottom: 8px;
  padding: 1px 7px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.78);
  color: #fff;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.keyframe-body {
  padding: 10px 12px;
  font-size: 12.5px;
  line-height: 1.65;
}

.keyframe-meta {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}

.keyframe-caption {
  margin: 0 0 4px;
  color: #0F1115;
}

.keyframe-ocr {
  margin: 0;
  color: var(--ink2);
  white-space: pre-wrap;
  word-break: break-word;
}

.chunk-card {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 12px 14px;
  background: #FFFFFF;
  cursor: pointer;
}

.chunk-card:hover {
  border-color: var(--el-color-primary-light-5);
}

.chunk-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.chunk-tags {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.chunk-text {
  margin: 8px 0;
  font-size: 13px;
  line-height: 1.75;
  white-space: pre-wrap;
  word-break: break-word;
  color: #0F1115;
}

.chunk-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 12px;
}

.qa-options {
  display: flex;
  align-items: flex-end;
  gap: 14px;
  margin-top: 10px;
  flex-wrap: wrap;
}

.qa-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.qa-field label {
  font-size: 12px;
  color: var(--ink2);
}

.qa-result {
  margin-top: 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 14px;
  background: #fff;
}

.qa-result-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.qa-answer {
  margin: 10px 0 14px;
  line-height: 1.8;
  font-size: 13.5px;
  white-space: pre-wrap;
  color: #0F1115;
}

.kb-form {
  max-width: 720px;
}

@media (max-width: 720px) {
  .match-head,
  .chunk-card-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .match-tags,
  .chunk-tags {
    justify-content: flex-start;
  }
}
</style>
