# How to draw a character

What makes an anime drawing look expensive, how the pet does each thing and where to change it. Use this before you create or change a character, an outfit or a spell.

## What was missing

Neve and Carmim of December 2026, next to major productions, from most to least serious:

1. **No lines.** Anime is line with color inside. The file already carried the outline, and the pet did not draw it.
2. **No cast shadows.** The bangs cast no shadow on the forehead, nor the chin on the neck, nor the bow on the chest. The pieces looked glued on.
3. **Gradients everywhere.** A soft brush on a 3D mesh looks like plastic.
4. **Gray shadows.** Darkening without shifting the hue leaves the skin dirty and the black dead.
5. **Equal detail everywhere.** Fine strands and strokes of the same width become noise. It lacked one big shape, a few medium ones and some small ones.
6. **Empty face.** Small eyes, big cheeks, a blurry nose, a wide mouth with no dark point at the corners.
7. **Cornered silhouette.** Sleeves, bows and frills showed the polygons.

## What the productions do

| Practice | Where it comes from | Here |
|---|---|---|
| Little texture detail, two or three tones | Neople, which studied *Violet Evergarden* | flat paint; the shader's light makes the shadow |
| A separate shadow color for face, hair and clothes, vivid and never gray | Neople | the `shade` of each material |
| More lines on the hair and collar, instead of more texture | Neople | an outline on each lock and lines painted with a fine tip |
| Brows and lashes visible over the bangs | Neople, *Star Rail* | the `lash` material, drawn again on top. The iris too, but only through a clear fringe: drawn nearer than that, it shows through a closed lid |
| Light face, with a drawn shadow rather than one computed from the mesh | *Re:Zero*, *Guilty Gear Xrd*, *Genshin* | paint the fringe, nose and chin shadows on the face, and the lip shadow on the moving mouth |
| Drawn hair highlights that fade out of the light and at the sides | *Star Rail* | the material's `light` image |
| Any flaw in the normals becomes a blotch | *Guilty Gear Xrd* | smooth normals, no `normal map` |

The light exists twice: in the pet, in `blood-pet/rika/win/her.hlsl`; in the panel, in `web/src/luz.js`. Whoever changes one changes the other.

## Rules

### Line
- It takes the color of the area it closes, much darker. Pure black only on the lashes.
- It varies: thick on the silhouette and where cloth is heavy, thin inside, and it ends in a point.
- Inside, it marks seams, folds and overlaps. Remove any stroke that does not explain a shape.

### Light and shadow
- Two tones with a clean edge. A third one only deep in a fold.
- The shadow shifts hue: skin toward coral, white toward lilac or rosy cream, black toward wine or night blue, gold toward reddish brown.
- What is in front casts a shadow on what is behind. On the face, draw hard-edged shadows instead of projecting them from the mesh. Check their placement with the chin high.
- Pure white is only for the highlights of the eyes, the hair and metal.

### Face
Use the line and color of the *Re:Zero* anime, never the character. Neve and Carmim are women in their twenties. Draw a longer taper from cheekbone to chin, almond eyes with lifted outer corners and a colored lower lip. Neve has a soft gaze and a swept fringe. Carmim has a sharper wing, a beauty mark and an uneven smile.

These measurements from the front face sheet, divided by the face width at eye height, are references, not targets for an adult jaw.

| Measurement | *Re:Zero* | *Relink* and *Ryza 3* |
|---|---|---|
| Eye to chin | 0.71 | 0.57 to 0.66 |
| Width at mouth height | 0.74 | 0.65 to 0.68 |
| Iris width and height | 0.16 and 0.19 | 0.17 to 0.19 wide |
| Distance between the pupils | 0.64 | 0.60 to 0.63 |
| From eye to nose, and to mouth | 0.39 and 0.71 of the way to the chin | |
| Mouth width | 0.19; in a wide smile, 0.40 | 0.28 |

Each character has her own in `FACE`, in her `scripts/build-*.mjs`. The VRoid face base already almost matches the sheet: change little, and compare after each change.

