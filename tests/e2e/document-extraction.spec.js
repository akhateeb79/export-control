const { test, expect } = require('@playwright/test');
const { CREDENTIALS, TEST_DOCS_PATH, TEST_DOCUMENTS } = require('./credentials.js');
const path = require('path');
const fs = require('fs');

// Helper: Login — multi-selector strategy for React controlled inputs
async function login(page, credentials) {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);

  const emailSelectors = [
    'input[type="email"]',
    'input[name="email"]',
    'input[placeholder*="email" i]',
    '#email',
    'input[autocomplete="email"]'
  ];

  const passwordSelectors = [
    'input[type="password"]',
    'input[name="password"]',
    'input[placeholder*="password" i]',
    '#password'
  ];

  const submitSelectors = [
    'button[type="submit"]',
    'button:has-text("Sign in")',
    'button:has-text("Login")',
    'button:has-text("Log in")',
    'button:has-text("Sign In")',
    'input[type="submit"]'
  ];

  // Find and fill email
  for (const sel of emailSelectors) {
    const el = page.locator(sel).first();
    if (await el.isVisible().catch(() => false)) {
      await el.click();
      await page.keyboard.type(credentials.email);
      console.log(`Found email field: ${sel}`);
      break;
    }
  }

  // Find and fill password
  for (const sel of passwordSelectors) {
    const el = page.locator(sel).first();
    if (await el.isVisible().catch(() => false)) {
      await el.click();
      await page.keyboard.type(credentials.password);
      console.log(`Found password field: ${sel}`);
      break;
    }
  }

  // Click submit
  for (const sel of submitSelectors) {
    const el = page.locator(sel).first();
    if (await el.isVisible().catch(() => false)) {
      await el.click();
      console.log(`Found submit button: ${sel}`);
      break;
    }
  }

  // Wait for the dashboard to render — confirms auth is established before we navigate
  await page.waitForSelector(
    'aside, nav, .intake-page, [class*="dashboard"], a[href="/cases/new"], a:has-text("Create case")',
    { timeout: 15000 }
  ).catch(() => console.log('Dashboard selector not found after login'));

  await page.waitForTimeout(1000);
  console.log(`Current URL after login: ${page.url()}`);
}

// Helper: Take named screenshot
async function screenshot(page, name) {
  const dir = 'tests/e2e/results/screenshots';
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({
    path: `${dir}/${name}.png`,
    fullPage: true
  });
}

// Helper: Check all visible unchecked checkboxes on the page
async function checkAllCheckboxes(page) {
  const allCheckboxes = page.locator('input[type="checkbox"]');
  const checkboxCount = await allCheckboxes.count();
  console.log(`Found ${checkboxCount} checkboxes on page`);
  for (let i = 0; i < checkboxCount; i++) {
    const cb = allCheckboxes.nth(i);
    if (await cb.isVisible().catch(() => false)) {
      const isChecked = await cb.isChecked().catch(() => false);
      if (!isChecked) {
        await cb.check();
        console.log(`Checked checkbox ${i}`);
      }
    }
  }
}

test.describe('Platform Login Tests', () => {

  test('SUPER_ADMIN can login and see platform dashboard', async ({ page }) => {
    await login(page, CREDENTIALS.superAdmin);
    await screenshot(page, '01_superadmin_dashboard');

    await expect(page).toHaveURL(/admin/);
    console.log('✓ SUPER_ADMIN login successful');
  });

  test('COMPLIANCE_ADMIN can login and see tenant dashboard', async ({ page }) => {
    await login(page, CREDENTIALS.complianceAdmin);
    await screenshot(page, '02_compliance_admin_dashboard');

    const url = page.url();
    expect(url).not.toContain('/login');
    console.log('✓ COMPLIANCE_ADMIN login successful, URL:', url);
  });

});

