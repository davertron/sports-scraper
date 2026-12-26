import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { scrapeIcePackGames } from '../scrapeIcePackGames.ts';

// Mock the fetch function
const originalFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL) => {
    const url = input.toString();
    if (url.includes('fullstridestaging.com/schedule_nf.php')) {
        return Promise.resolve({
            text: () => readFile("./src/utils/__tests__/__mocks__/icepack-schedule.html", "utf-8"),
            ok: true,
            status: 200,
            headers: new Headers(),
        } as Response);
    }
    return originalFetch(input);
};

test('scrapeIcePackGames should have properly formatted dates', async (t) => {
    // The saved page is from the spring 2025 season
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2025-05-01T12:00:00Z") });
    const games = await scrapeIcePackGames();
    assert.equal(games.length, 6);
    assert.equal(new Date(games[0].eventStartTime).toISOString(), "2025-05-07T01:00:00.000Z");
    assert.equal(new Date(games[0].eventStartTime).toLocaleString(), "5/6/2025, 9:00:00 PM");
});

test('scrapeIcePackGames should return no games if there are no ice pack games', async () => {
    globalThis.fetch = (input: RequestInfo | URL) => {
        const url = input.toString();
        if (/fullstridestaging/.test(url)) {
            return Promise.resolve({
                text: () => readFile("./src/utils/__tests__/__mocks__/empty-icepack-schedule.html", "utf-8"),
                ok: true,
                status: 200,
                headers: new Headers(),
            } as Response);
        }
        return originalFetch(input);
    };

    const games = await scrapeIcePackGames();
    assert.equal(games.length, 0);
});

test('scrapeIcePackGames should throw when the page has no schedule table', async () => {
    globalThis.fetch = () => Promise.resolve(new Response("<html><body>Down for maintenance</body></html>"));
    await assert.rejects(scrapeIcePackGames(), /No schedule table/);
});

test('scrapeIcePackGames should return no games for the empty page shown between seasons', async () => {
    const html = await readFile("./src/utils/__tests__/__mocks__/icepack-between-seasons.html", "utf-8");
    globalThis.fetch = () => Promise.resolve(new Response(html));
    assert.deepEqual(await scrapeIcePackGames(), []);
});

test('scrapeIcePackGames should use the weekday to put games in the right year', async (t) => {
    // In late December, a January game is next year's
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-26T12:00:00Z") });
    const html = await readFile("./src/utils/__tests__/__mocks__/icepack-schedule.html", "utf-8");
    globalThis.fetch = () => Promise.resolve(new Response(html.replaceAll("May 6 (Tue)", "Jan 6 (Wed)")));
    const games = await scrapeIcePackGames();
    assert.equal(new Date(games[0].eventStartTime).toISOString(), "2027-01-07T02:00:00.000Z");
});

// Clean up after tests
after(() => {
    globalThis.fetch = originalFetch;
});

