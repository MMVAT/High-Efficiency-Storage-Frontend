import { expect, type Page } from '@playwright/test'
import type { ServiceHealth, Task } from '../src/lib/api'

export const PROXY = '/proxy/8765/'
export const PATCH_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa'
export const WSI_ID = 'bbbbbbbbbbbbbbbbbbbbbbbb'
export const OTHER_WSI_ID = 'cccccccccccccccccccccccc'
// A valid PNG used only as an image-loading fixture, never as a biological result.
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=', 'base64')

export function patchTask(overrides: Partial<Task> = {}): Task {
  const root = `/result/${PATCH_ID}`
  return {
    id: PATCH_ID, kind: 'patch', filename: 'test-patch.png', status: 'completed', stage: 'completed',
    elapsed_seconds: 12, stage_elapsed_seconds: 0, progress: 1, created_at: '2026-09-26T08:00:00Z', url_root: root,
    artifacts: { original_url: `${root}/original.png`, base_url: `${root}/base.png`, base_upsampled_url: `${root}/base_upsampled.png`, latent_url: `${root}/latent_preview.png`, reconstruction_url: `${root}/reconstruction.png`, feature_url: `${root}/feature_preview.png` },
    metrics: { psnr: 33.25, ssim: 0.9381, tissue_psnr: 32.5, original_image_bytes: 400000, base_image_bytes: 14000, latent_bytes: 70000, router: { mean_weights: { expert_0: 0.65, expert_1: 0.35 }, region_weights: 1 } },
    feature: { shape: [1, 1024], dtype: 'float32', mean: 0.014, std: 0.13, l2_norm: 4.18, regions: 16 },
    ...overrides,
  }
}

export function wsiTask(overrides: Partial<Task> = {}): Task {
  const id = overrides.id || WSI_ID
  const root = `/result/${id}`
  return {
    id, kind: 'wsi', slide_id: id === WSI_ID ? 'slide-alpha' : 'slide-beta', manifest: `/research/manifests/${id}.csv`,
    status: 'completed', stage: 'completed', processed: 4, total: 4, progress: 1, elapsed_seconds: 80,
    created_at: id === WSI_ID ? '2026-09-26T08:00:00Z' : '2026-09-26T07:00:00Z', url_root: root, preview_version: 4,
    sample: { index: 4, x: 1024, y: 1024 },
    artifacts: { original_preview_url: `${root}/wsi_original_preview.jpg`, preview_url: `${root}/wsi_preview.jpg`, original_url: `${root}/original.png`, base_url: `${root}/base_upsampled.png`, reconstruction_url: `${root}/reconstruction.png` },
    metrics: { metrics: { psnr: 32.4, ssim: 0.9267, tissue_psnr: 31.8 }, storage: { source_patch_png_bytes: 1400000, base_png_bytes: 44000, latent_pfc1_bytes: 260000, reconstruction_bigtiff_bytes: 9000000 } },
    downstream: { available: true, prediction: 'BRCA_LumA', probabilities: { BRCA_Basal: 0.05, BRCA_Her2: 0.1, BRCA_LumA: 0.65, BRCA_LumB: 0.2 }, patches_used: 3, patches_total: 4, patch_selection: 'evenly_spaced' },
    results: { wsi_url: `${root}/slide.reconstruction.tif`, features_url: `${root}/slide_features.npy`, report_url: `${root}/metrics.json`, downstream_url: `${root}/downstream.json` },
    ...overrides,
  }
}

/** Emulate the IDE's prefix-stripping proxy while serving the actual compiled app. */
export async function mockWorkbench(page: Page, baseURL: string | undefined, initialTasks: Task[] = [], healthOverrides: Partial<ServiceHealth> = {}) {
  const upstream = new URL(baseURL || 'http://127.0.0.1:4173/')
  if (!upstream.pathname.endsWith('/')) upstream.pathname += '/'
  const tasks = new Map(initialTasks.map(task => [task.id, task]))
  const requests: { method: string; path: string; body: string | null }[] = []
  const violations: string[] = []
  const errors: string[] = []
  const pollCounts = new Map<string, number>()
  let queuedPatch = patchTask({ status: 'queued', stage: 'input', elapsed_seconds: 0, progress: 0, artifacts: {}, metrics: undefined, feature: undefined })
  let queuedWsi = wsiTask({ status: 'queued', stage: 'manifest', elapsed_seconds: 0, progress: 0, processed: 0, total: 0, artifacts: {}, metrics: undefined, downstream: undefined, results: null })
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!['http:', 'https:'].includes(url.protocol)) return route.continue()
    if (url.origin !== upstream.origin) { violations.push(`external request: ${url.href}`); return route.abort() }
    const prefixed = url.pathname.startsWith(PROXY)
    if (!prefixed) violations.push(`${request.method()} ${url.pathname}`)
    const relative = prefixed ? url.pathname.slice(PROXY.length) : url.pathname.replace(/^\/+/, '')
    requests.push({ method: request.method(), path: url.pathname + url.search, body: request.postData() })
    const json = (value: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    if (relative === 'api/auth/session') return json({user:{id:'test-researcher',username:'researcher',display_name:'研究账户',role:'user',active:true,must_change_password:false,key_id:'test-key-id',created_at:'2026-09-28T00:00:00Z',allowed_roots:[]},csrf_token:'fixture-csrf-token'})
    if (relative === 'health') return json({
      ok: true,
      schema_version: 1,
      service_status: 'online',
      inference_status: 'ready',
      model_loaded: true,
      architecture_version: 20,
      modules: {
        spatial_proteomics: {
          module: 'spatial_proteomics',
          status: 'reserved',
          available: false,
          inference_ready: false,
          model: null,
          feature_schema: null,
          message: '空间蛋白能力已登记，等待实验平台和模型接入。',
        },
      },
      ...healthOverrides,
    })
    if (relative === 'api/tasks') return json({ tasks: [...tasks.values()] })
    // All API requests are intercepted, including incorrectly unprefixed requests.
    // A regression can never submit GPU work to the upstream server.
    if (relative === 'api/patch' && request.method() === 'POST') { tasks.set(queuedPatch.id, queuedPatch); return json(queuedPatch, 202) }
    if (relative === 'api/wsi' && request.method() === 'POST') { tasks.set(queuedWsi.id, queuedWsi); return json(queuedWsi, 202) }
    if (relative.startsWith('api/')) {
      const id = relative.split('/').pop() || ''
      pollCounts.set(id, (pollCounts.get(id) || 0) + 1)
      return tasks.has(id) ? json(tasks.get(id)) : json({ error: 'Unknown test task' }, 404)
    }
    if (relative.startsWith('result/')) {
      if (/\.(png|jpe?g)$/.test(relative)) return route.fulfill({ contentType: 'image/png', body: PNG })
      return route.fulfill({ contentType: relative.endsWith('.json') ? 'application/json' : 'application/octet-stream', body: '{}', headers: { 'Content-Disposition': `attachment; filename="${relative.split('/').pop()}"` } })
    }
    // HTML, JS and CSS all come from the real production build.
    const response = await route.fetch({ url: new URL(relative + url.search, upstream).href })
    return route.fulfill({ response })
  })
  return {
    requests, violations, errors, pollCounts,
    setTask: (task: Task) => tasks.set(task.id, task),
    setPatchSubmission: (task: Task) => { queuedPatch = task },
    setWsiSubmission: (task: Task) => { queuedWsi = task },
    assertClean: () => { expect(errors, 'browser exceptions').toEqual([]); expect(violations, 'requests must retain the proxy prefix').toEqual([]) },
  }
}