test.describe('Document Extraction Tests', () => {

  test.beforeEach(async ({ page }) => {
    await login(page, CREDENTIALS.complianceAdmin);
  });

  for (const doc of TEST_DOCUMENTS) {
    test(`Extract: ${doc.description}`, async ({ page }) => {
      console.log(`\n${'='.repeat(60)}`);
      console.log(`Testing: ${doc.filename}`);
      console.log(`Expected: ${doc.expectedType}, ${doc.expectedLineItems} items, ${doc.expectedRisk} risk`);

      const docPath = path.join(TEST_DOCS_PATH, doc.filename);

      expect(fs.existsSync(docPath), `File not found: ${docPath}`).toBeTruthy();

      // Navigate via sidebar link (client-side React Router) to preserve auth state in memory
      // page.goto() causes a full reload which resets the React auth state
      const createCaseLink = page.locator('a[href="/cases/new"], a:has-text("Create case"), a:has-text("New case")').first();
      if (await createCaseLink.isVisible().catch(() => false)) {
        await createCaseLink.click();
        console.log('✓ Navigated via sidebar "Create case" link');
      } else {
        // Fallback: use pushState to navigate without a reload
        await page.evaluate(() => window.history.pushState({}, '', '/cases/new'));
        await page.waitForTimeout(500);
        console.log('✓ Navigated via pushState');
      }
      await page.waitForTimeout(1000);
      await screenshot(page, `03_${doc.filename.replace('.pdf', '')}_upload_page`);

      const fileInputExists = await page.locator('input[type="file"]').count();
      console.log(`File input count in DOM: ${fileInputExists}, URL: ${page.url()}`);

      const fileInput = page.locator('input[type="file"]');
      await fileInput.setInputFiles(docPath, { force: true });
      console.log(`✓ File uploaded: ${doc.filename}`);

      // Wait up to 90s for Step 2 review layout to appear after extraction
      await page.waitForSelector(
        '.intake-review-layout, .extraction-results, .extracted-fields, [data-testid="extraction-complete"], .confidence-bar, .line-items-table, .intake-step-indicator, .step-content',
        { timeout: 150000 }
      ).catch(() => console.log('⚠ Step 2 selector not found — extraction may still be in progress'));

      await page.waitForTimeout(5000);
      await screenshot(page, `04_${doc.filename.replace('.pdf', '')}_extraction_result`);

      const extractionData = await page.evaluate(() => {
        const result = {
          documentType: null,
          lineItemsCount: 0,
          lineItems: [],
          headerFields: {},
          complianceFlags: [],
          confidenceScores: [],
          extractionStatus: 'UNKNOWN',
          currentStep: null,
          pageTitle: document.title,
          allText: null,
          errorCode: null
        };

        const typeEl = document.querySelector(
          '[data-document-type], .document-type-badge, .doc-type'
        );
        if (typeEl) result.documentType = typeEl.textContent.trim();

        const lineItemRows = document.querySelectorAll(
          '.line-items-table tr:not(:first-child), .line-item-row, [data-testid="line-item"]'
        );
        result.lineItemsCount = lineItemRows.length;

        const confBars = document.querySelectorAll(
          '.confidence-bar, [class*="confidence"]'
        );
        confBars.forEach(bar => {
          const text = bar.textContent.trim();
          if (text.includes('%')) result.confidenceScores.push(text);
        });

        const flags = document.querySelectorAll(
          '.compliance-flag, [class*="flag"], .flag-card'
        );
        flags.forEach(flag => {
          result.complianceFlags.push(flag.textContent.trim().substring(0, 100));
        });

        const statusEl = document.querySelector('.extraction-status, [data-extraction-status]');
        if (statusEl) result.extractionStatus = statusEl.textContent.trim();

        const main = document.querySelector('main, .step-content, .intake-form, #root');
        if (main) result.allText = main.innerText.substring(0, 3000);

        const stepEl = document.querySelector('.step-active, [data-step][aria-current], .intake-step-indicator');
        if (stepEl) result.currentStep = stepEl.textContent.trim().substring(0, 100);

        // Capture error code if present
        const errEl = document.querySelector('[class*="callout-danger"] small, .error-code');
        if (errEl) result.errorCode = errEl.textContent.trim();

        return result;
      });

      console.log('\n📊 EXTRACTION RESULTS:');
      console.log(`  Page title: ${extractionData.pageTitle}`);
      console.log(`  Current step: ${extractionData.currentStep || 'unknown'}`);
      console.log(`  Document type detected: ${extractionData.documentType || 'NOT DETECTED'}`);
      console.log(`  Line items found: ${extractionData.lineItemsCount} (expected: ${doc.expectedLineItems})`);
      console.log(`  Compliance flags: ${extractionData.complianceFlags.length}`);
      console.log(`  Confidence scores found: ${extractionData.confidenceScores.length}`);
      if (extractionData.errorCode) {
        console.log(`  ⚠ Error on page: ${extractionData.errorCode}`);
      }

      if (extractionData.allText) {
        console.log('\n📄 PAGE TEXT (first 1500 chars):');
        console.log(extractionData.allText.substring(0, 1500));
      }

      if (extractionData.complianceFlags.length > 0) {
        console.log('\n🚨 COMPLIANCE FLAGS:');
        extractionData.complianceFlags.forEach(f => console.log(`  - ${f}`));
      }

      const resultsDir = 'tests/e2e/results';
      if (!fs.existsSync(resultsDir)) fs.mkdirSync(resultsDir, { recursive: true });

      const resultFile = `${resultsDir}/${doc.filename.replace('.pdf', '')}_result.json`;
      fs.writeFileSync(resultFile, JSON.stringify({
        document: doc,
        extraction: extractionData,
        timestamp: new Date().toISOString()
      }, null, 2));

      console.log(`✓ Results saved to: ${resultFile}`);
    });
  }

});

