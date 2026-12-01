import { test, expect, type Page } from '@playwright/test'
import { mockWorkbench, patchTask, PROXY } from './workbench-fixture'
import type { AccountUser } from '../src/lib/auth'

const alice: AccountUser = { id: 'alice-id', username: 'alice', display_name: 'Alice', role: 'user', active: true, must_change_password: false, key_id: 'alice-key-id', created_at: '2026-09-28T00:00:00Z', allowed_roots: [] }
const bob: AccountUser = { ...alice, id: 'bob-id', username: 'bob', display_name: 'Bob', key_id: 'bob-key-id' }
const admin: AccountUser = { ...alice, id: 'admin-id', username: 'admin', display_name: 'Admin', role: 'admin', key_id: 'admin-key-id' }
const password = 'a-long-test-password'
test.use({ reducedMotion: 'reduce' })
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }) })

async function authFixture(page: Page, baseURL: string | undefined, initial: AccountUser | null = null) {
  const a = patchTask({filename: 'alice-private.png'})
  const b = patchTask({id: 'bob-task', filename: 'bob-private.png', artifacts: {original_url: '/result/bob-task/original.png'}})
  const base = await mockWorkbench(page, baseURL, [a, b])
  let current = initial
  let users = [admin, alice, bob]
  const calls: {path: string; method: string; headers: Record<string, string>; body: any}[] = []
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname.slice(PROXY.length)
    const method = req.method()
    const body = req.postData() ? JSON.parse(req.postData()!) : null
    calls.push({path, method, headers: req.headers(), body})
    const json = (data: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(data)})
    const session = () => ({user: current, csrf_token: current ? `csrf-${current.id}` : null})
    if (path === 'api/auth/session') return json(session())
    if (path === 'api/auth/login') { current = users.find(user => user.username === body.username) || null; return current ? json(session()) : json({error:'Invalid username or password'}, 401) }
    if (path === 'api/auth/logout' || path === 'api/auth/password') { current = null; return json(session()) }
    if (path === 'api/tasks') return json({tasks: current?.id === alice.id ? [a] : current?.id === bob.id ? [b] : []})
    if (path === 'api/admin/users' && method === 'GET') return json({users})
    if (path === 'api/admin/users' && method === 'POST') { const user = {...alice, ...body, id: 'new-user', key_id: 'new-user-key', must_change_password: true}; users.push(user); return json({user}, 201) }
    if (path.startsWith('api/admin/users/')) { const id = path.split('/')[3]; const user = {...users.find(user => user.id === id)!, ...(path.endsWith('/password') ? {must_change_password: true} : body)}; users = users.map(item => item.id === id ? user : item); return json({user}) }
    return route.fallback()
  })
  return { ...base, calls, setUsers: (next: AccountUser[]) => { users = next } }
}
async function signIn(page: Page, username = 'alice') {
  await page.getByLabel('用户名', {exact:true}).fill(username)
  await page.getByLabel('密码', {exact:true}).fill(password)
  await page.getByRole('button', {name:'进入个人工作台'}).click()
}
async function noOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
}

