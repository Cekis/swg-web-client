# Held and excluded

The original inventory came from `wasm64-20261222-123702`. Classic includes the game, scene, options, graphics and terrain sources with their original notices and the internal test controls removed. The corresponding unpublished variants under `platform/` and `patches/` remain excluded. The Classic build uses `source/` for those files.

## Third-party SDK directories (not staged)

Proprietary or unlicensed vendor SDKs are not published; see README.md "Third-party SDKs and their replacements".

- `external/3rd/library/alienbrain110`
- `external/3rd/library/alienbrain122`
- `external/3rd/library/alienbrain123`
- `external/3rd/library/ati_compress`
- `external/3rd/library/atiDxtc`
- `external/3rd/library/atlmfc`
- `external/3rd/library/bink`
- `external/3rd/library/debugHelp`
- `external/3rd/library/DejaInsight`
- `external/3rd/library/dimm`
- `external/3rd/library/directx9`
- `external/3rd/library/dpvs`
- `external/3rd/library/java`
- `external/3rd/library/lcdui`
- `external/3rd/library/lcdui_src`
- `external/3rd/library/libjpeg`
- `external/3rd/library/libMozilla`
- `external/3rd/library/maya4`
- `external/3rd/library/maya5`
- `external/3rd/library/maya7`
- `external/3rd/library/maya8`
- `external/3rd/library/meshifier`
- `external/3rd/library/miles`
- `external/3rd/library/miles-7.2e`
- `external/3rd/library/ms_unicode`
- `external/3rd/library/nvtristrip`
- `external/3rd/library/oracle`
- `external/3rd/library/oracle_win32`
- `external/3rd/library/perforce`
- `external/3rd/library/platform`
- `external/3rd/library/qt`
- `external/3rd/library/soePlatform`
- `external/3rd/library/stationapi`
- `external/3rd/library/trackIR`
- `external/3rd/library/videocapture`
- `external/3rd/library/vivox`
- `external/3rd/library/vtune`
- `external/3rd/application/DXTex`
- `external/3rd/application/UiBuilder`
- `external/3rd/application/UiFontBuilder`
- `external/3rd/application/UnicodeTester`

## Files held (669)

