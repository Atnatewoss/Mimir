import { describe, expect, test } from "bun:test";
import { parseWeather } from "../src/services/weather/weather";

describe("weather parsing", () => {
  test("keeps a usable shape when the response is empty", () => {
    const report = parseWeather({});
    expect(report.location).toBe("current location");
    expect(report.description).toBe("-");
    expect(report.forecast).toEqual([]);
  });

  test("strips terminal control characters from network text", () => {
    const report = parseWeather({
      current_condition: [
        {
          temp_C: "12",
          FeelsLikeC: "10",
          humidity: "80",
          windspeedKmph: "9",
          precipMM: "0.2",
          observation_time: "10:00 AM",
          weatherDesc: [{ value: "Rain\u001b]52;c;bad\u0007" }],
        },
      ],
      nearest_area: [{ areaName: [{ value: "Ada\u001b[31m" }], country: [{ value: "ET" }] }],
      weather: [
        {
          date: "2026-12-07",
          mintempC: "8",
          maxtempC: "16",
          hourly: [{ chanceofrain: "40", weatherDesc: [{ value: "Showers" }] }],
        },
      ],
    });
    expect(report.description).toBe("Rain]52;c;bad");
    expect(report.location).toBe("Ada[31m, ET");
    expect(report.forecast[0]?.description).toBe("Showers");
  });
});
