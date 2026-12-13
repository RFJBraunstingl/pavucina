// node --import ./scripts/register-typescript.mjs scripts/todo-completion-smoke.mjs [app URL] [Chrome URL]
// Uses mocked APIs in a disposable browser context; no saved workspace is changed.
import assert from "node:assert/strict";
import { createSeedGraph } from "../src/data/seed-graph.ts";
import { saveNativeEvent } from "../src/services/event/native/native-event-service.ts";
import { isNodeDone } from "../src/services/event/completion-service.ts";
import { incrementalFixture } from "./incremental-browser-fixture.mjs";
import { addDays, todayIso } from "../src/utils/shared/temporal/date.ts";
import { connectChrome, waitFor } from "./chrome-smoke-client.mjs";
import { calendarInteractions } from "./calendar-smoke-interactions.mjs";

const appUrl = process.argv[2] ?? "http://127.0.0.1:3004";
const day = todayIso();
const yesterday = addDays(day, -1);
const connectionId = crypto.randomUUID();
let graph = createSeedGraph(day);
for (const name of ["Native meeting", "Imported meeting"]) {
  graph = saveNativeEvent(graph, crypto.randomUUID(), {
    name, startDate: yesterday, endDate: day, startTime: "09:00", endTime: "10:00",
    allDay: name === "Imported meeting",
    description: "Test event", location: "", timeZone: "UTC",
  }, true);
}
const native = graph.nodes.find((node) => node.properties.name === "Native meeting");
const imported = graph.nodes.find((node) => node.properties.name === "Imported meeting");
imported.properties.externalOrigin = {
  kind: "calendar", source: "google", connectionId, calendarId: "work", eventId: "meeting",
};
const fixture = incrementalFixture(graph);
fixture.preferences.hideDone = false;
fixture.preferences.calendarEventImportEnabled = true;
fixture.connections = [{ id: connectionId, source: "google", address: "test@example.com", status: "connected",
  calendars: [{ id: "work", name: "Work", color: "#4285f4", selected: true, visible: true }] }];
const errors = [];
const browser = await connectChrome(process.argv[3] ?? "http://127.0.0.1:9225", (event) => {
  if (event.method === "Runtime.exceptionThrown") errors.push(event.params);
  if (event.method === "Fetch.requestPaused") void fixture.respond(browser, event.params).catch((error) => errors.push(error));
});
const ui = calendarInteractions(browser);

