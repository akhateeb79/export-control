const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 300000,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5000',
    headless: true,
    screenshot: 'on',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
  },
  reporter: [
    ['list'],
    ['json', { outputFile: 'tests/e2e/results/report.json' }],
    ['html', { outputFolder: 'tests/e2e/results/html', open: 'never' }],
  ],
});