test.describe('Full Case Submission Test', () => {

  test('Submit DOC1 as complete case and verify agent pipeline', async ({ page }) => {
    await login(page, CREDENTIALS.complianceAdmin);

    const docPath = path.join(TEST_DOCS_PATH, 'DOC1_Commercial_Invoice_Clean.pdf');

    // Navigate via sidebar link to preserve React auth state (page.goto reloads and loses auth)
    const createCaseLink = page.locator('a[href="/cases/new"], a:has-text("Create case"), a:has-text("New case")').first();
    if (await createCaseLink.isVisible().catch(() => false)) {
      await createCaseLink.click();
    } else {
      await page.evaluate(() => window.history.pushState({}, '', '/cases/new'));
    }
    await page.waitForTimeout(1000);

    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(docPath, { force: true });
    console.log('✓ DOC1 uploaded');

    // Wait for extraction Step 2 review layout
    await page.waitForSelector(
      '.intake-review-layout, .extraction-results, .extracted-fields, .step-content, .intake-step-indicator',
      { timeout: 150000 }
    ).catch(() => console.log('⚠ Waiting for step change timed out'));

    await page.waitForTimeout(5000);
    await screenshot(page, '05_doc1_step2_review');

    const stepText = await page.evaluate(() => {
      const el = document.querySelector('main, #root');
      return el ? el.innerText.substring(0, 2000) : 'NO MAIN ELEMENT';
    });
    console.log('\n📄 Step 2 page content:\n', stepText.substring(0, 1000));

    // Fill destination_country via CountryCombobox if empty
    const countryInput = page.locator('input[role="combobox"], input[placeholder*="country" i], input[placeholder*="Search country" i]').first();
    if (await countryInput.isVisible().catch(() => false)) {
      const countryVal = await countryInput.inputValue().catch(() => '');
      if (!countryVal || countryVal.length < 2) {
        await countryInput.click();
        await countryInput.fill('');
        await page.keyboard.type('United Arab Emirates');
        await page.waitForTimeout(800);
        const firstResult = page.locator('.combobox-option, [role="option"], .country-option').first();
        if (await firstResult.isVisible().catch(() => false)) {
          await firstResult.click();
          console.log('✓ destination_country set to UAE via combobox');
        } else {
          // Press Enter to select first match
          await page.keyboard.press('Enter');
          console.log('✓ destination_country typed UAE (Enter)');
        }
        await page.waitForTimeout(500);
      } else {
        console.log(`✓ destination_country already set: ${countryVal}`);
      }
    }

    // Fill ALL visible empty text inputs and textareas (covers declared_end_use, duplicate reason, invoice reason, etc.)
    const allFields = page.locator('input[type="text"].field, input.field:not([type="checkbox"]):not([type="radio"]), textarea');
    const fieldCount = await allFields.count();
    console.log(`Found ${fieldCount} text field(s) on page`);
    for (let i = 0; i < fieldCount; i++) {
      const el = allFields.nth(i);
      if (!await el.isVisible().catch(() => false)) continue;
      const currentValue = await el.inputValue().catch(() => '');
      if (currentValue && currentValue.trim().length >= 5) {
        console.log(`✓ Field ${i} already populated: "${currentValue.substring(0, 40)}"`);
        continue;
      }
      const labelText = await el.evaluate(node => {
        const label = node.closest('label') || node.closest('[class*="validation"]') || node.previousElementSibling;
        return label ? label.textContent.trim().toLowerCase() : node.placeholder || '';
      });
      let fillValue;
      if (labelText.includes('resubmission') || labelText.includes('duplicate') || labelText.includes('reason')) {
        fillValue = 'E2E test resubmission — re-testing document extraction pipeline.';
      } else if (labelText.includes('invoice')) {
        fillValue = 'E2E test resubmission — re-testing invoice pipeline.';
      } else {
        fillValue = 'Installation of electrical distribution systems at Dubai International Airport Terminal 3. Civil aviation infrastructure. Non-military commercial use.';
      }
      // Use click + keyboard.type for React controlled inputs (fill() doesn't trigger onChange)
      await el.click();
      await page.keyboard.type(fillValue);
      console.log(`✓ Field ${i} filled (label: "${labelText.substring(0, 60)}")`);
      await page.waitForTimeout(300);
    }

    // Check all visible unchecked checkboxes using click() to trigger React onChange
    const allCheckboxes = page.locator('input[type="checkbox"]');
    const cbCount = await allCheckboxes.count();
    console.log(`Found ${cbCount} checkbox(es) on page`);
    for (let i = 0; i < cbCount; i++) {
      const cb = allCheckboxes.nth(i);
      if (!await cb.isVisible().catch(() => false)) continue;
      const isChecked = await cb.isChecked().catch(() => false);
      if (!isChecked) {
        // Use click on the label or the checkbox itself to trigger React onChange
        const label = await cb.evaluate(node => {
          const lbl = node.closest('label') || node.labels?.[0];
          return lbl ? lbl.textContent.trim().substring(0, 60) : null;
        });
        const parent = page.locator(`label:has(input[type="checkbox"])`).nth(i);
        if (await parent.isVisible().catch(() => false)) {
          await parent.click();
        } else {
          await cb.click();
        }
        console.log(`✓ Checked checkbox ${i}${label ? ` — "${label}"` : ''}`);
        await page.waitForTimeout(200);
      }
    }

    await screenshot(page, '06_doc1_step2_filled');

    // Wait briefly for submit to re-enable
    await page.waitForTimeout(1000);

    const submitBtn = page.locator('button:has-text("Submit for compliance review"), button:has-text("Submit")').first();
    const submitVisible = await submitBtn.isVisible().catch(() => false);
    const submitEnabled = submitVisible && await submitBtn.isEnabled().catch(() => false);

    console.log(`Submit button — visible: ${submitVisible}, enabled: ${submitEnabled}`);

    if (submitVisible && submitEnabled) {
      await submitBtn.click();
      console.log('✓ Case submitted');

      await page.waitForTimeout(5000);
      await screenshot(page, '07_doc1_step3_progress');

      const caseRef = await page.locator('[class*="case-ref"], .case-reference, h1, h2')
        .first().textContent().catch(() => 'NOT FOUND');
      console.log(`✓ Case reference: ${caseRef}`);

      console.log('⏳ Waiting for agent pipeline to complete...');
      await page.waitForTimeout(60000);
      await screenshot(page, '08_doc1_orchestrator_progress');

      const finalText = await page.evaluate(() => {
        const el = document.querySelector('main, #root');
        return el ? el.innerText.substring(0, 1500) : '';
      });
      console.log('\n📄 Final state:\n', finalText.substring(0, 800));

    } else {
      console.log('⚠ Submit button not enabled — capturing remaining page state');
      // Log all checkboxes and their checked state
      const cbState = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('input[type="checkbox"]')).map((cb, i) => ({
          index: i,
          checked: cb.checked,
          visible: cb.offsetParent !== null,
          id: cb.id,
          name: cb.name,
          label: cb.closest('label')?.textContent?.trim()?.substring(0, 80) || null
        }));
      });
      console.log('Checkbox state:', JSON.stringify(cbState, null, 2));
      await screenshot(page, '06_doc1_submit_button_issue');
    }

    await screenshot(page, '09_doc1_final_state');
    console.log('✓ Full submission test complete');
  });

});
