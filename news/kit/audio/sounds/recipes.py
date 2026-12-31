"""The 28 sounds, each a few layers of recordings (layers.py). A recording is called by the name that packs.json gives it. All numbers were
set by measuring: a sound has to be heard on a phone too, which plays hardly anything below 200 Hz.
"""

import numpy as np

import layers
from layers import Layers, SR, m, ns, turn

# LUFS in the 0.4 s round the hit, and how many dB the limiter may hold
FAMILY = {
    "hit": (-15.0, 14),
    "thing": (-16.0, 14),
    "small": (-18.5, 12),
    "click": (-18.0, 9),
    "air": (-15.5, 7),
    "long": (-15.5, 6),
}


def steel_slam():
    s = Layers(0.32, 2.3)
    s.lay("metal_12", -16, hp=200, pt=0.47)
    s.tight()
    s.lay("metal_08", -1)
    s.lay("v2_metal_hit_01", -1, speed=0.86)
    s.lay("bfh1_hit_02", -2, speed=0.85, drive=2.0)
    s.lay("metal_slam_01", -3, speed=0.8)
    s.lay("gong_02", -9, speed=0.62, hp=120)
    s.lay("pan_32", -15, speed=0.42)
    s.lay("pan_19", -11, speed=0.6, cut=(0, 1.6))
    s.lay("metal_button_press2", -11, at=0.105, speed=0.8)
    s.lay("metal_interaction1", -15, at=0.19, speed=0.9)
    s.strike(5)
    s.hall(-9, 1.9, 4200)
    s.low(-7)
    s.hp(42)
    s.eq((520, 4, 0.8), (1300, 4, 0.7), (2800, 2, 0.8))
    return s


def steel_open():
    s = Layers(0.16, 2.3)
    s.tight()
    s.lay("metal_button_press1", -2, speed=0.72)
    s.lay("metal_interaction1", -3, speed=0.7)
    s.lay("bfh1_metal_hit_05", -5, speed=0.85)
    s.loose()
    s.lay("lock", -13, at=-0.09)
    s.lay("door_01", -7, at=0.09, pt=0.4, speed=0.55, cut=(0.4, 1.5), i=0.1, o=0.35, hp=150, lp=5500)
    s.lay("stone_door", -15, at=0.12, pt=0.05, cut=(0.05, 1.6), i=0.2, o=0.4, drive=2)
    s.strike(4)
    s.hall(-9, 1.8, 4000)
    s.eq((900, 2, 0.8))
    return s


def rubble():
    s = Layers(0.4, 2.2)
    s.tight()
    s.lay("qubodupimpactstone", -1, speed=0.7, drive=2.5)
    s.lay("break_stone", -3, speed=0.9, cut=(0, 1.6))
    s.lay("bfh1_rock_breaking_01", -3, speed=0.75)
    s.lay("v2_stones_01", -4, speed=0.6)
    s.loose()
    for t, g, v, q, p in [
        (-0.27, -20, 0.9, "bfh1_rock_falling_04", -0.3),
        (-0.12, -15, 0.8, "bfh1_rock_falling_08", 0.3),
        (0.13, -7, 0.7, "bfh1_rock_falling_02", 0.4),
        (0.27, -9, 0.62, "v2_stones_02", -0.4),
        (0.42, -8, 0.8, "bfh1_rock_falling_01", 0.2),
        (0.61, -11, 0.75, "bfh1_rock_falling_03", -0.3),
        (0.8, -11, 0.85, "v2_stones_03", 0.4),
        (1.02, -13, 0.9, "bfh1_rock_falling_01", -0.4),
        (1.3, -17, 1.0, "bfh1_rock_falling_03", 0.3),
    ]:
        s.lay(q, g, at=t, speed=v, pan=p, mono=True)
    s.lay("bfh1_falling_04", -13, at=0.35, speed=0.7)
    s.strike(4)
    s.hall(-14, 0.9, 5000, 2)
    s.low(-8)
    s.hp(45)
    s.eq((700, 4, 0.8), (2000, 3, 0.7))
    return s