| Path | Why held |
|---|---|
| `source/engine/shared/application/AddressToLine/Dbghelp.h` | Microsoft SDK header (Debugging Tools for Windows); SDK files are not published |
| `app/tests/skin_abyssin_m_body_l0.bin` | asset/data/binary type .bin |
| `app/tests/skin_hum_f_body_l0.bin` | asset/data/binary type .bin |
| `app/tests/skin_hum_m_body_l0.bin` | asset/data/binary type .bin |
| `patches/engine/client/library/clientGame/src/shared/core/Game.cpp` | undecided QA control |
| `platform/engine/client/library/clientGraphics/src/shared/RenderWorld.cpp` | undecided QA control |
| `platform/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp` | undecided QA control |
| `platform/engine/client/library/clientGraphics/src/win32/Graphics.cpp` | undecided QA control |
| `source/engine/client/application/AnimationEditor/ui/images/action_generator_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/action_weight.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/animation_action.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/bullet_grey.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/bullet_orange.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/directional_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/directional_choice_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_blue_open.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_blue.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_green_open.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_green.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_grey_open.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_grey.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_orange_open.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_orange.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_red_open.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_red.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_yellow_open.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/folder_yellow.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/idle_logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/letter_s_dark_red.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/locomotion_logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/max_time.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/min_time.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/priority_blend_animation_choice.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/priority_blend_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/proxy_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/selection_value.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/speed_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/speed_choice_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/state_link.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/string_selector_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/track_choice.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/variable_name.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/yaw_animation_choice.png` | asset/data/binary type .png |
| `source/engine/client/application/AnimationEditor/ui/images/yaw_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/action_generator_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/action_weight.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/animation_action.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/bullet_grey.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/bullet_orange.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/directional_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/directional_choice_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_blue_open.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_blue.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_green_open.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_green.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_grey_open.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_grey.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_orange_open.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_orange.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_red_open.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_red.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_yellow_open.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/folder_yellow.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/idle_logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/letter_s_dark_red.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/locomotion_logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/max_time.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/min_time.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/proxy_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/selection_value.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/speed_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/speed_choice_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/state_link.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/string_selector_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/track_choice.png` | asset/data/binary type .png |
| `source/engine/client/application/BugTool/ui/images/variable_name.png` | asset/data/binary type .png |
| `source/engine/client/application/CharacterInfoTool/bin/CharacterInfoTool.jar` | binary content |
| `source/engine/client/application/CharacterInfoTool/bin/CharacterInfoToolUI.jar` | binary content |
| `source/engine/client/application/CharacterInfoTool/bin/ojdbc14_g.jar` | binary content |
| `source/engine/client/application/CharacterInfoTool/bin/ojdbc14.jar` | binary content |
| `source/engine/client/application/CharacterInfoTool/SWODB.jpg` | asset/data/binary type .jpg |
| `source/engine/client/application/ClientEffectEditor/src/win32/icon1.ico` | asset/data/binary type .ico |
| `source/engine/client/application/ClientEffectEditor/ui/images/action_generator_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/action_weight.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/animation_action.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/bullet_grey.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/bullet_orange.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/ClientEffectEditor.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/directional_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/directional_choice_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_blue_open.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_blue.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_green_open.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_green.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_grey_open.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_grey.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_orange_open.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_orange.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_red_open.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_red.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_yellow_open.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/folder_yellow.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_1downarrow.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_align_to_terrain.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_apply_transform.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_back.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bookmark_add.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bookmark_folder.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bookmark.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bookmark_red_add.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bookmark_red_folder.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bookmark_red.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bookmark_red_toolbar.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bookmark_toolbar.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_bottom.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_center_ghosts.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_center_selection.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_console.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_down.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_drop_to_terrain.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_editcopy.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_editcut.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_editdelete.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_editpaste.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_edit.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_fileopen.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_finish.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_fit_ghosts.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_fit_selection.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_forward.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_gear.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_hud.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_random_rotate.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_redo.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_reload.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_revert.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_rotate_decrement45.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_rotate_increment45.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_rotatemode_pitch.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_rotatemode_roll.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_rotatemode_yaw.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_rotate_reset.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_start.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_top.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_undo.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_up.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_action_window_new.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_filesys_network.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_mime_document2.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/hi16_mime_document.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/idle_logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/letter_s_dark_red.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/locomotion_logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/logical_animation_name.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/max_time.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/min_time.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/proxy_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/selection_value.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/speed_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/speed_choice_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/state_link.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/string_selector_animation.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/track_choice.png` | asset/data/binary type .png |
| `source/engine/client/application/ClientEffectEditor/ui/images/variable_name.png` | asset/data/binary type .png |
| `source/engine/client/application/DatabaseObjectViewer/res/DatabaseObjectViewerDoc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/DatabaseObjectViewer/res/DatabaseObjectViewer.ico` | asset/data/binary type .ico |
| `source/engine/client/application/DatabaseObjectViewer/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/Direct3d9/src/win32/Direct3d9.cpp` | undecided QA control |
| `source/engine/client/application/Miff/sample.mif` | asset/data/binary type .mif |
| `source/engine/client/application/NpcEditor/src/win32/NpcEditor.ico` | asset/data/binary type .ico |
| `source/engine/client/application/NpcEditor/ui/images/compile.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/console.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/exit.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/new.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/open.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/p4.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/random.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/saveas.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/save.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/templates.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/wearable_add.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/wearable_remove.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/wearable_search.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/zoomhead.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/NpcEditor/ui/images/zoomroot.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/ParticleEditor/src/win32/ParticleEditor.ico` | asset/data/binary type .ico |
| `source/engine/client/application/ParticleEditor/ui/images/button_faster.png` | asset/data/binary type .png |
| `source/engine/client/application/ParticleEditor/ui/images/button_pause.png` | asset/data/binary type .png |
| `source/engine/client/application/ParticleEditor/ui/images/button_play.png` | asset/data/binary type .png |
| `source/engine/client/application/ParticleEditor/ui/images/button_restart.png` | asset/data/binary type .png |
| `source/engine/client/application/ParticleEditor/ui/images/button_slower.png` | asset/data/binary type .png |
| `source/engine/client/application/ParticleEditor/ui/images/button_stop.png` | asset/data/binary type .png |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_1downarrow` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_align_to_terrain` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_apply_transform` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_back` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bookmark` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bookmark_add` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bookmark_folder` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bookmark_red` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bookmark_red_add` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bookmark_red_folder` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bookmark_red_toolbar` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bookmark_toolbar` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_bottom` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_center_ghosts` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_center_selection` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_console` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_down` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_drop_to_terrain` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_edit` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_editcopy` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_editcut` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_editdelete` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_editpaste` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_fileopen` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_finish` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_fit_ghosts` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_fit_selection` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_forward` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_gear` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_hud` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_random_rotate` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_redo` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_reload` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_revert` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_rotate_decrement45` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_rotate_increment45` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_rotatemode_pitch` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_rotatemode_roll` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_rotatemode_yaw` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_rotate_reset` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_start` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_top` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_undo` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_up` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_action_window_new` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_blue` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_blue_open` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_cyan` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_cyan_open` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_green` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_green_open` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_grey` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_grey_open` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_orange` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_orange_open` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_red` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_red_open` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_violet` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_violet_open` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_yellow` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_folder_yellow_open` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_filesys_network` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_mime_document` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/hi16_mime_document2` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/sb_splash` | binary content |
| `source/engine/client/application/ParticleEditor/ui/images/splash` | binary content |
| `source/engine/client/application/QuestEditor/src/win32/QuestEditor.ico` | asset/data/binary type .ico |
| `source/engine/client/application/QuestEditor/ui/images/about.png` | asset/data/binary type .png |
| `source/engine/client/application/QuestEditor/ui/images/cascade.png` | asset/data/binary type .png |
| `source/engine/client/application/QuestEditor/ui/images/close.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/compile.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/console.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/exit.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/export.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/new.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/open.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/p4.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/random.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/saveas.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/save.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/table.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/QuestEditor/ui/images/tile_horizontal.png` | asset/data/binary type .png |
| `source/engine/client/application/QuestEditor/ui/images/tile.png` | asset/data/binary type .png |
| `source/engine/client/application/SetBrightnessContrastGamma/res/SetBrightnessContrastGamma.ico` | asset/data/binary type .ico |
| `source/engine/client/application/ShaderBuilder/src/win32/res/arrowcop.cur` | asset/data/binary type .cur |
| `source/engine/client/application/ShaderBuilder/src/win32/res/arrow.cur` | asset/data/binary type .cur |
| `source/engine/client/application/ShaderBuilder/src/win32/res/cur00001.cur` | asset/data/binary type .cur |
| `source/engine/client/application/ShaderBuilder/src/win32/res/cursor1.cur` | asset/data/binary type .cur |
| `source/engine/client/application/ShaderBuilder/src/win32/res/pointer_.cur` | asset/data/binary type .cur |
| `source/engine/client/application/ShaderBuilder/src/win32/res/ShaderBuilderDoc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/ShaderBuilder/src/win32/res/ShaderBuilder.ico` | asset/data/binary type .ico |
| `source/engine/client/application/ShaderBuilder/src/win32/res/toolbar1.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/ShaderBuilder/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/ShaderBuilder/src/win32/res/treeimag.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_1downarrow` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_align_to_terrain` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_apply_transform` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_back` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bookmark` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bookmark_add` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bookmark_folder` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bookmark_red` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bookmark_red_add` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bookmark_red_folder` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bookmark_red_toolbar` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bookmark_toolbar` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_bottom` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_center_ghosts` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_center_selection` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_console` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_down` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_drop_to_terrain` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_edit` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_editcopy` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_editcut` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_editdelete` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_editpaste` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_fileopen` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_finish` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_fit_ghosts` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_fit_selection` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_forward` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_gear` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_hud` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_random_rotate` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_redo` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_reload` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_revert` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_rotate_decrement45` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_rotate_increment45` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_rotatemode_pitch` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_rotatemode_roll` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_rotatemode_yaw` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_rotate_reset` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_start` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_top` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_undo` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_up` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_action_window_new` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_blue` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_blue_open` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_cyan` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_cyan_open` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_green` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_green_open` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_grey` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_grey_open` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_orange` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_orange_open` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_red` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_red_open` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_violet` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_violet_open` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_yellow` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_folder_yellow_open` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_filesys_network` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_mime_document` | binary content |
| `source/engine/client/application/TemplateEditor/src/shared/ui/images/hi16_mime_document2` | binary content |
| `source/engine/client/application/TerrainEditor/src/win32/res/arrow.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TerrainEditor/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bitmap2.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bitmap_d.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bitmapgroup.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bitmap_l.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bmp00001.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bmp00002.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bmp00003.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bmp00004.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bmp00005.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bmp00006.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/bookmark.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/copypoin.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TerrainEditor/src/win32/res/cur00001.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TerrainEditor/src/win32/res/cursor1.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TerrainEditor/src/win32/res/cursor_c.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TerrainEditor/src/win32/res/cursor_e.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TerrainEditor/src/win32/res/cursor_r.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TerrainEditor/src/win32/res/cursor_z.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TerrainEditor/src/win32/res/environm.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/floragro.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/fractalgroup.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/litebulb.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/mapview2.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/mapview.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/newname.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/propToolbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/shadergr.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/Splsh16.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/temp.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/TerrainEditorDoc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/TerrainEditor/src/win32/res/terrainEditor.ico` | asset/data/binary type .ico |
| `source/engine/client/application/TerrainEditor/src/win32/res/toolbar1.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TerrainEditor/terrainEditor.doc` | binary content |
| `source/engine/client/application/TextureBuilder/src/win32/res/construc.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/TextureBuilder/src/win32/res/drop_no.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TextureBuilder/src/win32/res/standard.cur` | asset/data/binary type .cur |
| `source/engine/client/application/TextureBuilder/src/win32/res/TextureBuilderDoc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/TextureBuilder/src/win32/res/TextureBuilder.ico` | asset/data/binary type .ico |
| `source/engine/client/application/TextureBuilder/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/AppExit.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/Bullet.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/CurArw2.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/CurArw4.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/CurHelp.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/EditCopy.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/EditCut.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/EditPast.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/EditUndo.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/FileNew.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/FileOpen.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/FilePrnt.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/FileSave.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/HlpSBar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/HlpTBar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/RecFirst.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/RecLast.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/RecNext.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/RecPrev.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/Scmax.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/ScMenu.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/hlp/Scmin.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/res/addprop.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/addsel.cur` | asset/data/binary type .cur |
| `source/engine/client/application/UiBuilder/res/alignbot.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/alignhc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/alignlft.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/alignrt.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/aligntop.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/alignvc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/app.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/arrow.cur` | asset/data/binary type .cur |
| `source/engine/client/application/UiBuilder/res/bottom.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/buttons.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/res/cursor.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/down.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/drawgrid.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/drawsel.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/folder.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/grabhand.cur` | asset/data/binary type .cur |
| `source/engine/client/application/UiBuilder/res/icon1.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/lock.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/p4.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/play.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/refresh.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/remprop.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/remsel.cur` | asset/data/binary type .cur |
| `source/engine/client/application/UiBuilder/res/reset.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/sizehigh.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/sizewide.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/snapgrid.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/UiBuilder/res/tooltip.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/top.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/UiBuilder.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/up.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/viewimag.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/zoomin.ico` | asset/data/binary type .ico |
| `source/engine/client/application/UiBuilder/res/zoomout.ico` | asset/data/binary type .ico |
| `source/engine/client/application/Viewer/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/Viewer/src/win32/res/bitmap_l.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/Viewer/src/win32/res/fixbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/Viewer/src/win32/res/hardpoint.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/Viewer/src/win32/res/mainfram.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/Viewer/src/win32/res/object.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/Viewer/src/win32/res/viewerDoc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/Viewer/src/win32/res/viewer.ico` | asset/data/binary type .ico |
| `source/engine/client/application/ViewIff/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/ViewIff/src/win32/res/IffDoc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/ViewIff/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/ViewIff/src/win32/res/viewiff.ico` | asset/data/binary type .ico |
| `source/engine/client/application/WorldSnapshotViewer/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/WorldSnapshotViewer/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/engine/client/application/WorldSnapshotViewer/src/win32/res/WorldSnapshotDoc.ico` | asset/data/binary type .ico |
| `source/engine/client/application/WorldSnapshotViewer/src/win32/res/WorldSnapshotViewer.ico` | asset/data/binary type .ico |
| `source/engine/shared/application/AddressToLine/DbgHelp.Lib` | asset/data/binary type .lib |
| `source/engine/shared/application/CoreWeaponExporterTool/build/win32/VTune/WeaponExporterTool.vpj` | binary content |
| `source/engine/shared/application/hash_plugin/hash_plugin.aps` | binary content |
| `source/engine/shared/application/hash_plugin/res/TBarLrge.bmp` | asset/data/binary type .bmp |
| `source/engine/shared/application/hash_plugin/res/TBarMedm.bmp` | asset/data/binary type .bmp |
| `source/engine/shared/application/StringFileTool/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/engine/shared/application/StringFileTool/src/win32/res/StringFileTool.ico` | asset/data/binary type .ico |
| `source/external/3rd/library/libxml2-2.6.7.win32/lib/libxml2-win32-debug.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/libxml2-2.6.7.win32/lib/libxml2-win32-release.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/libxml/c14n.lo` | binary content |
| `source/external/3rd/library/libxml/catalog.lo` | binary content |
| `source/external/3rd/library/libxml/debugXML.lo` | binary content |
| `source/external/3rd/library/libxml/DOCBparser.lo` | binary content |
| `source/external/3rd/library/libxml/encoding.lo` | binary content |
| `source/external/3rd/library/libxml/entities.lo` | binary content |
| `source/external/3rd/library/libxml/error.lo` | binary content |
| `source/external/3rd/library/libxml/globals.lo` | binary content |
| `source/external/3rd/library/libxml/hash.lo` | binary content |
| `source/external/3rd/library/libxml/HTMLparser.lo` | binary content |
| `source/external/3rd/library/libxml/HTMLtree.lo` | binary content |
| `source/external/3rd/library/libxml/.libs/libxml2.a` | asset/data/binary type .a |
| `source/external/3rd/library/libxml/.libs/libxml2.so` | asset/data/binary type .so |
| `source/external/3rd/library/libxml/.libs/libxml2.so.2` | binary content |
| `source/external/3rd/library/libxml/.libs/libxml2.so.2.4.28` | binary content |
| `source/external/3rd/library/libxml/list.lo` | binary content |
| `source/external/3rd/library/libxml/nanoftp.lo` | binary content |
| `source/external/3rd/library/libxml/nanohttp.lo` | binary content |
| `source/external/3rd/library/libxml/parserInternals.lo` | binary content |
| `source/external/3rd/library/libxml/parser.lo` | binary content |
| `source/external/3rd/library/libxml/SAX.lo` | binary content |
| `source/external/3rd/library/libxml/testAutomata` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testC14N` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testDocbook` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testHTML` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testRegexp` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testSAX` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testSchemas` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testThreads` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testURI` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/testXPath` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/threads.lo` | binary content |
| `source/external/3rd/library/libxml/tree.lo` | binary content |
| `source/external/3rd/library/libxml/uri.lo` | binary content |
| `source/external/3rd/library/libxml/valid.lo` | binary content |
| `source/external/3rd/library/libxml/xinclude.lo` | binary content |
| `source/external/3rd/library/libxml/xlink.lo` | binary content |
| `source/external/3rd/library/libxml/xmlcatalog` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/xmlIO.lo` | binary content |
| `source/external/3rd/library/libxml/xmllint` | generated build wrapper with a foreign build path |
| `source/external/3rd/library/libxml/xmlmemory.lo` | binary content |
| `source/external/3rd/library/libxml/xmlregexp.lo` | binary content |
| `source/external/3rd/library/libxml/xmlschemas.lo` | binary content |
| `source/external/3rd/library/libxml/xmlschemastypes.lo` | binary content |
| `source/external/3rd/library/libxml/xmlunicode.lo` | binary content |
| `source/external/3rd/library/libxml/xpath.lo` | binary content |
| `source/external/3rd/library/libxml/xpointer.lo` | binary content |
| `source/external/3rd/library/pcre/4.1/win32/lib/libpcre.a` | asset/data/binary type .a |
| `source/external/3rd/library/stlport453/lib/win32/stlport_vc6_static.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/stlport453/lib/win32/stlport_vc6_stldebug_static.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/stlport453/lib/win32/stlport_vc71_static.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/stlport453/lib/win32/stlport_vc71_stldebug_static.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/stlport453/lib/win32/stlport_vc7_static.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/stlport453/lib/win32/stlport_vc7_stldebug_static.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/stlport453/src/mwerks_prj/libstlport_Data/CWSettingsWindows.stg` | binary content |
| `source/external/3rd/library/tinyxml/build/win32/tinyxml_STL.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/tinyxml/docs/classTiXmlAttribute.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlBase.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlComment.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlDeclaration.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlDocument.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlElement.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlNode.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlPrinter.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlText.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlUnknown.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/classTiXmlVisitor.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/doxygen.png` | asset/data/binary type .png |
| `source/external/3rd/library/tinyxml/docs/tab_b.gif` | asset/data/binary type .gif |
| `source/external/3rd/library/tinyxml/docs/tab_l.gif` | asset/data/binary type .gif |
| `source/external/3rd/library/tinyxml/docs/tab_r.gif` | asset/data/binary type .gif |
| `source/external/3rd/library/tinyxml/lib/tinyxmld.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/tinyxml/lib/tinyxmld_STL.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/tinyxml/lib/tinyxml.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/tinyxml/lib/tinyxml_STL.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/tinyxml/src/utf8test.gif` | asset/data/binary type .gif |
| `source/external/3rd/library/udplibrary/UdpLibrary.doc` | binary content |
| `source/external/3rd/library/vivoxSharedWrapper/lib/vivoxSharedWrapper_Debug.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/vivoxSharedWrapper/lib/vivoxSharedWrapper_Release.lib` | asset/data/binary type .lib |
| `source/external/3rd/library/zlib/lib/win32/zlib.lib` | asset/data/binary type .lib |
| `source/external/ours/application/LagOMatic/LagUI/App.ico` | asset/data/binary type .ico |
| `source/external/ours/application/LocalizationTool/src/win32/LocalizationTool.ico` | asset/data/binary type .ico |
| `source/game/client/application/LaunchMeFirst/res/LaunchMeFirst.ico` | asset/data/binary type .ico |
| `source/game/client/application/SwgClientSetup/src/win32/res/SwgClientSetup.ico` | asset/data/binary type .ico |
| `source/game/client/application/SwgClient/src/win32/swg.ico` | asset/data/binary type .ico |
| `source/game/client/application/SwgCsTool/src/win32/App.ico` | asset/data/binary type .ico |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_1downarrow` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_align_to_terrain` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_apply_transform` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_back` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bookmark` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bookmark_add` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bookmark_folder` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bookmark_red` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bookmark_red_add` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bookmark_red_folder` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bookmark_red_toolbar` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bookmark_toolbar` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_bottom` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_center_ghosts` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_center_selection` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_console` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_down` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_drop_to_terrain` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_edit` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_editcopy` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_editcut` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_editdelete` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_editpaste` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_fileopen` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_finish` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_fit_ghosts` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_fit_selection` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_forward` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_gear` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_hud` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_random_rotate` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_redo` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_reload` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_revert` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_rotate_decrement45` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_rotate_increment45` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_rotatemode_pitch` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_rotatemode_roll` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_rotatemode_yaw` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_rotate_reset` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_start` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_top` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_undo` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_up` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_action_window_new` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_blue` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_blue_open` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_cyan` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_cyan_open` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_green` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_green_open` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_grey` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_grey_open` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_orange` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_orange_open` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_red` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_red_open` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_violet` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_violet_open` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_yellow` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_folder_yellow_open` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_filesys_network` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_mime_document` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/hi16_mime_document2` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/sb_splash` | binary content |
| `source/game/client/application/SwgGodClient/src/shared/ui/images/splash` | binary content |
| `source/game/client/application/SwgGodClient/src/SwgGodClient.ico` | asset/data/binary type .ico |
| `source/game/client/application/SwgHeadlessClient/src/win32/icon1.ico` | asset/data/binary type .ico |
| `source/game/client/application/SwgHeadlessClient/src/win32/icon2.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgContentBuilder/src/win32/res/SwgContentBuilder.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgConversationEditor/src/win32/res/arrow.cur` | asset/data/binary type .cur |
| `source/game/server/application/SwgConversationEditor/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgConversationEditor/src/win32/res/bitmap_c.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgConversationEditor/src/win32/res/bmp00004.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgConversationEditor/src/win32/res/childfra.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgConversationEditor/src/win32/res/conversa.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgConversationEditor/src/win32/res/copypoin.cur` | asset/data/binary type .cur |
| `source/game/server/application/SwgConversationEditor/src/win32/res/mg_cur.cur` | asset/data/binary type .cur |
| `source/game/server/application/SwgConversationEditor/src/win32/res/mg_icons.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgConversationEditor/src/win32/res/SwgConversationEditorDoc.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgConversationEditor/src/win32/res/SwgConversationEditor.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgConversationEditor/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgDraftSchematicEditor/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgDraftSchematicEditor/src/win32/res/bitmap_d.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgDraftSchematicEditor/src/win32/res/SwgDraftSchematicEditorDoc.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgDraftSchematicEditor/src/win32/res/SwgDraftSchematicEditor.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgDraftSchematicEditor/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgSchematicXmlParser/docs/Crafting Schematics.vsd` | binary content |
| `source/game/server/application/SwgSpaceQuestEditor/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgSpaceQuestEditor/src/win32/res/bitmap_d.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgSpaceQuestEditor/src/win32/res/SwgSpaceQuestEditorDoc.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgSpaceQuestEditor/src/win32/res/SwgSpaceQuestEditor.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgSpaceQuestEditor/src/win32/res/toolbar1.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgSpaceQuestEditor/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgSpaceZoneEditor/src/win32/res/bitmap1.bmp` | asset/data/binary type .bmp |
| `source/game/server/application/SwgSpaceZoneEditor/src/win32/res/SwgSpaceZoneEditorDoc.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgSpaceZoneEditor/src/win32/res/SwgSpaceZoneEditor.ico` | asset/data/binary type .ico |
| `source/game/server/application/SwgSpaceZoneEditor/src/win32/res/Toolbar.bmp` | asset/data/binary type .bmp |
| `source/nextgen/AnimationNextGen/tests/compile_shaders_d3dx.exe` | asset/data/binary type .exe |
| `source/nextgen/AnimationNextGen/tests/test_animation_nextgen` | binary content |
| `source/nextgen/AudioNextGen/catalog/test_audio_catalog` | binary content |
| `source/nextgen/AudioNextGen/catalog/test_audio_catalog.exe` | asset/data/binary type .exe |
| `source/nextgen/AudioNextGen/tests/libmock_openal.so` | asset/data/binary type .so |
| `source/nextgen/AudioNextGen/tests/test_audio_nextgen` | binary content |
| `source/nextgen/AudioNextGen/tests/test_audio_nextgen.exe` | asset/data/binary type .exe |

Not named one by one: four files of the excluded `external/3rd/library/dpvs` that were changed for this port.

## Other source variants outside the Classic build (33)

The build uses the published sound implementation and its matching combat and music code. The table records earlier versions that remain in the checkout and separate changes that remain excluded. The entries for game, terrain and graphics refer only to the original test variants. No extra checkout is required.

| Path | State |
|---|---|
| `patches/engine/client/library/clientAudio/src/win32/Audio.h` | sound repairs: earlier version published |
| `platform/engine/client/library/clientAudio/src/win32/Audio.cpp` | sound repairs: earlier version published |
| `platform/engine/client/library/clientAudio/src/win32/GameAudio.cpp` | sound repairs: earlier version published |
| `platform/engine/client/library/clientAudio/src/win32/GameAudio.h` | sound repairs: earlier version published |
| `platform/engine/client/library/clientAudio/src/win32/GameAudioWebAudio.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/Audio.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/Audio.h` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/ConfigClientAudio.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/ConfigClientAudio.h` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/GameAudio.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/GameAudio.h` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/GameAudioWebAudio.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/KeptSounds.h` | sound repairs: new file, not added |
| `source/engine/client/library/clientAudio/src/win32/KeptSounds.inl` | sound repairs: new file, not added |
| `source/engine/client/library/clientAudio/src/win32/LongSounds.h` | sound repairs: new file, not added |
| `source/engine/client/library/clientAudio/src/win32/LongSounds.inl` | sound repairs: new file, not added |
| `source/engine/client/library/clientAudio/src/win32/RoomEcho.h` | sound repairs: new file, not added |
| `source/engine/client/library/clientAudio/src/win32/SampleCacheEntry.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/SampleCacheEntry.h` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/ShortSounds.h` | sound repairs: new file, not added |
| `source/engine/client/library/clientAudio/src/win32/ShortSounds.inl` | sound repairs: new file, not added |
| `source/engine/client/library/clientAudio/src/win32/Sound2.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/Sound2.h` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/Sound2d.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/Sound2d.h` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/SoundTemplateList.cpp` | sound repairs: earlier version published |
| `source/engine/client/library/clientAudio/src/win32/SoundTemplateList.h` | sound repairs: earlier version published |
| `source/engine/client/library/clientGame/src/shared/combat/CombatEffectsManager.cpp` | needs the sound repairs: earlier version published |
| `source/engine/client/library/clientGame/src/shared/combat/CombatEffectsManager.h` | needs the sound repairs: earlier version published |
| `source/engine/client/library/clientGame/src/shared/scene/GameMusicManager.cpp` | needs the sound repairs: earlier version published |
| `patches/engine/client/library/clientGame/src/shared/core/Game.cpp` | held (undecided QA control); changed in the current build |
| `platform/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp` | held (undecided QA control); changed in the current build |
| `platform/engine/client/library/clientGraphics/src/win32/Graphics.cpp` | held (undecided QA control); changed in the current build |
