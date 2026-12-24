// Made by course.py from the original pictures; no names were used to choose. A sheet is one course when a picture lies between
// its neighbours (median distance to their mean, 1 = unrelated, .87 = noise, .72 = turning objects, below .65 = course).
// Bit i: picture i and i + 1 lie close together (at most .2, and .6 of the distance of pictures far apart; more shows double outlines); last bit: last to first.
// Left out: sheets that never get far from their first picture (.2; writing that lights up line by line), and sheets where fewer than half the steps are close.
// Left out by eye after passing the measurement: pt_lifeday_s04 and pt_ambient_centipede_red, figures whose limbs show double.
// Materials with a second form of their program (draw/ParticleForm.inc) only.
{ "shader/pt_animated_fire_trail.sht", 16, 0x07fe }, // 0.62, 51 emitters
{ "shader/pt_animated_ice_trail.sht", 16, 0x07fe }, // 0.61, 3 emitters
{ "shader/pt_cryoban_explosion.sht", 16, 0x1ffe }, // 0.54, 8 emitters
{ "shader/pt_explosion_lg.sht", 16, 0x0fff }, // 0.40, 26 emitters
{ "shader/pt_looping_fire_space.sht", 16, 0x7fff }, // 0.64, 18 emitters
{ "shader/pt_matt_explosion_16frames.sht", 16, 0x0ffe }, // 0.49, 33 emitters
{ "shader/pt_missile_pulse_flame.sht", 16, 0x7fff }, // 0.44, 16 emitters
{ "shader/pt_smoke01.sht", 16, 0x7dff }, // 0.39, 17 emitters
{ "shader/pt_smoke_twisting.sht", 16, 0x1ffb }, // 0.47, 4 emitters
{ "shader/pt_smoke_twisting_2.sht", 16, 0x1ffb }, // 0.47, 3 emitters
