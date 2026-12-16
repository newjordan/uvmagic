/** RGB = capped texel density per layout, A = region ID (1..255); 0 means background. */
export function summarize(pixels, layoutCount, regionNames) {
  const scores = Array(layoutCount).fill(0);
  const regions = regionNames.map(name => ({ name, samples: 0, share: 0 }));
  let samples = 0;
  for (let p = 0; p < pixels.length; p += 4) {
    const region = regions[pixels[p + 3] - 1];
    if (!region) continue;
    region.samples++;
    samples++;
    for (let i = 0; i < layoutCount; i++) scores[i] += pixels[p + i];
  }
  if (samples) {
    for (let i = 0; i < layoutCount; i++) scores[i] /= samples * 255;
    for (const region of regions) region.share = region.samples / samples;
  }
  return { scores, regions, samples };
}

/** Stateful, renderer-independent selection. Index 0 is the general-purpose layout. */
export class LayoutSelector {
  constructor({ margin = 0.025, baseBias = 0.055, dwell = 0.14, fade = 0.24 } = {}) {
    for (const [key, value] of Object.entries({ margin, baseBias, dwell, fade })) {
      if (!Number.isFinite(value) || value < 0) throw new RangeError(`Invalid ${key}`);
    }
    this.margin = margin;
    this.baseBias = baseBias;
    this.dwell = dwell;
    this.fade = fade;
    this.from = this.to = 0;
    this.time = this.started = 0;
    this.candidate = this.pinned = null;
  }

  get blend() {
    if (this.from === this.to) return 0;
    const t = (this.time - this.started) / this.fade;
    return t * t * (3 - 2 * t);
  }

  /** Supply scores only on fresh observations. Omit them to just advance a fade. */
  update(seconds, scores) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid time step');
    this.time += seconds;
    if (this.from !== this.to) {
      // Finish the current pair even on a camera cut. No third texture or discontinuity.
      if (this.time - this.started < this.fade) return;
      this.from = this.to;
    }
    let best = this.pinned;
    if (best === null) {
      if (scores == null) return;
      if (!scores.length) {
        this.candidate = null; // off screen; keep the resident layout
        return;
      }
      const utility = i => scores[i] + (i === 0 ? this.baseBias : 0);
      best = this.to;
      for (let i = 0; i < scores.length; i++) {
        if (utility(i) > utility(best)) best = i;
      }
      if (utility(best) <= utility(this.to) + this.margin) {
        this.candidate = null;
        return;
      }
      if (best !== this.candidate) {
        this.candidate = best;
        this.since = this.time;
      }
      if (this.time - this.since < this.dwell) return;
    }
    this.candidate = null;
    if (best === this.to) return;
    this.started = this.time;
    this.to = best;
    if (!this.fade) this.from = best;
  }
}