def rumble():
    s = Layers(0.75, 1.7)
    s.lay("shake", 0, cut=(0.3, 3.2), pt=1.05, drive=3)
    s.lay("cave_in", -9, cut=(0.4, 3.4), pt=2.0, speed=0.8, at=0.1)
    s.lay("v2_thunder_01", -4, cut=(0.6, 3.2), pt=1.05, drive=2.5)
    s.lay("bfh1_falling_05", -15, at=0.15, speed=0.6)
    s.hp(42)
    s.low(-5)
    s.drive(2.0)
    s.shape((-0.75, 0), (-0.55, 0.16), (-0.25, 0.5), (0, 1), (0.25, 0.85), (0.8, 0.45), (1.7, 0))
    s.eq((420, 7, 0.7), (900, 6, 0.8))
    return s


def stone_hit():
    s = Layers(0.02, 1.5)
    s.tight()
    s.lay("qubodupimpactstone", 0, speed=0.8, drive=2.5)
    s.lay("v2_stones_01", -3, speed=0.55)
    s.lay("bfh1_hit_07", -2, speed=0.8, drive=2)
    s.lay("break_stone", -5, cut=(0, 1.2))
    s.lay("bfh1_rock_breaking_01", -6, speed=0.6)
    s.lay("slam_07", -7, speed=0.7)
    s.lay("bfh1_rock_falling_02", -16, at=0.16, speed=0.8, pan=0.3)
    s.lay("bfh1_rock_falling_03", -18, at=0.3, speed=0.8, pan=-0.3)
    s.strike(6)
    s.hall(-13, 0.9, 4200, 3)
    s.low(-6)
    s.hp(42)
    s.eq((600, 4, 0.7), (1500, 4, 0.7))
    return s


def boom():
    s = Layers(0.02, 2.2)
    s.tight()
    s.lay("dull_explosion", -2, cut=(0, 2.4), drive=2.0)
    s.lay(
        "chunky_explosion", -4, cut=(0.03, 2.6), pt=0.07, drive=1.8, shape=[(0, 1), (0.3, 0.7), (1.2, 0.25), (2.4, 0)]
    )
    s.lay("muffled_distant_explosion", -3, cut=(0, 2.2), drive=5, hp=30)
    s.lay("explosion_dull", -2, speed=0.7, drive=2)
    s.lay("cannonball_tap", -6, speed=0.7)
    s.lay("v2_hit_02", -4, speed=0.8)
    s.strike(5)
    s.hall(-14, 1.5, 3500, 4)
    s.low(-7)
    s.hp(40)
    s.eq((380, 6, 0.7), (900, 6, 0.8))
    return s


def riser_big():
    s = Layers(1.62, 0.22)
    s.lay("pan_32", -5, rev=True, cut=(0, 1.62), pt=1.62, i=0.004, o=0.3)
    s.lay("pan_33", -8, rev=True, cut=(0, 1.62), pt=1.62, i=0.004, o=0.3, speed=1.0, at=0)
    s.lay("pan_30", -7, rev=True, cut=(0, 1.2), pt=1.2, i=0.004, o=0.3)
    s.lay("v2_air_01", -4, rev=True, cut=(0, 1.62), pt=1.62, i=0.004, o=0.4, hp=300)
    s.lay("bfh1_breaking_01", -12, rev=True, pt=1.06, i=0.004)
    s.lay("gong_01", -11, rev=True, cut=(0.02, 1.42), pt=1.42, i=0.004)
    s.lay("v2_misc_37", -3, cut=(0.2, 1.9), pt=1.82, speed=1.0, o=0.02)
    x = m.riser(np.random.default_rng(30), 1.62, 220, 5200, 0.10)
    s.lay(x, -9, at=0, pt=1.6)
    s.shape((-1.62, 0.05), (-1.1, 0.24), (-0.6, 0.44), (-0.2, 0.78), (0, 1), (0.06, 0.35), (0.22, 0))
    s.hall(-15, 1.2, 6000, 5)
    return s


def siren():  # up, and the same down again (its own mirror)
    x = turn(layers.recording("siren_0")[ns(3.42) : ns(4.32)], 0.95)
    x = np.concatenate([x, x[::-1][ns(0.002) :]])
    s = Layers(1.0, 1.1)
    s.lay(x, 0, pt=0.947, i=0.05, o=0.05, hp=250)
    s.shape((-1.0, 0), (-0.7, 0.45), (-0.1, 1), (0.1, 1), (0.7, 0.4), (1.1, 0))
    s.hall(-9, 2.0, 5000, 6)
    return s


