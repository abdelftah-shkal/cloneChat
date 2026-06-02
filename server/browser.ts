import { chromium } from "playwright";

const COOKIE_BUTTON_SELECTORS = [
  "button:has-text('Accept')",
  "button:has-text('I agree')",
  "button:has-text('Agree')",
  "button:has-text('Allow all')",
  "button:has-text('Accept all')",
  "[aria-label*='accept' i]",
  "[id*='accept' i]"
];

export async function analyzePage(url: string) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });

    let cookieBannerClosed = false;
    for (const selector of COOKIE_BUTTON_SELECTORS) {
      const button = page.locator(selector).first();
      if ((await button.count()) > 0) {
        try {
          await button.click({ timeout: 1500 });
          cookieBannerClosed = true;
          break;
        } catch {
          continue;
        }
      }
    }

    await page.waitForTimeout(1200);

    const menuItems = await page.evaluate(() => {
      const nav =
        document.querySelector("header nav") ??
        document.querySelector("nav") ??
        document.querySelector("[role='navigation']");

      if (!nav) {
        return [];
      }

      return Array.from(nav.querySelectorAll("a, button"))
        .map((item) => item.textContent?.trim() ?? "")
        .filter((text) => text.length > 0)
        .slice(0, 12);
    });

    const visibleSections = await page.evaluate(() => {
      const candidates = Array.from(
        document.querySelectorAll("main section, section, article, [role='main'] > div")
      );

      return candidates
        .map((section, index) => {
          const rect = section.getBoundingClientRect();
          if (rect.width < 40 || rect.height < 40) {
            return null;
          }

          const heading =
            section.querySelector("h1, h2, h3")?.textContent?.trim() ||
            section.getAttribute("aria-label") ||
            section.id ||
            `Section ${index + 1}`;

          const snippet = section.textContent?.replace(/\s+/g, " ").trim().slice(0, 180) ?? "";

          return {
            heading,
            snippet,
            top: Math.round(rect.top)
          };
        })
        .filter(Boolean)
        .slice(0, 8);
    });

    const layoutDescription = await page.evaluate(() => {
      const header = document.querySelector("header");
      const hero = document.querySelector("main h1, section h1, [role='main'] h1");
      const aside = document.querySelector("aside");
      const footer = document.querySelector("footer");

      const parts = [
        header ? "A header/navigation area is visible." : "No obvious header is visible.",
        hero ? `Primary headline: "${hero.textContent?.trim() ?? ""}".` : "No prominent hero headline detected.",
        aside ? "There is a visible sidebar or aside region." : "No sidebar region detected.",
        footer ? "A footer is present on the page." : "Footer is not visible in the current viewport."
      ];

      return parts.join(" ");
    });

    const screenshot = await page.screenshot({ fullPage: true, type: "png" });

    return {
      analyzedAt: new Date().toISOString(),
      cookieBannerClosed,
      menuItems,
      visibleSections,
      layoutDescription,
      screenshotBase64: screenshot.toString("base64")
    };
  } finally {
    await browser.close();
  }
}
