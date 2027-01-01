<template>
  <div>
    <p style="color:#555">
      本体是机器能读的业务字典：概念 + 属性 + 关系 + 规则，显式配置在
      <code>material-ontology.json</code>，改词典/映射/权重只改配置不改代码；
      新品类点「新增品类」填表单即可；入库预览发现新品类会自动生成草稿（不生效），管理员确认后才启用。管理员可在线编辑词典/权重/映射/品类启用，保存校验后热生效，历史版本可回滚。
    </p>
    <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon/>
    <div v-if="loading">本体加载中…</div>
    <template v-if="onto">
      <el-card class="onto-head-card">
        <div class="onto-head">
          <div class="onto-meta">
            <span class="onto-version">版本 <b>{{ onto.version }}</b></span>
            <span class="onto-desc" :title="onto.description">{{ onto.description }}</span>
          </div>
          <div v-if="admin" class="onto-actions">
            <template v-if="!editing">
              <el-button size="small" @click="startEdit">编辑本体</el-button>
              <el-button size="small" type="primary" @click="showAdd=!showAdd">＋ 新增品类</el-button>
            </template>
            <template v-else>
              <el-input v-model="note" size="small" placeholder="修改说明（可选）" class="onto-note"/>
              <el-button size="small" @click="validateDraft">校验</el-button>
              <el-button size="small" type="primary" :loading="saving" @click="saveDraft">保存并热生效</el-button>
              <el-button size="small" @click="editing=false">取消</el-button>
            </template>
          </div>
          <span v-else class="onto-readonly">仅管理员可编辑</span>
        </div>
        <el-alert v-if="editErrors.length" type="error" :closable="false" style="margin-top:8px"
          :title="'校验未通过：' + editErrors.join('；')"/>
        <el-alert v-if="editOk" type="success" :closable="false" style="margin-top:8px" :title="editOk"/>
      </el-card>

      <el-card style="margin-top:12px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <h3 style="margin:0">自主优化（异写同义词闭环）</h3>
          <el-button v-if="admin" size="small" type="primary" :loading="optRunning" @click="runOptimize">立即自主优化</el-button>
        </div>
        <p style="color:#555;margin:8px 0">
          未匹配/弱候选/入库纠错/确认拒绝信号自动沉淀，异写提案打分后分级生效：
          低风险自动合并进本体热生效可回滚，中高风险待管理员确认。
          材质/厚度/功率/DN/压力等硬属性永不自动改，价格永不自动生成。
          <span v-if="opt?.threshold">{{ opt.threshold }}。</span>
        </p>
        <div v-if="optError" style="color:#c0392b">{{ optError }}</div>
        <template v-if="opt">
          <div style="margin:6px 0">
            信号统计：
            <el-tag v-for="r in opt.signalStats" :key="r.signal_type" size="small" style="margin:2px">
              {{ r.signal_type }} {{ r.cnt }}</el-tag>
            <span v-if="!opt.signalStats?.length" style="color:#888">暂无信号，跑一次清单匹配或点立即自主优化</span>
          </div>
          <div v-if="Object.keys(opt.synonyms||{}).length" style="margin:6px 0">
            已生效同义词：
            <el-tag v-for="(v,k) in opt.synonyms" :key="k" type="success" size="small" style="margin:2px">{{ k }}→{{ v }}</el-tag>
          </div>
          <h4>最近自动生效</h4>
          <el-table :data="opt.autoApplied" size="small" empty-text="暂无自动生效">
            <el-table-column label="异写→标准" width="220">
              <template #default="{row}"><b>{{ row.alias_word }}</b> → {{ row.target_word }}</template>
            </el-table-column>
            <el-table-column prop="score" label="分数" width="80"/>
            <el-table-column prop="evidence" label="证据"/>
            <el-table-column prop="ontology_version" label="本体版本" width="170"/>
            <el-table-column v-if="admin" label="操作" width="100">
              <template #default="{row}">
                <el-button size="small" type="danger" plain :loading="optBusy===row.id" @click="optAction(row,'rollback')">回滚</el-button>
              </template>
            </el-table-column>
          </el-table>
          <h4>待确认提案（中高风险，不自动生效）</h4>
          <el-table :data="opt.pending" size="small" empty-text="暂无待确认提案">
            <el-table-column label="异写→标准" width="220">
              <template #default="{row}"><b>{{ row.alias_word }}</b> → {{ row.target_word }}</template>
            </el-table-column>
            <el-table-column prop="score" label="分数" width="80"/>
            <el-table-column prop="risk" label="风险" width="80"/>
            <el-table-column prop="evidence" label="证据"/>
            <el-table-column v-if="admin" label="操作" width="170">
              <template #default="{row}">
                <el-button size="small" type="success" :loading="optBusy===row.id" @click="optAction(row,'confirm')">确认生效</el-button>
                <el-button size="small" type="danger" plain :loading="optBusy===row.id" @click="optAction(row,'reject')">驳回</el-button>
              </template>
            </el-table-column>
          </el-table>
        </template>
      </el-card>
      <el-card v-if="admin && showAdd" style="margin-top:12px">
        <h3 style="margin-top:0">新增品类（管理员）</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <el-input v-model="newCat.category" placeholder="品类名称，如：阀门" style="width:180px"/>
          <el-input v-model="newCat.concept" placeholder="概念说明（可选）" style="width:260px"/>
          <el-input v-model="newCat.keywords" placeholder="识别词，逗号分隔，如：阀门,球阀,闸阀" style="width:320px"/>
          <el-switch v-model="newCat.enabled" active-text="立即启用" inactive-text="先不启用"/>
        </div>
        <h4>属性（硬约束不满足直接排除，软约束只降置信）</h4>
        <div v-for="(a,i) in newCat.attributes" :key="i" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:6px 0">
          <el-input v-model="a.label" placeholder="属性名称，如：公称直径DN" style="width:160px"/>
          <el-input v-model="a.key" placeholder="键(英文)，如：dn" style="width:130px"/>
          <el-select v-model="a.type" style="width:110px">
            <el-option label="枚举" value="enum"/><el-option label="数值" value="number"/><el-option label="布尔" value="bool"/>
          </el-select>
          <el-switch v-model="a.hard" active-text="硬约束" inactive-text="软约束"/>
          权重 <el-input-number v-model="a.weight" :step="0.05" :min="0" :max="1" style="width:110px"/>
          <el-input v-model="a.detail" style="width:380px"
            :placeholder="a.type==='enum' ? '取值：每行一个，格式 值=识别词1,识别词2' : a.type==='bool' ? '识别词，逗号分隔，如：阻燃,ZR' : '数值正则（1个捕获组），如：DN\\s*(\\d+)'"/>
          <el-button size="small" type="danger" plain @click="newCat.attributes.splice(i,1)">删属性</el-button>
        </div>
        <el-button size="small" @click="newCat.attributes.push({label:'',key:'',type:'enum',hard:true,weight:0.2,detail:''})">加属性</el-button>
        <el-button size="small" type="success" :loading="adding" @click="addCategory">保存新品类</el-button>
        <span style="color:#888;margin-left:8px">保存后落版本；勾「立即启用」才参与分类/匹配，价格需在入库预览导入该品类后才有候选。</span>
      </el-card>
      <el-card v-if="editing && draft" style="margin-top:12px">
        <h3>编辑：桥架</h3>
        <div>品类识别词 <el-input v-model="kw.bridgeClassify" style="width:70%"/></div>
        <div style="margin-top:6px">置信 精确 <el-input-number v-model="draft.bridge.confidenceExact" :step="0.01" :min="0" :max="1"/>
          映射疑似 <el-input-number v-model="draft.bridge.confidenceMapped" :step="0.01" :min="0" :max="1"/></div>
        <template v-for="d in bridgeDicts" :key="d.key">
          <h4>{{ d.title }}（识别词逗号分隔）</h4>
          <div v-for="(row,i) in draft.bridge[d.key]" :key="i" style="margin:4px 0">
            <b style="display:inline-block;width:130px">{{ row.value || '（默认）' }}</b>
            <el-input v-model="kw['b_'+d.key+'_'+i]" style="width:65%"/>
          </div>
        </template>
        <h4>类型映射（疑似需人工确认，目标逗号分隔）</h4>
        <div v-for="(v,k) in draft.bridge.typeMap" :key="k" style="margin:4px 0">
          <b style="display:inline-block;width:130px">{{ k }} →</b>
          <el-input v-model="kw['tm_'+k]" style="width:50%"/>
        </div>
        <h3>编辑：灯具</h3>
        <div>品类识别词 <el-input v-model="kw.lampClassify" style="width:70%"/></div>
        <h4>灯具族词典（按序判定，识别词逗号分隔）</h4>
        <div v-for="(row,i) in draft.lamp.families" :key="i" style="margin:4px 0">
          <b style="display:inline-block;width:130px">{{ row.value || '（默认）' }}</b>
          <el-input v-model="kw['fam_'+i]" style="width:65%"/>
        </div>
        <div style="margin-top:6px">非灯具排除词 <el-input v-model="kw.exclusions" style="width:65%"/></div>
        <div style="margin-top:6px">应急词 <el-input v-model="kw.emergency" style="width:30%"/>
          防爆词 <el-input v-model="kw.explosion" style="width:20%"/>
          感应词 <el-input v-model="kw.sensing" style="width:20%"/></div>
        <h4>置信权重</h4>
        <span v-for="(v,k) in draft.lamp.weights" :key="k" style="margin-right:12px">
          {{ k }} <el-input-number v-model="draft.lamp.weights[k]" :step="0.01" :min="-1" :max="1" style="width:110px"/>
        </span>
        <div style="margin-top:6px">候选上限 <el-input-number v-model="draft.lamp.maxCandidates" :min="1" :max="50"/></div>
        <h3>编辑：通用品类（启用开关）</h3>
        <div v-for="(g,i) in draft.genericCategories" :key="g.category" style="margin:6px 0">
          <b>{{ g.category }}</b>
          <el-tag v-if="g.draft" type="warning" size="small">草稿待确认（确认后才启用）</el-tag>
          <el-switch v-model="g.enabled" :disabled="g.draft" active-text="已启用" inactive-text="未启用"/>
          识别词 <el-input v-model="kw['gen_'+i]" style="width:45%"/>
          <div v-for="a in g.attributes" :key="a.key" style="margin:4px 0 4px 16px">
            {{ a.label }}（{{ a.hard ? '硬' : '软' }}约束）权重
            <el-input-number v-model="a.weight" :step="0.05" :min="0" :max="1" style="width:110px"/>
          </div>
        </div>
      </el-card>
      <el-card v-if="admin && versions.length" style="margin-top:12px">
        <h3 style="margin-top:0">版本历史（回滚生成新版本，不删历史）</h3>
        <el-table :data="versions" size="small">
          <el-table-column prop="version_label" label="版本"/>
          <el-table-column prop="note" label="说明"/>
          <el-table-column prop="created_by" label="保存人" width="120"/>
          <el-table-column prop="created_at" label="时间" width="170"/>
          <el-table-column label="状态" width="90">
            <template #default="{row}"><el-tag v-if="row.active" type="success" size="small">生效中</el-tag></template>
          </el-table-column>
          <el-table-column label="操作" width="110">
            <template #default="{row}">
              <el-button v-if="!row.active" size="small" @click="rollback(row)">回滚到此版</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
      <el-card v-for="cat in categories" :key="cat.category" style="margin-top:12px">
        <h3 style="margin:0 0 4px">
          {{ cat.category }}
          <el-tag v-if="cat.draft" type="warning">草稿待确认·未生效</el-tag>
          <el-tag v-else-if="cat.enabled === false" type="info">未启用</el-tag>
          <el-tag v-else type="success">已启用</el-tag>
          <span v-if="admin && cat.draft" style="margin-left:10px">
            <el-button size="small" type="success" :loading="busyCat===cat.category" @click="confirmDraft(cat)">确认启用</el-button>
            <el-button size="small" type="danger" plain :loading="busyCat===cat.category" @click="rejectDraft(cat)">驳回草稿</el-button>
          </span>
        </h3>
        <div>概念：{{ cat.concept }}</div>
        <div v-if="cat.source" style="color:#b26a00;margin-top:4px">来源：{{ cat.source }}</div>
        <div v-if="cat.keywords?.length" style="margin-top:6px">
          品类识别词：
          <el-tag v-for="k in cat.keywords" :key="k" size="small" style="margin:2px">{{ k }}</el-tag>
        </div>

        <h4>属性</h4>
        <el-table :data="cat.attributes || []" size="small">
          <el-table-column prop="label" label="属性" width="140"/>
          <el-table-column prop="key" label="键" width="150"/>
          <el-table-column prop="type" label="类型" width="100"/>
          <el-table-column label="约束" width="110">
            <template #default="{row}">
              <el-tag :type="row.hard ? 'danger' : 'warning'" size="small">
                {{ row.hard ? '硬约束' : '软约束' }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="权重" width="80">
            <template #default="{row}">{{ row.weight ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="取值/识别词">
            <template #default="{row}">{{ attrValues(row) }}</template>
          </el-table-column>
          <el-table-column prop="note" label="备注"/>
        </el-table>

        <template v-for="d in cat.dicts" :key="d.title">
          <h4>{{ d.title }}</h4>
          <el-table :data="d.rows" size="small">
            <el-table-column label="取值" width="180">
              <template #default="{row}">{{ row.value || '（默认）' }}</template>
            </el-table-column>
            <el-table-column label="识别词">
              <template #default="{row}">{{ (row.keywords || []).join('、') || '—' }}</template>
            </el-table-column>
            <el-table-column label="默认" width="80">
              <template #default="{row}">{{ (row.default ?? row.isDefault) ? '是' : '' }}</template>
            </el-table-column>
          </el-table>
        </template>

        <div v-if="cat.extra?.length" style="margin-top:8px;color:#555">
          <div v-for="e in cat.extra" :key="e">{{ e }}</div>
        </div>

        <h4>关系</h4>
        <ul>
          <li v-for="(r,i) in cat.relations || []" :key="i">
            {{ r.from }} —{{ r.rel }}→ {{ r.to }}<span v-if="r.note">（{{ r.note }}）</span>
          </li>
        </ul>
        <h4>规则</h4>
        <ol>
          <li v-for="(r,i) in cat.rules || []" :key="i">{{ r }}</li>
        </ol>
      </el-card>
    </template>
  </div>
</template>
<script setup>
import { ref, computed, onMounted } from 'vue'
import { request, currentUser, isAdmin } from '../api'
import { ElMessage, ElMessageBox } from 'element-plus'
const onto = ref(null), loading = ref(true), error = ref('')
const admin = ref(false), editing = ref(false), draft = ref(null), kw = ref({})
const note = ref(''), saving = ref(false), editErrors = ref([]), editOk = ref(''), versions = ref([])
const showAdd = ref(false), adding = ref(false), busyCat = ref('')
const opt = ref(null), optError = ref(''), optRunning = ref(false), optBusy = ref(0)
const newCat = ref({ category: '', concept: '', keywords: '', enabled: true,
  attributes: [{ label: '规格型号', key: 'model', type: 'enum', hard: true, weight: 0.3, detail: '' }] })
const bridgeDicts = [
  { key: 'materials', title: '材质词典' },
  { key: 'finishes', title: '表面处理词典' },
  { key: 'types', title: '类型词典' },
]
async function loadOptimize() {
  try { opt.value = await request('GET', '/api/pm/kb/optimize'); optError.value = '' }
  catch (e) { optError.value = '自主优化数据加载失败：' + (e.message || e) }
}
async function runOptimize() {
  optRunning.value = true
  try {
    const r = await request('POST', '/api/pm/kb/optimize/run')
    ElMessage.success(`自主优化完成：新信号 ${r.signalsAdded}，提案 ${r.proposalsCreated}，自动生效 ${r.autoApplied}，待确认 ${r.pending}`)
    await load(); await loadOptimize()
  } catch (e) { ElMessage.error('自主优化失败：' + (e.message || e)) }
  finally { optRunning.value = false }
}
async function optAction(row, action) {
  const label = { confirm: '确认生效', reject: '驳回', rollback: '回滚' }[action]
  await ElMessageBox.confirm(`${label}提案「${row.alias_word}→${row.target_word}」？`, '自主优化提案')
  optBusy.value = row.id
  try {
    await request('POST', `/api/pm/kb/optimize/proposals/${row.id}/${action}`)
    ElMessage.success(`提案已${label}`)
    await load(); await loadOptimize()
  } catch (e) { ElMessage.error(label + '失败：' + (e.message || e)) }
  finally { optBusy.value = 0 }
}
async function load() {
  onto.value = await request('GET', '/api/pm/kb/ontology')
  loadOptimize()
  if (admin.value) {
    try { versions.value = await request('GET', '/api/pm/kb/ontology/versions') }
    catch (e) { versions.value = [] }
  }
}
onMounted(async () => {
  try {
    admin.value = isAdmin(await currentUser().catch(() => null))
    await load()
  } catch (e) { error.value = '本体接口加载失败：' + (e.message || e) }
  finally { loading.value = false }
})
const join = a => (a || []).join(',')
const split = s => (s || '').split(/[,，、]/).map(x => x.trim()).filter(Boolean)
function startEdit() {
  draft.value = JSON.parse(JSON.stringify(onto.value))
  const d = draft.value, k = {}
  k.bridgeClassify = join(d.bridge.classifyKeywords)
  k.lampClassify = join(d.lamp.categoryKeywords)
  for (const { key } of bridgeDicts)
    d.bridge[key].forEach((row, i) => k['b_' + key + '_' + i] = join(row.keywords))
  Object.entries(d.bridge.typeMap || {}).forEach(([key, v]) => k['tm_' + key] = join(v))
  d.lamp.families.forEach((row, i) => k['fam_' + i] = join(row.keywords))
  k.exclusions = join(d.lamp.exclusions)
  k.emergency = join(d.lamp.emergencyKeywords)
  k.explosion = join(d.lamp.explosionKeywords)
  k.sensing = join(d.lamp.sensingKeywords)
  ;(d.genericCategories || []).forEach((g, i) => k['gen_' + i] = join(g.classifyKeywords))
  kw.value = k; editErrors.value = []; editOk.value = ''; editing.value = true
}
function collect() {
  const d = draft.value, k = kw.value
  d.bridge.classifyKeywords = split(k.bridgeClassify)
  d.lamp.categoryKeywords = split(k.lampClassify)
  for (const { key } of bridgeDicts)
    d.bridge[key].forEach((row, i) => row.keywords = split(k['b_' + key + '_' + i]))
  Object.keys(d.bridge.typeMap || {}).forEach(key => d.bridge.typeMap[key] = split(k['tm_' + key]))
  d.lamp.families.forEach((row, i) => row.keywords = split(k['fam_' + i]))
  d.lamp.exclusions = split(k.exclusions)
  d.lamp.emergencyKeywords = split(k.emergency)
  d.lamp.explosionKeywords = split(k.explosion)
  d.lamp.sensingKeywords = split(k.sensing)
  ;(d.genericCategories || []).forEach((g, i) => g.classifyKeywords = split(k['gen_' + i]))
  return d
}
async function validateDraft() {
  editOk.value = ''
  const r = await request('POST', '/api/pm/kb/ontology/validate', { config: collect() })
  editErrors.value = r.errors || []
  if (r.valid) editOk.value = '校验通过，可保存'
  return r.valid
}
async function saveDraft() {
  if (!await validateDraft()) return
  saving.value = true
  try {
    const r = await request('PUT', '/api/pm/kb/ontology', { config: collect(), note: note.value })
    editing.value = false; await load()
    ElMessage.success('本体已保存并热生效，版本 ' + r.version)
  } catch (e) { editErrors.value = [e.message || String(e)] }
  finally { saving.value = false }
}
async function rollback(row) {
  await ElMessageBox.confirm(`回滚到版本 ${row.version_label}？将生成新版本并热生效。`, '本体回滚')
  const r = await request('POST', `/api/pm/kb/ontology/versions/${row.id}/rollback`)
  await load()
  ElMessage.success('已回滚，新版本 ' + r.version)
}

async function addCategory() {
  const c = newCat.value
  if (!c.category.trim()) return ElMessage.error('品类名称不能为空')
  if (!split(c.keywords).length) return ElMessage.error('识别词不能为空')
  const attrs = []
  for (const a of c.attributes) {
    if (!a.label.trim() || !a.key.trim()) return ElMessage.error('属性名称/键不能为空')
    const attr = { key: a.key.trim(), label: a.label.trim(), type: a.type, hard: a.hard,
      weight: a.weight, note: '人工新增', pattern: null, keywords: null, values: null }
    if (a.type === 'enum') {
      attr.values = {}
      for (const line of (a.detail || '').split(/\n|；|;/).map(x => x.trim()).filter(Boolean)) {
        const [v, ks] = line.split('=')
        attr.values[v.trim()] = ks ? split(ks) : [v.trim()]
      }
      if (!Object.keys(attr.values).length) return ElMessage.error(`属性「${a.label}」枚举取值不能为空`)
    } else if (a.type === 'bool') {
      attr.keywords = split(a.detail)
      if (!attr.keywords.length) return ElMessage.error(`属性「${a.label}」识别词不能为空`)
    } else {
      attr.pattern = (a.detail || '').trim()
      if (!attr.pattern) return ElMessage.error(`属性「${a.label}」数值正则不能为空`)
    }
    attrs.push(attr)
  }
  adding.value = true
  try {
    const r = await request('POST', '/api/pm/kb/ontology/categories', {
      category: c.category.trim(), concept: c.concept.trim(), enabled: c.enabled,
      classifyKeywords: split(c.keywords), attributes: attrs, relations: [], rules: [],
      draft: false, source: null })
    ElMessage.success(`品类「${r.category}」已新增${r.enabled ? '并启用' : '（未启用）'}，版本 ${r.version}`)
    showAdd.value = false
    newCat.value = { category: '', concept: '', keywords: '', enabled: true,
      attributes: [{ label: '规格型号', key: 'model', type: 'enum', hard: true, weight: 0.3, detail: '' }] }
    await load()
  } catch (e) { ElMessage.error('新增品类失败：' + (e.message || e)) }
  finally { adding.value = false }
}
async function confirmDraft(cat) {
  await ElMessageBox.confirm(`确认启用草稿品类「${cat.category}」？启用后参与分类/匹配，价格仍只来自知识库已入库行。`, '确认本体草稿')
  busyCat.value = cat.category
  try {
    const r = await request('POST', `/api/pm/kb/ontology/categories/${encodeURIComponent(cat.category)}/confirm`)
    ElMessage.success(`品类「${r.category}」已确认启用，版本 ${r.version}`)
    await load()
  } catch (e) { ElMessage.error('确认失败：' + (e.message || e)) }
  finally { busyCat.value = '' }
}
async function rejectDraft(cat) {
  await ElMessageBox.confirm(`驳回并删除草稿品类「${cat.category}」？正式品类不受影响。`, '驳回本体草稿')
  busyCat.value = cat.category
  try {
    await request('POST', `/api/pm/kb/ontology/categories/${encodeURIComponent(cat.category)}/reject`)
    ElMessage.success(`草稿「${cat.category}」已驳回`)
    await load()
  } catch (e) { ElMessage.error('驳回失败：' + (e.message || e)) }
  finally { busyCat.value = '' }
}
function attrValues(a) {
  if (a.values) return Object.entries(a.values)
    .map(([v, ks]) => `${v}（${(ks || []).join('、')}）`).join('；')
  if (a.keywords?.length) return a.keywords.join('、')
  if (a.pattern) return '正则 ' + a.pattern
  return '—'
}
const categories = computed(() => {
  if (!onto.value) return []
  const { bridge: b, lamp: l, genericCategories: g } = onto.value
  const list = []
  if (b) list.push({ ...b, keywords: b.classifyKeywords,
    dicts: [
      { title: '材质词典', rows: b.materials || [] },
      { title: '表面处理词典', rows: b.finishes || [] },
      { title: '类型词典', rows: b.types || [] },
    ],
    extra: [
      `类型映射（疑似需人工确认）：${Object.entries(b.typeMap || {})
        .map(([k, v]) => `${k}→${v.join('/')}`).join('；')}`,
      `置信：精确 ${b.confidenceExact} / 映射疑似 ${b.confidenceMapped}`,
      `盖板：仅盖板词 ${(b.coverOnlyKeywords || []).join('、')}，含盖板词 ${(b.withCoverKeywords || []).join('、')}`,
    ] })
  if (l) list.push({ ...l, keywords: l.categoryKeywords,
    dicts: [{ title: '灯具族词典（按序判定）', rows: l.families || [] }],
    extra: [
      `非灯具排除词：${(l.exclusions || []).join('、')}`,
      `排除例外：${(l.exclusionExceptions || []).join('、')}`,
      `应急词：${(l.emergencyKeywords || []).join('、')}；防爆词：${(l.explosionKeywords || []).join('、')}；感应词：${(l.sensingKeywords || []).join('、')}`,
      `泛称修正：直管 ${(l.correctionTubeKeywords || []).join('、')} / 防水 ${(l.correctionWaterproofKeywords || []).join('、')} / 吸顶 ${(l.correctionCeilingKeywords || []).join('、')}`,
      `候选上限 ${l.maxCandidates}，功率上限 ${l.maxPowerW}W，泛族「${l.genericFamily}」须功率精确`,
      `置信权重：${Object.entries(l.weights || {}).map(([k, v]) => `${k}=${v}`).join('，')}`,
    ] })
  for (const c of g || []) list.push({ ...c, keywords: c.classifyKeywords, dicts: [], extra: [] })
  return list
})
</script>

<style scoped>
.onto-head-card :deep(.el-card__body){padding:12px 16px}
.onto-head{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.onto-meta{display:flex;align-items:baseline;gap:10px;min-width:0;flex:1 1 320px}
.onto-version{white-space:nowrap;font-size:13px;color:#61666b}
.onto-version b{color:#0f1115;font-size:14px}
.onto-desc{color:#81858c;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.onto-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-left:auto}
.onto-actions :deep(.el-button){height:30px;padding:0 14px;margin:0;font-size:13px;border-radius:8px}
.onto-note{width:180px}
.onto-readonly{color:#9aa4b2;font-size:12.5px;white-space:nowrap}
@media (max-width:720px){.onto-actions{margin-left:0}.onto-desc{white-space:normal}}
</style>
