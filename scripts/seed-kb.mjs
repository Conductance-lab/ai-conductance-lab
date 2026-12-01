import { mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public', 'kb')
const SHARD_SIZE = 250
const readJson = (file) => JSON.parse(readFileSync(join(ROOT, 'data', file), 'utf8'))
const discDoc = readJson('disciplines.json')
const coursesRaw = readJson('courses.json').courses
const nodesRaw = readJson('nodes.json')
const edgesDoc = readJson('edges.json')
const edgesRaw = edgesDoc.edges ?? edgesDoc
const siteSrc = readJson('site-kb.json')
const SUBJECTS = discDoc.subjects
const GROUPS = discDoc.groups
const subjById = new Map(SUBJECTS.map((subject) => [subject.id, subject]))
const courseById = new Map(coursesRaw.map((course) => [course.id, course]))
const nodeById = new Map(nodesRaw.map((node) => [node.id, node]))
const pre = new Map()
const next = new Map()
const rel = new Map()
const push = (map, key, value) => {
  if (!map.has(key)) map.set(key, [])
  map.get(key).push(value)
}

for (const edge of edgesRaw) {
  if (edge.type === 'prereq') {
    push(next, edge.from, edge.to)
    push(pre, edge.to, edge.from)
  } else {
    push(rel, edge.from, edge.to)
    push(rel, edge.to, edge.from)
  }
}

const courseNodes = new Map(coursesRaw.map((course) => [course.id, []]))
for (const node of nodesRaw) for (const courseId of node.courses ?? []) courseNodes.get(courseId)?.push(node.id)
const nodeShard = Object.fromEntries(nodesRaw.map((node, i) => [node.id, Math.floor(i / SHARD_SIZE)]))
const nodeBrief = (id) => ({ id, name: nodeById.get(id)?.name ?? id })
const subjBrief = (id) => ({ id, name: subjById.get(id)?.name ?? id })
const apiLink = (kind, id) => `/api/kb?kind=${kind}&id=${encodeURIComponent(id)}`

function outlineOf(courseId) {
  const ids = courseNodes.get(courseId) ?? []
  const set = new Set(ids)
  const depth = new Map(ids.map((id) => [id, 0]))
  for (let round = 0; round < ids.length; round++) {
    let changed = false
    for (const id of ids) {
      for (const prerequisite of pre.get(id) ?? []) {
        if (!set.has(prerequisite)) continue
        if (depth.get(id) < depth.get(prerequisite) + 1) {
          depth.set(id, depth.get(prerequisite) + 1)
          changed = true
        }
      }
    }
    if (!changed) break
  }
  const byDepth = new Map()
  for (const id of ids) {
    const value = depth.get(id) ?? 0
    if (!byDepth.has(value)) byDepth.set(value, [])
    byDepth.get(value).push(id)
  }
  return [...byDepth.keys()].sort((a, b) => a - b).map((value) => ({
    stage: value === 0 ? '起点 · 无课内先修' : `第 ${value + 1} 段 · 先修 ${value} 层`,
    nodes: byDepth.get(value).map((id) => ({ id, name: nodeById.get(id)?.name ?? id })),
  }))
}

await rm(OUT, { recursive: true, force: true })
for (const type of ['disc', 'course', 'node']) await mkdir(join(OUT, type), { recursive: true })
const write = async (path, data) => {
  const serialized = JSON.stringify(data)
  await writeFile(join(OUT, path), serialized, 'utf8')
  return serialized.length
}

let bytes = 0
const shardCount = Math.ceil(nodesRaw.length / SHARD_SIZE)
for (let shard = 0; shard < shardCount; shard++) {
  const nodes = nodesRaw.slice(shard * SHARD_SIZE, (shard + 1) * SHARD_SIZE).map((node) => ({
    id: node.id,
    name: node.name,
    nameEn: node.nameEn,
    desc: node.desc ?? '',
    disciplines: (node.disciplines ?? []).map(subjBrief),
    courses: (node.courses ?? []).map((id) => ({ id, name: courseById.get(id)?.name ?? id })),
    tags: node.tags ?? [],
    pre: (pre.get(node.id) ?? []).map(nodeBrief),
    next: (next.get(node.id) ?? []).map(nodeBrief),
    rel: (rel.get(node.id) ?? []).map(nodeBrief),
  }))
  bytes += await write(`node/${shard}.json`, nodes)
}

for (const subject of SUBJECTS) {
  const courses = coursesRaw.filter((course) => (course.disciplines ?? []).includes(subject.id))
  const nodeCount = nodesRaw.filter((node) => (node.disciplines ?? []).includes(subject.id)).length
  bytes += await write(`disc/${subject.id}.json`, {
    kind: 'disc',
    id: subject.id,
    name: subject.name,
    nameEn: subject.nameEn ?? '',
    group: GROUPS.find((group) => group.code === subject.group)?.name ?? subject.group,
    desc: subject.desc ?? '',
    counts: { courses: courses.length, nodes: nodeCount },
    courses: courses.map((course) => ({
      id: course.id,
      name: course.name,
      stage: course.stage,
      nodes: (courseNodes.get(course.id) ?? []).length,
      link: apiLink('course', course.id),
    })),
    links: { self: apiLink('disc', subject.id), index: '/api/kb' },
  })
}

for (const course of coursesRaw) {
  const ids = courseNodes.get(course.id) ?? []
  const idSet = new Set(ids)
  bytes += await write(`course/${course.id}.json`, {
    kind: 'course',
    id: course.id,
    name: course.name,
    nameEn: course.nameEn,
    stage: course.stage,
    desc: course.desc ?? '',
    disciplines: (course.disciplines ?? []).map(subjBrief),
    prereqCourses: (course.prereqCourses ?? []).map((id) => ({ id, name: courseById.get(id)?.name ?? id })),
    counts: { nodes: ids.length },
    outline: outlineOf(course.id),
    nodes: ids.map((id) => {
      const node = nodeById.get(id)
      return {
        id,
        name: node?.name ?? id,
        nameEn: node?.nameEn ?? '',
        desc: node?.desc ?? '',
        pre: (pre.get(id) ?? []).filter((value) => idSet.has(value)).map(nodeBrief),
        next: (next.get(id) ?? []).filter((value) => idSet.has(value)).map(nodeBrief),
      }
    }),
    links: {
      self: apiLink('course', course.id),
      index: '/api/kb',
      disc: (course.disciplines ?? []).map((id) => apiLink('disc', id)),
      nodes: ids.map((id) => apiLink('node', id)),
    },
  })
}

const counts = { groups: GROUPS.length, disciplines: SUBJECTS.length, courses: coursesRaw.length, nodes: nodesRaw.length }
const index = {
  kind: 'index',
  schema: 'conductance-lab-kb/1',
  site: '电导实验室知识库',
  about:
    '电导实验室建设的开放多领域知识图谱：学科 → 课程 → 知识点三层，以先修/延伸/关联呈现知识脉络，覆盖完整的 12 个学科门类。' +
    '目前从电子信息领域起步，优先整理相关课程与知识点，后续逐步补充其他学科内容。访问 https://ai.conductance-lab.xyz/api/kb，按 links 逐层读取已收录的知识。',
  counts,
  files: {
    index: '/api/kb',
    about: '/api/kb?kind=site',
    search: '/api/kb?q=<关键词>',
    disc: '/api/kb?kind=disc&id=<学科代码>',
    course: '/api/kb?kind=course&id=<课程id>',
    node: '/api/kb?kind=node&id=<知识点id>',
    nodeShard: '/api/kb?kind=node-shard&id=<分片号>',
    stats: '/api/kb?stats=1',
  },
  staticFiles: {
    index: '/kb/index.json',
    about: '/kb/site.json',
    search: '/kb/search.json',
    disc: '/kb/disc/<学科代码>.json',
    course: '/kb/course/<课程id>.json',
    nodeShard: '/kb/node/<分片号>.json',
  },
  groups: GROUPS.map((group) => ({
    code: group.code,
    name: group.name,
    disciplines: SUBJECTS.filter((subject) => subject.group === group.code).map((subject) => ({
      ...subjBrief(subject.id),
      link: apiLink('disc', subject.id),
    })),
  })),
  courses: coursesRaw.map((course) => ({
    id: course.id,
    name: course.name,
    stage: course.stage,
    disciplines: (course.disciplines ?? []).map(subjBrief),
    nodes: (courseNodes.get(course.id) ?? []).length,
    link: apiLink('course', course.id),
  })),
  nodeShard,
}
bytes += await write('index.json', index)
bytes += await write('search.json', [
  ...SUBJECTS.map((subject) => [subject.id, subject.name, subject.nameEn ?? '', 'disc', subject.desc ?? '', []]),
  ...coursesRaw.map((course) => [course.id, course.name, course.nameEn ?? '', 'course', course.desc ?? '', course.tags ?? []]),
  ...nodesRaw.map((node) => [node.id, node.name, node.nameEn ?? '', 'node', node.desc ?? '', node.tags ?? []]),
])
bytes += await write('site.json', { ...siteSrc, counts, updated: new Date().toISOString().slice(0, 10) })

console.log(`[kb] 已生成 ${SUBJECTS.length} 个学科、${coursesRaw.length} 门课程、${shardCount} 个知识点分片（${(bytes / 1024 / 1024).toFixed(2)} MB）。`)
