// node --import ./scripts/register-typescript.mjs scripts/todo-creation-smoke.mjs [app URL] [Chrome URL]
// Uses mocked APIs in a disposable browser context.
import assert from "node:assert/strict";
import { getEventDate } from "../src/services/event/event-schedule-service.ts";
import { addDays, todayIso } from "../src/utils/shared/temporal/date.ts";
import { calendarInteractions } from "./calendar-smoke-interactions.mjs";
import { connectChrome, waitFor } from "./chrome-smoke-client.mjs";
import { incrementalFixture } from "./incremental-browser-fixture.mjs";

const appUrl = process.argv[2] ?? "http://127.0.0.1:3004";
const day = todayIso();
const nextDay = addDays(day, 1);
const fixture = incrementalFixture({
  version: 1,
  nodes: [{ id: crypto.randomUUID(), type: "root", properties: {} }],
  relationships: [],
});
const errors = [];
const browser = await connectChrome(process.argv[3] ?? "http://127.0.0.1:9225", (event) => {
  if (event.method === "Runtime.exceptionThrown") errors.push(event.params);
  if (event.method === "Fetch.requestPaused") void fixture.respond(browser, event.params).catch((error) => errors.push(error));
});
const ui = calendarInteractions(browser);
const form = ".todo-create-form";
const submit = () => ui.click(`${form} button[type=submit]`);
const values = `Object.values(Object.fromEntries(new FormData(document.querySelector('${form}'))))`;
const savedEvent = (name) => fixture.graph.nodes.find((node) => node.type === "event" && node.properties.name === name);

function fill(name, startTime, endTime) {
  return ui.evaluate(`Object.entries(${JSON.stringify({ name, startTime, endTime })}).forEach(([field, value]) => {
    document.querySelector('${form}').elements[field].value = value;
  })`);
}

function verifyEvent(name, date, startTime, endTime) {
  const saved = savedEvent(name);
  assert.equal(getEventDate(fixture.graph, saved.id, "eventStartDate"), date);
  assert.equal(getEventDate(fixture.graph, saved.id, "eventEndDate"), date);
  assert.equal(saved.properties.startTime, startTime);
  assert.equal(saved.properties.endTime, endTime);
  assert.equal(saved.properties.externalOrigin, undefined);
}

try {
  await browser.send("Runtime.enable");
  await browser.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/*" }] });
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await browser.send("Page.navigate", { url: `${appUrl}/todo` });
  await ui.wait(`Boolean(document.querySelector('.todo-empty + ${form}'))`);
  await submit();
  assert.equal(await ui.evaluate(`document.querySelector('${form}').checkValidity()`), false);

  for (const [name, endTime, message] of [["  ", "11:00", "Enter a title"],
    ["Invalid event", "10:00", "end after"], ["Invalid event", "09:30", "end after"]]) {
    await fill(name, "10:00", endTime);
    await submit();
    await ui.wait(`document.querySelector('${form} [role=alert]')?.textContent.includes('${message}')`);
    assert.deepEqual(await ui.evaluate(values), [name, "10:00", endTime]);
  }
  assert.equal(fixture.writes.length, 0);

  for (const [name, startTime, endTime] of [["Morning", "09:00", "09:30"], ["Afternoon", "12:00", "12:30"]]) {
    await fill(name, startTime, endTime);
    await submit();
    await waitFor(() => savedEvent(name), `${name} saved`);
  }
  await fill("  Midmorning  ", "10:00", "10:45");
  await ui.evaluate(`document.querySelector('${form} [name=name]').focus()`);
  await ui.key("Enter", 13);
  const sorted = "[...document.querySelectorAll('.todo-name strong')].map(node => node.textContent).join(',') === 'Morning,Midmorning,Afternoon'";
  await ui.wait(sorted);
  await waitFor(() => savedEvent("Midmorning"), "keyboard submission persisted");
  verifyEvent("Midmorning", day, "10:00", "10:45");
  assert.deepEqual(await ui.evaluate(values), ["", "", ""]);
  assert.equal(await ui.evaluate("document.activeElement.name"), "name");

  await browser.send("Page.navigate", { url: `${appUrl}/calendar` });
  await ui.wait("[...document.querySelectorAll('.calendar-event strong')].some(node => node.textContent === 'Midmorning')");
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await browser.send("Page.navigate", { url: `${appUrl}/todo` });
  await ui.wait(sorted);
  assert.equal(await ui.evaluate(`(() => {
    const form = document.querySelector('.todo-list + ${form}');
    const name = form.elements.name.getBoundingClientRect();
    const from = form.elements.startTime.getBoundingClientRect();
    const to = form.elements.endTime.getBoundingClientRect();
    return name.width > from.width && name.bottom < from.top && from.top === to.top && to.right <= innerWidth;
  })()`), true);

  await ui.evaluate(`(() => {
    const RealDate = Date;
    const afterMidnight = new RealDate('${nextDay}T00:01:00').getTime();
    window.Date = new Proxy(RealDate, {
      construct(target, args) { return Reflect.construct(target, args.length ? args : [afterMidnight]); },
    });
  })()`);
  await fill("Next day", "08:00", "08:15");
  await submit();
  await ui.wait(`document.querySelector('#todo-heading time').dateTime === '${nextDay}' && document.querySelector('.todo-name strong')?.textContent === 'Next day'`);
  await waitFor(() => savedEvent("Next day"), "after-midnight submission persisted");
  verifyEvent("Next day", nextDay, "08:00", "08:15");
  assert.equal(fixture.writes.length, 4);
  assert.deepEqual(errors, []);
  console.log("PASS: ToDo creation, validation, time order, reload, Calendar, mobile layout, and local midnight");
} finally {
  await browser.close();
}
