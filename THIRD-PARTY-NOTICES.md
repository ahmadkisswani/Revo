# Third-party notices

Revo ships some data made by other people. This file gives them credit and keeps their licence
terms, as those licences ask.

## Bad-word lists (apps/moderation/src/wordlists/data.ts)

Revo's bad-word lists (ADR 0070) are a curated mix: we took words from the sources below, removed
many of them (car words, names, normal words in other languages), changed their spelling to
Revo's matching form, gave each one a severity and a category, and added our own words. Each
group in `data.ts` says its source.

### List of Dirty, Naughty, Obscene, and Otherwise Bad Words

- Source: https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words
  (commit 5faf2ba42d7b1c0977169ec3611df25a3c08eb13), by Shutterstock and contributors.
- © 2012–2020 Shutterstock, Inc.
- Licence: Creative Commons Attribution 4.0 International (CC BY 4.0),
  https://creativecommons.org/licenses/by/4.0/
- Changes: we used only the ar, en, fr, de, es, tr, fa, hi, ru, it and pt lists, removed many
  entries, normalised spelling, and added severities, categories and other words.
- The material is provided "as is", without warranties of any kind (CC BY 4.0, Section 5).
- In `data.ts`: groups with `source: "ldnoobw"`.

### bad-words-AR

- Source: https://github.com/ASammour/bad-words-AR (commit 83b66f398b18f705762e744ca051d30a2778963e)
- Licence: MIT. Groups with `source: "asammour"`. The copyright line below is copied from the
  upstream LICENSE file.

```
MIT License

Copyright (c) 2018 ASammour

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

### arabic_bad_dirty_word_filter_list

- Source: https://github.com/uxbertlabs/arabic_bad_dirty_word_filter_list
  (commit 15f64b425d0f34c0be3e3809f5eb0002eaf6e723)
- Licence: MIT. Groups with `source: "uxbert"`. The copyright line below is copied from the
  upstream LICENSE file.

```
MIT License

Copyright (c) 2017 UXBERT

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

### Not shipped: used only to measure

These research datasets have no licence or a research-only licence, so Revo does not ship or
commit them. We downloaded them on a developer machine only to measure the lists
(`apps/moderation/tests/wordlists-measure.test.ts`):

- OSACT 2020 / OffensEval 2020 Arabic offensive tweets (Mubarak et al.)
- L-HSAB, Levantine hate speech and abusive tweets (Mulki et al., 2019)
- OLID, English offensive tweets (Zampieri et al., 2019)
