import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

async function accessible(page: Page) {
  await page.addScriptTag({ path: path.resolve('node_modules/axe-core/axe.min.js') });
  const serious = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: () => Promise<{ violations: { id: string; impact: string; nodes: {target: unknown}[] }[] }> } }).axe;
    const result = await axe.run();
    return result.violations.filter(item => item.impact === 'serious' || item.impact === 'critical');
  });
  expect(serious).toEqual([]);
}

async function capture(page: Page, surface: string, theme: string) {
  if (process.env.ODDS_CAPTURE !== '1') return;
  await mkdir('docs/screens', { recursive: true });
  await page.screenshot({ path: 'docs/screens/' + surface + '-' + theme + '.png', fullPage: true });
}

for (const theme of ['light', 'dark']) {
  test('home · ' + theme, async ({ page }) => {
    await page.goto('/?surface=home&theme=' + theme);
    await expect(page.getByRole('heading', { name: 'Delivery forecasts' })).toBeVisible();
    await accessible(page);
    await capture(page, 'proof', theme);
    const proof = page.getByRole('tab', { name: 'Proof' });
    await proof.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('heading', { name: 'Replay a real deadline' })).toBeVisible();
    await page.getByRole('slider', { name: /Replay date/ }).press('End');
    await expect(page.getByText('Missed', { exact: true }).first()).toBeVisible();
    await accessible(page);
    await capture(page, 'replay', theme);
    await page.getByRole('tab', { name: 'Calibration' }).click();
    await expect(page.getByRole('heading', { name: 'Your calibration' })).toBeVisible();
    await page.getByRole('tab', { name: 'Agents' }).click();
    await expect(page.getByRole('heading', { name: 'Agent track records' })).toBeVisible();
    await expect(page.getByRole('cell', { name: '0 of 1' })).toBeVisible();
    await accessible(page);
  });
  test('issue forecast and reality check · ' + theme, async ({ page }) => {
    await page.goto('/?surface=panel&theme=' + theme);
    await expect(page.getByRole('heading', { name: 'Odds tape' })).toBeVisible();
    await accessible(page);
    await capture(page, 'issue', theme);
    await page.getByRole('slider', { name: 'Chance of shipping on time' }).focus();
    await page.keyboard.press('ArrowLeft');
    await page.getByRole('textbox', { name: 'Reason (optional)' }).fill('Rerun complete.');
    await page.getByRole('button', { name: 'Save forecast' }).click();
    await expect(page.getByText('Forecast saved.')).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Chance of shipping on time' })).toHaveValue('49');
    await page.getByRole('button', { name: 'Hold date' }).click();
    await page.getByRole('textbox', { name: 'Reason', exact: true }).fill('Review after the rollout.');
    await page.getByRole('button', { name: 'Apply change' }).click();
    await expect(page.getByRole('heading', { name: 'Reality check' })).toHaveCount(0);
    await page.locator('summary', { hasText: 'View tape data' }).click();
    await expect(page.getByRole('table', { name: 'Historical forecasts' })).toBeVisible();
  });
  test('board, glance, dashboard and settings · ' + theme, async ({ page }) => {
    await page.goto('/?surface=board&theme=' + theme);
    await expect(page.getByRole('heading', { name: 'Status honesty' })).toBeVisible();
    await accessible(page);
    await capture(page, 'board', theme);
    await page.getByRole('textbox', { name: 'Find work' }).fill('wrong title');
    await expect(page.getByRole('heading', { name: 'No matching work' })).toBeVisible();
    await page.goto('/?surface=board&state=resolved&theme=' + theme);
    await expect(page.getByRole('heading', { name: 'No matching work' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Show' }).selectOption('Settled');
    await expect(page.getByRole('columnheader', { name: 'Outcome' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'On time' })).toBeVisible();
    await accessible(page);
    await page.goto('/?surface=context&theme=' + theme);
    await expect(page.getByText(/% on-time odds/)).toBeVisible();
    await accessible(page);
    await capture(page, 'context', theme);
    await page.goto('/?surface=widget&theme=' + theme);
    await expect(page.getByRole('heading', { name: 'Delivery risk' })).toBeVisible();
    await accessible(page);
    await capture(page, 'widget', theme);
    await page.goto('/?surface=admin&theme=' + theme);
    await expect(page.getByRole('heading', { name: 'Odds settings' })).toBeVisible();
    await accessible(page);
    await capture(page, 'admin', theme);
    await page.getByRole('button', { name: 'Load demo project' }).click();
    await expect(page.getByText('Open ODDSDEMO in Jira and select Odds board.')).toBeVisible();
  });
  test('loading, empty, access, retry and resolved states · ' + theme, async ({ page }) => {
    await page.goto('/?surface=panel&state=loading&theme=' + theme);
    await expect(page.getByRole('status')).toContainText('Loading Odds');
    for (const [state, fragment] of [
      ['empty', 'No dated work here yet'], ['forbidden', 'Access required'],
      ['error', 'Could not load Odds'], ['resolved', 'On time'],
    ]) {
      await page.goto('/?surface=panel&state=' + state + '&theme=' + theme);
      await expect(page.getByText(fragment, { exact: true }).first()).toBeVisible();
      if (state === 'error') await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
      await accessible(page);
    }
  });
}

test('the browser and Node agree on ledger reduction', async ({ page }) => {
  const { publicView } = await import('@odds/engine');
  const events: import('@odds/engine').LedgerEvent[] = [
    { type: 'FORECAST', at: 2, seq: 1, kind: 'math', p: .66, forecasterId: 'math' },
    { type: 'FORECAST', at: 3, seq: 2, kind: 'human', p: .2, forecasterId: 'one' },
    { type: 'FORECAST', at: 4, seq: 3, kind: 'human', p: .77, forecasterId: 'two' },
    { type: 'FORECAST', at: 5, seq: 4, kind: 'human', p: .58, forecasterId: 'three' },
  ];
  await page.goto('/?surface=home');
  await expect(page.getByRole('heading', { name: 'Delivery forecasts' })).toBeVisible();
  const source = '/@fs' + path.resolve('packages/engine/src/index.ts');
  const result = await page.evaluate(async ({ events, source }) => {
    const module = await import(source);
    return module.publicView(events);
  }, { events, source });
  expect(result).toEqual(publicView(events));
});