def lamp_on():
    s = Layers(0.04, 1.3)
    s.lay("switch_on", 0, speed=0.8)
    s.lay("light_switch_turn_on", -5, speed=0.7)
    s.lay("metal_03", -6, speed=0.9)
    s.lay("spark", -14, at=0.05)
    s.lay(
        "recharge",
        -15,
        at=0.03,
        pt=0.5,
        cut=(0.5, 1.6),
        i=0.03,
        o=0.7,
        hp=90,
        lp=6000,
        drive=2,
        shape=[(0, 1), (0.25, 0.6), (1.1, 0)],
    )
    s.hall(-11, 1.3, 5000, 7)
    return s


def lamp_off():
    s = Layers(0.34, 1.0)
    s.lay("recharge", -17, at=-0.02, pt=0.82, cut=(0.5, 0.84), i=0.12, o=0.02, hp=90, lp=6000, drive=2)
    s.lay("switch_off", 0, speed=0.66)
    s.lay("light_switch_turn_off", -4, speed=0.6)
    s.lay("metal_09", -7, speed=0.8)
    s.hall(-10, 1.4, 4200, 8)
    return s


def breaker():
    s = Layers(0.12, 1.8)
    s.tight()
    s.lay("switch_on", -1, speed=0.55)
    s.lay("metal_button_press1", -2, speed=0.7)
    s.lay("metal_slam_01", -3, speed=0.75)
    s.lay("bfh1_metal_hit_05", -3, speed=0.8)
    s.loose()
    s.lay("squeakyclick2", -12, at=-0.07)
    s.lay("spark", -10, at=0.02)
    s.lay("spark", -13, at=0.07, speed=1.2)
    s.lay("continuousspark", -15, at=0.12)
    s.lay("killconfirmed", -8, speed=0.8)
    s.strike(4)
    s.hall(-9, 1.7, 4500, 9)
    s.eq((1000, 2, 0.7))
    return s


def electric():
    s = Layers(0.12, 1.0)
    for t, g, v, p in [
        (-0.1, -12, 1.1, -0.3),
        (-0.055, -9, 0.95, 0.3),
        (0, 0, 0.8, 0),
        (0.034, -5, 1.05, -0.4),
        (0.085, -4, 0.9, 0.4),
        (0.12, -9, 1.2, 0),
        (0.19, -6, 0.85, 0.3),
        (0.26, -11, 1.1, -0.4),
        (0.31, -8, 0.95, 0),
        (0.45, -10, 0.9, 0.4),
        (0.52, -13, 1.15, -0.2),
        (0.7, -14, 1.0, 0.1),
    ]:
        s.lay("spark", g, at=t, speed=v, pan=p, mono=True)
    s.lay("continuousspark", -5, at=0.05)
    s.lay("continuousspark", -8, at=0.24, speed=0.8, pan=0.3)
    s.lay("continuousspark", -13, at=0.5, speed=1.1, pan=-0.3)
    s.lay("crackleelectricityloop", -9, at=0.12, lp=9000)
    s.lay("crackleelectricityloop", -14, at=0.5, speed=0.9, lp=9000)
    s.lay("recharge", -14, cut=(1.0, 2.0), at=0.2, i=0.02, o=0.6, drive=3)
    s.low(-8)
    s.hall(-13, 0.9, 7000, 10)
    return s


def engine_start():
    s = Layers(1.0, 2.1)
    s.lay("engine_start_up_01", -2, pt=1.02, i=0.01, o=0.2, hp=60, drive=1.6)
    s.lay("generic_car_startengine", -8, pt=1.05, at=-0.02, cut=(0.35, 1.4), speed=0.9, o=0.2)
    s.lay("v2_loop_machine_04", -5, cut=(0.5, 2.8), pt=0.55, i=0.08, o=1.3, hp=60, eq=[(500, 4, 0.8)])
    s.lay("steamboat_engine", -5, cut=(0.3, 2.6), pt=0.35, i=0.1, o=1.3, drive=3, speed=1.25)
    s.lay("loop_generator_1", -13, cut=(0.5, 2.6), pt=0.52, i=0.05, o=1.2, drive=5)
    s.lay("bfh1_hit_02", -7, speed=0.8)
    s.shape((-1.0, 0.5), (-0.1, 0.55), (0, 1), (0.5, 0.85), (2.1, 0))
    s.hall(-15, 1.0, 4000, 11)
    s.low(-7)
    s.hp(45)
    s.eq((500, 4, 0.7), (1300, 4, 0.7))
    return s


