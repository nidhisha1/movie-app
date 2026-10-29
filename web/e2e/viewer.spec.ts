import fs from 'node:fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const FIXTURE = 'transcripts/mobile-banking.json';
const created: string[] = [];

async function createSession(request: APIRequestContext, speed = 20): Promise<string> {
  const res = await request.post('/api/sessions', { data: { source: { type: 'replay', file: FIXTURE, speed } } });
  expect(res.status()).toBe(201);
  const { id } = await res.json();
  created.push(id);
  return id;
}

test.afterEach(async ({ request }) => {
  for (const id of created.splice(0)) await request.post(`/api/sessions/${id}/stop`).catch(() => undefined);
});

const versionCount = async (page: Page) => {
  const label = (await page.getByTestId('version-label').textContent()) ?? '';
  return Number(/of (\d+)/.exec(label)?.[1] ?? 0);
};

test('start page → live viewer renders and updates without reload', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('fixture').selectOption(FIXTURE);
  await page.getByTestId('speed').selectOption('20');
  await page.getByTestId('start').click();
  await expect(page).toHaveURL(/\/s\/[\w-]{22}$/);

  await expect(page.getByTestId('diagram').locator('svg')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('connection')).toHaveText('Connected');
  await expect(page.getByTestId('state')).toHaveText(/Live|Updating/);

  const first = await page.getByTestId('change-note').textContent();
  await expect(page.getByTestId('change-note')).not.toHaveText(first!, { timeout: 20_000 });
  // The page never reloaded: the SPA is still on the same document.
  expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(1);
});

test('layout has no horizontal scroll and uses large touch targets', async ({ page, request }) => {
  const id = await createSession(request);
  await page.goto(`/s/${id}`);
  await expect(page.getByTestId('diagram').locator('svg')).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await page.getByTestId('transcript-toggle').boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test('version slider shows history without jumping, and returns to live', async ({ page, request }) => {
  const id = await createSession(request, 10);
  await page.goto(`/s/${id}`);
  await expect.poll(() => versionCount(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);

  await page.getByTestId('version-slider').fill('1');
  await expect(page.getByTestId('back-to-live')).toBeVisible();
  await expect(page.getByTestId('version-label')).toContainText('Viewing v1');

  // More versions arrive while we look at history: the view must not jump.
  await expect(page.getByTestId('new-available')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('version-label')).toContainText('Viewing v1');

  await page.getByTestId('back-to-live').click();
  await expect(page.getByTestId('version-label')).toContainText('Live');
  await expect(page.getByTestId('new-available')).toHaveCount(0);
});

test('exports SVG, PNG and Mermaid source with non-empty content', async ({ page, request }) => {
  const id = await createSession(request);
  await page.goto(`/s/${id}`);
  await expect(page.getByTestId('diagram').locator('svg')).toBeVisible({ timeout: 20_000 });

  const grab = async (item: string) => {
    await page.getByTestId('export-toggle').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId(item).click()]);
    const file = await dl.path();
    return { name: dl.suggestedFilename(), data: fs.readFileSync(file!) };
  };

  const svg = await grab('export-svg');
  expect(svg.name).toMatch(/^diagram-[\w-]{6}-v\d+\.svg$/);
  expect(svg.data.toString()).toContain('<svg');

  const png = await grab('export-png');
  expect(png.name).toMatch(/\.png$/);
  expect(png.data.subarray(0, 4).toString('hex')).toBe('89504e47');
  expect(png.data.length).toBeGreaterThan(500);

  const mmd = await grab('export-mmd');
  expect(mmd.name).toMatch(/\.mmd$/);
  expect(mmd.data.toString()).toContain('flowchart');
});

test('transcript panel toggles and shows lines', async ({ page, request }) => {
  const id = await createSession(request);
  await page.goto(`/s/${id}`);
  await expect(page.getByTestId('transcript-body')).toHaveCount(0);
  await page.getByTestId('transcript-toggle').click();
  await expect(page.getByTestId('transcript-body')).toBeVisible();
  await expect(page.getByTestId('transcript-body')).toContainText(':', { timeout: 20_000 });
  await page.getByTestId('transcript-toggle').click();
  await expect(page.getByTestId('transcript-body')).toHaveCount(0);
});

test('shows reconnecting when the stream drops and recovers when it returns', async ({ page, request }) => {
  const id = await createSession(request, 2);
  await page.route('**/events', (route) => route.abort());
  await page.goto(`/s/${id}`);
  await expect(page.getByTestId('connection')).toHaveText('Reconnecting…');
  await page.unroute('**/events');
  await expect(page.getByTestId('connection')).toHaveText('Connected', { timeout: 20_000 });
});

test('renders inside an iframe (Webex embedded app shape)', async ({ page, request, baseURL }) => {
  const id = await createSession(request);
  // Same origin, so CSP frame-ancestors 'self' allows it.
  await page.route(`${baseURL}/__embed`, (route) =>
    route.fulfill({ contentType: 'text/html', body: `<iframe id="f" src="/s/${id}" style="width:100%;height:600px;border:0"></iframe>` }),
  );
  await page.goto('/__embed');
  const frame = page.frameLocator('#f');
  await expect(frame.getByTestId('diagram').locator('svg')).toBeVisible({ timeout: 20_000 });
});

test('degraded state keeps the last diagram visible with a message', async ({ page, request }) => {
  // The fake LLM never fails, so simulate the status event locally by mocking the stream.
  await page.route('**/events', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: [
        'event: snapshot',
        `data: ${JSON.stringify({ status: { state: 'degraded', message: 'Update failed, will retry: rate limited', sourceType: 'replay' }, version: { version: 1, mermaid: 'flowchart LR\n a["App"] --> b["Gateway"]', changeNote: 'Added gateway', createdAt: new Date().toISOString() }, versionCount: 1, transcript: [], tokenUsage: {} })}`,
        '',
        '',
      ].join('\n'),
    }),
  );
  await page.goto('/s/someSessionId1234567890');
  await expect(page.getByTestId('diagram').locator('svg')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('state')).toHaveText('Degraded');
  await expect(page.getByTestId('degraded-message')).toContainText('last good diagram');
  void request;
});

test('the diagram auto-fits inside the viewport until the user moves it', async ({ page, request }) => {
  const id = await createSession(request, 10);
  await page.goto(`/s/${id}`);
  await expect(page.getByTestId('diagram').locator('svg')).toBeVisible({ timeout: 20_000 });
  // Let several versions arrive so the diagram grows past its first size.
  await expect.poll(() => versionCount(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(6);

  const contained = async () => {
    const vp = (await page.locator('.viewport').boundingBox())!;
    const svg = (await page.getByTestId('diagram').locator('svg').boundingBox())!;
    const tol = 2;
    return svg.x >= vp.x - tol && svg.y >= vp.y - tol && svg.x + svg.width <= vp.x + vp.width + tol && svg.y + svg.height <= vp.y + vp.height + tol;
  };
  await expect.poll(contained, { timeout: 10_000 }).toBe(true);

  // After a manual zoom the view is the user's; Fit hands control back.
  await page.getByTestId('diagram').hover();
  await page.mouse.wheel(0, -1200);
  await page.getByTestId('fit').click();
  await expect.poll(contained, { timeout: 10_000 }).toBe(true);
});