- The outline is a single arc, from cheek to chin, with no corner and no straight stretch. A corner at the cheek with a straight line to the chin reads as a skull.
- Very wide round eyes and a big white highlight also turn into a doll.
- From the eye to the top of the hair is 1.95 times the distance between the pupils. Above that, the forehead becomes a wall. `crown(...)`, in `scripts/figura.mjs`, makes this adjustment.
- The mouth is a drawing that lies on her face (`scripts/boca.mjs`): one closed line, teeth on top, a dark back and a tongue below. Her own lips stay shut under it. A mouth that is a hole in the mesh drags the cheeks, and they fold: the folds show as cracks around it. Each shape is five numbers: width, corners, middle, opening, how square.
- At the size in use, only the iris color, the lash line and the mouth line survive. The shader reinforces all three.
- The eyes sit in the lower half of the head.
- The iris is tall and small in its white, about half of the eye's width; the upper lid cuts it and the lower lid almost touches it. A larger one is a doll's.
- From the iris outward: a thick lash that thickens toward the outer corner, a tip in the character's color, a thin crease above, the lash shadow on the iris and the white.
- Inside the iris: a dark rim that opens below, where the light comes out; a dark top; two lines of light around a thin pupil; a large highlight above and a small one on the opposite side.
- A shut eye is one line. Over the top it is joy, under it is sleep or a blink. A slope towards the nose is anger (`shutEyes` in `scripts/rosto.mjs`).
- The white of the eye is never white: it is light, with a shadow on top.
- The nose is a minimal mark. The mouth has a dark seam and a small light on the lower lip. Move the lip with the mouth, not the skin texture.
- The chin is small, with a rounded tip.
- Use a broken wash across both cheekbones and the bridge of the nose, never circles. Keep it in the mood map, not the base complexion. Anger gets no blush.

### Expression
- Her face is where every feeling comes from, so each one must be read in a second, without its name. Test it blind (`docs/judge.md`).
- What says what: the mouth carries joy, the brow carries sadness and anger, the size of the iris carries fright and fury, the lower lid carries contentment. Move all of them or the face stays calm with a detail on it.
- **A strong face is her own face taken further, never a drawing put over it** (`toons` in `poses.json`). The eye opens a third more and gets a line below, the iris shrinks to a point or goes, the mouth is half as large again and lopsided. Lashes, brows and line stay hers. Round white eyes and thick arrows pasted on her are a sticker, whatever their quality.
- A fright or a rage also darkens her face from her fringe down: `gloom` above 1. A fright is violet, fades above her eyes and has thin strokes in it (`TON_Gloom`); a rage is red (`blush` above 1 too) and ends on a hard edge under her eyes. It ties the marks to her face.
- An open mouth moves her jaw: down with a scream, wide with clenched teeth (`JAW` in `boca.mjs`). It narrows with her jaw, or its corners hang in the air when she turns. Look at every strong face from the side too.
- A mark has its own part of the picture, no larger than itself (`BOXES` in `toon.mjs`): a line softer than those of her face is a sticker.
- She cries with her eyes: large lights that run together in the iris, brows up at the nose, a square mouth that trembles. The water runs over her lower lid with no line between it and her eye, in one long round tear and a short one. A band down her cheeks, and drops that float on them, were tried: both look glued on.
- Each strong feeling has a mouth of its own (`Cry`, `Gape`, `Teeth`, `Wave`, `Cat` in `boca.mjs`). The same mouth twice makes two feelings one.
- Marks help and do not act: tears, a drop, a vein, a flush, a star in the iris (`scripts/toon.mjs`). Large enough to read, with the colour of her line, over the hair where they fall on it.
- It comes in on one frame, a little too large, and leaves on one frame. It stays about a second and a half, and it is rare (`toon.blood`): seen every minute, it is worth nothing.
- A brow bends as one curve and the fold of the lid goes with the lashes (`oneCurve`). The sample moves them a piece at a time.
- In sadness, the outer corner of the eye drops and the brow rises near the nose. In anger it is the opposite. The VRoid base barely does this: the shapes are in `acting`, in `scripts/rosto.mjs`.
- The head lowers only a little: from above you see only hair.
- The face has color: it blushes with shame, joy and affection; the shadow comes down from the forehead in anger and seriousness. These are the `blush` and `gloom` of each emotion in `poses.json`, painted in the face's `moods` image.
- The color arrives more slowly than the gaze.

