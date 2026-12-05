import { describe, expect, it } from "vitest";

import { Frame, columnAltitudes, normHeading, offset, parseLatLon } from "./geo";

describe("Frame", () => {
  // same fixtures as backend tests/test_geo_exports.py
  it.each([0, 40.4, -33.9, 64.1])("round-trips at lat %d", (lat0) => {
    const f = new Frame(lat0, 10);
    const [lat, lon] = f.toLatLon(123.4, -567.8);
    const [x, y] = f.toXY(lat, lon);
    expect(x).toBeCloseTo(123.4, 6);
    expect(y).toBeCloseTo(-567.8, 6);
  });
});

describe("helpers", () => {
  it("column altitudes", () => expect(columnAltitudes(5, 3, 3.5)).toEqual([5, 8.5, 12]));
  it("offset east", () => {
    const [lat, lon] = offset(40, -3, 90, 100);
    const [x, y] = new Frame(40, -3).toXY(lat, lon);
    expect(x).toBeCloseTo(100, 6);
    expect(y).toBeCloseTo(0, 6);
  });
  it("normHeading", () => {
    expect(normHeading(-90)).toBe(270);
    expect(normHeading(360)).toBe(0);
  });
  it("parseLatLon", () => {
    expect(parseLatLon("40.4168, -3.7038")).toEqual({ lat: 40.4168, lon: -3.7038 });
    expect(parseLatLon("40.4 -3.7")).toEqual({ lat: 40.4, lon: -3.7 });
    expect(parseLatLon("91, 0")).toBeNull();
    expect(parseLatLon("Madrid")).toBeNull();
  });
});