try {
  await browser.send("Runtime.enable");
  await browser.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/*" }] });
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await browser.send("Page.navigate", { url: `${appUrl}/todo` });
  await ui.wait("document.querySelectorAll('.todo-item').length === 4");
  await ui.wait("document.querySelector('.todo-count').textContent === '0 of 4 done'");
  for (const [index, name] of ["Native meeting", "Imported meeting"].entries()) {
    const selector = `[aria-label="Show details for ${name}"]`;
    await ui.evaluate(`document.querySelector(${JSON.stringify(selector)}).closest('li').querySelector('.completion-button').focus()`);
    await ui.key("Enter", 13);
    const id = graph.nodes.find((node) => node.properties.name === name).id;
    await waitFor(() => isNodeDone(fixture.graph, id), `${name} completion persisted`);
    await ui.wait(`document.querySelector('.todo-count').textContent === '${index + 1} of 4 done'`);
    await ui.wait(`document.querySelector(${JSON.stringify(selector)})?.closest('li').classList.contains('is-done')`);
    await ui.click(selector);
    await ui.wait("document.querySelector('dialog[open]')?.textContent.includes('Completed')");
    await ui.key("Escape", 27);
    await ui.wait("!document.querySelector('dialog[open]')");
  }
  await browser.send("Page.navigate", { url: `${appUrl}/todo` });
  await ui.wait("document.querySelector('.todo-count')?.textContent === '2 of 4 done'");
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await browser.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const position = await ui.evaluate(`(() => {
    const button = document.querySelector('[aria-label="Show details for Imported meeting"]').closest('li').querySelector('.completion-button');
    button.scrollIntoView({ block: 'center' });
    const rect = button.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await ui.touch(position);
  await waitFor(() => !isNodeDone(fixture.graph, imported.id), "mobile reopen persisted");
  await ui.wait("document.querySelector('.todo-count').textContent === '1 of 4 done'");
  await ui.touch(position);
  await waitFor(() => isNodeDone(fixture.graph, imported.id), "mobile completion persisted");

  await browser.send("Page.navigate", { url: `${appUrl}/calendar` });
  await ui.wait("document.querySelector('.calendar-edit-lock')?.getAttribute('aria-pressed') === 'true'");
  await ui.wait("document.querySelector('.today-button')?.disabled === false");
  await ui.click('[aria-label="Previous day"]');
  await ui.wait(`document.querySelector('.calendar-days')?.getAttribute('aria-label') === '24 hour calendar from ${yesterday} to ${yesterday}'`);
  const nativeVisible = "[...document.querySelectorAll('.calendar-event strong')].some(node => node.textContent === 'Native meeting')";
  const allDayEvent = ".calendar-all-day button:not(.calendar-all-day-create)";
  await ui.wait(nativeVisible);
  await ui.selectEvent("Native meeting");
  await ui.wait("document.querySelector('.event-dialog[open] .completion-button')?.textContent === 'Reopen'");
  await ui.field("name", "Unsaved title");
  await ui.click(".event-dialog .completion-button");
  await waitFor(() => !isNodeDone(fixture.graph, native.id), "reopen from calendar editor persisted");
  assert.equal(await ui.evaluate("document.querySelector('.event-dialog[open] [name=name]')?.value"), "Unsaved title");
  await ui.click(".event-dialog .completion-button");
  await waitFor(() => isNodeDone(fixture.graph, native.id), "completion from calendar editor persisted");
  await ui.key("Escape", 27);
  await ui.wait("!document.querySelector('.event-dialog[open]')");

  await ui.wait(`document.querySelector('${allDayEvent}')?.textContent === 'Imported meeting'`);
  await ui.click(allDayEvent);
  await ui.wait("document.querySelector('.event-inspector .completion-button')?.textContent === 'Reopen'");
  await ui.click(".event-inspector .completion-button");
  await waitFor(() => !isNodeDone(fixture.graph, imported.id), "reopen from calendar inspector persisted");
  await ui.click(".event-inspector .completion-button");
  await waitFor(() => isNodeDone(fixture.graph, imported.id), "completion from calendar inspector persisted");
  await ui.click(".done-toggle input");
  await ui.wait(`!(${nativeVisible}) && !document.querySelector('${allDayEvent}')`);
  await waitFor(() => fixture.preferences.hideDone, "hide done persisted");

  await browser.send("Page.navigate", { url: `${appUrl}/todo` });
  await ui.wait("document.querySelector('.todo-count')?.textContent === '2 of 4 done'");
  await ui.click(".todo-heading .done-toggle input");
  const nativeDetails = '[aria-label="Show details for Native meeting"]';
  await ui.wait(`Boolean(document.querySelector(${JSON.stringify(nativeDetails)}))`);
  await ui.click(nativeDetails);
  await ui.wait("document.querySelector('dialog[open]')?.textContent.includes('Completed')");
  await ui.click("dialog[open] .completion-button");
  await waitFor(() => !isNodeDone(fixture.graph, native.id), "reopen from ToDo details persisted");
  await ui.wait("document.querySelector('dialog[open] .completion-button')?.textContent === 'Mark as done'");
  await ui.wait("document.querySelector('.todo-count').textContent === '1 of 4 done'");
  await ui.click('dialog[open] button[type="submit"]');
  await ui.wait("!document.querySelector('dialog[open]')");
  await ui.click(".todo-heading .done-toggle input");
  await ui.click(nativeDetails);
  await ui.click("dialog[open] .completion-button");
  await waitFor(() => isNodeDone(fixture.graph, native.id), "completion from ToDo details persisted");
  await ui.wait("document.querySelector('dialog[open]')?.textContent.includes('Completed')");
  assert.equal(await ui.evaluate(`Boolean(document.querySelector(${JSON.stringify(nativeDetails)}))`), false);
  assert.deepEqual(errors, []);
  console.log("PASS: event completion from the list, Calendar editor and inspector, and ToDo details");
} finally {
  await browser.close();
}