### Body
- Narrow shoulders, a defined waist, full hips and thighs, slim shins and ankles. The bust is full below and slopes gently from above.
- Each character's measurements are in `figure(...)`, in `scripts/figura.mjs`: it moves body and clothes together, without touching the bones.
- In percent of her height, from the sheets: waist 11 wide at 68, hips 19.8 at 53, one thigh 8.6 at 50 and still 7.6 at 41, the knee 4.8 at 28, the calf 5.2 at 20, the ankle 3.0 at 11. The thigh stays full to its middle. A knee pinched on both sides reads as a doll's joint.
- The knee is at three tenths of her height, so that thigh and shin are about as long. The VRoid sample has it at a third. `LOWERED` in `scripts/juntas.mjs` lowers bones, mesh and clothes together; then run `build-anim.mjs` and `build-roupas.mjs`.
- She is about seven heads tall. `size` in `crown(...)` makes the head smaller, hair and expressions included.
- Seated, the cloth goes with the thigh to the knee (`OVER_KNEE` in `build-neve.mjs`), and only as the thigh nears level (`carried` in `blood-pet/rika/rig.blood`): slid along from the first degree, the whole front stands out under her waist like a box. A knee higher than her hip tips it up by half as much, until the thigh is so steep (`STEEP`) that the cloth just lies on it from the crease.
- Where a coat is open over a short skirt, the skirt and the coat's edges turn with the thigh while she is on her feet, and settle onto it as it comes level (`Under` in `build-carmim.mjs`; `Wrap` and `SETTLES` in the engine). There the knee bone draws the front chains along her thighs only on a seat: at a run they stood ahead of her knee as a box over an empty gap.
- What hangs from her lies on what she sits or lies on, which is as low as the lowest of her (`sits_on`). Her thighs and her seat have colliders all the way (`vroid.mjs`): cloth falls through any gap when she lies down.
- A skirt has weight: it keeps part of the shape it was drawn with and hangs the rest of the way (`HANGING` in `scripts/medidas.mjs`). Down her front too the cloth is on spring chains, which hang from the bone over her knee. That bone takes back what the thigh slides it by, so the front hangs from the knee; the fold behind moves only when both thighs are up (`Goes` in `model.blood`). Judge cloth in motion with the `film` scene: a still frame shows it already at rest.

- From the side, the forehead, the tip of the nose and the chin are almost in a straight line, with the mouth inside it. `depth` in `scripts/rosto.mjs` handles the depth. If you change only the front, a muzzle appears when she looks up.
- Check the jaw in five views: front, three quarters, profile, head lowered and head raised.
  - From the side, the lower edge rises in an almost straight line from the chin to below the ear.
  - Cheeks too wide at that height become a box in three quarters. Too narrow, they become a V when she lowers her head (`cheeks` and `short` in each `build-*.mjs`).
