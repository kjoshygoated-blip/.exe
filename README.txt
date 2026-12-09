JASON ENGINE - only 3D models + code
====================================
Get the .exe: see BUILD_THE_EXE.txt (no Node needed).

1. Import FBX  - your map pieces and your character. Gizmo: W move, E rotate, R scale.
2. Select your character, tick "Main character".
3. Mixamo: click "Open Mixamo", upload your character, choose animations,
   Download as FBX with "Without Skin". Tick "Auto-import FBX files I download" and each
   download is added to the character automatically (Idle/Walk/Run/Jump are auto-assigned).
   Mixamo has no public API, so the browser download is the official way.
4. Scripts - each object has a code box: onStart(api), onUpdate(api, dt), api.play('Name') plays an animation.
5. Play to test, Export .exe to make your game folder.
Tick "Solid" on map models so the character collides with / stands on them.
