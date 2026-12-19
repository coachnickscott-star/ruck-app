// Real-browser tests (WebKit = the engine inside iOS WKWebView). All network is mocked; see e2e/fixtures.js.
const { defineConfig, devices } = require('@playwright/test');
const iphone = (name, w, h) => ({ name, use: { ...devices['iPhone 15'], viewport: { width: w, height: h }, screen: { width: w, height: h }, browserName: 'webkit' } });
module.exports = defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.js/,
  timeout: 45000,
  expect: { timeout: 7000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : [['list']],
  outputDir: 'test-results',
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'off', colorScheme: 'light', locale: 'en-GB', timezoneId: 'Europe/London' },
  webServer: { command: 'node e2e/server.js', url: 'http://127.0.0.1:4173/index.html', reuseExistingServer: !process.env.CI, timeout: 15000 },
  projects: [
    iphone('iphone-small-375x667', 375, 667),      // iPhone SE (2nd/3rd gen)
    iphone('iphone-standard-390x844', 390, 844),   // iPhone 13 / 14 / 15
    iphone('iphone-large-430x932', 430, 932)       // iPhone Pro Max
  ]
});