- The cheeks and the jaw are one smooth skin (`scripts/lisura.mjs`): the sample folds at an edge from the ear to the chin, and that edge was a straight outline with a corner in every view but the front. `full` keeps the lower cheek round seen from above, `chin` draws the small point.
- Looking down, the outer corners of eyes and brows rise on the screen and a calm face glares. The engine turns them the other way (`bowed` in `poses.blood`).
- Bangs: one arc. In the middle they end above the brow; at the temples they come down and become the lock beside the face, with no break. Five or six strokes in unequal groups, never a comb. The tip fades into the skin following the arc (`hem` and `fade` in `scripts/franja.mjs`).
- Arm: relaxed, the elbow falls at the waist and the wrist near the groin. The VRoid arm already meets the rule (751 mm against 754 for the groin), but on Elsa's sheet it looks about 80% of that. `ARM` in `scripts/juntas.mjs` sits in between, at 0.87. It shortens bones, mesh and clothes together; the hand keeps its size. Measure before you change it: an arm that looks long is usually a locked or flared elbow.
- At rest and in almost every gesture, the elbow hangs beside the body. An elbow flared at chest height looks broken (`hand` in `scripts/anim/act.mjs`).
- The skeleton takes the step first. Eleven damped masses follow it (`flesh.blood`), including movement of the window. At rest only gravity, breath and contact remain. The spine follows the weight transfer without sliding the feet.
- Skin, fitted cloth and trim share one smooth field in the bind pose (`give` in `win/her.hlsl`). Fade it out towards loose hems; leave the hanging folds to their own springs. Do not also run the VRM `Bust` springs.
- `--check-weight models/neve.vrm` reports peak travel from the starting equilibrium and settling to within 0.25 mm at 30 and 60 Hz. Check both characters. Use `RIKA_HZ` to set the rate of a film.
- The body is solid live (`blood-pet/rika/body.blood`). It measures itself from the mesh, keeps the arms out of the torso and out of each other, stops the elbow from locking and limits the wrist. `pi-avatar --check-body models/<her>.vrm` runs every gesture in less than a second and reports what fails, recorded and live, her collar and her sleeves included.
- Her head is as round as her face and the hair on it, measured in 128 directions. The whole arm is kept out of it, upper arm and elbow too, and the neck gives 40% of the way.
- A collar that stands has bones of its own (`Collar_*`, `standing` in `scripts/pano.mjs`): cloth pinned to her neck goes through her jaw as soon as she turns.
- Several things shut her eyes at once: a smile, the eyes of joy, a blink, a gesture. Each brings the lid all the way down, so their sum is held at one (`shut_once` in `poses.blood`).
- A wide sleeve is cloth, not a bell. Its strands (`Sleeve_*`) go around the mouth, tied to each other; they fall and hit the arm (`springs.blood`). Each strand stays on its own side of the hand, or a bent wrist cuts through the cloth. The strands also lie on what else she wears, and two sleeves that meet lie flat on the face between the arms, so that neither goes into the other. A bell pinned to one bone merges one sleeve into the other. The lining closes around the arm near the mouth. So with a bent arm, what is behind (the sleeve itself, a lock) does not show inside it.
- Compare the whole outline, overlaid on the sheet, never a single width. These are half width by height below the eyes, all in pupil distances: 0.50 → 0.78; 0.62 → 0.73; 0.72 → 0.65; 0.86 → 0.49; 0.94 → 0.38; 1.02 → 0.25; 1.10 → 0.08; the chin ends at 1.14. Keep the width at the temples. Taper the lower cheek with `cheeks` in each `build-*.mjs` and check the outline with the head bowed.
- The arm is not a tube and is never the same on both sides. Its sheet is in `ARM`, in `scripts/braco.mjs`: how far it measures up, down, forward and back at each height.
  - A full shoulder that ends higher on the outside; thinner just before the elbow.
  - A forearm thickest a palm below the elbow, higher on the thumb side; a flattened wrist, 0.7 of the thickest part.
  - The skin takes this shape, and the sleeve states only how much room it leaves around it. Change the arm in the sheet, never in the sleeve.
