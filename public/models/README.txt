Place custom character GLB files in this folder:

  /public/models/swordsman.glb   (served at /models/swordsman.glb)
  /public/models/fourarms.glb    (served at /models/fourarms.glb)
  /public/models/wizard.glb      (served at /models/wizard.glb)

Supported formats:
- Standard GLB
- Draco-compressed GLB
- Meshopt-compressed GLB

Automatic alignment:
- Scaled to 1.8 units tall
- Feet aligned to Y = 0
- Centered on X and Z
- Per-character rotationOffsetY can be tuned in src/game/fighters.ts

Recommended animation clip names (case-insensitive substring match):
  idle, walk, jump, crouch, block, light, heavy, special, super, hit, knockdown, win

If a GLB is missing or fails to load, the game automatically uses the built-in articulated placeholder model.
If a GLB has no skeleton or animation clips, the whole model is animated in code.
