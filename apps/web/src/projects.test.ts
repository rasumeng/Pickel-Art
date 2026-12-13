import { createDoc, summarize } from "@pickel/shared";
import { expect, it } from "vitest";
import { dominantHue, groupProjects, uniqueName } from "./projects.ts";

it("groups canvases by project, keeping the most recent first", () => {
  const doc = (project: string, name: string) => summarize(createDoc({ project, name, width: 1, height: 1 }));
  const groups = groupProjects([doc("B", "new"), doc("A", "x"), doc("B", "old")]);
  expect(groups.map((g) => [g.name, g.docs.map((d) => d.name)])).toEqual([["B", ["new", "old"]], ["A", ["x"]]]);
});

it("finds the color that stands out, ignoring gray and transparent pixels", () => {
  const black = [0, 0, 0, 255];
  const clearRed = [255, 0, 0, 0];
  const blue = [0, 0, 255, 255];
  expect(dominantHue([...black, ...clearRed, ...black, ...blue])).toBe(264);
  expect(dominantHue([...black, ...clearRed])).toBeNull();
});

it("numbers names that are taken", () => {
  expect(uniqueName("Pig", [])).toBe("Pig");
  expect(uniqueName("Pig", ["Pig", "Pig 2"])).toBe("Pig 3");
});