- A bent elbow is two straight lines and a short corner, not a curve. Two bent tubes make a corner that sticks out 1.41 radii at 90°; on Elsa's sheet it sticks out 1.25. The engine computes this corner every frame (`point_joints` in `blood-pet/rika/rig.blood`).
- A bent knee is the same: thigh and shin are two straight lines, and the kneecap is the corner in front. Behind, thigh and calf cross in a tight crease and keep their fill (`jointed` in `scripts/juntas.mjs`). Straight, the kneecap stands a little ahead (`figure`). Her tights keep a shadow under it and one in the fold (`kneeShade`).
- The clips have 30 frames per second, and the screen shows more. `Clip.at` (in the panel, `Curva`) runs a curve through them; with straight lines, the speed changes in steps and she shakes.
- A new clip needs nothing for talk or transitions. The engine reads its posture from its own frames (`posture.blood`): how far the trunk leans, whether the hips are down, which hands carry weight. Talk and gestures are added over a seated, leaning or lying clip, and leave those arms and the legs alone.
- A change of clip takes as long as its distance asks (`BODY_MOST` and `TRUNK_WEIGHT` in `motion.blood`): the trunk first, then the arms and the head. Lying down takes longer than turning (`TIPPING`). Lying down and getting up, from a seat or from standing, she goes by `sit_side` with her knees folded (`VIA`). A stunt or a clip that travels answers at once. After a new clip, run `--check-motion models/neve.vrm` and read its `posture` line and its pairs.
- Motion limits belong to the engine, measured on the model, never to the animation. The thigh rises up to the waist of the skirt she wears (`Shape.lap`). Past that, the hip goes higher and the feet stay where they are (`Shape.crouch`). An outfit change measures again.
- Hanging from his hand, she is not a plank: the body is one pendulum, the legs are another, hinged at the hip, and the head tries to stay upright.
- Thrown, she flies with the speed of the hand. The spin also comes from the hand (`Tumble`) and completes its turns in time for the feet to find the floor. On the floor she does not stop dead: she runs, slides or skates on her ice or blood (`landings_going`).
- A hand that rests on the other stays on top of it, measured by the surface and not by the center (`THICK`, `BROAD`), and does not switch places while they touch. Without this, the fingers sink in.
- The elbow is a hinge: it bends only toward the front of the arm. The clip says where the hand and elbow are. The engine rotates the arm at the shoulder until its back is at the corner (`hinged` in `blood-pet/rika/body.blood`). Without this, the bone's tip sticks out on the wrong side and the elbow looks like a sausage. `--check-body` counts the ones that bend sideways.
- Arm bent behind the head: the hand goes to the top of the head, not to the nape. With the wrist at shoulder height, the two bones overlap and become a flipper.
- The panel follows the same rules in `web/src/solido.js`, the clothing ones in `web/src/medida.js` and the movement of the small creatures in `web/src/bichinho.js` and `web/src/bichopose.js`. If you change a number in the pet, change it there too.
- In a one-handed gesture, the other hand stays where it was: the clip does not carry that arm (`unused` in `scripts/anim/act.mjs`). Passing in front of the body, the forearm opens to the side; pointed at the viewer, it disappears behind the hand (`seen`).
- Between one joint and the next there are bones that no gesture moves (`scripts/juntas.mjs`). They split the twist along the arm, bend halfway at the elbow and knee, and push the corner outward at both. Every mesh goes through `jointed`, and the elbow bends only forward.

### Small creatures
- They are drawn by the same light, line and shade as she is, from models of their own (`scripts/build-familiars.mjs`). A flat drawing beside her looks like a sticker.
- The head is about half of the height, with the eyes low in it and far apart. At the size in use only the ears, the eyes, the light belly or mask, and the tail or wings are left: each needs a tone of its own.
- Fur is a few large tufts that end in a point, on cheeks, ears, chest and tail. Their shading leans to that of the shape below, or each one looks like a scale.
- The bumps of the face are drawn and not shaded, as on her.
- A pale mask with a skin tone makes a monkey of a bat; mauve does not.

### Things she holds
- They are models, drawn by the same light, line and shade as she is (`scripts/build-objects.mjs`), in a look of her own for each girl: another shape, not another color. Flat shapes of light are only for magic and signs.
- A thin line, two tones, and the ornament painted large enough to read at her size in use: a band, one emblem, the drawn light.
- An object is fixed to a hand, so the fingers are posed to the object: the finger shape and where the object lies on it go together (`teacup` in `scripts/anim/act.mjs`, `HELD_AT` in `scripts/anim/actions.mjs`), with a gap under 3 mm where a finger touches and no finger inside it.
- A thing is never seen small: her magic makes it at the hand at its full size, a flake of ice or of blood over the moment, and takes it back the same way (`inHand` and `magic` in `scripts/anim/actions.mjs`).
- A clip that holds something says `holds`: the pet keeps her hands where it has them, or a low hand goes to lie on the taskbar. Its fingers do not trail (`firm`).
- A hand frame such as `chest` is bowed with her: place what must stay level from how that bone is turned at that moment (`holds` in `scripts/anim/actions.mjs`).
- Judge it with `film lines`, which runs the springs and the live arm rules; a still `clip` scene does not.

### Clothes and body are separate
- Each character carries in her file the measurements of the skin under the clothes (`asset.extras.form`): the same points of the base model, in the same order. The outfit carries the measurements of the body it was cut on.
- When she dresses, the engine compares the two and moves each point of the cloth to where the skin is on the other body (`blood-pet/rika/fit.blood`). The outfit brings its own cloth bones; face, hair and skin belong to the wearer. What sat on the other one's head does not come.
- For a new body, change the measurements in `figure(...)` and the arm sheet and generate the `.vrm`. The outfits work without redoing anything.
- Ice clothes on the blood character change color on their own: blue and violet become wine (`in_blood` in `blood-pet/rika/model.blood`). White, gold and black stay.

