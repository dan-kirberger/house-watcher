# From a walkthrough video to home.yaml

A phone video plus a few measurements is enough to describe the house: rooms, doors, windows,
block furniture, wall switches and the lights they control. The video is a reference to look at;
nothing from it is textured onto the model.

**Private:** the video, stills, sketches and the resulting `home.yaml` stay on the `studio` share
(`house-watcher/`: `walkthrough/`, `home/home.yaml`, `renders/`, `NOTES.md`) and in appdata. Never put them, or details from them, in this repo, issues or PRs.

## Recording it

Put everything in `house-watcher/walkthrough/` on the `studio` share (`S:\` on the Windows PC).

1. **One clip per floor**, landscape, lights on, phone at chest height. Start at the front door.
2. **Walk slowly and say the room's name** as you go in. Stand in a corner and pan across the whole
   room, then do the same from the opposite corner. Go through every doorway without cutting, so
   it's clear which room connects to which.
3. **At every wall switch:** stop, say what it controls ("left one is the kitchen cans, right one is
   the island"), flip it on and off, and point the camera at the lights that change.
4. **Measure.** Video alone gives layout, not sizes. Write down (photo of a sketch is fine) each
   room's length and width, the ceiling height per floor, and which way north is. If that is too
   much, one measured wall per room still sets the scale.
5. **Cameras:** a photo of each one showing where it sits and which way it points.

Better than a tape measure, if there's an iPhone/iPad Pro or a phone with a room-scanning app: a
floor-plan scan per floor (PDF or image with dimensions) next to the video.

Skip anything that shouldn't be on film (paperwork, screens, people). An agent reading the video
looks at stills from it, which are sent to its model provider like anything else it reads.

## Turning it into home.yaml (for agents)

1. Work in a scratch folder outside the repo. Take stills every couple of seconds:
   `ffmpeg -i floor1.mov -vf "fps=1/2,scale=1280:-1" stills/f1_%04d.jpg`. For the spoken names and
   switch notes, transcribe the audio locally (workhorse's `transcribe` task, or `faster-whisper`).
2. No measurements? Scale from something standard in a straight-on photo (a door is about 2.03 m tall, a
   double garage door 4.88 m wide) and mark every size in the file as an estimate.
   Draw the rooms first: rectangles, sharing edges exactly (same number on both
   sides) so shared walls merge. An L-shaped room is two rectangles with an `opening` between them.
3. Then `openings`, then lights, then just enough `furniture` to recognise each room.
4. Lights: one device per Home Assistant entity, `type: light` even when the entity is `switch.*`.
   `position` is the wall switch, `fixtures` the bulbs. Before the switches are in Home Assistant, make
   up clear entity ids and rename them later.
5. Check it locally (`run-house-watcher` skill, with `HW_DATA_DIR` outside the repo), compare the view
   with the stills room by room, and turn on **Show light reach** to check each switch against what
   the video shows. List guesses for the owner to confirm.
6. Copy the result to `home/home.yaml` in appdata only after the owner has seen it; keep the old file.
