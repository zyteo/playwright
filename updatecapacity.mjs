import { firefox } from "playwright";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY
);

const API_PATH =
  "/api/trpc/pass.getFacilityCapacities?input=%7B%22json%22%3Anull%2C%22meta%22%3A%7B%22values%22%3A%5B%22undefined%22%5D%7D%7D";

async function updateCapacity() {
  console.log("Launching Firefox via Playwright...");
  const browser = await firefox.launch({ headless: true });

  try {
    const context = await browser.newContext({
      locale: "en-SG",
      timezoneId: "Asia/Singapore",
    });
    const page = await context.newPage();

    console.log("Navigating to ActiveSG to clear Cloudflare challenge...");
    await page.goto("https://activesg.gov.sg", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    // Wait up to 15s for the Cloudflare "Just a moment..." title to clear
    await page.waitForFunction(
      () => !document.title.includes("Just a moment"),
      { timeout: 15000 }
    );

    console.log("Challenge cleared. Fetching tRPC endpoint...");
    const result = await page.evaluate(async (path) => {
      const res = await fetch(path, {
        headers: { Accept: "application/json" },
      });
      const text = await res.text();
      return { ok: res.ok, status: res.status, text };
    }, API_PATH);

    if (!result.ok) {
      throw new Error(`ActiveSG returned HTTP ${result.status}`);
    }

    // Parse and validate JSON so HTML never overwrites valid cache
    const data = JSON.parse(result.text);
    if (!data?.result) {
      throw new Error("Unexpected JSON structure from ActiveSG");
    }

    const { error: upsertError } = await supabase
      .from("capacity_cache")
      .upsert(
        { id: 1, data, updated_at: new Date().toISOString() },
        { onConflict: "id" }
      );

    if (upsertError) throw upsertError;
    console.log("Supabase cache updated successfully!");
  } finally {
    await browser.close();
  }
}

updateCapacity().catch((err) => {
  console.error("Scrape failed:", err.message);
  process.exit(1);
});