### Hair
- First the big shape, then 5 to 9 medium locks that turn in an S, and finally a few thin loose ones.
- **The back is one mass.** Its broad locks swing as one wave that travels across her, and are cut short of their ends; about thirty small ones that leave it low down make the hem, each at its own height. Few locks that taper from the shoulders are arms, not hair.
- **It falls from the back of her head like a plumb line** and rests on her shoulder blades, on what she wears at her waist and on her skirt: 3 to 6 cm from the cloth, never drawn as a cone that opens behind her.
- **Volume** sits beside her jaw (`full` in `crown`, `scripts/figura.mjs`), not on top of her head: more there makes her look big-headed.
- A lock starts thin, fattens and ends in a point. Unequal widths, tips at different heights.
- The inner layer is darker and more saturated.
- Neighboring locks overlap up to the middle and separate only near the tip: the line rises from the gap and dies there.
- No lock starts at the top of the head. The hair there is a smooth cap, cut into 5 to 7 broad pieces that touch down to the waist (`piece` in `scripts/neve/cabelo.mjs`). A lock that leaves the crown becomes a loose strip.
- In profile, the lock beside the face sits between the eye and the ear and leaves both free.
- The highlight is a few small ovals, in groups of two or three, in a row around the head.
- One or two strokes per lock, from the root or the tip. The middle stays clean.
- **Bangs:** a curtain, not loose tufts. A tuft that ends in a point looks like wet hair, a straight bar looks like a visor, and 5 or 6 broad pieces look like six strands. Use 8 to 12 locks of different widths, with tips at close heights.
  - **Light hair** (`clear`): the tip turns transparent where there is face behind it, and is hair to the end when seen from the side. Skin color painted on the tip becomes a plate when she blushes. No outline: long lines, from root to tip, continue over the skin.
  - **Dark hair:** a few deep slits of different widths, the others only lines, and every tip hooked to the same side.
- A loose lock has its own bones, softer near the tip (`looseFrom` in `scripts/neve/cabelo.mjs`).
- **Tips:** each broad lock ends in two unequal tips: a smaller one leaves one side of it, shorter or longer. It starts as a point, from underneath; a square top looks like a patch. Loose strands only at the sides, two or three, in a long curve: a thin strand in the middle of the back looks like wire.
- **Light:** four to six separate drops, at the same height from front and side, never a band. They stay under the lamp and slide across the head when she looks down.
- **Black hair** is a warm gray (`NIGHT` in `scripts/build-carmim.mjs`), with shadow and line darker than it. True black hides every lock.