test('public pages do not fetch private tasks and workspace retains destination through login', async ({page, baseURL}) => {
  const fixture = await authFixture(page, baseURL)
  await page.goto(`${PROXY}#/method`)
  await expect(page.locator('.method-page')).toBeVisible()
  expect(fixture.calls.some(call => call.path === 'api/tasks')).toBe(false)
  expect(fixture.requests.some(call => call.path.includes('/result/'))).toBe(false)
  await page.goto(`${PROXY}#/wsi`)
  await expect(page).toHaveURL(/#\/login\?next=wsi$/)
  await expect(page.locator('.workbench')).toHaveCount(0)
  await signIn(page)
  await expect(page).toHaveURL(/#\/wsi$/)
  await expect(page.getByRole('tab', {name:'WSI 任务',exact:true})).toHaveAttribute('aria-selected','true')
  const login = fixture.calls.find(call => call.path === 'api/auth/login')!
  expect(login.headers['x-histocodec-request']).toBe('1')
  expect(fixture.calls.some(call => call.path === 'api/tasks')).toBe(true)
  fixture.assertClean()
})

test('password change is mandatory before task polling and logs out for a fresh sign-in', async ({page, baseURL}) => {
  const fixture = await authFixture(page, baseURL, {...alice, must_change_password:true})
  await page.goto(`${PROXY}#/patch`)
  await expect(page).toHaveURL(/#\/account$/)
  await expect(page.getByText('首次登录或密码重置后，请先设置自己的密码。更新后重新登录，即可进入工作台。')).toBeVisible()
  expect(fixture.calls.some(call => call.path === 'api/tasks')).toBe(false)
  await page.getByLabel('当前密码', {exact:true}).fill(password)
  await page.getByLabel('新密码', {exact:true}).fill('my-new-secret-password')
  await page.getByLabel('确认新密码', {exact:true}).fill('my-new-secret-password')
  await page.getByRole('button', {name:'保存新密码'}).click()
  await expect(page).toHaveURL(/#\/login\?changed=1$/)
  await expect(page.getByText('密码已更新，请使用新密码重新登录。')).toBeVisible()
  const mutation = fixture.calls.find(call => call.path === 'api/auth/password')!
  expect(mutation.headers['x-csrf-token']).toBe(`csrf-${alice.id}`)
  expect(mutation.headers['x-histocodec-request']).toBe('1')
  fixture.assertClean()
})

test('sign-out clears private tasks, image dialogs and account-specific selections before another login', async ({page, baseURL}) => {
  const fixture = await authFixture(page, baseURL, alice)
  await page.goto(`${PROXY}#/patch`)
  await expect(page.locator('.experiment-title h2')).toHaveText('alice-private.png')
  await page.getByRole('button', {name:'放大 原始图像',exact:true}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', {name:'账户菜单'}).click()
  await page.getByRole('button', {name:'退出登录',exact:true}).click()
  await expect(page.locator('.login-page')).toBeVisible()
  await expect(page.locator('.workbench')).toHaveCount(0)
  await expect(page.locator('img[src*="/result/"]')).toHaveCount(0)
  await signIn(page, 'bob')
  await expect(page.locator('.experiment-title h2')).toHaveText('bob-private.png')
  await expect(page.locator('.task-list')).not.toContainText('alice-private.png')
  const selection = await page.evaluate(() => ({a: localStorage.getItem('histocodec.selection.v3.alice-id'), b: localStorage.getItem('histocodec.selection.v3.bob-id')}))
  expect(selection.a).toContain('aaaaaaaaaaaaaaaaaaaaaaaa')
  expect(selection.b).toContain('bob-task')
  expect(fixture.calls.find(call => call.path === 'api/auth/logout')!.headers['x-csrf-token']).toBe(`csrf-${alice.id}`)
  fixture.assertClean()
})

test('a stale session response cannot restore the previous account after a new login', async ({page, baseURL}) => {
  const fixture = await authFixture(page, baseURL, alice)
  await page.goto(`${PROXY}#/patch`)
  await expect(page.locator('.experiment-title h2')).toHaveText('alice-private.png')
  let release!: () => void
  let received!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const requested = new Promise<void>(resolve => { received = resolve })
  await page.route('**/api/auth/session', async route => {
    received()
    await pending
    await route.fulfill({contentType:'application/json',body:JSON.stringify({user:alice,csrf_token:'csrf-alice-id'})})
  })
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', {key:'histocodec.auth.change',newValue:'another-tab'})))
  await requested
  await expect(page.locator('.login-page')).toBeVisible()
  await signIn(page, 'bob')
  await expect(page.locator('.experiment-title h2')).toHaveText('bob-private.png')
  release()
  await page.unroute('**/api/auth/session')
  await expect(page.locator('.site-account-trigger')).toContainText('Bob')
  await expect(page.locator('.task-list')).not.toContainText('alice-private.png')
  fixture.assertClean()
})

test('admin creates accounts and confirms deactivation and password resets', async ({page, baseURL}) => {
  const fixture = await authFixture(page, baseURL, admin)
  await page.goto(`${PROXY}#/admin`)
  await expect(page.getByRole('heading', {name:'账户与访问管理'})).toBeVisible()
  await page.getByRole('button', {name:'创建账户',exact:true}).first().click()
  await page.getByLabel('用户名',{exact:true}).fill('carol')
  await page.getByLabel('显示名称').fill('Carol')
  await page.getByLabel('初始临时密码').fill(password)
  await page.getByLabel('允许访问的 WSI 数据目录').fill('/research/carol\n/research/shared-source')
  await page.locator('.account-form').getByRole('button', {name:'创建账户',exact:true}).click()
  await expect(page.locator('.admin-editor').getByRole('status')).toContainText('账户已创建')
  const create = fixture.calls.find(call => call.path === 'api/admin/users' && call.method === 'POST')!
  expect(create.headers['x-csrf-token']).toBe(`csrf-${admin.id}`)
  expect(create.body.allowed_roots).toEqual(['/research/carol', '/research/shared-source'])
  expect(create.body.role).toBe('user')
  await page.getByRole('button',{name:'停用账户',exact:true}).click()
  expect(fixture.calls.filter(call => call.path === 'api/admin/users/new-user')).toHaveLength(0)
  await page.getByRole('button',{name:'取消',exact:true}).click()
  await page.getByRole('button',{name:'停用账户',exact:true}).click()
  await page.getByRole('button',{name:'确认操作',exact:true}).click()
  await expect(page.getByRole('button',{name:'启用账户',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'重置密码',exact:true}).click()
  await page.getByLabel('新的临时密码').fill('temporary-password-2026')
  await page.getByRole('button',{name:'确认操作',exact:true}).click()
  await expect(page.locator('.admin-editor').getByRole('status')).toContainText('临时密码已重置')
  fixture.assertClean()
})

test('ordinary users have no admin actions or user directory requests', async ({page, baseURL}) => {
  const fixture = await authFixture(page, baseURL, alice)
  await page.goto(`${PROXY}#/admin`)
  await expect(page.getByRole('alert')).toContainText('此页面仅管理员可访问')
  expect(fixture.calls.some(call => call.path.startsWith('api/admin'))).toBe(false)
  await page.getByRole('button',{name:'账户菜单'}).click()
  await expect(page.getByRole('link',{name:'管理中心',exact:true})).toHaveCount(0)
  fixture.assertClean()
})

for (const width of [360, 768, 1440]) {
  test(`account screens fit ${width}px and English language setting`, async ({page, baseURL}) => {
    await page.setViewportSize({width,height:1100})
    const fixture = await authFixture(page, baseURL)
    await page.goto(`${PROXY}#/login`)
    await page.getByRole('button',{name:'Switch to English',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Sign in to HistoCodec'})).toBeVisible()
    await noOverflow(page)
    await page.getByLabel('Username',{exact:true}).fill('admin')
    await page.getByLabel('Password',{exact:true}).fill(password)
    await page.getByRole('button',{name:'Enter your workspace'}).click()
    await expect(page).toHaveURL(/#\/patch$/)
    await expect(page.locator('.workbench')).toBeVisible()
    for (const route of ['account','admin']) {
      await page.goto(`${PROXY}#/${route}`)
      await expect(page.locator('.account-page')).toBeVisible()
      await noOverflow(page)
      expect(await page.locator('main').innerText()).not.toMatch(/\p{Script=Han}/u)
    }
    await page.getByRole('button',{name:'Create account',exact:true}).first().click()
    await noOverflow(page)
    if (width === 1440) await page.screenshot({path:'/tmp/histocodec-admin-review.png',fullPage:true,animations:'disabled'})
    fixture.assertClean()
  })
}

test('protected task reports encrypted storage and independent feature origin', async ({page, baseURL}) => {
  const task = patchTask()
  task.protection = {version:13,status:'protected',key_id:'test-key-id',feature_source:'moe_precompact'}
  task.metrics.protected_payload_bytes = 160000
  task.artifacts.protected_url = `${task.url_root}/protected.zip`
  const fixture = await mockWorkbench(page, baseURL, [task])
  await page.goto(`${PROXY}#/patch`)
  await expect(page.locator('.task-protection')).toHaveText('V13 密钥保护')
  await expect(page.locator('.rp-storage-summary')).toContainText('60')
  await expect(page.locator('.rp-panel')).toContainText('V13 R2 解锁的独立 MoE 特征')
  await expect(page.getByRole('button',{name:'放大 Base 预览',exact:true})).toBeVisible()
  await page.getByRole('tab',{name:/^文件/}).click()
  await expect(page.getByRole('link',{name:/V13 加密数据包/})).toHaveAttribute('href', `${PROXY}result/${task.id}/protected.zip`)
  await expect(page.locator('a[href$="latent.bin"]')).toHaveCount(0)
  fixture.assertClean()
})
