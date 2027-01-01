// Re-derives the pinned holidays of conformance/data/holidays.json from the rules they come from, so a typo in the
// file fails validation: Czech Act No. 245/2000 Coll. (fixed dates, Good Friday and Easter Monday, no weekend moves)
// and the US federal holidays of 5 U.S.C. 6103 on their observed days.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(readFileSync(join(root, "conformance", "data", "holidays.json"), "utf8"));

const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const iso = (date) => date.toISOString().slice(0, 10);
const addDays = (date, n) => new Date(date.getTime() + n * 86400000);

// Easter Sunday in the Gregorian calendar (anonymous Gregorian algorithm).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(y, month, day);
}
// The n-th weekday (0 = Sunday) of a month, or the last one when n is -1.
function nthWeekday(y, m, weekday, n) {
  if (n === -1) {
    const last = utc(y, m + 1, 0);
    return addDays(last, -((last.getUTCDay() - weekday + 7) % 7));
  }
  const first = utc(y, m, 1);
  return addDays(first, ((weekday - first.getUTCDay() + 7) % 7) + 7 * (n - 1));
}
const observed = (date) => (date.getUTCDay() === 6 ? addDays(date, -1) : date.getUTCDay() === 0 ? addDays(date, 1) : date);

function czech(y) {
  const fixed = [[1, 1], [5, 1], [5, 8], [7, 5], [7, 6], [9, 28], [10, 28], [11, 17], [12, 24], [12, 25], [12, 26]].map(([m, d]) => utc(y, m, d));
  const e = easter(y);
  return [...fixed, addDays(e, -2), addDays(e, 1)].map(iso).sort();
}
function us(y) {
  const days = [
    observed(utc(y, 1, 1)), nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), nthWeekday(y, 5, 1, -1), observed(utc(y, 6, 19)),
    observed(utc(y, 7, 4)), nthWeekday(y, 9, 1, 1), nthWeekday(y, 10, 1, 2), observed(utc(y, 11, 11)), nthWeekday(y, 11, 4, 4),
    observed(utc(y, 12, 25)), observed(utc(y + 1, 1, 1))
  ];
  // Only the days that fall in year y: New Year's Day of y can be observed in y - 1, and that of y + 1 in y.
  return days.map(iso).filter((d) => d.startsWith(`${y}-`)).sort();
}

const derive = { "workingDays:CZ": czech, "workingDays:US": us };

test("the pinned holidays match the rules they come from", () => {
  assert.deepEqual(Object.keys(data.calendars).sort(), Object.keys(derive).sort());
  for (const [calendar, years] of Object.entries(data.calendars)) {
    for (const [year, days] of Object.entries(years)) {
      const pinned = days.map((d) => d.date);
      assert.deepEqual(pinned, [...pinned].sort(), `${calendar} ${year}: dates are not in order`);
      assert.deepEqual(pinned, derive[calendar](Number(year)), `${calendar} ${year}`);
      for (const d of days) assert.ok(typeof d.name === "string" && d.name.length > 0, `${calendar} ${d.date}: no name`);
    }
  }
});

test("the derivation itself gives the known dates", () => {
  assert.equal(iso(easter(2026)), "2026-04-05");
  assert.equal(iso(easter(2027)), "2027-03-28");
  assert.equal(iso(easter(2028)), "2028-04-16");
  assert.ok(us(2027).includes("2027-12-31"), "New Year's Day 2028 is observed on Friday 31 December 2027");
  assert.ok(!us(2028).includes("2028-01-01"));
});
