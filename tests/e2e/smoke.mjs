import puppeteer from 'puppeteer-core';

(async () => {
  let browser;
  try {
    console.log("Launching Chrome...");
    browser = await puppeteer.launch({
      executablePath: '/usr/bin/google-chrome',
      headless: false,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = await browser.newPage();
    console.log("Navigating to http://localhost:3000...");
    
    // We expect it to load the Next.js app.
    // However, since Firebase isn't configured, we might see console errors.
    page.on('console', msg => console.log('BROWSER CONSOLE:', msg.text()));
    
    await page.goto('http://localhost:3000', { waitUntil: 'networkidle0', timeout: 15000 });
    
    const title = await page.title();
    console.log("Page title is:", title);
    
    // Check if there is an h1 or some text
    const bodyText = await page.$eval('body', el => el.innerText);
    console.log("Homepage text snippet:", bodyText.substring(0, 100).replace(/\n/g, ' '));
    
    console.log("Navigating to /events...");
    await page.goto('http://localhost:3000/events', { waitUntil: 'networkidle0', timeout: 15000 });
    
    const eventsTitle = await page.title();
    console.log("Events page title is:", eventsTitle);
    
    // We expect an error due to missing Firebase configuration.
    try {
      const errorText = await page.$eval('.text-red-500', el => el.innerText).catch(() => 'No red error text found');
      console.log("Found error text (expected if no DB):", errorText);
    } catch(e) {}
    
    console.log("Puppeteer smoke test successful: Browser launched and page loaded.");
  } catch (err) {
    console.error("Puppeteer smoke test failed:", err);
  } finally {
    if (browser) await browser.close();
  }
})();