def paper_fly():
    s = Layers(0.36, 0.6)
    s.lay("snd_use_map", 0, speed=1.05, pan=(-0.6, 0.7), hp=250)
    s.lay("bookflip9", -5, pan=(-0.5, 0.6))
    s.lay("knifeslice2", -6, speed=0.75, cut=(0.1, 0.57), pan=(-0.7, 0.7), lp=9000)
    s.lay("v2_air_02", -9, at=0, speed=0.8, pt=0.2, pan=(-0.7, 0.7))
    s.shape((-0.36, 0), (-0.2, 0.25), (-0.06, 0.8), (0, 1), (0.08, 0.8), (0.25, 0.35), (0.6, 0))
    return s


def page_flip():
    s = Layers(0.4, 0.6)
    s.lay("book_flip_10", 0, hp=120)
    s.lay("bookflip9", -5, hp=120)
    s.lay("book_flip_7", -8, at=0.03, hp=200)
    return s


def stamp_hit():
    s = Layers(0.03, 0.8)
    s.tight()
    s.lay("bookclose", -2, speed=0.85)
    s.lay("wood_slam_04", -2, speed=0.8)
    s.lay("v2_hit_01", -3, speed=0.9)
    s.lay("bfh1_wood_hit_02", -3, speed=0.8, drive=2)
    s.lay("paper_sound_3", -9, cut=(0.2, 0.55))
    s.lay("metallatch", -11, at=0.12)
    s.lay("switch_01", -6, speed=0.6)
    s.lay("slam_05", -7)
    s.strike(6)
    s.hall(-16, 0.5, 4500, 12)
    s.low(-8)
    s.hp(50)
    s.eq((500, 3, 0.7), (1300, 5, 0.7))
    return s


def glass_break():
    s = Layers(0.02, 1.6)
    s.lay("bfh1_glass_breaking_01", 0)
    s.lay("glass_breaking", -3, pt=0.04)
    s.lay("bfh1_breaking_01", -6, at=0.02)
    s.lay("slam_05", -7, speed=0.9)
    s.lay("bfh1_glass_breaking_06", -9, at=0.42, pan=0.4)
    s.lay("bfh1_glass_falling_02", -8, at=0.3, pan=-0.4)
    s.lay("bfh1_glass_falling_04", -12, at=0.7, pan=0.2)
    s.lay("bfh1_glass_breaking_04", -13, at=0.95, pan=-0.3)
    s.hall(-15, 0.8, 8000, 13)
    s.eq((2200, 2, 0.7))
    return s


def metal_rattle():
    s = Layers(0.3, 1.1)
    s.lay("rattle1", 0)
    s.lay("bfh1_metal_falling_01", -4, at=0.02)
    s.lay("metalpot3", -10, at=0.12, speed=0.8, pan=0.4)
    s.lay("v2_metal_05", -8, at=0.2, speed=0.8, pan=-0.4)
    s.lay("metal_falling_02", -11, at=0.08, speed=0.75)
    s.lay("metal_sheet_03", -8, at=0.33, speed=0.8, pan=0.3)
    s.lay("metal_sheet_06", -11, at=0.52, speed=0.85, pan=-0.3)
    s.hall(-14, 0.8, 6000, 14)
    return s


def gold_clank():
    s = Layers(0.02, 1.2)
    s.tight()
    s.lay("bfh1_metal_hit_04", -2, speed=1.1)
    s.lay("pan_24", -3, speed=1.35, cut=(0, 0.9))
    s.lay("pan_11", -7, speed=1.6, cut=(0, 1.0))
    s.lay("pan_22", -12, speed=1.7, cut=(0, 1.2))
    s.lay("wood_hit_09", -6, speed=0.9)
    s.lay("metal_interaction2", -7, speed=1.1)
    s.lay("pan_24", -13, at=0.075, speed=1.5, cut=(0, 0.5))
    s.lay("clang_metal", -19, at=0.004)
    s.strike(5)
    s.hall(-14, 0.9, 7000, 15)
    return s


