# Writing Classic documentation

Start with the task the reader wants to complete. Put the shortest working procedure first, then explain how to check the result and recover if it fails.

## Choose a format

- Use plain Markdown. Keep READMEs focused on requirements, commands and links to detailed guides.
- Use numbered steps when order matters and tables for settings, limits or comparisons.
- Show the command, the directory to run it from and the expected result. Mark optional settings and identify the default.
- Link to source files relative to the article. For an external comparison, link to the exact revision.

## Show a measurement

Give the revision, hardware, renderer, scene, resolution, cap and sample window. Explain which clock supplied each value. A queue replay measures queue work. Use a matched run of the game to compare frame rates.

See [measurement examples](performance/measurements.md) and the [test procedure](TESTING-AND-BENCH.md).

## Review a change

1. Test the instructions in a fresh shell.
2. Check the links and heading anchors in GitHub’s preview.
3. Verify that the text explains each figure even when images are hidden.
4. Keep personal paths, local settings, account data and game assets out of the examples.

[Documentation index](README.md)
