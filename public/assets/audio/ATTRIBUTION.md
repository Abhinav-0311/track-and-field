# Audio Attribution & Clearance Record

All 19 MP3 files shipped in `public/assets/audio/` are **cleared real recorded audio** sourced from **Wikimedia Commons** under permissive licenses (**Public Domain**, **CC0**, or **CC BY 4.0**). All 16 previously used MP3 clips from `premierecopilot/sound-effects-library` were **removed** after confirming that repository's README states: *"The scripts are MIT licensed. The MIT license does not cover the sounds."* (and it has no root `LICENSE` file).

| Game File | Source Recording (Wikimedia Commons) | Author | License | Modifications |
| --- | --- | --- | --- | --- |
| `stadium_ambience.mp3` | `File:Applause i.ogg` | thore | Public domain | 3.0s low-pass filtered, loudness-normalized loop bed |
| `crowd_cheer.mp3` | `File:Applause i.ogg` | thore | Public domain | 2.2s trim, mono, loudness-normalized |
| `crowd_applause.mp3` | `File:Applause i.ogg` | thore | Public domain | Reused from sibling `Cricket/` asset audit |
| `crowd_gasp.mp3` | `File:Ohhh ahhh.ogg` | starlite | Public domain | Reused from sibling `Cricket/` asset audit |
| `bounce_tennis.mp3` | `File:Dull thud.ogg` | gregoryweir | Public domain | Pitch/EQ-trimmed tennis ball bounce |
| `pistol_crack.mp3` | `File:Explosion 10.ogg` | Wikimedia Commons contributor | Public domain | 0.65s mono trim, loudness-normalized starter pistol |
| `shotgun_crack.mp3` | `File:Explosion-LS100155.ogg` | Wikimedia Commons contributor | Public domain | 0.90s mono trim, loudness-normalized trap/throw shot |
| `footstep_track.mp3` | `File:Walking-on-gravel-38827.ogg` | Wikimedia Commons contributor | CC0 | 0.34s mono trim, slight boost, loudness-normalized |
| `hurdle_clack.mp3` | `File:Knocking on wood or door.ogg` | stephan | Public domain | 0.38s hardwood strike trim, loudness-normalized |
| `court_hit.mp3` | `File:Knocking on wood or door.ogg` | stephan | Public domain | 0.28s tennis racket/court impact trim |
| `arrow_thunk.mp3` | `File:Knocking on wood or door.ogg` | stephan | Public domain | 0.42s light arrow wood-impact trim |
| `ui_click.mp3` | `File:Clickick switch.ogg` | Wikimedia Commons contributor | Public domain | 0.22s mechanical switch click |
| `air_whoosh.mp3` | `File:Howling wind.ogg` | Wikimedia Commons contributor | CC0 | 0.65s boost surge whoosh trim |
| `bow_swish.mp3` | `File:Howling wind.ogg` | Wikimedia Commons contributor | CC0 | 0.60s bowstring release swish trim |
| `water_splash.mp3` | `File:Rain against the window.ogg` | Wikimedia Commons contributor | Public domain | 0.72s high-pass + fast attack/decay splash envelope |
| `net_swish.mp3` | `File:Rain against the window.ogg` | Wikimedia Commons contributor | Public domain | 0.42s high-pass filtered net swish envelope |
| `bell_fanfare.mp3` | `File:Dingdingding.wav` | IOII-IOIO-IIOI | CC0 | 1.6s mono trim, loudness-normalized victory bell |
| `glass_shatter.mp3` | `File:Glass breaking (Gravity Sound).wav` | Gravity Sound | CC BY 4.0 | 1.1s mono trim, loudness-normalized — **credit Gravity Sound (CC BY 4.0)** |
| `metal_rim.mp3` | `File:Metal Hit (Gravity Sound).mp3` | Gravity Sound | CC BY 4.0 | 1.0s mono trim, loudness-normalized — **credit Gravity Sound (CC BY 4.0)** |

## Required CC BY 4.0 Attribution
- **Gravity Sound** — *Glass breaking (Gravity Sound)* and *Metal Hit (Gravity Sound)*, licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/), sourced via Wikimedia Commons (`File:Glass breaking (Gravity Sound).wav`, `File:Metal Hit (Gravity Sound).mp3`). Trimmed, converted to mono 96 kbps MP3, and loudness-normalized.

## Clearance Notes
- Zero files from `premierecopilot/sound-effects-library` remain in this folder or in `dist/`.
- No CC BY-SA or NC/ND audio is shipped.
- All 19 MP3s are referenced directly by `public/js/audio.js` `SAMPLE_FILES`.
