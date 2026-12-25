# What counts as proof

The render report is the one source. The stage's page writes it after every draw, and the stage keeps the newest per states file, under the content hash of the file and the components it mounts.

| State | Means |
| --- | --- |
| `drawn` | A browser mounted the story and its box has size and content |
| `empty` | It mounted to nothing: a 0×0 box, or no words, media, control or painted box |
| `failed` | It threw: `error` names the message and its `file:line:column` |
| `unseen` | No browser drew it since its file or a component it mounts changed |
| `unshown` | The page did not show it at its width (a phone's graph, one frame at a time): neither drawn nor empty. The stage keeps the last draw of the same content that did show it, so you rarely see it; `render: true` draws it now |

`by` says which browser drew it: `panel` (the person's) or `stage` (the daemon's, in the machine's own Chromium, when no panel has the graph open). `artifact_read({ render: true })` draws it now; `artifact_create` draws it on the daemon by itself when no panel did within a few seconds.

Claim a state only after the report says `drawn` for it; claim a move only after `moves` lists what it fired; claim a hover, a press or a selection only after its delta names the change and its fill takes its container's contour; claim that the live piece answers a press only after a story's `play` made that press and its frame shows the answer. A picture (`png: true`, with `state` for one frame) is for what only drawing decides: a contrast, a seam, an alignment the boxes cannot show. Ask for it last; it costs thousands of tokens where a delta costs a hundred.

## Ask one thing of a frame

Each is a field of the `state` you read, and each answers in words what a picture would leave you to guess:

- **One piece**: `part: "LiveDot"` answers what it is, its box and the `file:line` that writes it; with `png: true` the picture is cut to it. A name is a component's as `parts` gives it, else a CSS selector; a name several share answers the list, each with the number to send (`LiveDot#2`). `part: { x, y }` answers what stands at a point of the frame's picture.
- **A motion**: `strip: [0, 25, 50, 75, 100]` poses it at those percents of its run in one picture, with each animation's values there. It is the story's `play`, the `interaction`'s transition, or the loops the state runs; a whole screen's strip is cut to its `part`.
- **Reduced motion**: `reducedMotion: true` draws the frame as for a person who asks for less motion; with `strip`, it says what still moves.
- **Alignment and tokens**: `layout: true` on the read lists each near-miss and off-grid spacing with its `file:line`, and the token that gives each colour and spacing. A colour with no token was written by hand.

On a task, the design system's verifier reads the same report through `artifact_read`, and runs by itself. In a chat it runs when asked: `artifact_read({ id, verify: true })` starts a round; nothing in the person's panel starts one against the project's design system, and its verdict comes to this session as a message. A round on the same files that is checking, or already gave its verdict, is not started again: the answer says which.
