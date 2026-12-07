# Third-Party Notices

Paper Room itself is licensed under GPL-3.0-only (see [LICENSE](LICENSE)). It contains, or downloads at run time from the original publishers, the third-party components below. This file and the full license texts in `third_party/` are also installed with the app.

## 1. Executables included in this repository and the installer

### whisper.cpp 1.8.3 (CPU build)
- Files: `whisper-cli.exe`, `whisper.dll`, `ggml.dll`, `ggml-base.dll`, `ggml-cpu.dll` in `src-tauri/resources/whisper/cpu/`
- Source: https://github.com/ggml-org/whisper.cpp (official v1.8.3 Windows x64 release binaries, unmodified; source code at the v1.8.3 tag)
- License: MIT

```
MIT License

Copyright (c) 2023-2024 The ggml authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. Fonts

### Pretendard (Variable)
- File: `docs/intro-static/fonts/PretendardVariable.woff2` (embedded in the release intro HTML, unmodified)
- Source: https://github.com/orioncactus/pretendard
- License: SIL Open Font License 1.1. The font may not be sold by itself, and modified versions may not use the Reserved Font Names (Pretendard, Source, Noto and others listed below).

```
Copyright (c) 2021, Kil Hyung-jin (https://github.com/orioncactus/pretendard),
with Reserved Font Name 'Pretendard'.

Copyright 2014-2021 Adobe (http://www.adobe.com/),
with Reserved Font Name 'Source'.
Source is a trademark of Adobe in the United States and/or other countries.

Copyright (c) 2016 The Inter Project Authors (https://github.com/rsms/inter),
with Reserved Font Name 'Inter'.

Copyright 2021 The M+ FONTS Project Authors (https://github.com/coz-m/MPLUS_FONTS),
with Reserved Font Name 'M PLUS 1'.

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## 3. Libraries built into the app

The full list, with each package's license text and copyright notices, is in:

- 258 npm packages (bundled into the UI): [third_party/licenses-npm.txt](third_party/licenses-npm.txt)
- 242 Rust crates (compiled into the executable; normal dependencies for the Windows target): [third_party/licenses-cargo.txt](third_party/licenses-cargo.txt)

npm licenses

| License | Packages |
|---|---|
| MIT | 192 |
| ISC | 37 |
| BSD-3-Clause | 9 |
| Apache-2.0 | 6 |
| BSD-2-Clause | 4 |
| MIT OR Apache-2.0 | 2 |
| Apache-2.0 OR MIT | 1 |
| PSF-2.0 | 1 |
| (MPL-2.0 OR Apache-2.0) | 1 |
| BSD | 1 |
| EPL-2.0 OR GPL-3.0-or-later | 1 |
| (MIT OR GPL-3.0-or-later) | 1 |
| (MIT AND Zlib) | 1 |
| Unlicense | 1 |

Rust licenses

| License | Crates |
|---|---|
| MIT OR Apache-2.0 | 116 |
| MIT | 40 |
| Apache-2.0 OR MIT | 28 |
| Unicode-3.0 | 18 |
| Unlicense OR MIT | 12 |
| MPL-2.0 | 5 |
| MIT/Apache-2.0 | 4 |
| BSD-3-Clause | 2 |
| Unlicense/MIT | 2 |
| Zlib | 2 |
| MIT OR Zlib OR Apache-2.0 | 2 |
| Apache-2.0 | 1 |
| BSD-3-Clause AND MIT | 1 |
| (Apache-2.0 OR MIT) AND BSD-3-Clause | 1 |
| 0BSD OR MIT OR Apache-2.0 | 1 |
| MIT OR Apache-2.0 OR Zlib | 1 |
| Zlib OR Apache-2.0 OR MIT | 1 |
| (MIT OR Apache-2.0) AND Unicode-3.0 | 1 |
| Apache-2.0 / MIT | 1 |
| Apache-2.0 AND MIT | 1 |
| CC0-1.0 OR MIT-0 OR Apache-2.0 | 1 |
| BSD-3-Clause/MIT | 1 |

Where a package offers a choice of licenses, Paper Room uses:
- Dual or multiple permissive licenses (`MIT OR Apache-2.0` and similar): MIT
- `dompurify` (MPL-2.0 OR Apache-2.0): Apache-2.0
- `jszip` (MIT OR GPL-3.0-or-later): MIT
- `elkjs` (EPL-2.0 OR GPL-3.0-or-later, a dependency of mermaid): GPL-3.0-or-later

Weak-copyleft components used without modification
- MPL-2.0: `cssparser`, `cssparser-macros`, `selectors`, `dtoa-short`, `option-ext` (Rust). None carries the "Incompatible With Secondary Licenses" notice, so they may be combined with GPL-3.0 software (MPL-2.0 section 3.3). Their source is available on https://crates.io at the versions listed.

## 4. Downloaded at run time from the original publishers (not redistributed by Paper Room)

These are downloaded directly from their publishers to your PC, and only when you choose them in Options.

| What | Publisher | License |
|---|---|---|
| Whisper speech models (ggml small, small-q5_1, large-v3-turbo-q5_0) | huggingface.co/ggerganov/whisper.cpp | MIT |
| BuzzASR Korean model (ggml) | huggingface.co/wavu/buzzasr-korean-ggml | MIT, as recorded in the app; not re-verified on 2026-12-07 |
| Whisper medium Korean model (ggml) | huggingface.co/royshilkrot/whisper-medium-korean-ggml | Apache-2.0, as recorded in the app; not re-verified on 2026-12-07 |
| whisper.cpp GPU (CUDA) build | github.com/ggml-org/whisper.cpp release v1.8.3 | MIT; the NVIDIA CUDA runtime inside it is under NVIDIA's license |
| Microsoft Edge WebView2 Runtime | Microsoft (downloaded by the installer when missing) | Microsoft Software License Terms |

## 5. External programs and trademarks

- Claude Code and Codex CLI are not included in Paper Room. The app only runs the CLI you installed and signed in to yourself.
- Claude is a trademark of Anthropic, Codex of OpenAI, Windows and WebView2 of Microsoft, and Obsidian of Dynalist Inc. Paper Room is not affiliated with these companies.
- The installer is built with NSIS (zlib/libpng license).