def mask_breath():
    s = Layers(0.75, 1.0)
    eq = [(650, 7, 1.6), (1500, 6, 1.8), (3300, -4, 1.0)]
    s.lay("breathing_tired", 0, cut=(1.2, 2.3), pt=1.46, speed=0.72, hp=330, lp=5200, eq=eq, i=0.05, o=0.2)
    s.lay("ghostbreath", -6, cut=(0.1, 3.3), pt=1.65, speed=2.1, hp=300, lp=4500, eq=eq, i=0.1, o=0.2)
    s.shape((-0.75, 0.0), (-0.45, 0.2), (-0.12, 0.85), (0, 1), (0.2, 0.8), (0.6, 0.3), (1.0, 0))
    s.lay("lightclunk2", -17, at=-0.5, speed=1.2)
    s.lay("squeakyclick1", -20, at=0.62)
    s.hall(-15, 0.35, 3000, 16, 0.004)
    return s


def wind_storm():
    s = Layers(1.2, 2.0)
    s.lay("storm_arwen_22", -1, cut=(51.0, 54.2), pt=52.25, hp=110, i=0.4, o=0.8, eq=[(500, 5, 0.7), (1200, 5, 0.8)])
    s.lay("v2_misc_37", -1, cut=(0, 4.4), pt=2.15, speed=1.25, hp=120)
    s.lay("short_wind_sound", -8, cut=(0, 3.4), pt=0.83, i=0.3, o=0.8, hp=200)
    s.lay("v2_air_01", -12, at=0.1, hp=600, i=0.3, pt=0.5)
    s.shape((-1.2, 0), (-0.6, 0.3), (-0.15, 0.85), (0, 1), (0.5, 0.75), (1.2, 0.4), (2.0, 0))
    return s


def thunder():
    s = Layers(0.06, 3.2)
    s.tight()
    s.lay("rain_thunder", -2, cut=(21.4, 25.2), hp=45, drive=2.5, o=1.2)
    s.lay("shot_01", 0, speed=0.42, hp=100)
    s.lay("v2_metal_hit_01", -9, speed=0.4)
    s.lay("v2_thunder_01", -5, at=0.45, cut=(0.5, 3.6), drive=2, o=1.0)
    s.lay("bfh1_wood_breaking_03", -11, speed=0.4)
    s.shape((-0.06, 1), (0.12, 1), (0.5, 0.8), (1.2, 0.6), (3.2, 0))
    s.strike(4)
    s.hall(-13, 2.2, 3000, 17)
    s.low(-9)
    s.hp(45)
    s.eq((450, 4, 0.7), (1300, 6, 0.7))
    return s


def ball_bounce():
    n = ns(0.5)
    t = np.arange(n) / SR
    ring = sum(
        a * np.exp(-t / d) * np.sin(2 * np.pi * (f + 22 * np.exp(-t / 0.02)) * t)
        for f, a, d in [
            (92, 1.0, 0.05),
            (188, 0.6, 0.045),
            (415, 0.5, 0.06),
            (640, 0.35, 0.075),
            (985, 0.28, 0.07),
            (1420, 0.12, 0.05),
        ]
    )
    s = Layers(0.02, 1.4)
    s.lay(m.attack(ring, 0.0015), -2, pt=0)
    s.lay("v2_hit_02", -3, speed=0.95)
    s.lay("bfh1_hit_08", -6, speed=0.9)
    s.lay("qubodupimpactmeat02", -7, speed=0.9)
    s.lay("v2_footstep_wood_03", -9)
    s.hall(-8, 1.5, 5000, 18)
    s.low(-6)
    s.eq((900, 3, 0.7))
    return s


def bed_drop():
    s = Layers(0.03, 1.3)
    s.tight()
    s.lay("wood_slam_04", -1, speed=0.72)
    s.lay("bfh1_wood_hit_02", -2, speed=0.75, drive=2)
    s.lay("v2_wood_hit_01", -4, speed=0.85)
    s.lay("slam_03", -5, speed=0.8)
    s.lay("spring_05", -10, at=0.03, speed=0.8)
    s.lay("door_spring_4", -11, at=0.12, speed=0.9, cut=(0.3, 1.4), o=0.5)
    s.lay("spring_01", -15, at=0.1, speed=0.85)
    s.lay("wood_hammer_02", -7, at=0.085, speed=0.7)
    s.lay("cloth4", -12, at=0.05)
    s.strike(6)
    s.hall(-13, 0.8, 4500, 19)
    s.low(-9)
    s.hp(45)
    s.eq((750, 5, 0.7), (1800, 3, 0.8))
    return s