#### In motion
A big game simulates hair strand by strand, and that alone costs more than 9 ms per frame. Here a few locks are simulated and many follow them (`blood-pet/rika/springs.blood`; in the panel, `web/src/cabelo.js`):
- **It has weight.** Every joint falls with the real gravity, and gets back most of what it took to hold the next one (`PULLS`), so a root carries all the hair under it: the longer the lock, the heavier it hangs and the later its tip follows. Without that each joint would be endlessly heavier than the next, and hair floats like a ribbon (Mueller, Kim and Chentanez, "Fast Simulation of Inextensible Hair and Fur", 2012). `holds` is the force that keeps the drawn curve under all that weight.
- **It is never inside her clothes.** The springs keep the middle of a lock out; the card then keeps out every point that is drawn (`shield.blood`, `over_clothes` in `win/her.hlsl`). What is under it is a map of how far her clothes go around her trunk and each arm, measured when she loads; the skirt and the wide sleeves are put into it as they hang in that frame. Her sleeves are kept out of her trunk in the same way.
- **A lock keeps the drawn curve** (`DRAWN`): each joint aims for the place where it was drawn, not only at the previous joint. Without this, the tip first goes the opposite way.
- **Nothing is a helmet.** The hair on her skull has bones too (`topHair` in `scripts/topo.mjs`, group `HairTop`): twelve short locks around her head, that slide around it and carry the long ones. Each lock of the fringe goes as one, at a pace of its own: that opens the fringe when she moves and closes it when she stops. Over the brows and at the temples they bend little at each joint: it adds up along a lock, and lifts the fringe off the forehead.
- **A lock bends in one curve.** The weights along a chain are a quadratic spline (`strand` in `scripts/pano.mjs`), and the rows of its mesh are a few millimetres apart. Weights that go in a straight line from bone to bone fold it at each joint.
- **A lowered head does not bend the hair:** it follows where she looks, not how much she tilts. The back hair hangs plumb and her back stops it; only when she bows low does it go with her back (`LIES`).
- **What lies on her obeys her body** as the engine measured it with clothes on, not the balls in the file, which are wider than she is.
- **The lining has its own material** (`behind`): it is drawn a little further away than it is, so that it never comes through the locks over it when they swing apart.
- **The back locks hold on** to their neighbors (`HairBack`): near the head they move like a sheet, at the tips they spread.
- **Each back guide has six followers.** The first (`_late`) trails it by 30 to 80 ms. Five more carry the loose layers in `scripts/locks.mjs`. Keep the same sibling order at every joint: each follower continues the one above it, with its own delay and breeze. Followers use the same clothing clearance as their guide, even during a flip.
- **Check the silhouette in motion.** At 0.45, look from behind during `twirl`, then from the side as she stops walking. The tips should separate at different heights and close again without a jump. From the front, leave clear space between the fine locks and the sleeves.
- **A wide sleeve pushes the hair:** the engine measures the mouth of the sleeve where it hangs, and the lock passes outside it.
- **Nothing on her clothes is nailed on.** Bow loops, jewels on a cord, chains, lace, fringes, fur balls and slipper ears each have one to three bones of their own (`swing` in `scripts/pano.mjs`). What it is made of says how it moves (`MADE`): a loop springs back, a jewel is a pendulum, lace is stiff and light. A sphere behind each keeps it out of her, and what is sewn over a skirt stays on it, as the end of a sash does. A piece swings only if it is soft enough to be late on her step: check how far its tip goes by itself in a walk, not how far it goes with her. What is sewn or clasped on tight cloth stays put: buttons, buckles, clasps, pins and flowers.
- **The end of a sash or bow** hangs like a lock: its own bones (`looseEnd` in `scripts/pano.mjs`, group `Ribbon`) and the same physics. One that lies over the skirt remembers which side of it it was drawn on (`under`) and never goes underneath.
- `--check-hair model.vrm [clip ...]` tells in seconds how much of her hair is in her clothes, in which part, and how much of it is pushed in jumps; `--check-sleeves` does it for the sleeves.
- `--time-rig model.vrm` tells how much each stage of the frame costs and how the hair tip responds when she moves 10 cm.

### Clothes
- 70% calm area and 30% detail, near the face, the waist and the hems.
- Cloth has thickness: a folded hem, a lining of another color, stitching.
- A fold starts at a point of tension (shoulder, elbow, waist) and opens from there.
- **On her lap** a skirt lies on each thigh, sinks between them and falls past the knees (`lap` in `win/her.hlsl`). A lap that is one level plane is a tray.
- The edge of a garment is a line of vertices, with piping as geometry (`piping` in `scripts/enfeites.mjs`). An edge cut out in paint looks jagged.
- Metal has a dark band between two light ones. A jewel has a dark rim and top, light below and a white dot.
- The silhouette shows no polygons at scale 1.2.

## How to check
Before you show it to the owner, pass the [judge](judge.md).

0. Put the face next to one from a major production, at the same eye-to-chin height. Measuring without looking misleads, and so does looking without measuring.
1. At 1.2, at 0.45 (the size in use) and as a silhouette only.
2. On a light and a dark background, from the front, side and back, with the head straight, raised and lowered.
3. Eyes closed, mouth open and each expression.
4. At 0.45 the face must be the first thing you see.

## Sources
- [Neople: toon shading techniques](https://labs.invenglobal.com/articles/22927/natural-toon-shading-techniques-from-a-dungeon-fighter-technical-artist-at-neople)
- [Guilty Gear Xrd, GDC 2015](https://gdcvault.com/play/1022031/GuiltyGearXrd-s-Art-Style-The), read as a summary: the PDF was offline
- [StarRailNPRShader](https://github.com/stalomeow/StarRailNPRShader) and [URPSimpleGenshinShaders](https://github.com/NoiRC256/URPSimpleGenshinShaders), fan reconstructions. We only read the technique; no code came from them.

The rules for face proportions, locks and folds are common drawing practice, with no single source.
