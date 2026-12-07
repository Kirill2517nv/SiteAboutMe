import io
import math
import struct
import wave


# Jingle Bells: Library of Congress, item 2023812429 (Pierpont, 1857).
# Shchedryk: Leontovych's score (IMSLP PMLP308563). The clips use synthesized tones.
JINGLE = ((64, 1), (64, 1), (64, 2), (64, 1), (64, 1), (64, 2),
          (64, 1), (67, 1), (60, 1.5), (62, .5), (64, 3))
WISH = ((67, 1), (72, 1), (72, 1), (74, 1), (72, 1), (71, 1), (69, 2),
        (69, 1), (69, 1), (74, 1), (74, 1), (76, 1), (74, 1), (72, 1), (71, 2))
BELLS = ((67, 2), (66, 1), (67, 1), (64, 2)) * 4
TEMPO = ((60, 1), (64, 1), (67, 1), (72, 1), (67, 2))
SOS = ((76, 1), (None, 1)) * 2 + ((76, 1), (None, 3))
SOS += ((76, 3), (None, 1)) * 2 + ((76, 3), (None, 3))
SOS += ((76, 1), (None, 1)) * 2 + ((76, 1),)

CLIPS = {
    'jingle': ((JINGLE, .22),),
    'wish': ((WISH, .24),),
    'tempo': ((TEMPO, .42), (((None, 1),), .7), (TEMPO, .23)),
    'bells': ((BELLS, .18),),
    'sos': ((SOS, .13),),
}


def make_clip(key):
    rate = 22050
    result = io.BytesIO()
    with wave.open(result, 'wb') as audio:
        audio.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
        for notes, beat in CLIPS[key]:
            for pitch, duration in notes:
                length = round(rate * beat * duration)
                if pitch is None:
                    audio.writeframesraw(bytes(2 * length))
                    continue
                frequency = 440 * 2 ** ((pitch - 69) / 12)
                swing = math.tau * frequency / rate
                onset = .008 * rate
                release = min(.055 * rate, length / 2)
                frames = bytearray(2 * length)
                for i in range(length):
                    envelope = min(i / onset, 1, (length - i - 1) / release)
                    tone = math.sin(swing * i) + .18 * math.sin(2 * swing * i)
                    struct.pack_into('<h', frames, i * 2, round(11300 * envelope * tone))
                audio.writeframesraw(frames)
    return result.getvalue()
