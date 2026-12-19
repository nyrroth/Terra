import { chromium } from 'playwright-core';

const target = new URL(process.argv[2]);
if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Only http/https URLs are allowed.');
const steps = process.argv[3] ? JSON.parse(process.argv[3]) : [];
if (!Array.isArray(steps) || steps.length > 8) throw new Error('Invalid step list.');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const context = await browser.newContext({ javaScriptEnabled: steps.length > 0, acceptDownloads: false, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
  const originalOrigin = target.origin;
  for (const step of steps) {
    if (new URL(page.url()).origin !== originalOrigin) throw new Error('Site origin changed; remaining steps were stopped.');
    if (step.action === 'click_text') {
      const locator = page.getByText(String(step.text || ''), { exact: true }).first();
      await locator.click({ timeout: 5000 });
    } else if (step.action === 'fill_label') {
      const locator = page.getByLabel(String(step.label || ''), { exact: true }).first();
      await locator.fill(String(step.value || ''), { timeout: 5000 });
    } else if (step.action === 'press') {
      if (!['Enter', 'Tab', 'Escape'].includes(step.key)) throw new Error('Unsupported key.');
      await page.keyboard.press(step.key);
    } else if (step.action === 'wait') {
      const ms = Number(step.ms);
      if (!Number.isInteger(ms) || ms < 100 || ms > 3000) throw new Error('Invalid wait duration.');
      await page.waitForTimeout(ms);
    } else throw new Error('Unsupported action.');
    if (new URL(page.url()).origin !== originalOrigin) throw new Error('Site origin changed; remaining steps were stopped.');
  }
  const summary = await page.evaluate(() => ({
    title: document.title,
    url: location.href,
    text: (document.body?.innerText || '').slice(0, 6000),
    links: Array.from(document.querySelectorAll('a[href]')).slice(0, 20).map(a => ({ title: (a.textContent || '').trim().slice(0, 120), url: a.href }))
  }));
  process.stdout.write(JSON.stringify({ ...summary, executedSteps: steps.length }));
  await context.close();
} finally { await browser.close(); }