def door_knock():
    s = Layers(0.02, 1.3).tight()
    for t, g, q, v in [
        (0, 0, "v2_wood_hit_03", 0.9),
        (0.205, -4, "v2_wood_hit_03", 0.93),
        (0.41, -3, "v2_wood_hit_03", 0.88),
    ]:
        s.lay(q, g, at=t, speed=v)
        s.lay("bfh1_wood_hit_03", g - 3, at=t, speed=v * 0.95)
        s.lay("wood_hit_08", g - 5, at=t, speed=v)
    s.hall(-12, 0.8, 4500, 20)
    s.low(-8)
    s.eq((600, 5, 0.7), (1800, 3, 0.8))
    return s


def heartbeat():
    s = Layers(0.05, 0.95)
    s.lay("heartbeat", 0, cut=(0.12, 1.1), drive=5, lp=2500, i=0.02, o=0.3, pt=0.25)
    s.lay("v2_footstep_wood_04", -4, lp=1100, speed=0.75, at=0.005)
    s.lay("bfh1_wood_hit_02", -8, lp=900, speed=0.7, at=0.345)
    s.low(-12)
    s.hp(48)
    s.drive(2.5)
    s.eq((360, 9, 0.7), (750, 9, 0.8))
    s.shape(
        (-0.05, 0),
        (-0.01, 0.4),
        (0, 1),
        (0.1, 0.8),
        (0.2, 0.2),
        (0.27, 0.04),
        (0.33, 0.04),
        (0.345, 0.85),
        (0.46, 0.4),
        (0.62, 0.05),
        (0.7, 0),
    )
    return s


def swish():
    s = Layers(0.22, 0.3)
    s.lay("swosh_20", -1, hp=180, speed=1.2, pan=(-0.6, 0.6))
    s.lay("knifeslice2", -3, cut=(0.24, 0.57), i=0.03, lp=9000, pan=(-0.7, 0.7))
    s.lay("swish_10", -3, speed=1.3)
    s.lay("v2_air_03", -7, speed=0.8, rev=True, i=0.02, hp=500, pan=(-0.7, 0.1))
    s.lay("v2_air_03", -9, speed=1.1, hp=500, pan=(0, 0.7))
    s.eq((1300, 3, 0.7))
    return s


def whip_big():
    s = Layers(0.45, 0.8)
    s.lay("v2_misc_37", -2, cut=(0.6, 3.9), pt=2.15, speed=3.2, hp=150, pan=(-0.8, 0.8))
    s.lay("swosh_20", -2, speed=0.7, hp=100)
    s.lay("swosh_26", -5, speed=0.6, at=-0.05)
    s.lay("knifeslice2", -4, cut=(0.1, 0.57), speed=0.55, lp=8000, pan=(-0.6, 0.8))
    s.lay("v2_air_02", -9, speed=0.9, pt=0.12, lp=9000, pan=(-0.2, 0.8))
    s.lay("v2_loop_highway", -5, cut=(1.6, 4.4), pt=2.99, speed=2.6, pan=(-0.8, 0.8))
    s.shape((-0.45, 0), (-0.25, 0.2), (-0.08, 0.75), (0, 1), (0.1, 0.75), (0.3, 0.3), (0.8, 0))
    s.hall(-16, 0.9, 6000, 21)
    return s


# ---------------------------------------------------------------- more takes of what falls often in one film


def stone_hit_2():
    s = Layers(0.02, 1.4)
    s.tight()
    s.lay("qubodupimpactstone", -1, speed=0.68, drive=2.5)
    s.lay("bfh1_rock_breaking_03", -3, speed=0.6)
    s.lay("v2_stones_02", -4, speed=0.55)
    s.lay("bfh1_hit_07", -2, speed=0.72, drive=2)
    s.lay("dull_explosion", -7, cut=(0, 1.0))
    s.lay("slam_03", -8, speed=0.8)
    s.lay("bfh1_rock_falling_07", -15, at=0.14, speed=0.8, pan=-0.3)
    s.lay("bfh1_rock_falling_01", -17, at=0.33, speed=0.9, pan=0.3)
    s.strike(6)
    s.hall(-13, 0.9, 4200, 31)
    s.low(-6)
    s.hp(42)
    s.eq((600, 4, 0.7), (1500, 4, 0.7))
    return s


