<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/yavin.webp" width="100%" alt="The dark solar panels of a TIE fighter against the orange bands of Yavin.">
</div>

[Field guide](README.md)  /  Contributing

# Field guide style

**Start with the question a reader brought to the page.** “Why does the camera jump at 240 Hz?” leads to a better article than “Mouse processing in Classic.” The answer belongs in the first screen.

[Choose a format](#choose-a-format) · [Show a measurement](#show-a-measurement) · [Draw a figure](#draw-a-figure) · [Prepare a cover](#prepare-a-cover) · [Review a change](#review-a-change)

## Choose a format

| Reader’s question | Lead with | Example |
| --- | --- | --- |
| How do I play? | The shortest working path, then a way to check it | [Start Classic](PLAYING.md#start-classic) |
| Where did it stop? | The last thing visible on screen | [Fix a launch](NATIVE.md#troubleshooting) |
| Why does it work that way? | An action in the game and its consequence | [Zoom at 240 Hz](performance/desktop-and-web.md#keep-the-same-zoom-at-240-hz) |
| Which option do I use? | A lookup table with exact names and defaults | [Command reference](TOOLS-CLI-REFERENCE.md) |

Give each page one title. Use short headings that make sense in GitHub’s outline. Keep prerequisites and common failures visible. Put long traces, rare configurations and raw tables under a named disclosure.

Write **Choose client folder** for a button, <kbd>W</kbd> for a key and `npm run classic` for a command. Keep commands copyable. Include the working directory and the result a reader can check.

## Show a measurement

<picture>
  <source media="(max-width: 650px)" srcset="assets/interval-scale-compact.svg">
  <img src="assets/interval-scale.svg" alt="During an eight-second walk on Tatooine, the median engine interval was 16.7 ms. The longest was 51 ms, just over three 60 Hz periods of 16.67 ms.">
</picture>

**The median was 16.7 ms. One gap lasted 51 ms.** That second number explains why a player might notice a hitch in a run that averaged 58.8 FPS. The engine measured the time between calls to present a frame. The recording cannot tell us exactly when the monitor displayed it.

[See all 470 intervals and the test conditions →](performance/measurements.md#a-real-session-at-4k)

When comparing native and web, name the inputs both runs share. Record the build, scene, route, resolution, refresh rate, frame limit and hardware. Mark calculated examples clearly. If the route differs, report each observation on its own.

## Draw a figure

Give a diagram one job. A sequence needs a starting point and a direction. A comparison needs a common scale and labelled values. A chart needs a sentence nearby that preserves the result if images are off.

| Element | Use |
| --- | --- |
| Navy `#0D1E30` | Opaque background that works in both GitHub themes |
| Ivory `#F5F8FA` | Main labels, headings and reference marks |
| Cyan `#78E1DF` | Active path or measured series |
| Gold `#FFD18C` | The one observation worth a second look |
| Mist `#B3C8D7` | Units, axis labels and supporting text |

**Design the narrow version first.** On a 400-unit canvas, stack labels above values. At 920 units, bring labels alongside the same marks. Preserve the units, scale and reading order. Use real SVG text in a system font. Keep scripts, external resources and embedded HTML out of figures.

<details>
<summary><strong>Use the responsive figure markup</strong></summary>

The browser picks a layout at 650 CSS pixels. Change the paths relative to the article. Keep an ordinary `img` as the last child of `picture` so other readers can display the wide version.

```html
<picture>
  <source media="(max-width: 650px)" srcset="assets/interval-scale-compact.svg">
  <img src="assets/interval-scale.svg"
       alt="The median frame interval was 16.7 ms. The longest was 51 ms.">
</picture>
```

For a clickable chart, put the whole linked picture inside a `div`, just like the [guide index](README.md#inside-the-port). Check the link in the rendered page. A blank line inside an HTML block can change where Markdown resumes.

[GitHub image syntax](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#images) · [Accessible charts](https://www.w3.org/WAI/tutorials/images/complex/)

</details>

## Prepare a cover

Use a recognizable place or object from the game. Frame one subject in a **3∶1** landscape. Let the real mesh show at the blue edge and disappear gradually before it reaches the sunlit side. Keep titles and navigation in the document.

The [Mos Eisley cover](../README.md) uses the city’s terrain, building placements and twin suns. The camera and lighting are editorial choices in Blender. Spaceships are posed against the game’s orbital scenery. Use a capture of the running client for claims about its output.

Export a flattened WebP. Describe the subject and location in the alt text. Keep original game files, working scenes, account details and local paths out of the repository.

## Review a change

1. Follow the page from the [guide index](README.md) and run the instructions from a fresh shell.
2. Check the rendered page in light and dark themes, at 320 pixels and on either side of the 650-pixel breakpoint. Open every disclosure.
3. Read the outline and follow each section link. Check that keyboard users can reach every destination and that the main result survives with images disabled.
4. Match values to the source trace or calculation. Update the chart, alternate layout, nearby text and alt text together.

---

[← Field guide](README.md)  ·  [Tests and benchmarks →](TESTING-AND-BENCH.md)
