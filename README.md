# LPparticles.js / LinePosParticles.js
## API:
```
/**
 * LinePosParticles.js (LPparticles.js)
 * Particle network with connecting lines.
 *
 * API:
 *   LPparticles.apply(selector, options)  // create/replace instance(s)
 *   LPparticles.stop(selector)            // stop animation
 *   LPparticles.start(selector)           // resume animation
 *   LPparticles.get(selector)             // get first instance
 *
 * Options:
 *   color         - particle & line color.
 *                   Accepts '#00ffcc', 'rgb(0,255,204)', '0,255,204', 'rgba(...)',
 *                   or the special value 'rainbow' to enable rainbow mode.
 *   rainbowSpeed  - rainbow color rotation speed, in full cycles per second
 *                   (only used when color === 'rainbow'). Default 0.2 (~5s per cycle).
 *   minParticles  - minimum particle count          (default 25)
 *   maxParticles  - maximum particle count          (default 220)
 *   maxDistance   - max connection distance in px   (default 130)
 *   speed         - particle speed multiplier       (default 0.32)
 *   stopped       - start in stopped state          (default false)
 */
```