def stone_hit_3():
    s = Layers(0.02, 1.4)
    s.tight()
    s.lay("slam_07", -2, speed=0.75)
    s.lay("qubodupimpactstone", -2, speed=0.9, drive=2.5)
    s.lay("v2_stones_03", -4, speed=0.5)
    s.lay("bfh1_rock_falling_02", -4, speed=0.6)
    s.lay("bfh1_hit_02", -4, speed=0.95, drive=2)
    s.lay("break_stone", -8, speed=0.85, cut=(0, 1.2))
    s.lay("bfh1_rock_falling_03", -17, at=0.2, speed=0.75)
    s.strike(6)
    s.hall(-13, 0.9, 4200, 32)
    s.low(-6)
    s.hp(42)
    s.eq((600, 4, 0.7), (1500, 4, 0.7))
    return s


def rubble_2():
    s = Layers(0.2, 2.1)
    s.tight()
    s.lay("bfh1_rock_breaking_01", -1, speed=0.62)
    s.lay("break_stone", -4, speed=1.05, cut=(0, 1.4))
    s.lay("slam_07", -4, speed=0.65)
    s.lay("v2_stones_02", -5, speed=0.7)
    s.loose()
    for t, g, v, q, p in [
        (-0.1, -16, 0.9, "bfh1_rock_falling_07", 0.3),
        (0.11, -8, 0.8, "bfh1_rock_falling_03", -0.4),
        (0.24, -7, 0.7, "v2_stones_03", 0.4),
        (0.4, -9, 0.65, "bfh1_rock_falling_02", 0),
        (0.55, -9, 0.85, "bfh1_rock_breaking_02", 0.3),
        (0.86, -11, 0.8, "bfh1_rock_falling_01", -0.4),
        (1.15, -14, 0.95, "bfh1_rock_falling_03", 0.4),
        (1.4, -18, 1.05, "bfh1_rock_falling_08", -0.2),
    ]:
        s.lay(q, g, at=t, speed=v, pan=p, mono=True)
    s.lay("bfh1_falling_05", -13, at=0.3, speed=0.6)
    s.strike(4)
    s.hall(-14, 0.9, 5000, 33)
    s.low(-8)
    s.hp(45)
    s.eq((700, 4, 0.8), (2000, 3, 0.7))
    return s


def boom_2():
    s = Layers(0.02, 2.0)
    s.tight()
    s.lay(
        "chunky_explosion",
        -2,
        cut=(0.03, 2.4),
        pt=0.07,
        speed=1.15,
        drive=1.8,
        shape=[(0, 1), (0.25, 0.65), (1.0, 0.25), (2.0, 0)],
    )
    s.lay("explosion_dull", -1, speed=0.6, drive=2)
    s.lay("muffled_distant_explosion", -4, cut=(0, 2.0), drive=6, hp=30, speed=1.15)
    s.lay("gong_02", -9, speed=0.45)
    s.lay("v2_hit_01", -3, speed=0.7)
    s.lay("metal_slam_01", -6, speed=0.6)
    s.strike(5)
    s.hall(-13, 1.5, 3500, 34)
    s.low(-5)
    s.hp(36)
    s.eq((380, 5, 0.7), (900, 5, 0.8))
    return s


def paper_fly_2():
    s = Layers(0.36, 0.6)
    s.lay("bookflip13", 0, speed=1.1, pan=(0.6, -0.6), hp=200)
    s.lay("snd_use_map", -4, speed=1.25, pan=(0.6, -0.7), hp=300)
    s.lay("knifeslice", -6, speed=0.7, lp=9000, pan=(0.7, -0.7))
    s.lay("v2_air_03", -9, speed=0.7, hp=400, pan=(0.5, -0.7))
    s.shape((-0.36, 0), (-0.2, 0.25), (-0.06, 0.8), (0, 1), (0.08, 0.8), (0.25, 0.35), (0.6, 0))
    return s


def swish_2():
    s = Layers(0.22, 0.3)
    s.lay("swosh_26", -1, hp=180, speed=1.25, pan=(0.6, -0.6))
    s.lay("knifeslice", -4, cut=(0.12, 0.5), i=0.05, speed=1.1, lp=9000, pan=(0.7, -0.7))
    s.lay("swish_11", -3, speed=1.2)
    s.lay("v2_air_03", -7, speed=0.85, rev=True, i=0.02, hp=500, pan=(0.7, -0.1))
    s.lay("v2_air_03", -9, speed=1.0, hp=500, pan=(0, -0.7))
    s.eq((1300, 3, 0.7))
    return s


