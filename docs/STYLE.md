# Writing SWG Web Client documentation

Edit the Markdown file for the task you’re changing. Put installation commands in the [build guide](../native/README.md), player instructions in [Playing and settings](PLAYING.md) and measurements in the [performance guide](performance/README.md). Link to the instructions from other pages so they stay in sync.

Use **SWG Web Client** or **Web Client** for the product. **Classic** names the graphics mode. Keep command names and filenames exactly as written in the source.

## Choose a format

Use a numbered list when the order matters. Name the control exactly as it appears in the client and give the reader a way to check the result.

| If you are documenting | Include |
| --- | --- |
| A command | Working directory, prerequisites, command and expected output |
| A setting | Label, default, allowed values and when the change takes effect |
| A file | Which program reads it, where it belongs and how to restore it |
| A failure | The message or symptom, the first check and the recovery step |

For example, **Choose client folder** takes the directory containing `client.cfg`. After you select **Use folder**, look for **Game files ready** and check the displayed path. Those details distinguish the SWG installation from the repository you built.

## Show a measurement

Name the revision, hardware, scene, renderer, resolution, frame cap, clock and sample window. State what the test measured and what it excluded.

The [model queue replay](performance/world-streaming.md#measure-a-queue-burst) times a C++ algorithm. To compare the frame rates players experience, [record comparable sessions](performance/desktop-and-web.md#compare-a-desktop-and-browser-session) in the same scene.

## Review a change

1. Follow the instructions in a fresh shell or browser profile.
2. Check relative links and heading anchors in the GitHub preview. Pin links to external code to the revision you tested.
3. Hide the images and confirm the instructions still work. Give each diagram a text alternative that explains the result.
4. Remove personal paths, account details, local settings and game files from examples.

[Documentation index](README.md)
