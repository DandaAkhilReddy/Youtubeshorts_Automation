"""The sounds of hook.py, and when its light rests. A change here asks for no new drawing, only for "vfx lay"."""


def sounds(T):
    """One for each event, far enough apart, on the picture where it happens."""
    day = T.at('day')
    return [
        ('glass_chime@-18', T.word('plates')),
        (
            'whoosh_long@-20',
            day - 35 + 20 - 23,
        ),  # air is loudest 23 pictures after its start, the flight is fastest 20 after its own
        ('power_on@-18', day),
    ]


def calm(T):
    """The light in the room is there for a second and a half, then it sinks: rest before the next thing. Only light, dust and smoke
    may fade like this, a plate never."""
    day = T.at('day')
    return {'behind': [(day, 1), (day + 40, 1), (day + 66, 0)]}
