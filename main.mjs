// Fastest Bulk IBAN Checksum Validator in Node (make.fun entry).
//
// Reads the single /input/<id>.in file (one candidate IBAN per line) and
// writes /output/<id>.out with one answer per input line: '<CC> VALID' or
// '<CC> INVALID', where CC is the first two characters after spaces are
// stripped and the line is upper-cased when both are A-Z, else 'XX'.
//
// An IBAN is valid iff, after stripping spaces (U+0020 only) and
// upper-casing a-z, its length is 15..34, it matches
// /^[A-Z]{2}\d{2}[A-Z0-9]+$/, and moving the first 4 characters to the
// end with A-Z replaced by 10..35 gives a number congruent to 1 mod 97.
//
// Speed notes:
// - One pass over the input Buffer, byte by byte, with no string work and
//   no per-line allocation. Each line is handled in phases: a short
//   prologue reads the two country letters and the two check digits
//   (skipping spaces), then a tight body loop carries the checksum.
//   Lines whose answer is already known (fewer than two leading letters,
//   a letter in the check digits, an illegal character, a 35th
//   character) skip straight to the next newline with the Buffer's
//   native search.
// - The rearranged checksum needs the body (characters 5..) before the
//   head (characters 1..4). The head always expands to exactly 6 digits
//   (two letters, two digits), so the total is
//   (bodyMod * 10^6 + head) mod 97 with 10^6 mod 97 = 27: the body is
//   accumulated while scanning and the head is folded in at line end.
//   No characters are stored and no second pass is needed.
// - The body remainder stays below 97. Two digits at a time (and each
//   letter, which expands to two digits) go through a 9,700-entry table
//   holding (r * 100 + chunk) mod 97, so the hot loop does one table
//   lookup per digit pair instead of a multiply and a modulo per digit.
//   A lone digit (the next byte is not a digit) takes a plain step.
// - Byte classes use range tests ordered by frequency (digits first in
//   the body). The letter test folds case with c | 32, which maps A-Z
//   and a-z onto 97..122 and nothing else in 0..255 onto that range, so
//   '[' and '{' are correctly not letters. Non-ASCII bytes are never
//   letters, digits or spaces here, which matches the brief: a letter
//   outside A-Z is never a leading ASCII letter and never matches the
//   pattern, and any line holding one is invalid whatever its length.
// - Answers are written as bytes into one preallocated output Buffer
//   (grown only if an input of mostly empty lines needs it) and written
//   with a single write.

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// T100[r * 100 + chunk] = (r * 100 + chunk) mod 97, for r < 97 and a
// two-digit chunk < 100 (a digit pair, or a letter's value 10..35).
const T100 = new Uint8Array(9700);
for (let k = 0; k < 9700; k++) T100[k] = k % 97;

function solve(buf) {
  const n = buf.length;
  let cap = n * 2 + 4096;
  let out = Buffer.allocUnsafe(cap);
  let op = 0;
  let i = 0;
  while (i < n) {
    let a = 88; // 'X'
    let b = 88;
    let ok = 0;
    let stage = 0; // 0: answer settled; 1: country letters read, check
    // digits still pending; 2: head complete, run the body loop
    let v0 = 0;
    let v1 = 0;
    let d2 = 0;
    let d3 = 0;

    // Prologue: first non-space character.
    while (i < n && buf[i] === 32) i++;
    if (i < n && buf[i] !== 10) {
      let c = buf[i];
      let u = c | 32;
      if (u >= 97 && u <= 122) {
        a = c >= 97 ? c - 32 : c;
        v0 = u - 87;
        i++;
        // Second character.
        while (i < n && buf[i] === 32) i++;
        if (i < n && buf[i] !== 10) {
          c = buf[i];
          u = c | 32;
          if (u >= 97 && u <= 122) {
            b = c >= 97 ? c - 32 : c;
            v1 = u - 87;
            i++;
            stage = 1;
            // First check digit.
            while (i < n && buf[i] === 32) i++;
            if (i < n && buf[i] !== 10) {
              let d = buf[i] - 48;
              if (d >= 0 && d <= 9) {
                d2 = d;
                i++;
                // Second check digit.
                while (i < n && buf[i] === 32) i++;
                if (i < n && buf[i] !== 10) {
                  d = buf[i] - 48;
                  if (d >= 0 && d <= 9) {
                    d3 = d;
                    i++;
                    stage = 2;
                  }
                }
              }
            }
          } else {
            a = 88; // second character is not a letter: CC is XX
          }
        } else {
          a = 88; // line ends after one letter: CC is XX
        }
      }
    }
    if (stage !== 2) {
      // The answer is settled; move to the next line. When the prologue
      // stopped at a newline (or at end of input) this is one step.
      if (i < n && buf[i] === 10) i++;
      else if (i < n) {
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
      }
    } else {
      // Body: characters 5.. with the mod-97 remainder.
      let cnt = 4;
      let r = 0;
      let bad = 0;
      while (i < n) {
        const c = buf[i++];
        const d = c - 48;
        if (d >= 0 && d <= 9) {
          if (++cnt > 34) {
            bad = 1;
            break;
          }
          if (i < n) {
            const dNext = buf[i] - 48;
            if (dNext >= 0 && dNext <= 9) {
              i++;
              if (++cnt > 34) {
                bad = 1;
                break;
              }
              r = T100[r * 100 + d * 10 + dNext];
              continue;
            }
          }
          r = (r * 10 + d) % 97;
        } else if (c === 32) {
          continue;
        } else if (c === 10) {
          break;
        } else {
          const u = c | 32;
          if (u >= 97 && u <= 122) {
            if (++cnt > 34) {
              bad = 1;
              break;
            }
            r = T100[r * 100 + u - 87];
          } else {
            bad = 1;
            break;
          }
        }
      }
      if (bad) {
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
      } else if (cnt >= 15) {
        ok = (r * 27 + v0 * 10000 + v1 * 100 + d2 * 10 + d3) % 97 === 1 ? 1 : 0;
      }
    }

    // One answer line is at most 11 bytes ('XX INVALID\n'); grow the
    // output buffer only when the next line would not fit.
    if (op + 11 > cap) {
      const bigger = Buffer.allocUnsafe(cap * 2);
      out.copy(bigger, 0, 0, op);
      out = bigger;
      cap *= 2;
    }
    out[op++] = a;
    out[op++] = b;
    out[op++] = 32;
    if (ok) {
      out[op++] = 86; // V
      out[op++] = 65; // A
      out[op++] = 76; // L
      out[op++] = 73; // I
      out[op++] = 68; // D
      out[op++] = 10;
    } else {
      out[op++] = 73; // I
      out[op++] = 78; // N
      out[op++] = 86; // V
      out[op++] = 65; // A
      out[op++] = 76; // L
      out[op++] = 73; // I
      out[op++] = 68; // D
      out[op++] = 10;
    }
  }
  return out.subarray(0, op);
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const names = readdirSync(inDir);
const name = names.find((x) => x.endsWith('.in')) || names[0];
const id = name.endsWith('.in') ? name.slice(0, -3) : name;
writeFileSync(outDir + '/' + id + '.out', solve(readFileSync(inDir + '/' + name)));
