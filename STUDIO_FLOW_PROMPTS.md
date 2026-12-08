# New studio background for the lesson videos: prompts for Google Flow

## What we are replacing
Every lesson video is drawn on top of one still picture of a classroom studio (`oracle-runner/assets/studio/plate_empty.png`, 2560 x 1440). The big screen in the middle is where the lesson cards (text, contract pages, steps) are drawn; Soomy (the robot) stands on the left, Indoo (the jellyfish helper) sits at the bottom right. Both are separate pictures laid over the studio, so **the new studio picture must be empty: no robot, no jellyfish, no people.**

Where things must be (as a share of the picture, measured from the top left):

| Thing | Left to right | Top to bottom |
|---|---|---|
| The big screen (cards go here) | 31% to 69% | 27% to 66% (about 39% x 39%, shape exactly 16:9) |
| Soomy stands here (keep it clear: floor, wall, a window) | 6% to 27% | 38% to 95% |
| Indoo sits here (keep it clear: floor) | 80% to 96% | 68% to 100% |

The screen is flat and seen head-on (no tilt). The lesson cards are drawn into a perfect rectangle there, so a tilted or curved screen would look wrong.

## Rules for the picture (put these in front of Google)
1. 16:9, as large as Flow allows (2560 x 1440 or more). Still picture only.
2. **Screen face: a plain, flat, very dark navy panel, completely blank.** No text, no logo, no interface, no glow pattern, no reflection of the room on it (we draw the glass shine ourselves).
3. **No text, letters, numbers or logos anywhere** (AI draws them wrong). The round SpotCLM badge on the wall can be a plain empty circular badge.
4. No visible Google or Veo watermark in the picture. If Flow adds one, tell us before you send it.
5. Colours of the brand: navy #0A255C, blue #2563EB, sky blue #5BC8F5, white. Friendly, glossy 3D look, like a premium animated film, not photoreal and not dark or gloomy.

## Prompt A: a new studio, same layout (use this first)
```
Wide 16:9 cinematic 3D render of an empty, bright, friendly futuristic classroom studio for an online learning academy, in the style of a premium animated film (clean glossy 3D, soft global lighting, gentle bloom). Camera at eye level, looking straight at the back wall, perfectly symmetrical and level.

In the centre of the back wall is one very large flat wall-mounted display, seen exactly head-on with no tilt and no curve, a perfect 16:9 rectangle that fills about 39 percent of the picture width, its centre slightly right of the middle of the picture and slightly above the middle. The display has a slim glossy white frame with a thin glowing sky-blue edge light. The screen face is a plain, flat, completely blank, very dark navy panel with nothing on it: no text, no logo, no interface, no reflection.

Behind and around the display: a deep blue feature wall with a soft light gradient, a tall window on the far left showing a calm starry night sky and a large soft moon, a wooden bookshelf on the right full of colourful books, and two clean white student desks at the far right front. Ceiling with long white light panels. Glossy navy-blue floor with soft glowing light rings and a clear open floor area on the left side where a character will stand, and a clear open floor area at the bottom right.

Colours: navy blue, bright blue, sky blue and white, a few warm accents from the books and wood. Depth of field: the room softly blurred, the display sharp. No people, no robots, no characters, no animals. No text, letters, numbers or logos anywhere. No watermark.
```

## Prompt B: improve the studio we already have (use the current picture as the reference)
Attach `oracle-runner/assets/studio/plate_empty.png` in Flow as the reference image, then:
```
Use the attached picture as the exact layout reference. Keep the camera angle, the position and size of the big wall display, the window on the left, the bookshelf on the right and the open floor areas exactly where they are. Redo it as a more premium, brighter, more polished 3D animated-film render: better materials (glossy white and brushed metal, clean glass), richer soft lighting, subtle bloom, cleaner floor reflections, sharper detail on the display frame, more depth in the room. The display screen stays a plain flat blank very dark navy panel, seen head-on, with no text, no logo, no reflection. No characters, no robots, no people, no text or logos anywhere, no watermark. 16:9.
```

## Prompt C: a bigger "hero" screen (more room for the lesson content)
The lesson content is easier to read on a larger screen. This asks for about 50 percent of the width and leaves a smaller space for Soomy. (We would then place Soomy a little smaller; tell us if you like this one.)
```
Wide 16:9 cinematic 3D render of an empty bright futuristic classroom studio in a premium animated-film style. One very large flat wall-mounted display fills about half of the picture width, seen exactly head-on with no tilt or curve, a perfect 16:9 rectangle, centred slightly right, with a slim glossy white frame and a thin glowing sky-blue edge light. Its screen is a plain flat blank very dark navy panel: no text, no logo, no interface, no reflection. Thin translucent blue glass shelves with a few small plain decorative objects float on each side of the display, a tall window with a starry night sky at the far left, a bookshelf of colourful books at the far right. Glossy navy floor with soft glowing rings and a clear open floor space at the left and at the bottom right. Colours: navy, bright blue, sky blue, white. Soft depth of field. No people, robots or characters, no text, letters, numbers or logos anywhere, no watermark.
```

## How to use Flow
1. Open Flow, choose the image option (not video), 16:9, and make 4 options for each prompt. For B attach the reference first.
2. Pick the best one or two. Upscale to the largest size Flow offers and download as PNG (not JPEG).
3. Check: screen blank and flat, no text anywhere, no characters, no watermark, Soomy's area and Indoo's area clear.
4. Send the PNG files. We measure the four corners of the screen, put the lesson cards into it, check Soomy and Indoo against the floor, and render a test lesson before replacing anything. The old studio picture is kept, so we can go back.

## Why not video?
Flow's video (Veo) makes 4 to 8 second clips at 720p with a watermark on some plans, and it garbles text. The studio is a still picture, so the image option is the right one and it costs far fewer credits.
