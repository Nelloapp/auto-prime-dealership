import { expect, test } from "bun:test";
import { parseItalianInteger, parseItalianNumber } from "../lib/numbers";

test("i chilometri con il punto delle migliaia restano interi", () => {
  expect(parseItalianInteger("99.250")).toBe(99250);
  expect(parseItalianInteger("120.000 km")).toBe(120000);
  expect(parseItalianInteger("99250")).toBe(99250);
});

test("il prezzo accetta punto delle migliaia e virgola dei decimali", () => {
  expect(parseItalianNumber("12.500")).toBe(12500);
  expect(parseItalianNumber("€ 12.500,50")).toBe(12500.5);
  expect(parseItalianNumber("9900")).toBe(9900);
});

test("campo vuoto o non numerico non produce un numero", () => {
  expect(parseItalianNumber("")).toBeNull();
  expect(parseItalianInteger("abc")).toBeNull();
});
