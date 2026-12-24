"""Edit two original Sound performances and one CC0 recording into three
seekable PCM files. Source takes and permissions are listed in docs/sound.md.
No instrument, generated tones, browser oscillators or MIDI are used.
"""
from functools import lru_cache
from pathlib import Path
import json
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfiltfilt, resample_poly, find_peaks

SRC = Path('data/recordings')
OUT = Path('public/audio')
RATE = 22050

@lru_cache(maxsize=6)
def recording(name):
    rate, pcm = wavfile.read(SRC / (name + '.wav'))
    assert rate == 44100 and pcm.dtype == np.int16 and pcm.ndim == 1
    return pcm.astype(float) / 32768

def excerpt(name, start, duration, ratio=1., hp=80, lp=6200):
    """High-pass the recording, resample, then trim the anti-alias padding."""
    margin = 860
    a = round(start * 44100)
    b = a + round((duration + .025) * ratio * 44100)
    data = recording(name)[max(0, a - margin):b]
    x = resample_poly(data, 1000, round(44100 * ratio * 1000 / RATE))
    x = sosfiltfilt(butter(3, [hp, lp], fs=RATE, btype='bandpass', output='sos'), x)
    a = round(min(margin, a) * RATE / 44100 / ratio)
    return x[a:a + round(duration * RATE)].copy()

def envelope(x, times, levels):
    x = x * np.interp(np.arange(len(x)) / RATE, times, levels)
    return x / np.max(np.abs(x))

def room(dry, amount):
    """Subtle short room. Only filtered reflections of the recording."""
    high_cut = sosfiltfilt(butter(2, 3300, fs=RATE, btype='low', output='sos'), dry)
    wet = np.zeros_like(dry)
    for delay in [.0193, .0268, .0331, .0378, .0434, .0538, .0617]:
        d = round(delay * RATE)
        # Reuse a delayed, attenuated copy of the input.
        echo = np.zeros_like(high_cut)
        for at in range(d, len(echo), d):
            n = min(len(echo) - at, d)
            echo[at:at+n] = high_cut[at-d:at-d+n] + .38 * echo[at-d:at-d+n]
        wet += echo
    wet *= np.linalg.norm(dry) / max(1e-9, np.linalg.norm(wet))
    return dry + amount * wet

def balance(x, rms, peak):
    x -= x.mean()
    n = round(.075 * RATE)
    energy = np.cumsum(np.r_[0, x*x])
    level = np.sqrt(np.max(energy[n:] - energy[:-n]) / n)
    x *= min(peak / np.max(np.abs(x)), rms / level)
    for edge, seconds in [(x, .003), (x[::-1], .034)]:
        length = round(seconds * RATE)
        edge[:length] *= np.sin(np.linspace(0, np.pi/2, length))**2
    return x

def pack(name, frames):
    samples = np.concatenate(frames)
    print(name, len(frames), len(frames[0]) / RATE, 'seconds per clip, peak',
          round(20*np.log10(np.max(np.abs(samples))), 2), 'dBFS')
    assert np.all(np.isfinite(samples))
    wavfile.write(OUT / (name + '.wav'), RATE, np.rint(samples * 32767).astype(np.int16))

def electric():
    # A quiet slice of a real ballast after the switch and contact chatter.
    # Shape the low, uneven mains sound. No click, chime or separate release.
    lengths = json.loads(Path('src/live/contacts.json').read_text())
    clips = []
    for i, ms in enumerate(lengths):
        dur = ms / 1000
        long = ms >= 160
        offset = 3.12 + .33*i
        low = excerpt('sam', offset, dur, 1.2, 89, 385)
        mid = excerpt('sam', offset, dur, 1.05, 490, 930)
        # Keep the hum dominant even during a longer closure. Use the native
        # texture from the recording with a soft attack and an uneven release.
        times = [0,.009,.017,dur*.43,dur*.56,dur*.75,dur-.009,dur]
        envelope_low = [0,.69,1,.91,.67 if i%3==0 else .92,.82,.24,0]
        frame = envelope(low,times,envelope_low)
        frame += (.27 + .032*(i%4))*envelope(mid,times,[0,.60,.86,.52,.21,.62,.1,0])
        clip = balance(room(frame,.055), .057 if long else .049, .185)
        clips.append(np.pad(clip,(0,round(.30*RATE)-len(clip))))
    pack('electric', clips)

def retrospective():
    # Keep the full development of the performance. Skip only the opening
    # and closing partial attacks. The nearest two attacks are 569 ms apart.
    pcm = recording('meander')
    high = sosfiltfilt(butter(3, 750, btype='highpass', fs=44100, output='sos'), pcm)
    energy = np.sqrt((high[:len(high)//132*132].reshape((-1,132))**2).mean(1))
    threshold = np.quantile(energy,.70)
    peaks = find_peaks(energy, distance=round(.385*44100/132),
                       height=threshold, prominence=threshold)[0]
    assert len(peaks) == 234
    frames = []
    for p in peaks[1:-1]:
        s = p
        while s > p-16 and energy[s-1] > energy[p]*.055:
            s -= 1
        clip = excerpt('meander', s*132/44100 - .003, .56, hp=79, lp=3980)
        level = np.sqrt(np.mean(clip[:2400]**2))
        clip *= np.interp(np.arange(len(clip))/RATE,
                          [0,.009,.064,.15,.28,.42,.52,.56],
                          [0,.97,1,.91,.62,.27,.023,0])
        target = .080 * np.clip((level/.072)**.24,.74,1.08)
        frames.append(balance(room(clip,.112), target,.275))
    pack('retrospect',frames)

def marimba():
    # Find attacks in the complete performance. The two cropped boundary
    # strikes are excluded. Keep every other strike in its original order
    # and tuning. Only inter-onset timing changes in response to traffic.
    pcm = recording('wander')
    high = sosfiltfilt(butter(3, 750, btype='highpass', fs=44100, output='sos'), pcm)
    energy = np.sqrt((high[:len(high)//132*132].reshape((-1,132))**2).mean(1))
    threshold = np.quantile(energy,.70)
    peaks = find_peaks(energy, distance=round(.385*44100/132),
                       height=threshold, prominence=threshold)[0]
    assert len(peaks) == 65
    frames = []
    for p in peaks[1:-1]:
        s = p
        while s > p-16 and energy[s-1] > energy[p]*.055:
            s -= 1
        clip = excerpt('wander', s*132/44100 - .004, .58, hp=112, lp=6600)
        level = np.sqrt(np.mean(clip[:2400]**2))
        clip *= np.interp(np.arange(len(clip)) / RATE, [0,.005,.062,.14,.29,.43,.56,.58],
                          [0,1,1,.92,.56,.21,.016,0])
        # Retain some dynamics from the player's different strikes.
        target = .092 * np.clip((level/.016)**.32,.78,1.08)
        frames.append(balance(room(clip, .11), target, .37))
    pack('rosewood', frames)

if __name__ == '__main__':
    OUT.mkdir(exist_ok=True, parents=True)
    electric()
    retrospective()
    marimba()