def steel_slam_2():
    s = Layers(0.2, 2.1)
    s.tight()
    s.lay("metal_slam_01", -1, speed=0.72)
    s.lay("v2_metal_hit_01", -1, speed=0.78)
    s.lay("metal_09", -2, speed=0.85)
    s.lay("bfh1_hit_02", -3, speed=0.78, drive=2.0)
    s.lay("gong_02", -8, speed=0.7, hp=120)
    s.lay("pan_33", -14, speed=0.45, cut=(0, 2.0))
    s.lay("pan_18", -11, speed=0.55)
    s.lay("metal_interaction2", -9, at=0.09, speed=0.8)
    s.strike(5)
    s.hall(-9, 1.9, 4200, 35)
    s.low(-7)
    s.hp(42)
    s.eq((520, 4, 0.8), (1300, 4, 0.7), (2800, 2, 0.8))
    return s


# name: (its family, the recipe, what it is, bus, the echo it gets in the mix); "move" steps back a little more under the voice
SOUNDS = {
    "steel_slam": ("hit", steel_slam, "a heavy steel door slams shut in a hall", "fx", {"hall": -20}),
    "steel_open": ("thing", steel_open, "the bolt of a steel door gives way, it groans open", "fx", {"room": -20}),
    "rubble": ("thing", rubble, "stones and crumbs fall", "fx", {"room": -20}),
    "rumble": ("long", rumble, "the ground shakes", "fx", {"room": -20}),
    "stone_hit": ("hit", stone_hit, "a block of stone lands", "fx", {"hall": -20}),
    "boom": ("hit", boom, "a deep blow", "fx", {"hall": -20}),
    "riser_big": ("air", riser_big, "metal and air rise and end", "move", {"room": -20}),
    "siren": ("long", siren, "one turn of an alarm siren", "fx", {"room": -20}),
    "lamp_on": ("click", lamp_on, "a large lamp is switched on", "fx", {"room": -20}),
    "lamp_off": ("click", lamp_off, "a large lamp goes out", "fx", {"room": -20}),
    "breaker": ("thing", breaker, "the main switch of a hall", "fx", {"hall": -20}),
    "electric": ("thing", electric, "electricity jumps", "fx", {"room": -20}),
    "engine_start": ("long", engine_start, "a generator starts", "fx", {"room": -20}),
    "paper_fly": ("air", paper_fly, "a sheet of paper flies past", "move", {"room": -20}),
    "page_flip": ("small", page_flip, "a page is turned", "fx", {"room": -20}),
    "stamp_hit": ("hit", stamp_hit, "a heavy stamp on paper", "fx", {"room": -20}),
    "glass_break": ("thing", glass_break, "a pane of glass breaks", "fx", {"room": -20}),
    "metal_rattle": ("thing", metal_rattle, "metal things rattle", "fx", {"room": -20}),
    "gold_clank": ("thing", gold_clank, "a heavy metal bar lands on another", "fx", {"room": -20}),
    "mask_breath": ("air", mask_breath, "one breath through a mask", "fx", {"room": -20}),
    "wind_storm": ("air", wind_storm, "a gust of a storm", "move", {"room": -20}),
    "thunder": ("hit", thunder, "thunder", "fx", {"hall": -20}),
    "ball_bounce": ("thing", ball_bounce, "a ball bounces once in a hall", "fx", {"room": -20}),
    "bed_drop": ("hit", bed_drop, "a bed drops onto the floor", "fx", {"room": -20}),
    "door_knock": ("thing", door_knock, "three knocks on a door", "fx", {"room": -20}),
    "heartbeat": ("thing", heartbeat, "one beat of a heart", "fx", {"room": -20}),
    "swish": ("air", swish, "something small flies past", "move", {"room": -20}),
    "whip_big": ("air", whip_big, "a great whip of the camera", "move", {"room": -20}),
}
MORE = dict(
    stone_hit=[stone_hit_2, stone_hit_3],
    rubble=[rubble_2],
    boom=[boom_2],
    paper_fly=[paper_fly_2],
    swish=[swish_2],
    steel_slam=[steel_slam_2],
)
